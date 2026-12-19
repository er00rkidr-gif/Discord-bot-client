export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  discriminator: string;
  avatar: string | null;
  banner?: string | null;
  accent_color?: number | null;
  bot?: boolean;
}

export interface DiscordRole {
  id: string;
  name: string;
  color: number;
  position: number;
  hoist?: boolean;
  mentionable?: boolean;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner_id?: string;
  member_count?: number;
  approximate_member_count?: number;
  roles?: DiscordRole[];
  permissions?: string;
}

export interface DiscordChannel {
  id: string;
  type: number; // 0 text, 1 DM, 2 voice, 4 category, 5 announcement, 10/11/12 threads, 15 forum
  guild_id?: string;
  position?: number;
  name?: string;
  topic?: string | null;
  nsfw?: boolean;
  parent_id?: string | null;
  last_message_id?: string | null;
  recipients?: DiscordUser[];
}

export interface DiscordMember {
  user?: DiscordUser;
  nick?: string | null;
  avatar?: string | null;
  roles: string[];
  joined_at?: string;
}

export interface DiscordAttachment {
  id: string;
  filename: string;
  size: number;
  url: string;
  proxy_url?: string;
  content_type?: string;
  width?: number;
  height?: number;
}

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  timestamp?: string;
  footer?: { text: string; icon_url?: string };
  image?: { url: string; width?: number; height?: number };
  thumbnail?: { url: string; width?: number; height?: number };
  author?: { name: string; url?: string; icon_url?: string };
  fields?: DiscordEmbedField[];
}

export interface DiscordReaction {
  count: number;
  me: boolean;
  emoji: {
    id: string | null;
    name: string | null;
    animated?: boolean;
  };
}

export interface DiscordMessageReference {
  message_id?: string;
  channel_id?: string;
  guild_id?: string;
}

export interface DiscordButtonComponent {
  type: 2;
  style: 1 | 2 | 3 | 4 | 5; // Primary, Secondary, Success, Danger, Link
  label?: string;
  custom_id?: string;
  url?: string;
  disabled?: boolean;
  emoji?: { name?: string };
}

export interface DiscordActionRow {
  type: 1;
  components: DiscordButtonComponent[];
}

export interface DiscordPollAnswer {
  answer_id?: number;
  poll_media: {
    text?: string;
    emoji?: { id?: string | null; name?: string | null };
  };
}

export interface DiscordPoll {
  question: { text?: string };
  answers: DiscordPollAnswer[];
  expiry?: string;
  allow_multiselect?: boolean;
  results?: {
    is_finalized?: boolean;
    answer_counts?: Array<{ id: number; count: number; me_voted?: boolean }>;
  };
}

export interface DiscordMessage {
  id: string;
  channel_id: string;
  guild_id?: string;
  author: DiscordUser;
  member?: DiscordMember;
  content: string;
  timestamp: string;
  edited_timestamp?: string | null;
  tts?: boolean;
  flags?: number;
  mention_everyone?: boolean;
  mentions?: DiscordUser[];
  mention_roles?: string[];
  attachments: DiscordAttachment[];
  embeds: DiscordEmbed[];
  components?: DiscordActionRow[];
  poll?: DiscordPoll;
  reactions?: DiscordReaction[];
  pinned?: boolean;
  type: number;
  message_reference?: DiscordMessageReference;
  referenced_message?: DiscordMessage | null;
  nonce?: string;
}

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible';

export type ActivityType = 0 | 1 | 2 | 3 | 4 | 5; // Playing, Streaming, Listening, Watching, Custom, Competing

export interface BotPresence {
  status: PresenceStatus;
  activityType: ActivityType;
  activityName: string;
  activityUrl?: string;
}

export interface BotPersona {
  id: string;
  name: string;
  nick: string;
  status: PresenceStatus;
  activityType: ActivityType;
  activityName: string;
  activityUrl?: string;
}

export type GatewayStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface SessionSnapshot {
  sessionId?: string;
  botUser: DiscordUser;
  guilds: DiscordGuild[];
  dmChannels: DiscordChannel[];
  gatewayStatus: GatewayStatus;
  gatewayNotice: string | null;
  presence: BotPresence;
}

export interface ComposerEmbedDraft {
  title: string;
  description: string;
  color: string;
  imageUrl: string;
  footer: string;
}

export interface ComposerButtonDraft {
  id: string;
  label: string;
  style: 1 | 2 | 3 | 4 | 5;
  url: string;
  replyText: string; // Secret ephemeral reply shown only to whoever clicks it!
}

export interface ComposerPollDraft {
  question: string;
  answers: string[];
  durationHours: number;
  allowMultiselect: boolean;
}

export interface SendMessageExtras {
  embed?: ComposerEmbedDraft | null;
  poll?: ComposerPollDraft | null;
  buttons?: ComposerButtonDraft[] | null;
  tts?: boolean;
  silent?: boolean;
}

export interface ButtonClickEvent {
  id: string;
  userId: string;
  username: string;
  channelId: string;
  label: string;
  timestamp: string;
}

export interface PendingAttachment {
  id: string;
  file: File;
  previewUrl: string | null;
  spoiler: boolean;
}

export interface TypingUser {
  userId: string;
  username: string;
  expiresAt: number;
}
