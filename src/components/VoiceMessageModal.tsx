import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Mic,
  Upload,
  Loader2,
  Send,
  Bookmark,
  Trash2,
  AudioWaveform,
  Play,
  Pause,
  RotateCcw,
  AlertCircle,
  Check,
  Wand2,
} from 'lucide-react';
import type { DiscordMessage } from '../types/discord';
import { formatFileSize, getDisplayName } from '../utils/discord';

interface VoiceOption {
  id: string;
  label: string;
  tone: string;
}

const VOICE_OPTIONS: VoiceOption[] = [
  { id: 'Puck', label: 'Puck', tone: 'Upbeat · playful' },
  { id: 'Charon', label: 'Charon', tone: 'Deep · deadpan' },
  { id: 'Kore', label: 'Kore', tone: 'Clear · bright' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Bold · intense' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Soft · relaxed' },
  { id: 'Aoede', label: 'Aoede', tone: 'Warm · smooth' },
  { id: 'Leda', label: 'Leda', tone: 'Casual · lively' },
  { id: 'Orus', label: 'Orus', tone: 'Calm · grounded' },
];

const QUICK_STYLES = [
  { label: 'Sleepy 2am', style: 'Half-asleep, slow, low energy, mumbling casually at 2am' },
  { label: 'Hyped gamer', style: 'Fast, excited, hyped up, energetic reaction' },
  { label: 'Whispering secret', style: 'Quiet, hushed, sneaky whisper, slightly rushed' },
  { label: 'Deadpan sarcastic', style: 'Dry, flat, unimpressed, subtle sarcastic timing' },
  { label: 'Calm friend', style: 'Natural, relaxed, friendly voice memo tone' },
  { label: 'Dramatic trailer', style: 'Deep, suspenseful, slow cinematic narrator' },
];

const VOCAL_BURSTS = ['<laugh>', '<gasp>', '<breath>', '<sigh>'];

interface VoicePreset {
  id: string;
  name: string;
  voice: string;
  style: string;
  expressive: boolean;
}

const PRESETS_STORAGE_KEY = 'botdeck_voice_presets';

function loadVoicePresets(): VoicePreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p) =>
        p &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        typeof p.voice === 'string' &&
        typeof p.style === 'string'
    );
  } catch {
    return [];
  }
}

function saveVoicePresets(presets: VoicePreset[]) {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage quota errors
  }
}

function formatDuration(secs: number): string {
  const safe = Math.max(0, Math.round(secs));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface VoiceMessageModalProps {
  sessionId: string;
  channelId: string;
  channelLabel: string;
  replyTo: DiscordMessage | null;
  pingRepliedUser: boolean;
  onClose: () => void;
  onMessageSent: (message: DiscordMessage) => void;
  onToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

export function VoiceMessageModal({
  sessionId,
  channelId,
  channelLabel,
  replyTo,
  pingRepliedUser,
  onClose,
  onMessageSent,
  onToast,
}: VoiceMessageModalProps) {
  const [tab, setTab] = useState<'tts' | 'upload'>('tts');
  const [error, setError] = useState<string | null>(null);

  // TTS studio state
  const [voice, setVoice] = useState('Puck');
  const [stylePrompt, setStylePrompt] = useState('');
  const [expressive, setExpressive] = useState(false);
  const [script, setScript] = useState('');
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);

  // Style matching state
  const [matchingStyle, setMatchingStyle] = useState(false);
  const [matchedInfo, setMatchedInfo] = useState<{
    fileName: string;
    voice: string;
    vibeSummary: string;
  } | null>(null);
  const styleFileRef = useRef<HTMLInputElement>(null);

  // Presets state
  const [presets, setPresets] = useState<VoicePreset[]>(() => loadVoicePresets());
  const [presetName, setPresetName] = useState('');
  const [showSavePreset, setShowSavePreset] = useState(false);

  // Preview audio state (for TTS)
  const [preview, setPreview] = useState<{
    wavBase64: string;
    url: string;
    durationSecs: number;
    bars: number[];
  } | null>(null);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [previewProgress, setPreviewProgress] = useState(0);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Upload audio file tab state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const uploadFileRef = useRef<HTMLInputElement>(null);

  // Clean up object URLs
  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview?.url]);

  useEffect(() => {
    return () => {
      if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
    };
  }, [uploadedUrl]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleMatchStyleFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      setError('Reference audio file must be 10 MB or smaller.');
      return;
    }
    setError(null);
    setMatchingStyle(true);
    try {
      const form = new FormData();
      form.append('audio', file, file.name);
      const res = await fetch('/api/voice/match-style', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionId}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not analyze reference audio.');
      }
      if (typeof data.voice === 'string') setVoice(data.voice);
      if (typeof data.style === 'string') setStylePrompt(data.style);
      setMatchedInfo({
        fileName: file.name,
        voice: data.voice || 'Kore',
        vibeSummary: data.vibeSummary || 'Matched speaking pace and tone.',
      });
      onToast(`Matched style to ${data.voice || 'Kore'}`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to match speaking style.');
    } finally {
      setMatchingStyle(false);
    }
  };

  const handleGenerateTts = async () => {
    const trimmed = script.trim();
    if (!trimmed) {
      setError('Write something for the bot to say first.');
      return;
    }
    setError(null);
    setGenerating(true);
    setIsPlayingPreview(false);
    setPreviewProgress(0);

    try {
      const res = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionId}`,
        },
        body: JSON.stringify({
          text: trimmed,
          voice,
          style: stylePrompt.trim(),
          expressive,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not generate voice message.');
      }
      const binary = atob(data.wavBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);

      setPreview((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return {
          wavBase64: data.wavBase64,
          url,
          durationSecs: Number(data.durationSecs) || 1,
          bars: Array.isArray(data.bars) ? data.bars : Array(48).fill(35),
        };
      });
      if (typeof data.notice === 'string' && data.notice) {
        onToast(data.notice, 'info');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const togglePlayPreview = () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (isPlayingPreview) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  };

  const handleSendTtsVoice = async () => {
    if (!preview?.wavBase64 || sending) return;
    setError(null);
    setSending(true);
    try {
      const res = await fetch(`/api/channels/${channelId}/voice-message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionId}`,
        },
        body: JSON.stringify({
          wavBase64: preview.wavBase64,
          replyToMessageId: replyTo?.id,
          pingRepliedUser,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not send voice message.');
      }
      onMessageSent(data as DiscordMessage);
      onToast('Voice message sent!', 'success');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send voice message.');
    } finally {
      setSending(false);
    }
  };

  const handleSelectUploadFile = (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      setError('Audio file must be 10 MB or smaller.');
      return;
    }
    setError(null);
    if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
    setUploadedFile(file);
    setUploadedUrl(URL.createObjectURL(file));
  };

  const handleSendUploadedFile = async () => {
    if (!uploadedFile || sending) return;
    setError(null);
    setSending(true);
    try {
      const form = new FormData();
      form.append('audio', uploadedFile, uploadedFile.name);
      if (replyTo?.id) {
        form.append('replyToMessageId', replyTo.id);
        form.append('pingRepliedUser', String(pingRepliedUser));
      }
      const res = await fetch(`/api/channels/${channelId}/voice-message`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionId}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not convert and send voice message.');
      }
      onMessageSent(data as DiscordMessage);
      onToast('Voice message sent!', 'success');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send audio file.');
    } finally {
      setSending(false);
    }
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const name = presetName.trim().slice(0, 32);
    if (!name) return;
    const next: VoicePreset[] = [
      {
        id: `${Date.now()}`,
        name,
        voice,
        style: stylePrompt.trim(),
        expressive,
      },
      ...presets,
    ].slice(0, 12);
    setPresets(next);
    saveVoicePresets(next);
    setPresetName('');
    setShowSavePreset(false);
    onToast(`Saved voice preset "${name}"`, 'success');
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    saveVoicePresets(next);
  };

  const insertBurst = (tag: string) => {
    setScript((prev) => {
      const sep = prev && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${sep}${tag} `.slice(0, 600);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] bg-[#1B1D23] border border-white/[0.1] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#5865F2]/20 text-[#C9CDFB] flex items-center justify-center shrink-0">
              <Mic className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-semibold text-[#F2F3F5] leading-tight">
                Voice Message Studio
              </h2>
              <p className="text-xs text-[#949BA4] truncate">
                Sending to <span className="text-[#DBDEE1]">{channelLabel}</span>
                {replyTo ? ` · Replying to ${getDisplayName(replyTo.author, replyTo.member)}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice studio"
            className="p-1.5 rounded-lg text-[#949BA4] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 shrink-0">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[#141519] border border-white/[0.06] gap-1">
            <button
              type="button"
              onClick={() => {
                setTab('tts');
                setError(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'tts'
                  ? 'bg-[#292C35] text-white shadow-sm'
                  : 'text-[#949BA4] hover:text-[#DBDEE1]'
              }`}
            >
              TTS Voice Message
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('upload');
                setError(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'upload'
                  ? 'bg-[#292C35] text-white shadow-sm'
                  : 'text-[#949BA4] hover:text-[#DBDEE1]'
              }`}
            >
              Upload Audio File
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#2B1618] border border-[#F23F43]/40 text-xs text-[#FF9B9E] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {tab === 'tts' ? (
            <>
              {/* Reference Audio Style Matcher */}
              <div className="rounded-xl bg-[#141519] border border-white/[0.07] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-[#F2F3F5] flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-[#C9CDFB]" />
                      Match speaking vibe from an audio clip
                    </div>
                    <p className="text-[11px] text-[#80848E] leading-relaxed">
                      Matches speaking pace, energy, and tone using built-in AI voices — it does not clone a real person’s voice.
                    </p>
                  </div>
                  <input
                    ref={styleFileRef}
                    type="file"
                    accept="audio/*,.ogg,.opus,.mp3,.wav,.m4a,.webm,.aac,.flac"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleMatchStyleFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={matchingStyle}
                    onClick={() => styleFileRef.current?.click()}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#292C35] hover:bg-[#343844] disabled:opacity-50 text-xs font-medium text-[#F2F3F5] transition-colors cursor-pointer"
                  >
                    {matchingStyle ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {matchingStyle ? 'Analyzing…' : 'Upload clip'}
                  </button>
                </div>

                {matchedInfo && (
                  <div className="px-3 py-2 rounded-lg bg-[#5865F2]/12 border border-[#5865F2]/30 flex items-start justify-between gap-2 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-[#C9CDFB] font-medium flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          Matched <strong className="text-white">{matchedInfo.voice}</strong> from {matchedInfo.fileName}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#B5BAC1]">{matchedInfo.vibeSummary}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Saved Presets */}
              {presets.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#949BA4]">Saved style presets</div>
                  <div className="flex flex-wrap gap-1.5">
                    {presets.map((p) => (
                      <div
                        key={p.id}
                        className="inline-flex items-center rounded-lg bg-[#141519] border border-white/[0.08] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setVoice(p.voice);
                            setStylePrompt(p.style);
                            setExpressive(p.expressive);
                          }}
                          className="px-2.5 py-1 text-xs text-[#DBDEE1] hover:bg-white/[0.06] cursor-pointer"
                        >
                          {p.name}
                          <span className="text-[#80848E] ml-1">· {p.voice}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(p.id)}
                          aria-label={`Delete preset ${p.name}`}
                          className="px-1.5 py-1 text-[#80848E] hover:text-[#F23F43] hover:bg-white/[0.04] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Built-in Voices Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#F2F3F5]">Built-in voice</label>
                  <button
                    type="button"
                    onClick={() => setShowSavePreset((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C9CDFB] hover:text-white cursor-pointer"
                  >
                    <Bookmark className="w-3 h-3" />
                    Save preset
                  </button>
                </div>

                {showSavePreset && (
                  <form onSubmit={handleSavePreset} className="flex gap-2">
                    <input
                      type="text"
                      maxLength={32}
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="Preset name (e.g. Late night vibe)"
                      className="flex-1 bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
                    />
                    <button
                      type="submit"
                      disabled={!presetName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
                    >
                      Save
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {VOICE_OPTIONS.map((opt) => {
                    const active = voice === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setVoice(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#5865F2]/20 border-[#5865F2] text-white'
                            : 'bg-[#141519] border-white/[0.06] text-[#DBDEE1] hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="text-xs font-semibold leading-tight">{opt.label}</div>
                        <div className="text-[10.5px] text-[#949BA4] mt-0.5 truncate">{opt.tone}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Delivery Style */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#F2F3F5]">Delivery style</label>
                <input
                  type="text"
                  maxLength={160}
                  value={stylePrompt}
                  onChange={(e) => setStylePrompt(e.target.value)}
                  placeholder="e.g. Casual sleepy voice memo, slightly amused"
                  className="w-full bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-2 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_STYLES.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setStylePrompt(preset.style)}
                      className="px-2.5 py-1 rounded-md bg-[#292C35] hover:bg-[#343844] text-[11px] text-[#DBDEE1] transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Script */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#F2F3F5]">Script</label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#B5BAC1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={expressive}
                      onChange={(e) => setExpressive(e.target.checked)}
                      className="accent-[#5865F2]"
                    />
                    Expressive voice reactions
                  </label>
                </div>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                  placeholder="yo wait are you actually serious right now <laugh> no way you just said that"
                  className="w-full bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-xl px-3.5 py-2.5 text-sm text-[#F2F3F5] placeholder:text-[#6D717A] resize-none leading-relaxed"
                />
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10.5px] text-[#80848E]">Insert:</span>
                    {VOCAL_BURSTS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => insertBurst(tag)}
                        className="px-2 py-0.5 rounded bg-[#141519] hover:bg-[#292C35] border border-white/[0.08] font-mono text-[10.5px] text-[#C9CDFB] cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#80848E]">
                    {script.length}/600
                  </span>
                </div>
              </div>

              {/* Generated Preview Card */}
              {preview && (
                <div className="rounded-xl bg-[#141519] border border-[#5865F2]/35 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={togglePlayPreview}
                      aria-label={isPlayingPreview ? 'Pause preview' : 'Play preview'}
                      className="w-10 h-10 rounded-full bg-[#5865F2] hover:bg-[#4752C4] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      {isPlayingPreview ? (
                        <Pause className="w-4 h-4" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5" />
                      )}
                    </button>

                    <div className="flex-1 flex items-center gap-[2px] h-9 min-w-0">
                      {preview.bars.map((heightPct, idx) => {
                        const pct = (idx / Math.max(1, preview.bars.length - 1)) * 100;
                        const active = pct <= previewProgress;
                        return (
                          <span
                            key={idx}
                            className={`flex-1 rounded-full transition-colors ${
                              active ? 'bg-[#5865F2]' : 'bg-white/20'
                            }`}
                            style={{ height: `${Math.max(14, heightPct)}%` }}
                          />
                        );
                      })}
                    </div>

                    <span className="text-xs font-mono tabular-nums text-[#DBDEE1] shrink-0">
                      {formatDuration(preview.durationSecs)}
                    </span>
                  </div>

                  <audio
                    ref={previewAudioRef}
                    src={preview.url}
                    onPlay={() => setIsPlayingPreview(true)}
                    onPause={() => setIsPlayingPreview(false)}
                    onEnded={() => {
                      setIsPlayingPreview(false);
                      setPreviewProgress(0);
                    }}
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0) {
                        setPreviewProgress((el.currentTime / el.duration) * 100);
                      }
                    }}
                    className="hidden"
                  />
                </div>
              )}
            </>
          ) : (
            /* Upload Audio File Tab */
            <div className="space-y-4">
              <input
                ref={uploadFileRef}
                type="file"
                accept="audio/*,.ogg,.opus,.mp3,.wav,.m4a,.webm,.aac,.flac"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleSelectUploadFile(f);
                  e.target.value = '';
                }}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => uploadFileRef.current?.click()}
                className="w-full rounded-xl border-2 border-dashed border-white/[0.12] hover:border-[#5865F2]/70 bg-[#141519] hover:bg-[#5865F2]/[0.05] px-6 py-9 flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <div className="w-11 h-11 rounded-full bg-[#292C35] text-[#C9CDFB] flex items-center justify-center">
                  <AudioWaveform className="w-5 h-5" />
                </div>
                <div className="text-sm font-medium text-[#F2F3F5]">
                  {uploadedFile ? 'Choose a different audio file' : 'Select an audio file to send as a voice note'}
                </div>
                <div className="text-xs text-[#80848E]">
                  MP3, WAV, OGG, M4A, WebM, AAC, or FLAC · Up to 10 MB
                </div>
              </button>

              {uploadedFile && uploadedUrl && (
                <div className="rounded-xl bg-[#141519] border border-white/[0.08] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F2F3F5] truncate">
                        {uploadedFile.name}
                      </div>
                      <div className="text-[11px] text-[#80848E] tabular-nums">
                        {formatFileSize(uploadedFile.size)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
                        setUploadedFile(null);
                        setUploadedUrl(null);
                      }}
                      className="p-1.5 rounded-lg text-[#949BA4] hover:text-[#F23F43] hover:bg-white/[0.05] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <audio src={uploadedUrl} controls preload="metadata" className="w-full h-9" />
                  <p className="text-[11px] text-[#80848E]">
                    Automatically encoded to Discord’s native Ogg Opus voice message format with a live waveform.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-white/[0.07] bg-[#141519]/60 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[#B5BAC1] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Cancel
          </button>

          {tab === 'tts' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={generating || sending || !script.trim()}
                onClick={handleGenerateTts}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#292C35] hover:bg-[#343844] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-[#F2F3F5] transition-colors cursor-pointer"
              >
                {generating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : preview ? (
                  <RotateCcw className="w-3.5 h-3.5" />
                ) : (
                  <AudioWaveform className="w-3.5 h-3.5" />
                )}
                {generating ? 'Generating…' : preview ? 'Regenerate' : 'Generate Preview'}
              </button>

              <button
                type="button"
                disabled={!preview || sending || generating}
                onClick={handleSendTtsVoice}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {sending ? 'Sending…' : 'Send Voice Message'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!uploadedFile || sending}
              onClick={handleSendUploadedFile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {sending ? 'Converting & sending…' : 'Send as Voice Message'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
