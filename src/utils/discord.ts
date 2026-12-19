import type {
  DiscordAttachment,
  DiscordGuild,
  DiscordMember,
  DiscordRole,
  DiscordUser,
  PresenceStatus,
} from '../types/discord';

export function isSafeHttpUrl(url: string | undefined | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getAvatarUrl(user: DiscordUser | undefined | null, size = 128): string | null {
  if (!user?.id || !user.avatar) return null;
  const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=${size}`;
}

export function getGuildIconUrl(guild: DiscordGuild | undefined | null, size = 128): string | null {
  if (!guild?.id || !guild.icon) return null;
  const ext = guild.icon.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${ext}?size=${size}`;
}

export function getInitials(name: string | undefined | null): string {
  if (!name) return '?';
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function getDisplayName(user: DiscordUser | undefined | null, member?: DiscordMember | null): string {
  if (member?.nick) return member.nick;
  if (user?.global_name) return user.global_name;
  if (user?.username) return user.username;
  return 'Unknown User';
}

export function formatUserTag(user: DiscordUser): string {
  if (user.discriminator && user.discriminator !== '0') {
    return `${user.username}#${user.discriminator}`;
  }
  return `@${user.username}`;
}

export function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return `Today at ${timeStr}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return `Yesterday at ${timeStr}`;

  return `${date.toLocaleDateString()} ${timeStr}`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatDateDivider(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isImageAttachment(att: DiscordAttachment): boolean {
  if (att.content_type?.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|avif)$/i.test(att.filename);
}

export function isVideoAttachment(att: DiscordAttachment): boolean {
  if (att.content_type?.startsWith('video/')) return true;
  return /\.(mp4|webm|mov)$/i.test(att.filename);
}

export function isAudioAttachment(att: DiscordAttachment): boolean {
  if (att.content_type?.startsWith('audio/')) return true;
  return /\.(mp3|wav|ogg|flac|m4a)$/i.test(att.filename);
}

export function intToHexColor(color: number | undefined | null): string | null {
  if (!color || color === 0) return null;
  return `#${color.toString(16).padStart(6, '0')}`;
}

export function hexToIntColor(hex: string): number {
  const clean = hex.replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0x5865f2;
  return parseInt(clean, 16);
}

export function getHighestRoleColor(
  member: DiscordMember | undefined | null,
  roles: DiscordRole[] | undefined
): string | null {
  if (!member?.roles?.length || !roles?.length) return null;
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  let best: DiscordRole | null = null;
  for (const roleId of member.roles) {
    const role = roleMap.get(roleId);
    if (!role || !role.color) continue;
    if (!best || role.position > best.position) {
      best = role;
    }
  }
  return best ? intToHexColor(best.color) : null;
}

export function getStatusColor(status: PresenceStatus): string {
  switch (status) {
    case 'online':
      return '#23A55A';
    case 'idle':
      return '#F0B232';
    case 'dnd':
      return '#F23F43';
    case 'invisible':
    default:
      return '#80848E';
  }
}

export function getStatusLabel(status: PresenceStatus): string {
  switch (status) {
    case 'online':
      return 'Online';
    case 'idle':
      return 'Idle';
    case 'dnd':
      return 'Do Not Disturb';
    case 'invisible':
    default:
      return 'Invisible';
  }
}

export function getActivityPrefix(type: number): string {
  switch (type) {
    case 0:
      return 'Playing';
    case 1:
      return 'Streaming';
    case 2:
      return 'Listening to';
    case 3:
      return 'Watching';
    case 5:
      return 'Competing in';
    case 4:
    default:
      return '';
  }
}

export function getInviteUrl(clientId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&permissions=8&scope=bot%20applications.commands`;
}

export function shouldGroupMessages(
  prev: { author: { id: string }; timestamp: string; type: number } | undefined,
  curr: { author: { id: string }; timestamp: string; type: number; message_reference?: unknown }
): boolean {
  if (!prev) return false;
  if (curr.message_reference) return false;
  if (curr.type !== 0 || prev.type !== 0) return false;
  if (prev.author.id !== curr.author.id) return false;
  const diff = new Date(curr.timestamp).getTime() - new Date(prev.timestamp).getTime();
  return diff >= 0 && diff < 7 * 60 * 1000;
}

export const QUICK_EMOJIS = ['👍', '😂', '❤️', '🔥', '👀', '💀', '✅', '🎉'];
