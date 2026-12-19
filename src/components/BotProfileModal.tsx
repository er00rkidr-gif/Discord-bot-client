import React, { useRef, useState } from 'react';
import { X, Upload, Trash2, Copy, Check, Link2, Loader2, BookmarkPlus, Play } from 'lucide-react';
import type {
  ActivityType,
  BotPersona,
  BotPresence,
  DiscordGuild,
  DiscordUser,
  PresenceStatus,
} from '../types/discord';
import { Avatar } from './Avatar';
import {
  formatUserTag,
  getActivityPrefix,
  getAvatarUrl,
  getInviteUrl,
  getStatusColor,
} from '../utils/discord';

interface BotProfileModalProps {
  botUser: DiscordUser;
  presence: BotPresence;
  activeGuild: DiscordGuild | null;
  currentGuildNick: string | null;
  onClose: () => void;
  onUpdateProfile: (payload: { username?: string; avatar?: string | null }) => Promise<void>;
  onUpdatePresence: (presence: BotPresence) => Promise<void>;
  onUpdateGuildNick: (guildId: string, nick: string | null) => Promise<void>;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

const STATUS_OPTIONS: Array<{ value: PresenceStatus; label: string }> = [
  { value: 'online', label: 'Online' },
  { value: 'idle', label: 'Idle' },
  { value: 'dnd', label: 'Do Not Disturb' },
  { value: 'invisible', label: 'Invisible' },
];

const ACTIVITY_OPTIONS: Array<{ value: ActivityType; label: string }> = [
  { value: 0, label: 'Playing' },
  { value: 1, label: 'Streaming' },
  { value: 3, label: 'Watching' },
  { value: 2, label: 'Listening to' },
  { value: 5, label: 'Competing in' },
  { value: 4, label: 'Custom Status' },
];

const STATUS_PRESETS: Array<{
  label: string;
  status: PresenceStatus;
  activityType: ActivityType;
  activityName: string;
  activityUrl?: string;
}> = [
  { label: 'Minecraft', status: 'online', activityType: 0, activityName: 'Minecraft' },
  { label: 'Spotify', status: 'online', activityType: 2, activityName: 'Spotify' },
  { label: 'YouTube', status: 'idle', activityType: 3, activityName: 'YouTube' },
  { label: 'Live Stream', status: 'online', activityType: 1, activityName: 'Late Night Stream', activityUrl: 'https://www.twitch.tv/discord' },
  { label: 'BRB Snacks', status: 'idle', activityType: 4, activityName: 'brb getting snacks' },
  { label: 'Busy Gaming', status: 'dnd', activityType: 0, activityName: 'Ranked Match' },
];

const PERSONAS_STORAGE_KEY = 'botdeck_personas';

function loadPersonas(): BotPersona[] {
  try {
    const raw = localStorage.getItem(PERSONAS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePersonas(list: BotPersona[]) {
  try {
    localStorage.setItem(PERSONAS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function BotProfileModal({
  botUser,
  presence,
  activeGuild,
  currentGuildNick,
  onClose,
  onUpdateProfile,
  onUpdatePresence,
  onUpdateGuildNick,
  onToast,
}: BotProfileModalProps) {
  const [tab, setTab] = useState<'identity' | 'status' | 'personas'>('identity');
  const [username, setUsername] = useState(botUser.username);
  const [guildNick, setGuildNick] = useState(currentGuildNick || '');
  const [avatarDraft, setAvatarDraft] = useState<string | null | undefined>(undefined);
  const [status, setStatus] = useState<PresenceStatus>(presence.status);
  const [activityType, setActivityType] = useState<ActivityType>(presence.activityType);
  const [activityName, setActivityName] = useState(presence.activityName);
  const [activityUrl, setActivityUrl] = useState(presence.activityUrl || '');
  const [personas, setPersonas] = useState<BotPersona[]>(() => loadPersonas());
  const [newPersonaName, setNewPersonaName] = useState('');
  const [applyingPersonaId, setApplyingPersonaId] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingNick, setSavingNick] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const previewAvatarUrl =
    avatarDraft === undefined ? getAvatarUrl(botUser, 256) : avatarDraft;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|gif|webp)$/i.test(file.type)) {
      setError('Please choose a PNG, JPG, GIF, or WebP image.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Avatar image must be smaller than 8 MB.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarDraft(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const payload: { username?: string; avatar?: string | null } = {};
    const trimmed = username.trim();
    if (trimmed !== botUser.username) {
      if (trimmed.length < 2 || trimmed.length > 32) {
        setError('Username must be between 2 and 32 characters.');
        return;
      }
      payload.username = trimmed;
    }
    if (avatarDraft !== undefined) {
      payload.avatar = avatarDraft;
    }
    if (Object.keys(payload).length === 0) {
      onToast('No identity changes to save.');
      return;
    }
    setSavingProfile(true);
    try {
      await onUpdateProfile(payload);
      setAvatarDraft(undefined);
      onToast('Bot profile updated on Discord.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update bot profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveGuildNick = async () => {
    if (!activeGuild) return;
    setError(null);
    setSavingNick(true);
    try {
      await onUpdateGuildNick(activeGuild.id, guildNick.trim() || null);
      onToast(`Nickname updated in ${activeGuild.name}.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update server nickname.');
    } finally {
      setSavingNick(false);
    }
  };

  const handleSavePresence = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingStatus(true);
    try {
      await onUpdatePresence({
        status,
        activityType,
        activityName: activityName.trim(),
        activityUrl: activityType === 1 ? activityUrl.trim() || undefined : undefined,
      });
      onToast('Bot status updated live.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setSavingStatus(false);
    }
  };

  const handleSavePersona = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newPersonaName.trim() || guildNick.trim() || activityName.trim();
    if (!label) {
      setError('Give this persona a name first.');
      return;
    }
    setError(null);
    const persona: BotPersona = {
      id: `${Date.now()}`,
      name: label.slice(0, 32),
      nick: guildNick.trim().slice(0, 32),
      status,
      activityType,
      activityName: activityName.trim().slice(0, 128),
      activityUrl: activityType === 1 ? activityUrl.trim() || undefined : undefined,
    };
    const next = [persona, ...personas].slice(0, 12);
    setPersonas(next);
    savePersonas(next);
    setNewPersonaName('');
    onToast(`Saved persona "${persona.name}".`, 'success');
  };

  const handleApplyPersona = async (persona: BotPersona) => {
    setError(null);
    setApplyingPersonaId(persona.id);
    try {
      setStatus(persona.status);
      setActivityType(persona.activityType);
      setActivityName(persona.activityName);
      setActivityUrl(persona.activityUrl || '');
      setGuildNick(persona.nick);

      await onUpdatePresence({
        status: persona.status,
        activityType: persona.activityType,
        activityName: persona.activityName,
        activityUrl: persona.activityUrl,
      });

      if (activeGuild) {
        await onUpdateGuildNick(activeGuild.id, persona.nick || null);
      }

      onToast(`Switched to "${persona.name}".`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply persona.');
    } finally {
      setApplyingPersonaId(null);
    }
  };

  const handleDeletePersona = (id: string) => {
    const next = personas.filter((p) => p.id !== id);
    setPersonas(next);
    savePersonas(next);
  };

  const copyText = (key: string, value: string, label: string) => {
    navigator.clipboard.writeText(value).then(() => {
      setCopiedKey(key);
      onToast(`${label} copied.`, 'success');
      setTimeout(() => setCopiedKey(null), 1600);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bot Profile Settings"
        className="w-full max-w-lg bg-[#1B1D23] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-white/[0.07]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F2F3F5]">Bot Profile</h2>
            <p className="text-xs text-[#949BA4] font-mono tabular-nums">
              {formatUserTag(botUser)} · {botUser.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-[#949BA4] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="px-6 pt-4">
          <div className="inline-flex items-center gap-1 p-1 bg-[#141519] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setTab('identity');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'identity'
                  ? 'bg-[#292C35] text-white'
                  : 'text-[#949BA4] hover:text-[#F2F3F5]'
              }`}
            >
              Identity & Avatar
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('status');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'status'
                  ? 'bg-[#292C35] text-white'
                  : 'text-[#949BA4] hover:text-[#F2F3F5]'
              }`}
            >
              Status & Activity
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('personas');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'personas'
                  ? 'bg-[#292C35] text-white'
                  : 'text-[#949BA4] hover:text-[#F2F3F5]'
              }`}
            >
              Personas
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {error && (
            <div className="rounded-lg bg-[#F23F43]/12 border border-[#F23F43]/30 px-3.5 py-2.5 text-sm text-[#FF9B9E]">
              {error}
            </div>
          )}

          {tab === 'identity' && (
            <>
              <form onSubmit={handleSaveIdentity} className="space-y-5">
                {/* Avatar upload */}
                <div className="flex items-center gap-5">
                  <Avatar
                    user={botUser}
                    src={previewAvatarUrl}
                    name={username || botUser.username}
                    size={76}
                    status={status}
                    statusRingColor="#1B1D23"
                  />
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Upload Avatar
                      </button>
                      {(botUser.avatar || avatarDraft) && avatarDraft !== null && (
                        <button
                          type="button"
                          onClick={() => setAvatarDraft(null)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#292C35] hover:bg-[#323642] text-xs font-medium text-[#DBDEE1] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[#80848E]">
                      PNG, JPG, GIF, or WebP up to 8 MB.
                    </p>
                  </div>
                </div>

                {/* Global Username */}
                <div className="space-y-1.5">
                  <label htmlFor="bot-username" className="block text-sm font-medium text-[#DBDEE1]">
                    Global Username
                  </label>
                  <input
                    id="bot-username"
                    type="text"
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2 text-sm text-[#F2F3F5] transition-colors"
                  />
                  <p className="text-xs text-[#80848E]">
                    Discord limits global bot username changes to roughly twice per hour.
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-sm font-medium text-white transition-colors cursor-pointer"
                  >
                    {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Save Identity
                  </button>
                </div>
              </form>

              {/* Per-Server Nickname */}
              {activeGuild && (
                <div className="pt-5 border-t border-white/[0.07] space-y-3">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-[#F2F3F5]">
                      Nickname in {activeGuild.name}
                    </h3>
                    <p className="text-xs text-[#80848E]">
                      Changes only in this server without using your global username rate limit.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={32}
                      value={guildNick}
                      onChange={(e) => setGuildNick(e.target.value)}
                      placeholder="Leave empty to use bot username"
                      className="flex-1 bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2 text-sm text-[#F2F3F5] placeholder:text-[#6D717A] transition-colors"
                    />
                    <button
                      type="button"
                      disabled={savingNick}
                      onClick={handleSaveGuildNick}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#292C35] hover:bg-[#323642] disabled:opacity-50 text-sm font-medium text-[#F2F3F5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {savingNick && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Update Nickname
                    </button>
                  </div>
                </div>
              )}

              {/* Quick actions */}
              <div className="pt-5 border-t border-white/[0.07] flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copyText('id', botUser.id, 'Bot ID')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141519] hover:bg-[#292C35] text-xs font-medium text-[#DBDEE1] transition-colors cursor-pointer"
                >
                  {copiedKey === 'id' ? <Check className="w-3.5 h-3.5 text-[#23A55A]" /> : <Copy className="w-3.5 h-3.5" />}
                  Copy Bot ID
                </button>
                <button
                  type="button"
                  onClick={() => copyText('invite', getInviteUrl(botUser.id), 'Invite link')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#141519] hover:bg-[#292C35] text-xs font-medium text-[#DBDEE1] transition-colors cursor-pointer"
                >
                  {copiedKey === 'invite' ? <Check className="w-3.5 h-3.5 text-[#23A55A]" /> : <Link2 className="w-3.5 h-3.5" />}
                  Copy Invite Link
                </button>
              </div>
            </>
          )}

          {tab === 'status' && (
            <form onSubmit={handleSavePresence} className="space-y-5">
              {/* Quick presets */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#949BA4]">Quick Presets</span>
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setStatus(preset.status);
                        setActivityType(preset.activityType);
                        setActivityName(preset.activityName);
                        setActivityUrl(preset.activityUrl || '');
                      }}
                      className="px-2.5 py-1 rounded-md bg-[#141519] hover:bg-[#292C35] border border-white/[0.06] text-xs text-[#DBDEE1] transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-medium text-[#DBDEE1]">Online Status</span>
                <div className="grid grid-cols-2 gap-2">
                  {STATUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStatus(opt.value)}
                      className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                        status === opt.value
                          ? 'bg-[#292C35] border-[#5865F2] text-white'
                          : 'bg-[#141519] border-white/[0.07] text-[#B5BAC1] hover:text-white'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: getStatusColor(opt.value) }}
                      />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="activity-type" className="block text-sm font-medium text-[#DBDEE1]">
                  Activity Type
                </label>
                <select
                  id="activity-type"
                  value={activityType}
                  onChange={(e) => setActivityType(Number(e.target.value) as ActivityType)}
                  className="w-full bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm text-[#F2F3F5]"
                >
                  {ACTIVITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="activity-name" className="block text-sm font-medium text-[#DBDEE1]">
                  Activity Text
                </label>
                <input
                  id="activity-name"
                  type="text"
                  maxLength={128}
                  value={activityName}
                  onChange={(e) => setActivityName(e.target.value)}
                  placeholder="e.g. Minecraft, your messages, chill beats"
                  className="w-full bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
                />
              </div>

              {activityType === 1 && (
                <div className="space-y-1.5">
                  <label htmlFor="activity-url" className="block text-sm font-medium text-[#DBDEE1]">
                    Stream URL
                  </label>
                  <input
                    id="activity-url"
                    type="url"
                    value={activityUrl}
                    onChange={(e) => setActivityUrl(e.target.value)}
                    placeholder="https://www.twitch.tv/discord"
                    className="w-full bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
                  />
                  <p className="text-xs text-[#80848E]">
                    Discord requires a Twitch or YouTube link to display the purple Streaming badge.
                  </p>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingStatus}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  {savingStatus && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Apply Status
                </button>
              </div>
            </form>
          )}

          {tab === 'personas' && (
            <div className="space-y-5">
              <p className="text-xs text-[#949BA4] leading-relaxed">
                Save your current nickname, status, and activity as a one-click persona so you can switch characters instantly.
              </p>

              <form onSubmit={handleSavePersona} className="flex gap-2">
                <input
                  type="text"
                  maxLength={32}
                  value={newPersonaName}
                  onChange={(e) => setNewPersonaName(e.target.value)}
                  placeholder="Persona label (e.g. AFK Gamer)"
                  className="flex-1 bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Save Current
                </button>
              </form>

              <div className="space-y-2">
                {personas.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#80848E]">
                    No saved personas yet. Configure a nickname or status and click Save Current.
                  </p>
                ) : (
                  personas.map((persona) => (
                    <div
                      key={persona.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#141519] border border-white/[0.06]"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: getStatusColor(persona.status) }}
                          />
                          <span className="text-sm font-medium text-[#F2F3F5] truncate">
                            {persona.name}
                          </span>
                        </div>
                        <div className="text-xs text-[#80848E] truncate">
                          {persona.nick ? `Nick: ${persona.nick}` : 'Default nick'}
                          {persona.activityName
                            ? ` · ${getActivityPrefix(persona.activityType)} ${persona.activityName}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={applyingPersonaId === persona.id}
                          onClick={() => handleApplyPersona(persona)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#292C35] hover:bg-[#5865F2] text-xs font-medium text-white transition-colors cursor-pointer"
                        >
                          {applyingPersonaId === persona.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePersona(persona.id)}
                          aria-label={`Delete ${persona.name}`}
                          className="p-1.5 rounded-md text-[#80848E] hover:text-[#F23F43] hover:bg-[#F23F43]/15 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
