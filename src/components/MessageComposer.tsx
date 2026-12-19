import React, {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Plus,
  Send,
  X,
  EyeOff,
  FileText,
  Smile,
  Layers,
  AtSign,
  Hash,
  Loader2,
  Bell,
  BellOff,
  BarChart2,
  MousePointerClick,
  Clock,
  VolumeX,
  Volume2,
  Zap,
  Trash2,
  Mic,
} from 'lucide-react';
import type {
  ComposerButtonDraft,
  ComposerEmbedDraft,
  ComposerPollDraft,
  DiscordChannel,
  DiscordMember,
  DiscordMessage,
  DiscordRole,
  PendingAttachment,
  SendMessageExtras,
} from '../types/discord';
import { Avatar } from './Avatar';
import {
  QUICK_EMOJIS,
  formatFileSize,
  getDisplayName,
  intToHexColor,
} from '../utils/discord';

export interface MessageComposerHandle {
  focus: () => void;
  insertText: (text: string) => void;
  clearDraft: (channelId?: string) => void;
}

interface MessageComposerProps {
  channelId: string;
  channelLabel: string;
  replyTo: DiscordMessage | null;
  pingRepliedUser: boolean;
  onTogglePingReply: () => void;
  onCancelReply: () => void;
  attachments: PendingAttachment[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onToggleSpoiler: (id: string) => void;
  members: DiscordMember[];
  roles: DiscordRole[];
  channels: DiscordChannel[];
  sending: boolean;
  onSend: (content: string, extras?: SendMessageExtras) => Promise<boolean>;
  onTyping: () => void;
  autoTyping: boolean;
  onToggleAutoTyping: () => void;
  onOpenVoiceModal?: () => void;
}

interface AutocompleteItem {
  id: string;
  insertText: string;
  label: string;
  sublabel?: string;
  kind: 'user' | 'role' | 'channel' | 'everyone';
  member?: DiscordMember;
  color?: string | null;
}

type DrawerMode = null | 'embed' | 'poll' | 'buttons';
type TypingDelayMode = 'off' | 'auto' | '3' | '6' | '10';

const DEFAULT_EMBED: ComposerEmbedDraft = {
  title: '',
  description: '',
  color: '#5865F2',
  imageUrl: '',
  footer: '',
};

const DEFAULT_POLL: ComposerPollDraft = {
  question: '',
  answers: ['', ''],
  durationHours: 24,
  allowMultiselect: false,
};

const createEmptyButton = (): ComposerButtonDraft => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  label: '',
  style: 1,
  url: '',
  replyText: '',
});

const EMBED_SWATCHES = ['#5865F2', '#23A55A', '#F0B232', '#F23F43', '#EB459E', '#00A8FC'];

const BUTTON_STYLES: Array<{ value: 1 | 2 | 3 | 4 | 5; label: string; dot: string }> = [
  { value: 1, label: 'Blurple', dot: '#5865F2' },
  { value: 2, label: 'Gray', dot: '#4E5058' },
  { value: 3, label: 'Green', dot: '#23A55A' },
  { value: 4, label: 'Red', dot: '#DA373C' },
  { value: 5, label: 'Link', dot: '#00A8FC' },
];

const MACROS_STORAGE_KEY = 'botdeck_macros';

function loadMacros(): string[] {
  try {
    const raw = localStorage.getItem(MACROS_STORAGE_KEY);
    if (!raw) return ['wait fr?', 'bro no way 😭', 'hol up let me check'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveMacros(list: string[]) {
  try {
    localStorage.setItem(MACROS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function computeDelaySeconds(mode: TypingDelayMode, content: string): number {
  if (mode === 'off') return 0;
  if (mode === 'auto') {
    // Natural human typing speed (~5.5 chars/sec, clamped 1.5s–12s)
    const secs = Math.round(Math.max(2, Math.min(12, content.length / 5.5)));
    return secs;
  }
  return Number(mode) || 0;
}

export const MessageComposer = memo(
  forwardRef<MessageComposerHandle, MessageComposerProps>(function MessageComposer(
    {
      channelId,
      channelLabel,
      replyTo,
      pingRepliedUser,
      onTogglePingReply,
      onCancelReply,
      attachments,
      onAddFiles,
      onRemoveAttachment,
      onToggleSpoiler,
      members,
      roles,
      channels,
      sending,
      onSend,
      onTyping,
      autoTyping,
      onToggleAutoTyping,
      onOpenVoiceModal,
    },
    ref
  ) {
    // Keep live text strictly inside MessageComposer so typing NEVER re-renders App or the message feed
    const [draft, setDraft] = useState('');
    const draftsRef = useRef<Map<string, string>>(new Map());
    const inputRef = useRef<HTMLTextAreaElement | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const typingCooldownRef = useRef(0);
    const resizeRafRef = useRef<number | null>(null);
    const prevChannelRef = useRef(channelId);
    const prevNewlineCountRef = useRef(0);
    const prevLengthRef = useRef(0);

    const [showEmoji, setShowEmoji] = useState(false);
    const [showMacros, setShowMacros] = useState(false);
    const [showDelayMenu, setShowDelayMenu] = useState(false);
    const [activeDrawer, setActiveDrawer] = useState<DrawerMode>(null);

    const [embedDraft, setEmbedDraft] = useState<ComposerEmbedDraft>(DEFAULT_EMBED);
    const [pollDraft, setPollDraft] = useState<ComposerPollDraft>(DEFAULT_POLL);
    const [buttonsDraft, setButtonsDraft] = useState<ComposerButtonDraft[]>([
      { ...createEmptyButton(), label: 'Click me', replyText: 'Gotcha 😂' },
    ]);

    const [silentMode, setSilentMode] = useState(false);
    const [ttsMode, setTtsMode] = useState(false);
    const [delayMode, setDelayMode] = useState<TypingDelayMode>('off');
    const [pendingDelay, setPendingDelay] = useState<{
      remaining: number;
      content: string;
      extras: SendMessageExtras;
    } | null>(null);
    const delayIntervalRef = useRef<number | null>(null);
    const typingPulseRef = useRef<number | null>(null);

    const [macros, setMacros] = useState<string[]>(() => loadMacros());
    const [newMacro, setNewMacro] = useState('');

    const [activeTrigger, setActiveTrigger] = useState<{
      mode: '@' | '#';
      start: number;
      query: string;
    } | null>(null);
    const [activeIndex, setActiveIndex] = useState(0);

    const clearDelayTimers = () => {
      if (delayIntervalRef.current !== null) {
        window.clearInterval(delayIntervalRef.current);
        delayIntervalRef.current = null;
      }
      if (typingPulseRef.current !== null) {
        window.clearInterval(typingPulseRef.current);
        typingPulseRef.current = null;
      }
    };

    useEffect(() => {
      return () => clearDelayTimers();
    }, []);

    // Swap per-channel draft cleanly without triggering parent state updates
    useEffect(() => {
      if (prevChannelRef.current !== channelId) {
        draftsRef.current.set(prevChannelRef.current, draft);
        const restored = draftsRef.current.get(channelId) || '';
        prevChannelRef.current = channelId;
        setDraft(restored);
        setActiveTrigger(null);
        prevLengthRef.current = restored.length;
        prevNewlineCountRef.current = (restored.match(/\n/g) || []).length;
        scheduleResize(true);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channelId]);

    const scheduleResize = (force = false) => {
      const el = inputRef.current;
      if (!el) return;
      if (!force) {
        const len = el.value.length;
        const newlines = (el.value.match(/\n/g) || []).length;
        if (
          len < 75 &&
          newlines === 0 &&
          prevLengthRef.current < 75 &&
          prevNewlineCountRef.current === 0
        ) {
          prevLengthRef.current = len;
          return;
        }
        prevLengthRef.current = len;
        prevNewlineCountRef.current = newlines;
      }
      if (resizeRafRef.current !== null) cancelAnimationFrame(resizeRafRef.current);
      resizeRafRef.current = requestAnimationFrame(() => {
        const node = inputRef.current;
        if (!node) return;
        node.style.height = 'auto';
        const nextH = Math.min(node.scrollHeight, 180);
        node.style.height = `${nextH}px`;
        resizeRafRef.current = null;
      });
    };

    useEffect(() => {
      return () => {
        if (resizeRafRef.current !== null) cancelAnimationFrame(resizeRafRef.current);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => inputRef.current?.focus(),
        insertText: (text: string) => {
          setDraft((prev) => {
            const next = `${prev}${text}`;
            draftsRef.current.set(channelId, next);
            return next;
          });
          requestAnimationFrame(() => {
            inputRef.current?.focus();
            scheduleResize(true);
          });
        },
        clearDraft: (targetChannelId?: string) => {
          const id = targetChannelId || channelId;
          draftsRef.current.delete(id);
          if (id === channelId) {
            setDraft('');
            scheduleResize(true);
          }
        },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [channelId]
    );

    const hasEmbedContent =
      activeDrawer === 'embed' &&
      Boolean(
        embedDraft.title.trim() ||
          embedDraft.description.trim() ||
          embedDraft.imageUrl.trim() ||
          embedDraft.footer.trim()
      );

    const hasPollContent =
      activeDrawer === 'poll' &&
      Boolean(pollDraft.question.trim()) &&
      pollDraft.answers.filter((a) => a.trim()).length >= 2;

    const validButtons = buttonsDraft.filter((b) =>
      b.label.trim() && (b.style !== 5 || b.url.trim().startsWith('http'))
    );
    const hasButtonsContent = activeDrawer === 'buttons' && validButtons.length > 0;

    const canSend =
      Boolean(draft.trim()) ||
      attachments.length > 0 ||
      hasEmbedContent ||
      hasPollContent ||
      hasButtonsContent;

    const suggestions = useMemo<AutocompleteItem[]>(() => {
      if (!activeTrigger) return [];
      const q = activeTrigger.query.toLowerCase();

      if (activeTrigger.mode === '#') {
        const out: AutocompleteItem[] = [];
        for (const c of channels) {
          if (c.type !== 0 && c.type !== 5 && c.type !== 15) continue;
          if (q && !(c.name || '').toLowerCase().includes(q)) continue;
          out.push({
            id: `ch-${c.id}`,
            insertText: `<#${c.id}> `,
            label: c.name || 'channel',
            sublabel: c.topic || undefined,
            kind: 'channel',
          });
          if (out.length >= 8) break;
        }
        return out;
      }

      const items: AutocompleteItem[] = [];
      for (const member of members) {
        const user = member.user;
        if (!user) continue;
        const display = getDisplayName(user, member);
        if (
          !q ||
          display.toLowerCase().includes(q) ||
          user.username.toLowerCase().includes(q)
        ) {
          items.push({
            id: `u-${user.id}`,
            insertText: `<@${user.id}> `,
            label: display,
            sublabel: `@${user.username}`,
            kind: 'user',
            member,
          });
          if (items.length >= 6) break;
        }
      }

      for (const role of roles) {
        if (role.name === '@everyone') continue;
        if (!q || role.name.toLowerCase().includes(q)) {
          items.push({
            id: `r-${role.id}`,
            insertText: `<@&${role.id}> `,
            label: role.name,
            sublabel: 'Role',
            kind: 'role',
            color: intToHexColor(role.color),
          });
          if (items.length >= 9) break;
        }
      }

      if (!q || 'everyone'.startsWith(q)) {
        items.push({
          id: 'special-everyone',
          insertText: '@everyone ',
          label: 'everyone',
          sublabel: 'Notify everyone in channel',
          kind: 'everyone',
        });
      }
      if (!q || 'here'.startsWith(q)) {
        items.push({
          id: 'special-here',
          insertText: '@here ',
          label: 'here',
          sublabel: 'Notify online members',
          kind: 'everyone',
        });
      }

      return items.slice(0, 8);
    }, [activeTrigger, members, roles, channels]);

    useEffect(() => {
      setActiveIndex(0);
    }, [activeTrigger?.query, activeTrigger?.mode]);

    const detectTrigger = (value: string, cursorPos: number) => {
      const sliceStart = Math.max(0, cursorPos - 40);
      const before = value.slice(sliceStart, cursorPos);
      const match = before.match(/(?:^|\s)([@#])([^\s@#]{0,32})$/);
      if (!match) {
        if (activeTrigger !== null) setActiveTrigger(null);
        return;
      }
      const symbol = match[1] as '@' | '#';
      const query = match[2];
      const start = cursorPos - query.length - 1;
      setActiveTrigger((prev) =>
        prev && prev.mode === symbol && prev.start === start && prev.query === query
          ? prev
          : { mode: symbol, start, query }
      );
    };

    const applySuggestion = (item: AutocompleteItem) => {
      if (!activeTrigger) return;
      const el = inputRef.current;
      const end = el?.selectionStart ?? draft.length;
      const next = draft.slice(0, activeTrigger.start) + item.insertText + draft.slice(end);
      setDraft(next);
      draftsRef.current.set(channelId, next);
      setActiveTrigger(null);
      requestAnimationFrame(() => {
        if (el) {
          const pos = activeTrigger.start + item.insertText.length;
          el.focus();
          el.setSelectionRange(pos, pos);
          scheduleResize(true);
        }
      });
    };

    const executeSend = async (content: string, extras: SendMessageExtras) => {
      const ok = await onSend(content, extras);
      if (ok) {
        draftsRef.current.delete(channelId);
        setDraft('');
        prevLengthRef.current = 0;
        prevNewlineCountRef.current = 0;
        if (extras.embed) {
          setEmbedDraft(DEFAULT_EMBED);
        }
        if (extras.poll) {
          setPollDraft(DEFAULT_POLL);
        }
        if (extras.embed || extras.poll || extras.buttons) {
          setActiveDrawer(null);
        }
        setActiveTrigger(null);
        scheduleResize(true);
      }
    };

    const triggerSend = async () => {
      if (sending || pendingDelay || !canSend) return;

      const extras: SendMessageExtras = {
        embed: hasEmbedContent ? embedDraft : null,
        poll: hasPollContent ? pollDraft : null,
        buttons: hasButtonsContent ? validButtons : null,
        tts: ttsMode,
        silent: silentMode,
      };

      const delaySecs = computeDelaySeconds(delayMode, draft);
      if (delaySecs > 0) {
        const snapshotContent = draft;
        setPendingDelay({ remaining: delaySecs, content: snapshotContent, extras });
        onTyping();
        typingPulseRef.current = window.setInterval(() => onTyping(), 7000);
        let left = delaySecs;
        delayIntervalRef.current = window.setInterval(() => {
          left -= 1;
          if (left <= 0) {
            clearDelayTimers();
            setPendingDelay(null);
            executeSend(snapshotContent, extras);
          } else {
            setPendingDelay((prev) => (prev ? { ...prev, remaining: left } : null));
          }
        }, 1000);
        return;
      }

      await executeSend(draft, extras);
    };

    const cancelPendingDelay = () => {
      clearDelayTimers();
      setPendingDelay(null);
    };

    const sendPendingNow = () => {
      if (!pendingDelay) return;
      const { content, extras } = pendingDelay;
      clearDelayTimers();
      setPendingDelay(null);
      executeSend(content, extras);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (activeTrigger && suggestions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIndex((i) => (i + 1) % suggestions.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex((i) => (i - 1 + suggestions.length) % suggestions.length);
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          applySuggestion(suggestions[activeIndex]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setActiveTrigger(null);
          return;
        }
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        triggerSend();
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      const cursorPos = e.target.selectionStart ?? val.length;
      setDraft(val);
      draftsRef.current.set(channelId, val);
      scheduleResize(false);
      detectTrigger(val, cursorPos);

      if (autoTyping && val.length > 0) {
        const now = Date.now();
        if (now - typingCooldownRef.current > 8000) {
          typingCooldownRef.current = now;
          onTyping();
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const files: File[] = [];
      for (const item of Array.from(e.clipboardData.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        onAddFiles(files);
      }
    };

    const insertAtCursor = (text: string) => {
      const el = inputRef.current;
      const start = el?.selectionStart ?? draft.length;
      const end = el?.selectionEnd ?? draft.length;
      const next = draft.slice(0, start) + text + draft.slice(end);
      setDraft(next);
      draftsRef.current.set(channelId, next);
      setShowEmoji(false);
      setShowMacros(false);
      requestAnimationFrame(() => {
        if (el) {
          const pos = start + text.length;
          el.focus();
          el.setSelectionRange(pos, pos);
          scheduleResize(true);
        }
      });
    };

    const addMacro = (e: React.FormEvent) => {
      e.preventDefault();
      const text = (newMacro.trim() || draft.trim()).slice(0, 500);
      if (!text) return;
      const next = [text, ...macros.filter((m) => m !== text)].slice(0, 15);
      setMacros(next);
      saveMacros(next);
      setNewMacro('');
    };

    const removeMacro = (idx: number) => {
      const next = macros.filter((_, i) => i !== idx);
      setMacros(next);
      saveMacros(next);
    };

    const toggleDrawer = (mode: Exclude<DrawerMode, null>) => {
      setShowEmoji(false);
      setShowMacros(false);
      setShowDelayMenu(false);
      setActiveDrawer((curr) => (curr === mode ? null : mode));
    };

    return (
      <div className="px-4 pb-4 pt-1 shrink-0 relative">
        {/* Mention / Channel Autocomplete */}
        {activeTrigger && suggestions.length > 0 && (
          <div className="absolute bottom-full left-4 right-4 mb-2 max-w-md bg-[#1B1D23] border border-white/[0.1] rounded-xl overflow-hidden shadow-xl z-30">
            <div className="px-3 py-1.5 text-[11px] font-medium text-[#80848E] border-b border-white/[0.06]">
              {activeTrigger.mode === '@' ? 'Mention user or role' : 'Reference channel'}
            </div>
            <div className="max-h-60 overflow-y-auto p-1">
              {suggestions.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySuggestion(item);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                    idx === activeIndex ? 'bg-[#5865F2]/25 text-white' : 'text-[#DBDEE1] hover:bg-white/[0.05]'
                  }`}
                >
                  {item.kind === 'user' && item.member?.user ? (
                    <Avatar user={item.member.user} name={item.label} size={24} />
                  ) : item.kind === 'channel' ? (
                    <Hash className="w-4 h-4 text-[#949BA4] shrink-0" />
                  ) : (
                    <AtSign
                      className="w-4 h-4 shrink-0"
                      style={{ color: item.color || '#C9CDFB' }}
                    />
                  )}
                  <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                    <span
                      className="text-sm font-medium truncate"
                      style={item.color ? { color: item.color } : undefined}
                    >
                      {item.label}
                    </span>
                    {item.sublabel && (
                      <span className="text-xs text-[#80848E] truncate">{item.sublabel}</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quick Emoji Popover */}
        {showEmoji && (
          <div className="absolute bottom-full right-4 mb-2 bg-[#1B1D23] border border-white/[0.1] rounded-xl p-2 flex items-center gap-1 shadow-xl z-30">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => insertAtCursor(emoji)}
                className="w-8 h-8 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-lg transition-colors cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Quick Replies / Macros Popover */}
        {showMacros && (
          <div className="absolute bottom-full right-4 mb-2 w-72 bg-[#1B1D23] border border-white/[0.1] rounded-xl p-3 space-y-2.5 shadow-xl z-30">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F2F3F5]">Quick Phrases</span>
              <button
                type="button"
                onClick={() => setShowMacros(false)}
                className="p-0.5 text-[#80848E] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="max-h-44 overflow-y-auto space-y-1">
              {macros.map((line, idx) => (
                <div key={`${line}-${idx}`} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => insertAtCursor(line)}
                    className="flex-1 text-left px-2.5 py-1.5 rounded-md bg-[#141519] hover:bg-[#292C35] text-xs text-[#DBDEE1] truncate cursor-pointer"
                  >
                    {line}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeMacro(idx)}
                    className="p-1.5 rounded text-[#80848E] hover:text-[#F23F43] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={addMacro} className="flex gap-1.5">
              <input
                type="text"
                value={newMacro}
                onChange={(e) => setNewMacro(e.target.value)}
                placeholder="Save a phrase..."
                className="flex-1 bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-md px-2.5 py-1 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-md bg-[#5865F2] hover:bg-[#4752C4] text-xs font-medium text-white cursor-pointer"
              >
                Add
              </button>
            </form>
          </div>
        )}

        {/* Realistic Typing Delay Menu */}
        {showDelayMenu && (
          <div className="absolute bottom-full right-16 mb-2 w-56 bg-[#1B1D23] border border-white/[0.1] rounded-xl p-2 shadow-xl z-30 space-y-1">
            <div className="px-2 py-1 text-[11px] font-semibold text-[#949BA4]">
              Typing delay before send
            </div>
            {(
              [
                { value: 'off', label: 'Instant (Off)' },
                { value: 'auto', label: 'Realistic (by length)' },
                { value: '3', label: 'Type for 3 seconds' },
                { value: '6', label: 'Type for 6 seconds' },
                { value: '10', label: 'Type for 10 seconds' },
              ] as Array<{ value: TypingDelayMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setDelayMode(opt.value);
                  setShowDelayMenu(false);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  delayMode === opt.value
                    ? 'bg-[#5865F2] text-white'
                    : 'text-[#DBDEE1] hover:bg-white/[0.06]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {/* Embed Builder Drawer */}
        {activeDrawer === 'embed' && (
          <div className="mb-2 rounded-xl bg-[#1B1D23] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F2F3F5]">Embed Builder</span>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                className="p-1 rounded text-[#80848E] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Embed title"
                value={embedDraft.title}
                onChange={(e) => setEmbedDraft((d) => ({ ...d, title: e.target.value }))}
                className="bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
              />
              <input
                type="text"
                placeholder="Image URL (https://...)"
                value={embedDraft.imageUrl}
                onChange={(e) => setEmbedDraft((d) => ({ ...d, imageUrl: e.target.value }))}
                className="bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
              />
            </div>
            <textarea
              rows={2}
              placeholder="Embed description..."
              value={embedDraft.description}
              onChange={(e) => setEmbedDraft((d) => ({ ...d, description: e.target.value }))}
              className="w-full bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-sm text-[#F2F3F5] placeholder:text-[#6D717A] resize-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                placeholder="Footer text"
                value={embedDraft.footer}
                onChange={(e) => setEmbedDraft((d) => ({ ...d, footer: e.target.value }))}
                className="flex-1 min-w-[180px] bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
              />
              <div className="flex items-center gap-1.5">
                {EMBED_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setEmbedDraft((d) => ({ ...d, color: swatch }))}
                    className={`w-5 h-5 rounded-full transition-transform cursor-pointer ${
                      embedDraft.color.toLowerCase() === swatch.toLowerCase() ? 'ring-2 ring-white scale-110' : ''
                    }`}
                    style={{ backgroundColor: swatch }}
                    aria-label={`Color ${swatch}`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Native Discord Poll Builder Drawer */}
        {activeDrawer === 'poll' && (
          <div className="mb-2 rounded-xl bg-[#1B1D23] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#F2F3F5]">Create Discord Poll</span>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                className="p-1 rounded text-[#80848E] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              placeholder="Ask a question..."
              value={pollDraft.question}
              onChange={(e) => setPollDraft((p) => ({ ...p, question: e.target.value }))}
              className="w-full bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
            />
            <div className="grid sm:grid-cols-2 gap-2">
              {pollDraft.answers.map((ans, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    placeholder={`Option ${idx + 1}`}
                    value={ans}
                    onChange={(e) =>
                      setPollDraft((p) => {
                        const next = [...p.answers];
                        next[idx] = e.target.value;
                        return { ...p, answers: next };
                      })
                    }
                    className="flex-1 bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-3 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
                  />
                  {pollDraft.answers.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPollDraft((p) => ({
                          ...p,
                          answers: p.answers.filter((_, i) => i !== idx),
                        }))
                      }
                      className="p-1.5 text-[#80848E] hover:text-[#F23F43] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                {pollDraft.answers.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setPollDraft((p) => ({ ...p, answers: [...p.answers, ''] }))}
                    className="text-[#4EA8FF] hover:underline font-medium cursor-pointer"
                  >
                    + Add option
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 text-[#B5BAC1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pollDraft.allowMultiselect}
                    onChange={(e) =>
                      setPollDraft((p) => ({ ...p, allowMultiselect: e.target.checked }))
                    }
                    className="accent-[#5865F2]"
                  />
                  Allow multiple choices
                </label>
              </div>
              <select
                value={pollDraft.durationHours}
                onChange={(e) =>
                  setPollDraft((p) => ({ ...p, durationHours: Number(e.target.value) }))
                }
                className="bg-[#141519] border border-white/[0.08] rounded-md px-2 py-1 text-xs text-[#DBDEE1]"
              >
                <option value={1}>1 hour</option>
                <option value={4}>4 hours</option>
                <option value={24}>24 hours</option>
                <option value={72}>3 days</option>
                <option value={168}>7 days</option>
              </select>
            </div>
          </div>
        )}

        {/* Interactive Clickable Buttons Builder Drawer */}
        {activeDrawer === 'buttons' && (
          <div className="mb-2 rounded-xl bg-[#1B1D23] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-[#F2F3F5]">Interactive Buttons</span>
                <span className="text-[11px] text-[#80848E] ml-2">
                  Secret replies are shown only to whoever clicks them
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                className="p-1 rounded text-[#80848E] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2">
              {buttonsDraft.map((btn, idx) => (
                <div key={btn.id} className="grid sm:grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Button label"
                    value={btn.label}
                    onChange={(e) =>
                      setButtonsDraft((list) =>
                        list.map((b, i) => (i === idx ? { ...b, label: e.target.value } : b))
                      )
                    }
                    className="sm:col-span-3 bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-2.5 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
                  />
                  <select
                    value={btn.style}
                    onChange={(e) =>
                      setButtonsDraft((list) =>
                        list.map((b, i) =>
                          i === idx ? { ...b, style: Number(e.target.value) as 1 | 2 | 3 | 4 | 5 } : b
                        )
                      )
                    }
                    className="sm:col-span-2 bg-[#141519] border border-white/[0.08] rounded-lg px-2 py-1.5 text-xs text-[#DBDEE1]"
                  >
                    {BUTTON_STYLES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  {btn.style === 5 ? (
                    <input
                      type="url"
                      placeholder="https://example.com"
                      value={btn.url}
                      onChange={(e) =>
                        setButtonsDraft((list) =>
                          list.map((b, i) => (i === idx ? { ...b, url: e.target.value } : b))
                        )
                      }
                      className="sm:col-span-6 bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-2.5 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
                    />
                  ) : (
                    <input
                      type="text"
                      placeholder="Secret reply shown to clicker..."
                      value={btn.replyText}
                      onChange={(e) =>
                        setButtonsDraft((list) =>
                          list.map((b, i) => (i === idx ? { ...b, replyText: e.target.value } : b))
                        )
                      }
                      className="sm:col-span-6 bg-[#141519] border border-white/[0.08] focus:border-[#5865F2] focus:outline-none rounded-lg px-2.5 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
                    />
                  )}
                  <button
                    type="button"
                    disabled={buttonsDraft.length <= 1}
                    onClick={() =>
                      setButtonsDraft((list) => list.filter((_, i) => i !== idx))
                    }
                    className="sm:col-span-1 p-1.5 rounded text-[#80848E] hover:text-[#F23F43] disabled:opacity-30 cursor-pointer justify-self-end"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            {buttonsDraft.length < 5 && (
              <button
                type="button"
                onClick={() => setButtonsDraft((list) => [...list, createEmptyButton()])}
                className="text-xs text-[#4EA8FF] hover:underline font-medium cursor-pointer"
              >
                + Add button ({buttonsDraft.length}/5)
              </button>
            )}
          </div>
        )}

        {/* Active Realistic Typing Countdown Bar */}
        {pendingDelay && (
          <div className="mb-2 px-3.5 py-2 rounded-lg bg-[#5865F2]/15 border border-[#5865F2]/35 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[#C9CDFB]">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                Showing typing indicator... sending in{' '}
                <strong className="font-mono tabular-nums text-white">{pendingDelay.remaining}s</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={sendPendingNow}
                className="px-2.5 py-1 rounded bg-[#5865F2] hover:bg-[#4752C4] text-white font-medium cursor-pointer"
              >
                Send now
              </button>
              <button
                type="button"
                onClick={cancelPendingDelay}
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 text-[#F2F3F5] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Composer Container */}
        <div className="rounded-xl bg-[#292C35] border border-white/[0.06] focus-within:border-white/[0.14] transition-colors overflow-hidden">
          {/* Reply Reference Bar */}
          {replyTo && (
            <div className="px-3.5 py-2 bg-[#1B1D23]/70 border-b border-white/[0.06] flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[#949BA4]">Replying to</span>
                <span className="font-semibold text-[#F2F3F5] truncate">
                  {getDisplayName(replyTo.author, replyTo.member)}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onTogglePingReply}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
                    pingRepliedUser
                      ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                      : 'bg-white/[0.06] text-[#949BA4]'
                  }`}
                >
                  {pingRepliedUser ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
                  Ping {pingRepliedUser ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={onCancelReply}
                  aria-label="Cancel reply"
                  className="p-0.5 rounded text-[#949BA4] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Pending Attachments Tray */}
          {attachments.length > 0 && (
            <div className="px-3.5 pt-3 pb-2 border-b border-white/[0.06] flex gap-2.5 overflow-x-auto">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="relative w-32 shrink-0 rounded-lg bg-[#1B1D23] border border-white/[0.08] p-2 flex flex-col gap-1.5"
                >
                  <div className="absolute -top-1.5 -right-1.5 flex gap-1">
                    <button
                      type="button"
                      title={att.spoiler ? 'Remove spoiler' : 'Mark as spoiler'}
                      onClick={() => onToggleSpoiler(att.id)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center border border-[#292C35] transition-colors cursor-pointer ${
                        att.spoiler
                          ? 'bg-[#F0B232] text-[#141519]'
                          : 'bg-[#141519] text-[#B5BAC1] hover:text-white'
                      }`}
                    >
                      <EyeOff className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Remove file"
                      onClick={() => onRemoveAttachment(att.id)}
                      className="w-6 h-6 rounded-full bg-[#141519] border border-[#292C35] text-[#F23F43] hover:bg-[#F23F43] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.file.name}
                      className={`w-full h-20 object-cover rounded ${att.spoiler ? 'blur-md opacity-70' : ''}`}
                    />
                  ) : (
                    <div className="w-full h-20 rounded bg-[#141519] flex items-center justify-center text-[#949BA4]">
                      <FileText className="w-7 h-7" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#DBDEE1] truncate">
                      {att.file.name}
                    </div>
                    <div className="text-[10px] text-[#80848E] tabular-nums">
                      {formatFileSize(att.file.size)}
                      {att.spoiler ? ' · Spoiler' : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Input Row */}
          <div className="flex items-end gap-1 px-2.5 py-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              onChange={(e) => {
                if (e.target.files?.length) {
                  onAddFiles(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              title="Upload attachments"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#B5BAC1] hover:text-white hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>

            <textarea
              ref={inputRef}
              rows={1}
              maxLength={2000}
              value={draft}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={`Message ${channelLabel}`}
              className="flex-1 bg-transparent py-2 px-1 text-[14.5px] leading-snug text-[#F2F3F5] placeholder:text-[#80848E] focus:outline-none resize-none max-h-[180px]"
            />

            <div className="flex items-center gap-0.5 shrink-0">
              {onOpenVoiceModal && (
                <button
                  type="button"
                  onClick={onOpenVoiceModal}
                  title="Send TTS or audio voice message"
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#949BA4] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => toggleDrawer('embed')}
                title="Embed builder"
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  activeDrawer === 'embed'
                    ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                    : 'text-[#949BA4] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Layers className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleDrawer('poll')}
                title="Create poll"
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  activeDrawer === 'poll'
                    ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                    : 'text-[#949BA4] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <BarChart2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleDrawer('buttons')}
                title="Add clickable buttons"
                className={`hidden sm:flex w-8 h-8 rounded-lg items-center justify-center transition-colors cursor-pointer ${
                  activeDrawer === 'buttons'
                    ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                    : 'text-[#949BA4] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <MousePointerClick className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowEmoji(false);
                  setShowDelayMenu(false);
                  setShowMacros((v) => !v);
                }}
                title="Quick phrases"
                className={`hidden sm:flex w-8 h-8 rounded-lg items-center justify-center transition-colors cursor-pointer ${
                  showMacros
                    ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                    : 'text-[#949BA4] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Zap className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowEmoji(false);
                  setShowMacros(false);
                  setShowDelayMenu((v) => !v);
                }}
                title="Realistic typing delay"
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  delayMode !== 'off'
                    ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                    : 'text-[#949BA4] hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Clock className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMacros(false);
                  setShowDelayMenu(false);
                  setShowEmoji((v) => !v);
                }}
                title="Insert emoji"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#949BA4] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <Smile className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={triggerSend}
                disabled={sending || Boolean(pendingDelay) || !canSend}
                title="Send message"
                className="ml-1 h-8 px-3 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
          </div>
        </div>

        {/* Subtle composer helper bar */}
        <div className="mt-1.5 px-1 flex items-center justify-between gap-2 text-[11px] text-[#80848E]">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="hidden lg:inline">Type @ to ping · # for channel</span>
            <button
              type="button"
              onClick={onToggleAutoTyping}
              className={`hover:text-[#DBDEE1] transition-colors cursor-pointer ${
                autoTyping ? 'text-[#B5BAC1]' : 'text-[#6D717A]'
              }`}
            >
              Typing: {autoTyping ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={() => setSilentMode((v) => !v)}
              title="Send without notification ping"
              className={`inline-flex items-center gap-1 hover:text-[#DBDEE1] transition-colors cursor-pointer ${
                silentMode ? 'text-[#C9CDFB]' : 'text-[#6D717A]'
              }`}
            >
              <VolumeX className="w-3 h-3" />
              Silent{silentMode ? ' ON' : ''}
            </button>
            <button
              type="button"
              onClick={() => setTtsMode((v) => !v)}
              title="Read message aloud in Discord"
              className={`inline-flex items-center gap-1 hover:text-[#DBDEE1] transition-colors cursor-pointer ${
                ttsMode ? 'text-[#C9CDFB]' : 'text-[#6D717A]'
              }`}
            >
              <Volume2 className="w-3 h-3" />
              TTS{ttsMode ? ' ON' : ''}
            </button>
            {delayMode !== 'off' && (
              <span className="text-[#C9CDFB]">
                Delay: {delayMode === 'auto' ? 'Realistic' : `${delayMode}s`}
              </span>
            )}
          </div>
          {draft.length > 1600 && (
            <span className={`font-mono tabular-nums ${draft.length >= 1950 ? 'text-[#F23F43]' : ''}`}>
              {2000 - draft.length}
            </span>
          )}
        </div>
      </div>
    );
  })
);
