import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import multer from 'multer';
import WebSocket, { WebSocketServer } from 'ws';
import { GoogleGenAI } from '@google/genai';
import type {
  ActivityType,
  BotPresence,
  DiscordChannel,
  DiscordGuild,
  DiscordMember,
  DiscordRole,
  DiscordUser,
  GatewayStatus,
  PresenceStatus,
} from './src/types/discord';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const DISCORD_GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours idle eviction
const execFileAsync = promisify(execFile);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_TTS_VOICES = [
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Zephyr',
  'Aoede',
  'Leda',
  'Orus',
] as const;
type AllowedTtsVoice = (typeof ALLOWED_TTS_VOICES)[number];

const ALLOWED_AUDIO_EXTS = new Set([
  '.ogg',
  '.opus',
  '.mp3',
  '.wav',
  '.m4a',
  '.webm',
  '.aac',
  '.flac',
]);

const EXT_TO_AUDIO_MIME: Record<string, string> = {
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp3': 'audio/mp3',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

function inferAudioExt(originalName: string, mimeType?: string): string | null {
  const ext = path.extname(originalName || '').toLowerCase();
  if (ALLOWED_AUDIO_EXTS.has(ext)) return ext;
  const mt = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (mt === 'audio/ogg' || mt === 'audio/opus') return '.ogg';
  if (mt === 'audio/mpeg' || mt === 'audio/mp3') return '.mp3';
  if (mt === 'audio/wav' || mt === 'audio/x-wav' || mt === 'audio/wave') return '.wav';
  if (mt === 'audio/mp4' || mt === 'audio/x-m4a' || mt === 'audio/m4a') return '.m4a';
  if (mt === 'audio/webm' || mt === 'video/webm') return '.webm';
  if (mt === 'audio/aac') return '.aac';
  if (mt === 'audio/flac') return '.flac';
  return null;
}

function inferAudioMimeType(originalName: string, mimeType?: string): string | null {
  const ext = inferAudioExt(originalName, mimeType);
  if (!ext) return null;
  return EXT_TO_AUDIO_MIME[ext] || 'audio/ogg';
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  if (err && typeof err === 'object') {
    const maybeStatus = (err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode;
    const msg = (err as { message?: string }).message || 'Voice processing request failed.';
    if (typeof maybeStatus === 'number' && maybeStatus >= 400 && maybeStatus < 600) {
      return { status: maybeStatus, message: msg.slice(0, 300) };
    }
    return { status: 502, message: msg.slice(0, 300) };
  }
  return { status: 502, message: 'Voice processing request failed.' };
}

function computeWaveformFromPcm(
  pcmBuffer: Buffer,
  sampleRate: number
): { durationSecs: number; waveform: string; bars: number[] } {
  const sampleCount = Math.floor(pcmBuffer.length / 2);
  const durationSecs = Number(Math.max(0.1, sampleCount / Math.max(1, sampleRate)).toFixed(2));
  const buckets = 256;
  const rawRms: number[] = new Array(buckets).fill(0);
  let maxVal = 0;

  if (sampleCount > 0) {
    const step = sampleCount / buckets;
    for (let i = 0; i < buckets; i++) {
      const start = Math.floor(i * step);
      const end = Math.min(sampleCount, Math.max(start + 1, Math.floor((i + 1) * step)));
      let sumSq = 0;
      let count = 0;
      for (let s = start; s < end; s++) {
        const val = pcmBuffer.readInt16LE(s * 2) / 32768;
        sumSq += val * val;
        count++;
      }
      const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
      rawRms[i] = rms;
      if (rms > maxVal) maxVal = rms;
    }
  }

  const waveformBytes = Buffer.alloc(buckets);
  const scale = maxVal > 0.001 ? 255 / maxVal : 0;
  for (let i = 0; i < buckets; i++) {
    // Boost quieter speech slightly for nicer Discord waveform rendering
    const norm = scale > 0 ? Math.pow(rawRms[i] / maxVal, 0.72) * 255 : 0;
    waveformBytes[i] = Math.max(8, Math.min(255, Math.round(norm)));
  }

  const barCount = 48;
  const bars: number[] = [];
  for (let b = 0; b < barCount; b++) {
    const idx = Math.min(buckets - 1, Math.floor((b * buckets) / barCount));
    bars.push(Math.round((waveformBytes[idx] / 255) * 100));
  }

  return {
    durationSecs,
    waveform: waveformBytes.toString('base64'),
    bars,
  };
}

function computeWavMetadata(wavBuffer: Buffer): {
  durationSecs: number;
  waveform: string;
  bars: number[];
} {
  if (wavBuffer.length >= 44 && wavBuffer.toString('ascii', 0, 4) === 'RIFF') {
    const sampleRate = wavBuffer.readUInt32LE(24) || 24000;
    const channels = wavBuffer.readUInt16LE(22) || 1;
    let offset = 12;
    while (offset + 8 <= wavBuffer.length) {
      const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
      const chunkSize = wavBuffer.readUInt32LE(offset + 4);
      if (chunkId === 'data') {
        const dataEnd = Math.min(wavBuffer.length, offset + 8 + chunkSize);
        const pcmSlice = wavBuffer.subarray(offset + 8, dataEnd);
        return computeWaveformFromPcm(pcmSlice, sampleRate * channels);
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
  }
  return {
    durationSecs: 1,
    waveform: Buffer.alloc(256, 32).toString('base64'),
    bars: Array(48).fill(28),
  };
}

async function processAudioForDiscordVoice(
  inputBuffer: Buffer,
  inputExt: string
): Promise<{ oggBuffer: Buffer; durationSecs: number; waveform: string; bars: number[] }> {
  const safeExt = ALLOWED_AUDIO_EXTS.has(inputExt) ? inputExt : '.wav';
  const id = crypto.randomUUID();
  const tmpDir = os.tmpdir();
  const inPath = path.join(tmpDir, `botdeck-in-${id}${safeExt}`);
  const outOggPath = path.join(tmpDir, `botdeck-out-${id}.ogg`);
  const outPcmPath = path.join(tmpDir, `botdeck-pcm-${id}.pcm`);

  try {
    await fs.promises.writeFile(inPath, inputBuffer);

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-vn',
        '-c:a',
        'libopus',
        '-b:a',
        '32k',
        '-ar',
        '48000',
        '-ac',
        '1',
        '-application',
        'voip',
        outOggPath,
      ],
      { timeout: 25000 }
    );

    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', outOggPath, '-f', 's16le', '-ac', '1', '-ar', '8000', outPcmPath],
      { timeout: 25000 }
    );

    const [oggBuffer, pcmBuffer] = await Promise.all([
      fs.promises.readFile(outOggPath),
      fs.promises.readFile(outPcmPath),
    ]);

    if (oggBuffer.length === 0) {
      throw new Error('Converted audio is empty.');
    }

    const meta = computeWaveformFromPcm(pcmBuffer, 8000);
    return { oggBuffer, ...meta };
  } finally {
    await Promise.allSettled([
      fs.promises.unlink(inPath),
      fs.promises.unlink(outOggPath),
      fs.promises.unlink(outPcmPath),
    ]);
  }
}

const INTENTS_FULL =
  (1 << 0) | // GUILDS
  (1 << 1) | // GUILD_MEMBERS (privileged)
  (1 << 9) | // GUILD_MESSAGES
  (1 << 10) | // GUILD_MESSAGE_REACTIONS
  (1 << 12) | // DIRECT_MESSAGES
  (1 << 15); // MESSAGE_CONTENT (privileged)

const INTENTS_NO_MEMBERS =
  (1 << 0) | // GUILDS
  (1 << 9) | // GUILD_MESSAGES
  (1 << 10) | // GUILD_MESSAGE_REACTIONS
  (1 << 12) | // DIRECT_MESSAGES
  (1 << 15); // MESSAGE_CONTENT (privileged)

const INTENTS_BASIC =
  (1 << 0) | // GUILDS
  (1 << 9) | // GUILD_MESSAGES
  (1 << 10) | // GUILD_MESSAGE_REACTIONS
  (1 << 12); // DIRECT_MESSAGES

interface BotSession {
  id: string;
  botToken: string;
  botUser: DiscordUser;
  guilds: Map<string, DiscordGuild>;
  guildMembers: Map<string, Map<string, DiscordMember>>;
  dmChannels: Map<string, DiscordChannel>;
  userCache: Map<string, DiscordUser>;
  buttonResponses: Map<string, { label: string; replyText: string }>;
  gateway: WebSocket | null;
  heartbeatTimer: NodeJS.Timeout | null;
  reconnectTimer: NodeJS.Timeout | null;
  sequence: number | null;
  intentLevel: 0 | 1 | 2;
  gatewayStatus: GatewayStatus;
  gatewayNotice: string | null;
  presence: BotPresence;
  clients: Set<WebSocket>;
  lastActiveAt: number;
  destroyed: boolean;
}

const sessions = new Map<string, BotSession>();

function isSnowflake(value: unknown): value is string {
  return typeof value === 'string' && /^\d{17,22}$/.test(value);
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeToken(raw: string): string {
  return raw.trim().replace(/^Bot\s+/i, '').trim();
}

function normalizePresence(input: Partial<BotPresence>): BotPresence {
  const allowedStatuses: PresenceStatus[] = ['online', 'idle', 'dnd', 'invisible'];
  const allowedTypes: ActivityType[] = [0, 1, 2, 3, 4, 5];
  const status: PresenceStatus = allowedStatuses.includes(input.status as PresenceStatus)
    ? (input.status as PresenceStatus)
    : 'online';
  const activityType: ActivityType = allowedTypes.includes(input.activityType as ActivityType)
    ? (input.activityType as ActivityType)
    : 0;
  const activityName = typeof input.activityName === 'string' ? input.activityName.trim().slice(0, 128) : '';
  const rawUrl = typeof input.activityUrl === 'string' ? input.activityUrl.trim() : '';
  const activityUrl = rawUrl && isSafeHttpUrl(rawUrl) ? rawUrl : undefined;
  return { status, activityType, activityName, activityUrl };
}

function buildGatewayPresencePayload(presence: BotPresence) {
  let activities: Array<Record<string, unknown>> = [];
  if (presence.activityName) {
    if (presence.activityType === 4) {
      activities = [{ name: 'Custom Status', type: 4, state: presence.activityName }];
    } else if (presence.activityType === 1) {
      activities = [
        {
          name: presence.activityName,
          type: 1,
          url: presence.activityUrl || 'https://www.twitch.tv/discord',
        },
      ];
    } else {
      activities = [{ name: presence.activityName, type: presence.activityType }];
    }
  }
  return {
    since: presence.status === 'idle' ? Date.now() : null,
    activities,
    status: presence.status,
    afk: presence.status === 'idle',
  };
}

class DiscordApiError extends Error {
  status: number;
  retryAfter?: number;
  details?: unknown;
  constructor(status: number, message: string, retryAfter?: number, details?: unknown) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
    this.details = details;
  }
}

async function discordFetch<T = unknown>(
  botToken: string,
  endpoint: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bot ${botToken}`);
  headers.set('User-Agent', 'BotDeck (https://discord.com, 1.0)');

  const res = await fetch(`${DISCORD_API_BASE}${endpoint}`, {
    ...init,
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const obj = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
    if (res.status === 429) {
      const retryAfter = typeof obj.retry_after === 'number' ? obj.retry_after : 2;
      throw new DiscordApiError(
        429,
        `Discord rate limit reached. Try again in ${Math.ceil(retryAfter)}s.`,
        retryAfter
      );
    }
    let message =
      typeof obj.message === 'string' && obj.message.trim()
        ? obj.message
        : `Discord API request failed (${res.status})`;
    if (obj.errors && typeof obj.errors === 'object') {
      const firstErr = extractFirstDiscordError(obj.errors);
      if (firstErr) {
        message = `${message}: ${firstErr}`;
      }
    }
    throw new DiscordApiError(res.status, message, undefined, obj.errors);
  }

  return data as T;
}

function extractFirstDiscordError(errors: unknown): string | null {
  if (!errors || typeof errors !== 'object') return null;
  const obj = errors as Record<string, unknown>;
  if (Array.isArray(obj._errors) && obj._errors.length > 0) {
    const e = obj._errors[0] as { message?: string };
    if (e?.message) return e.message;
  }
  for (const val of Object.values(obj)) {
    const found = extractFirstDiscordError(val);
    if (found) return found;
  }
  return null;
}

function broadcast(session: BotSession, event: Record<string, unknown>) {
  if (session.destroyed) return;
  const payload = JSON.stringify(event);
  for (const client of session.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function cacheGuildMembers(session: BotSession, guildId: string, members: DiscordMember[]) {
  let map = session.guildMembers.get(guildId);
  if (!map) {
    map = new Map<string, DiscordMember>();
    session.guildMembers.set(guildId, map);
  }
  for (const member of members) {
    if (member.user?.id) {
      map.set(member.user.id, member);
      session.userCache.set(member.user.id, member.user);
    }
  }
}

function getIntentsForLevel(level: 0 | 1 | 2): number {
  if (level === 0) return INTENTS_FULL;
  if (level === 1) return INTENTS_NO_MEMBERS;
  return INTENTS_BASIC;
}

function clearGatewayTimers(session: BotSession) {
  if (session.heartbeatTimer) {
    clearInterval(session.heartbeatTimer);
    session.heartbeatTimer = null;
  }
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
}

function connectDiscordGateway(session: BotSession) {
  if (session.destroyed) return;
  clearGatewayTimers(session);

  if (session.gateway) {
    try {
      session.gateway.removeAllListeners();
      session.gateway.close(1000);
    } catch {
      // ignore close errors
    }
    session.gateway = null;
  }

  session.gatewayStatus = session.gatewayStatus === 'disconnected' ? 'connecting' : 'reconnecting';
  broadcast(session, {
    type: 'gateway_status',
    status: session.gatewayStatus,
    notice: session.gatewayNotice,
  });

  const ws = new WebSocket(DISCORD_GATEWAY_URL);
  session.gateway = ws;

  ws.on('message', (raw) => {
    if (session.destroyed) return;
    let payload: { op: number; t?: string | null; s?: number | null; d?: unknown };
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (typeof payload.s === 'number') {
      session.sequence = payload.s;
    }

    // HELLO
    if (payload.op === 10) {
      const data = payload.d as { heartbeat_interval: number };
      const interval = Math.max(5000, data?.heartbeat_interval || 41250);
      if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
      session.heartbeatTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ op: 1, d: session.sequence }));
        }
      }, interval);

      // Send IDENTIFY
      ws.send(
        JSON.stringify({
          op: 2,
          d: {
            token: session.botToken,
            intents: getIntentsForLevel(session.intentLevel),
            properties: {
              os: 'linux',
              browser: 'BotDeck',
              device: 'BotDeck',
            },
            presence: buildGatewayPresencePayload(session.presence),
          },
        })
      );
      return;
    }

    // RECONNECT request from Discord
    if (payload.op === 7) {
      ws.close(4000, 'Reconnect requested');
      return;
    }

    // INVALID SESSION
    if (payload.op === 9) {
      session.sequence = null;
      ws.close(4000, 'Invalid session');
      return;
    }

    // DISPATCH events
    if (payload.op === 0 && payload.t) {
      handleGatewayDispatch(session, payload.t, payload.d);
    }
  });

  ws.on('close', (code) => {
    if (session.destroyed) return;
    clearGatewayTimers(session);

    // Fatal auth error
    if (code === 4004) {
      session.gatewayStatus = 'disconnected';
      session.gatewayNotice = 'Bot token was rejected by Discord.';
      broadcast(session, {
        type: 'gateway_status',
        status: session.gatewayStatus,
        notice: session.gatewayNotice,
      });
      return;
    }

    // 4014 = Disallowed Intent(s). Automatically downgrade intent level so the bot still connects!
    if (code === 4014) {
      if (session.intentLevel === 0) {
        session.intentLevel = 1;
        session.gatewayNotice =
          'Server Members Intent is disabled in your Discord Developer Portal — member list will populate from active chat and REST.';
      } else if (session.intentLevel === 1) {
        session.intentLevel = 2;
        session.gatewayNotice =
          'Message Content Intent is disabled in your Discord Developer Portal — enable it under Bot settings to read full message text from others.';
      } else {
        session.gatewayStatus = 'disconnected';
        session.gatewayNotice = 'Discord rejected gateway intents.';
        broadcast(session, {
          type: 'gateway_status',
          status: session.gatewayStatus,
          notice: session.gatewayNotice,
        });
        return;
      }
      broadcast(session, {
        type: 'gateway_status',
        status: 'reconnecting',
        notice: session.gatewayNotice,
      });
      session.reconnectTimer = setTimeout(() => connectDiscordGateway(session), 800);
      return;
    }

    session.gatewayStatus = 'reconnecting';
    broadcast(session, {
      type: 'gateway_status',
      status: session.gatewayStatus,
      notice: session.gatewayNotice,
    });
    session.reconnectTimer = setTimeout(() => connectDiscordGateway(session), 2500);
  });

  ws.on('error', () => {
    // 'close' event handles reconnection
  });
}

function handleGatewayDispatch(session: BotSession, eventName: string, data: unknown) {
  const d = data as Record<string, unknown>;

  switch (eventName) {
    case 'READY': {
      session.gatewayStatus = 'connected';
      if (d.user && typeof d.user === 'object') {
        session.botUser = d.user as DiscordUser;
        session.userCache.set(session.botUser.id, session.botUser);
      }
      broadcast(session, {
        type: 'gateway_ready',
        status: 'connected',
        notice: session.gatewayNotice,
        botUser: session.botUser,
      });
      break;
    }

    case 'USER_UPDATE': {
      if (d.id === session.botUser.id) {
        session.botUser = d as unknown as DiscordUser;
        broadcast(session, { type: 'bot_user_updated', botUser: session.botUser });
      }
      break;
    }

    case 'GUILD_CREATE': {
      const guild: DiscordGuild = {
        id: String(d.id),
        name: String(d.name || 'Server'),
        icon: (d.icon as string | null) ?? null,
        owner_id: d.owner_id as string | undefined,
        member_count: d.member_count as number | undefined,
        roles: Array.isArray(d.roles) ? (d.roles as DiscordRole[]) : undefined,
      };
      session.guilds.set(guild.id, guild);
      if (Array.isArray(d.members)) {
        cacheGuildMembers(session, guild.id, d.members as DiscordMember[]);
      }
      broadcast(session, { type: 'guild_upsert', guild });
      break;
    }

    case 'GUILD_UPDATE': {
      const existing = session.guilds.get(String(d.id));
      const updated: DiscordGuild = {
        ...(existing || { id: String(d.id), name: String(d.name || 'Server'), icon: null }),
        name: String(d.name ?? existing?.name ?? 'Server'),
        icon: (d.icon as string | null) ?? existing?.icon ?? null,
        roles: Array.isArray(d.roles) ? (d.roles as DiscordRole[]) : existing?.roles,
      };
      session.guilds.set(updated.id, updated);
      broadcast(session, { type: 'guild_upsert', guild: updated });
      break;
    }

    case 'GUILD_DELETE': {
      const guildId = String(d.id);
      if (!d.unavailable) {
        session.guilds.delete(guildId);
        session.guildMembers.delete(guildId);
        broadcast(session, { type: 'guild_delete', guildId });
      }
      break;
    }

    case 'CHANNEL_CREATE':
    case 'CHANNEL_UPDATE': {
      const channel = d as unknown as DiscordChannel;
      if (channel.type === 1) {
        session.dmChannels.set(channel.id, channel);
        broadcast(session, { type: 'dm_upsert', channel });
      } else {
        broadcast(session, { type: 'channel_upsert', channel });
      }
      break;
    }

    case 'CHANNEL_DELETE': {
      const channel = d as unknown as DiscordChannel;
      if (channel.type === 1) {
        session.dmChannels.delete(channel.id);
      }
      broadcast(session, { type: 'channel_delete', channelId: channel.id, guildId: channel.guild_id });
      break;
    }

    case 'MESSAGE_CREATE': {
      const author = d.author as DiscordUser | undefined;
      if (author?.id) {
        session.userCache.set(author.id, author);
        if (typeof d.guild_id === 'string' && d.member && typeof d.member === 'object') {
          const member = { ...(d.member as DiscordMember), user: author };
          cacheGuildMembers(session, d.guild_id, [member]);
        }
      }
      // Track incoming DM channels automatically so DMs appear in sidebar!
      if (!d.guild_id && author && author.id !== session.botUser.id && typeof d.channel_id === 'string') {
        if (!session.dmChannels.has(d.channel_id)) {
          const dmChannel: DiscordChannel = {
            id: d.channel_id,
            type: 1,
            last_message_id: String(d.id),
            recipients: [author],
          };
          session.dmChannels.set(d.channel_id, dmChannel);
          broadcast(session, { type: 'dm_upsert', channel: dmChannel });
        } else {
          const existing = session.dmChannels.get(d.channel_id)!;
          existing.last_message_id = String(d.id);
          if (!existing.recipients?.length) existing.recipients = [author];
          broadcast(session, { type: 'dm_upsert', channel: existing });
        }
      }
      broadcast(session, { type: 'message_create', message: d });
      break;
    }

    case 'MESSAGE_UPDATE': {
      broadcast(session, { type: 'message_update', message: d });
      break;
    }

    case 'MESSAGE_DELETE': {
      broadcast(session, {
        type: 'message_delete',
        channelId: d.channel_id,
        messageId: d.id,
        guildId: d.guild_id,
      });
      break;
    }

    case 'MESSAGE_REACTION_ADD': {
      broadcast(session, {
        type: 'reaction_add',
        channelId: d.channel_id,
        messageId: d.message_id,
        userId: d.user_id,
        emoji: d.emoji,
        isMe: d.user_id === session.botUser.id,
      });
      break;
    }

    case 'MESSAGE_REACTION_REMOVE': {
      broadcast(session, {
        type: 'reaction_remove',
        channelId: d.channel_id,
        messageId: d.message_id,
        userId: d.user_id,
        emoji: d.emoji,
        isMe: d.user_id === session.botUser.id,
      });
      break;
    }

    case 'TYPING_START': {
      const userId = String(d.user_id || '');
      if (userId === session.botUser.id) return;
      const member = d.member as DiscordMember | undefined;
      const user = member?.user || session.userCache.get(userId);
      const username = member?.nick || user?.global_name || user?.username || `User ${userId.slice(-4)}`;
      broadcast(session, {
        type: 'typing_start',
        channelId: d.channel_id,
        userId,
        username,
      });
      break;
    }

    case 'GUILD_MEMBER_ADD':
    case 'GUILD_MEMBER_UPDATE': {
      if (typeof d.guild_id === 'string') {
        const member = d as unknown as DiscordMember;
        cacheGuildMembers(session, d.guild_id, [member]);
        broadcast(session, { type: 'member_upsert', guildId: d.guild_id, member });
      }
      break;
    }

    case 'INTERACTION_CREATE': {
      // Handle button clicks (type 3 = MESSAGE_COMPONENT)
      if (d.type === 3 && d.data && typeof d.data === 'object') {
        const interData = d.data as { custom_id?: string; component_type?: number };
        const interactionId = String(d.id || '');
        const interactionToken = String(d.token || '');
        const customId = typeof interData.custom_id === 'string' ? interData.custom_id : '';
        const member = d.member as DiscordMember | undefined;
        const user = (member?.user || d.user) as DiscordUser | undefined;
        const displayName = member?.nick || user?.global_name || user?.username || 'Someone';
        const saved = session.buttonResponses.get(customId);

        if (isSnowflake(interactionId) && interactionToken) {
          const replyContent = saved?.replyText?.trim() || 'Gotcha!';
          // Respond ephemerally (only the person who clicked sees it!)
          discordFetch(session.botToken, `/interactions/${interactionId}/${interactionToken}/callback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 4,
              data: {
                content: replyContent.slice(0, 2000),
                flags: 64, // EPHEMERAL
              },
            }),
          }).catch(() => {});
        }

        broadcast(session, {
          type: 'interaction_click',
          event: {
            id: `${interactionId || Date.now()}`,
            userId: user?.id || '',
            username: displayName,
            channelId: String(d.channel_id || ''),
            label: saved?.label || customId || 'Button',
            timestamp: new Date().toISOString(),
          },
        });
      }
      break;
    }

    default:
      break;
  }
}

function destroySession(sessionId: string) {
  const session = sessions.get(sessionId);
  if (!session) return;
  session.destroyed = true;
  clearGatewayTimers(session);
  if (session.gateway) {
    try {
      session.gateway.removeAllListeners();
      session.gateway.close(1000, 'Session closed');
    } catch {
      // ignore
    }
    session.gateway = null;
  }
  for (const client of session.clients) {
    try {
      client.close(1000, 'Session ended');
    } catch {
      // ignore
    }
  }
  session.clients.clear();
  sessions.delete(sessionId);
}

// Periodically evict stale sessions
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (session.clients.size === 0 && now - session.lastActiveAt > SESSION_TTL_MS) {
      destroySession(id);
    }
  }
}, 15 * 60 * 1000);

function serializeSession(session: BotSession) {
  return {
    botUser: session.botUser,
    guilds: Array.from(session.guilds.values()).sort((a, b) => a.name.localeCompare(b.name)),
    dmChannels: Array.from(session.dmChannels.values()),
    gatewayStatus: session.gatewayStatus,
    gatewayNotice: session.gatewayNotice,
    presence: session.presence,
  };
}

interface AuthedRequest extends Request {
  botSession?: BotSession;
}

function requireSession(req: AuthedRequest, res: Response, next: NextFunction) {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (!match) {
    res.status(401).json({ error: 'Missing or invalid session authorization.' });
    return;
  }
  const session = sessions.get(match[1]);
  if (!session || session.destroyed) {
    res.status(401).json({ error: 'Bot session has expired. Please reconnect your bot.' });
    return;
  }
  session.lastActiveAt = Date.now();
  req.botSession = session;
  next();
}

function handleRouteError(res: Response, err: unknown) {
  if (err instanceof DiscordApiError) {
    res.status(err.status).json({ error: err.message, retryAfter: err.retryAfter });
    return;
  }
  console.error('Server route error:', err instanceof Error ? err.message : 'Unknown error');
  res.status(500).json({ error: 'Unexpected server error communicating with Discord.' });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB per file (Discord standard bot upload limit)
    files: 10,
  },
});

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const mime = inferAudioMimeType(file.originalname, file.mimetype);
    if (!mime) {
      cb(new Error('Unsupported audio format. Please upload an .ogg, .mp3, .wav, .m4a, .webm, .aac, or .flac file.'));
      return;
    }
    cb(null, true);
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      hasEnvBotToken: Boolean(process.env.DISCORD_BOT_TOKEN?.trim()),
    });
  });

  // Connect a bot session (token lives only in server-side memory)
  app.post('/api/session/connect', async (req: Request, res: Response) => {
    try {
      const { token, useEnvToken } = req.body as { token?: string; useEnvToken?: boolean };
      const rawToken = useEnvToken ? process.env.DISCORD_BOT_TOKEN || '' : token || '';
      const cleanToken = sanitizeToken(rawToken);

      if (!cleanToken || cleanToken.length < 40 || /\s/.test(cleanToken)) {
        res.status(400).json({ error: 'Please enter a valid Discord Bot Token.' });
        return;
      }

      const botUser = await discordFetch<DiscordUser>(cleanToken, '/users/@me');
      if (!botUser.bot) {
        res.status(400).json({
          error: 'Only official Discord Bot tokens are supported. User accounts cannot connect here.',
        });
        return;
      }

      const initialGuilds = await discordFetch<DiscordGuild[]>(cleanToken, '/users/@me/guilds?with_counts=true').catch(
        () => [] as DiscordGuild[]
      );

      const sessionId = crypto.randomBytes(32).toString('hex');
      const session: BotSession = {
        id: sessionId,
        botToken: cleanToken,
        botUser,
        guilds: new Map(initialGuilds.map((g) => [g.id, g])),
        guildMembers: new Map(),
        dmChannels: new Map(),
        userCache: new Map([[botUser.id, botUser]]),
        buttonResponses: new Map(),
        gateway: null,
        heartbeatTimer: null,
        reconnectTimer: null,
        sequence: null,
        intentLevel: 0,
        gatewayStatus: 'connecting',
        gatewayNotice: null,
        presence: { status: 'online', activityType: 0, activityName: '' },
        clients: new Set(),
        lastActiveAt: Date.now(),
        destroyed: false,
      };

      sessions.set(sessionId, session);
      connectDiscordGateway(session);

      res.json({
        sessionId,
        ...serializeSession(session),
      });
    } catch (err) {
      if (err instanceof DiscordApiError && err.status === 401) {
        res.status(401).json({ error: 'Invalid Discord Bot Token. Double-check the token from the Developer Portal.' });
        return;
      }
      handleRouteError(res, err);
    }
  });

  app.get('/api/session', requireSession, (req: AuthedRequest, res: Response) => {
    res.json(serializeSession(req.botSession!));
  });

  app.delete('/api/session', requireSession, (req: AuthedRequest, res: Response) => {
    destroySession(req.botSession!.id);
    res.json({ ok: true });
  });

  // Update bot username & avatar (PFP)
  app.patch('/api/bot/profile', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    try {
      const { username, avatar } = req.body as { username?: string; avatar?: string | null };
      const body: Record<string, unknown> = {};

      if (typeof username === 'string') {
        const trimmed = username.trim();
        if (trimmed.length < 2 || trimmed.length > 32) {
          res.status(400).json({ error: 'Username must be between 2 and 32 characters.' });
          return;
        }
        body.username = trimmed;
      }

      if (avatar === null) {
        body.avatar = null;
      } else if (typeof avatar === 'string') {
        if (!/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
          res.status(400).json({ error: 'Avatar must be a PNG, JPG, GIF, or WebP image.' });
          return;
        }
        if (avatar.length > 11 * 1024 * 1024) {
          res.status(400).json({ error: 'Avatar image must be smaller than 8 MB.' });
          return;
        }
        body.avatar = avatar;
      }

      if (Object.keys(body).length === 0) {
        res.status(400).json({ error: 'No profile changes were provided.' });
        return;
      }

      const updated = await discordFetch<DiscordUser>(session.botToken, '/users/@me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      session.botUser = updated;
      session.userCache.set(updated.id, updated);
      broadcast(session, { type: 'bot_user_updated', botUser: updated });
      res.json(updated);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Update bot live presence / activity via Gateway op 3
  app.patch('/api/bot/presence', requireSession, (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const nextPresence = normalizePresence(req.body || {});
    session.presence = nextPresence;
    if (session.gateway && session.gateway.readyState === WebSocket.OPEN) {
      session.gateway.send(
        JSON.stringify({
          op: 3,
          d: buildGatewayPresencePayload(nextPresence),
        })
      );
    }
    broadcast(session, { type: 'presence_updated', presence: nextPresence });
    res.json(nextPresence);
  });

  // Change bot nickname inside a specific guild
  app.patch('/api/guilds/:guildId/nick', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { guildId } = req.params;
    if (!isSnowflake(guildId)) {
      res.status(400).json({ error: 'Invalid server ID.' });
      return;
    }
    try {
      const { nick } = req.body as { nick?: string | null };
      const cleanNick = typeof nick === 'string' && nick.trim() ? nick.trim().slice(0, 32) : null;
      const member = await discordFetch<DiscordMember>(
        session.botToken,
        `/guilds/${guildId}/members/@me`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nick: cleanNick }),
        }
      );
      cacheGuildMembers(session, guildId, [{ ...member, user: member.user || session.botUser }]);
      broadcast(session, { type: 'member_upsert', guildId, member: { ...member, user: member.user || session.botUser } });
      res.json(member);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Get guild details, roles, and channels
  app.get('/api/guilds/:guildId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { guildId } = req.params;
    if (!isSnowflake(guildId)) {
      res.status(400).json({ error: 'Invalid server ID.' });
      return;
    }
    try {
      const [guild, channels] = await Promise.all([
        discordFetch<DiscordGuild>(session.botToken, `/guilds/${guildId}?with_counts=true`),
        discordFetch<DiscordChannel[]>(session.botToken, `/guilds/${guildId}/channels`),
      ]);
      session.guilds.set(guild.id, guild);
      res.json({ guild, channels });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Get guild members (uses REST when permitted, always merges cached members)
  app.get('/api/guilds/:guildId/members', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { guildId } = req.params;
    if (!isSnowflake(guildId)) {
      res.status(400).json({ error: 'Invalid server ID.' });
      return;
    }
    let notice: string | null = null;
    try {
      const members = await discordFetch<DiscordMember[]>(
        session.botToken,
        `/guilds/${guildId}/members?limit=200`
      );
      cacheGuildMembers(session, guildId, members);
    } catch (err) {
      if (err instanceof DiscordApiError && (err.status === 403 || err.status === 401)) {
        notice = 'Enable Server Members Intent in the Discord Developer Portal to load the full member directory.';
      }
    }
    const cached = Array.from(session.guildMembers.get(guildId)?.values() || []);
    res.json({ members: cached, notice });
  });

  // Leave a guild
  app.delete('/api/guilds/:guildId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { guildId } = req.params;
    if (!isSnowflake(guildId)) {
      res.status(400).json({ error: 'Invalid server ID.' });
      return;
    }
    try {
      await discordFetch(session.botToken, `/users/@me/guilds/${guildId}`, { method: 'DELETE' });
      session.guilds.delete(guildId);
      session.guildMembers.delete(guildId);
      broadcast(session, { type: 'guild_delete', guildId });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Open / create a DM channel with a user ID
  app.post('/api/dms', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { recipientId } = req.body as { recipientId?: string };
    if (!isSnowflake(recipientId)) {
      res.status(400).json({ error: 'Please enter a valid Discord User ID (17–22 digits).' });
      return;
    }
    try {
      const channel = await discordFetch<DiscordChannel>(session.botToken, '/users/@me/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient_id: recipientId }),
      });
      session.dmChannels.set(channel.id, channel);
      broadcast(session, { type: 'dm_upsert', channel });
      res.json(channel);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Fetch user profile by ID
  app.get('/api/users/:userId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { userId } = req.params;
    if (!isSnowflake(userId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    try {
      const user = await discordFetch<DiscordUser>(session.botToken, `/users/${userId}`);
      session.userCache.set(user.id, user);
      res.json(user);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Fetch channel messages with pagination
  app.get('/api/channels/:channelId/messages', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { channelId } = req.params;
    if (!isSnowflake(channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }
    const rawLimit = Number(req.query.limit) || 50;
    const limit = Math.min(100, Math.max(1, rawLimit));
    const params = new URLSearchParams({ limit: String(limit) });
    if (isSnowflake(req.query.before)) {
      params.set('before', req.query.before);
    }
    try {
      const messages = await discordFetch<Array<Record<string, unknown>>>(
        session.botToken,
        `/channels/${channelId}/messages?${params.toString()}`
      );
      for (const msg of messages) {
        const author = msg.author as DiscordUser | undefined;
        if (author?.id) session.userCache.set(author.id, author);
      }
      // Return chronological order (oldest -> newest)
      res.json(messages.reverse());
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Send a message (supports text, replies, mentions, embeds, and up to 10 file attachments)
  app.post(
    '/api/channels/:channelId/messages',
    requireSession,
    upload.array('files', 10),
    async (req: AuthedRequest, res: Response) => {
      const session = req.botSession!;
      const { channelId } = req.params;
      if (!isSnowflake(channelId)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }

      try {
        let payloadInput: {
          content?: string;
          replyToMessageId?: string;
          pingRepliedUser?: boolean;
          embeds?: Array<Record<string, unknown>>;
          spoilerFlags?: boolean[];
          tts?: boolean;
          silent?: boolean;
          poll?: {
            question?: string;
            answers?: string[];
            durationHours?: number;
            allowMultiselect?: boolean;
          };
          buttons?: Array<{
            label?: string;
            style?: number;
            url?: string;
            replyText?: string;
          }>;
        } = {};

        if (req.is('multipart/form-data')) {
          if (typeof req.body?.payload_json === 'string') {
            try {
              payloadInput = JSON.parse(req.body.payload_json);
            } catch {
              res.status(400).json({ error: 'Invalid message payload.' });
              return;
            }
          }
        } else if (req.body && typeof req.body === 'object') {
          payloadInput = req.body;
        }

        const files = (req.files as Express.Multer.File[]) || [];
        const content = typeof payloadInput.content === 'string' ? payloadInput.content : '';

        // Validate embeds if present
        const cleanEmbeds = Array.isArray(payloadInput.embeds)
          ? payloadInput.embeds
              .slice(0, 10)
              .map((emb) => {
                const cleaned: Record<string, unknown> = {};
                if (typeof emb.title === 'string' && emb.title.trim()) cleaned.title = emb.title.trim().slice(0, 256);
                if (typeof emb.description === 'string' && emb.description.trim()) {
                  cleaned.description = emb.description.trim().slice(0, 4096);
                }
                if (typeof emb.color === 'number' && Number.isFinite(emb.color)) {
                  cleaned.color = Math.max(0, Math.min(0xffffff, Math.round(emb.color)));
                }
                if (
                  emb.image &&
                  typeof emb.image === 'object' &&
                  typeof (emb.image as { url?: string }).url === 'string' &&
                  isSafeHttpUrl((emb.image as { url: string }).url)
                ) {
                  cleaned.image = { url: (emb.image as { url: string }).url };
                }
                if (
                  emb.footer &&
                  typeof emb.footer === 'object' &&
                  typeof (emb.footer as { text?: string }).text === 'string' &&
                  (emb.footer as { text: string }).text.trim()
                ) {
                  cleaned.footer = { text: (emb.footer as { text: string }).text.trim().slice(0, 2048) };
                }
                return cleaned;
              })
              .filter((emb) => Object.keys(emb).length > 0)
          : [];

        // Validate native Discord poll if present
        let cleanPoll: Record<string, unknown> | undefined;
        if (payloadInput.poll && typeof payloadInput.poll === 'object') {
          const question = typeof payloadInput.poll.question === 'string' ? payloadInput.poll.question.trim() : '';
          const answers = Array.isArray(payloadInput.poll.answers)
            ? payloadInput.poll.answers
                .map((a) => (typeof a === 'string' ? a.trim().slice(0, 55) : ''))
                .filter(Boolean)
                .slice(0, 10)
            : [];
          if (question && answers.length >= 2) {
            const rawHours = Number(payloadInput.poll.durationHours) || 24;
            const duration = Math.min(168, Math.max(1, Math.round(rawHours)));
            cleanPoll = {
              question: { text: question.slice(0, 300) },
              answers: answers.map((text) => ({ poll_media: { text } })),
              duration,
              allow_multiselect: Boolean(payloadInput.poll.allowMultiselect),
            };
          }
        }

        // Validate interactive buttons if present (Discord max 5 per action row)
        let cleanComponents: Array<Record<string, unknown>> | undefined;
        if (Array.isArray(payloadInput.buttons) && payloadInput.buttons.length > 0) {
          const builtButtons: Array<Record<string, unknown>> = [];
          for (const btn of payloadInput.buttons.slice(0, 5)) {
            const label = typeof btn.label === 'string' ? btn.label.trim().slice(0, 80) : '';
            if (!label) continue;
            const rawStyle = Number(btn.style);
            const style = [1, 2, 3, 4, 5].includes(rawStyle) ? rawStyle : 1;
            if (style === 5) {
              if (typeof btn.url === 'string' && isSafeHttpUrl(btn.url.trim())) {
                builtButtons.push({ type: 2, style: 5, label, url: btn.url.trim() });
              }
            } else {
              const customId = `bd_${crypto.randomBytes(6).toString('hex')}`;
              const replyText =
                typeof btn.replyText === 'string' && btn.replyText.trim()
                  ? btn.replyText.trim().slice(0, 2000)
                  : `You clicked "${label}"!`;
              session.buttonResponses.set(customId, { label, replyText });
              // Keep in-memory map bounded
              if (session.buttonResponses.size > 200) {
                const oldestKey = session.buttonResponses.keys().next().value;
                if (oldestKey) session.buttonResponses.delete(oldestKey);
              }
              builtButtons.push({ type: 2, style, label, custom_id: customId });
            }
          }
          if (builtButtons.length > 0) {
            cleanComponents = [{ type: 1, components: builtButtons }];
          }
        }

        if (!content.trim() && files.length === 0 && cleanEmbeds.length === 0 && !cleanPoll && !cleanComponents) {
          res.status(400).json({ error: 'Message cannot be empty.' });
          return;
        }

        const discordPayload: Record<string, unknown> = {
          content: content.slice(0, 2000),
          tts: Boolean(payloadInput.tts),
        };

        if (payloadInput.silent) {
          discordPayload.flags = 4096; // SUPPRESS_NOTIFICATIONS
        }

        if (cleanEmbeds.length > 0) {
          discordPayload.embeds = cleanEmbeds;
        }

        if (cleanPoll) {
          discordPayload.poll = cleanPoll;
        }

        if (cleanComponents) {
          discordPayload.components = cleanComponents;
        }

        if (isSnowflake(payloadInput.replyToMessageId)) {
          discordPayload.message_reference = {
            message_id: payloadInput.replyToMessageId,
            fail_if_not_exists: false,
          };
          discordPayload.allowed_mentions = {
            parse: ['users', 'roles', 'everyone'],
            replied_user: payloadInput.pingRepliedUser !== false,
          };
        } else {
          discordPayload.allowed_mentions = {
            parse: ['users', 'roles', 'everyone'],
          };
        }

        let createdMessage: unknown;
        if (files.length > 0) {
          const form = new FormData();
          const spoilers = Array.isArray(payloadInput.spoilerFlags) ? payloadInput.spoilerFlags : [];
          discordPayload.attachments = files.map((file, idx) => {
            const safeName = path.basename(file.originalname || `attachment-${idx}`).replace(/[\r\n]/g, '_');
            const finalName = spoilers[idx] && !safeName.startsWith('SPOILER_') ? `SPOILER_${safeName}` : safeName;
            return { id: idx, filename: finalName };
          });
          form.append('payload_json', JSON.stringify(discordPayload));
          files.forEach((file, idx) => {
            const safeName = path.basename(file.originalname || `attachment-${idx}`).replace(/[\r\n]/g, '_');
            const finalName = spoilers[idx] && !safeName.startsWith('SPOILER_') ? `SPOILER_${safeName}` : safeName;
            const blob = new Blob([new Uint8Array(file.buffer)], {
              type: file.mimetype || 'application/octet-stream',
            });
            form.append(`files[${idx}]`, blob, finalName);
          });

          createdMessage = await discordFetch(session.botToken, `/channels/${channelId}/messages`, {
            method: 'POST',
            body: form,
          });
        } else {
          createdMessage = await discordFetch(session.botToken, `/channels/${channelId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(discordPayload),
          });
        }

        res.json(createdMessage);
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // Edit a message
  app.patch('/api/channels/:channelId/messages/:messageId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { channelId, messageId } = req.params;
    if (!isSnowflake(channelId) || !isSnowflake(messageId)) {
      res.status(400).json({ error: 'Invalid channel or message ID.' });
      return;
    }
    try {
      const { content } = req.body as { content?: string };
      if (typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Edited message content cannot be empty.' });
        return;
      }
      const updated = await discordFetch(session.botToken, `/channels/${channelId}/messages/${messageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: content.slice(0, 2000) }),
      });
      res.json(updated);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Delete a message
  app.delete('/api/channels/:channelId/messages/:messageId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { channelId, messageId } = req.params;
    if (!isSnowflake(channelId) || !isSnowflake(messageId)) {
      res.status(400).json({ error: 'Invalid channel or message ID.' });
      return;
    }
    try {
      await discordFetch(session.botToken, `/channels/${channelId}/messages/${messageId}`, {
        method: 'DELETE',
      });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Add reaction
  app.put(
    '/api/channels/:channelId/messages/:messageId/reactions/:emoji',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      const session = req.botSession!;
      const { channelId, messageId, emoji } = req.params;
      if (!isSnowflake(channelId) || !isSnowflake(messageId) || !emoji || emoji.length > 100) {
        res.status(400).json({ error: 'Invalid reaction request.' });
        return;
      }
      try {
        await discordFetch(
          session.botToken,
          `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`,
          { method: 'PUT' }
        );
        res.json({ ok: true });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // Remove bot's own reaction
  app.delete(
    '/api/channels/:channelId/messages/:messageId/reactions/:emoji',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      const session = req.botSession!;
      const { channelId, messageId, emoji } = req.params;
      if (!isSnowflake(channelId) || !isSnowflake(messageId) || !emoji || emoji.length > 100) {
        res.status(400).json({ error: 'Invalid reaction request.' });
        return;
      }
      try {
        await discordFetch(
          session.botToken,
          `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`,
          { method: 'DELETE' }
        );
        res.json({ ok: true });
      } catch (err) {
        handleRouteError(res, err);
      }
    }
  );

  // Pin or unpin a message
  app.put('/api/channels/:channelId/pins/:messageId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { channelId, messageId } = req.params;
    if (!isSnowflake(channelId) || !isSnowflake(messageId)) {
      res.status(400).json({ error: 'Invalid channel or message ID.' });
      return;
    }
    try {
      await discordFetch(session.botToken, `/channels/${channelId}/pins/${messageId}`, { method: 'PUT' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  app.delete('/api/channels/:channelId/pins/:messageId', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { channelId, messageId } = req.params;
    if (!isSnowflake(channelId) || !isSnowflake(messageId)) {
      res.status(400).json({ error: 'Invalid channel or message ID.' });
      return;
    }
    try {
      await discordFetch(session.botToken, `/channels/${channelId}/pins/${messageId}`, { method: 'DELETE' });
      res.json({ ok: true });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Trigger typing indicator
  app.post('/api/channels/:channelId/typing', requireSession, async (req: AuthedRequest, res: Response) => {
    const session = req.botSession!;
    const { channelId } = req.params;
    if (!isSnowflake(channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }
    try {
      await discordFetch(session.botToken, `/channels/${channelId}/typing`, { method: 'POST' });
      res.json({ ok: true });
    } catch {
      res.status(200).json({ ok: false });
    }
  });

  // Match speaking style / vibe from a reference audio file to a built-in AI voice
  app.post(
    '/api/voice/match-style',
    requireSession,
    audioUpload.single('audio'),
    async (req: AuthedRequest, res: Response) => {
      if (!process.env.GEMINI_API_KEY?.trim()) {
        res.status(503).json({ error: 'Voice studio API key is not configured on the server.' });
        return;
      }
      const file = req.file;
      if (!file || !file.buffer?.length) {
        res.status(400).json({ error: 'Please upload a reference audio file.' });
        return;
      }
      const mimeType = inferAudioMimeType(file.originalname, file.mimetype);
      if (!mimeType) {
        res.status(400).json({ error: 'Unsupported audio file format.' });
        return;
      }

      try {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: [
            {
              type: 'audio',
              data: file.buffer.toString('base64'),
              mime_type: mimeType,
            },
            {
              type: 'text',
              text: [
                'Listen to the vocal delivery style, energy, speaking pace, pitch range, warmth, and mood of this audio clip.',
                'Do NOT attempt to identify or clone the speaker identity.',
                'Instead, recommend the single closest built-in studio voice from this list based on general vocal vibe and tone:',
                '- Puck: upbeat, playful, mischievous, lively',
                '- Charon: deep, calm, steady, dry, deadpan',
                '- Kore: clear, expressive, bright, balanced',
                '- Fenrir: bold, intense, dramatic, energetic',
                '- Zephyr: soft, airy, relaxed, gentle',
                '- Aoede: warm, melodic, conversational, smooth',
                '- Leda: youthful, casual, friendly, quick',
                '- Orus: grounded, confident, measured, firm',
                'Also write a short delivery style direction (under 14 words) and a brief vibe summary (under 18 words) describing pace, energy, and mood.',
              ].join('\n'),
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                voice: { type: 'string', enum: [...ALLOWED_TTS_VOICES] },
                style: { type: 'string' },
                vibeSummary: { type: 'string' },
              },
              required: ['voice', 'style', 'vibeSummary'],
            },
          },
          store: false,
        });

        const rawText = interaction.output_text || '';
        let parsed: { voice?: string; style?: string; vibeSummary?: string } = {};
        try {
          parsed = JSON.parse(rawText);
        } catch {
          res.status(502).json({ error: 'Could not interpret voice style analysis response.' });
          return;
        }

        const matchedVoice: AllowedTtsVoice = ALLOWED_TTS_VOICES.includes(parsed.voice as AllowedTtsVoice)
          ? (parsed.voice as AllowedTtsVoice)
          : 'Kore';
        const style = typeof parsed.style === 'string' ? parsed.style.trim().slice(0, 160) : '';
        const vibeSummary =
          typeof parsed.vibeSummary === 'string'
            ? parsed.vibeSummary.trim().slice(0, 220)
            : 'Balanced conversational delivery';

        res.json({ voice: matchedVoice, style, vibeSummary });
      } catch (err) {
        const info = extractGeminiError(err);
        console.error('Voice style match error:', info.message);
        res.status(info.status).json({ error: info.message });
      }
    }
  );

  // Generate TTS voice preview WAV using built-in expressive voices
  app.post('/api/voice/tts', requireSession, async (req: AuthedRequest, res: Response) => {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({ error: 'Voice studio API key is not configured on the server.' });
      return;
    }

    const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const rawVoice = typeof req.body?.voice === 'string' ? req.body.voice.trim() : 'Kore';
    const rawStyle = typeof req.body?.style === 'string' ? req.body.style.trim().slice(0, 160) : '';
    const expressive = Boolean(req.body?.expressive);

    if (!rawText) {
      res.status(400).json({ error: 'Enter a script to generate speech.' });
      return;
    }
    if (rawText.length > 600) {
      res.status(400).json({ error: 'Voice message script must be 600 characters or fewer.' });
      return;
    }
    if (!ALLOWED_TTS_VOICES.includes(rawVoice as AllowedTtsVoice)) {
      res.status(400).json({ error: 'Selected voice is not available.' });
      return;
    }

    const voice = rawVoice as AllowedTtsVoice;
    const hasVocalBursts = /<(laugh|gasp|breath|sigh|chuckle)>/i.test(rawText);
    const useExpressiveModel = expressive || hasVocalBursts;

    const synthesize = (model: string, textToSpeak: string) =>
      audioAi.interactions.create({
        model,
        input: [
          {
            type: 'text',
            text: textToSpeak,
            ...(rawStyle
              ? {
                  annotations: [
                    {
                      type: 'speech_metadata',
                      style: rawStyle,
                    },
                  ],
                }
              : {}),
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'en-US', voice }],
        },
        store: false,
      });

    try {
      let interaction;
      let notice: string | undefined;

      if (useExpressiveModel) {
        try {
          interaction = await synthesize('gemini-3.8-flash-tts', rawText);
        } catch (firstErr) {
          const firstInfo = extractGeminiError(firstErr);
          if (firstInfo.status === 429) {
            const stripped = rawText
              .replace(/<(laugh|gasp|breath|sigh|chuckle)>/gi, '')
              .replace(/\s{2,}/g, ' ')
              .trim();
            interaction = await synthesize('gemini-3.8-flash-lite-tts', stripped || rawText);
            notice = 'Expressive voice daily limit reached — used the standard voice engine instead.';
          } else {
            throw firstErr;
          }
        }
      } else {
        interaction = await synthesize('gemini-3.8-flash-lite-tts', rawText);
      }

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'Speech synthesis did not return audio data.' });
        return;
      }

      const wavBuffer = Buffer.from(audio.data, 'base64');
      const meta = computeWavMetadata(wavBuffer);
      res.json({
        wavBase64: audio.data,
        mimeType: 'audio/wav',
        durationSecs: meta.durationSecs,
        bars: meta.bars,
        ...(notice ? { notice } : {}),
      });
    } catch (err) {
      const info = extractGeminiError(err);
      console.error('TTS generation error:', info.message);
      if (info.status === 429) {
        res.status(429).json({
          error: 'Daily free-tier voice quota reached. Try again later or upload an audio file instead.',
        });
        return;
      }
      res.status(info.status).json({ error: info.message });
    }
  });

  // Live Google Search & URL reader for the Bot Computer browser app
  app.post('/api/computer/search', requireSession, async (req: AuthedRequest, res: Response) => {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      res.status(503).json({ error: 'Search API key is not configured on the server.' });
      return;
    }

    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!rawQuery) {
      res.status(400).json({ error: 'Enter a search query or web URL.' });
      return;
    }
    if (rawQuery.length > 300) {
      res.status(400).json({ error: 'Search query must be 300 characters or fewer.' });
      return;
    }

    const isDirectUrl = /^https?:\/\/\S+$/i.test(rawQuery) && isSafeHttpUrl(rawQuery);
    const mode: 'search' | 'url' = isDirectUrl ? 'url' : 'search';

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: isDirectUrl
          ? `Summarize the key points from ${rawQuery} clearly and concisely for someone browsing inside a lightweight desktop browser. Use short plain paragraphs or bullet points.`
          : `Search the web for: "${rawQuery}". Give a clear, helpful, concise answer summarizing what you find, suitable for displaying in a lightweight browser results page.`,
        tools: [isDirectUrl ? { type: 'url_context' } : { type: 'google_search' }],
        store: false,
      });

      const answer = (interaction.output_text || '').trim();
      const sourceMap = new Map<string, { url: string; title: string }>();

      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && isSafeHttpUrl(ann.url)) {
                  if (!sourceMap.has(ann.url)) {
                    let fallbackTitle = ann.url;
                    try {
                      fallbackTitle = new URL(ann.url).hostname.replace(/^www\./, '');
                    } catch {
                      // keep raw
                    }
                    sourceMap.set(ann.url, {
                      url: ann.url,
                      title: (ann.title || fallbackTitle).slice(0, 140),
                    });
                  }
                }
              }
            }
          }
        }
      }

      if (isDirectUrl && !sourceMap.has(rawQuery)) {
        try {
          sourceMap.set(rawQuery, {
            url: rawQuery,
            title: new URL(rawQuery).hostname.replace(/^www\./, ''),
          });
        } catch {
          // ignore
        }
      }

      res.json({
        mode,
        query: rawQuery,
        answer: answer || 'No summary returned for that query.',
        sources: Array.from(sourceMap.values()).slice(0, 8),
      });
    } catch (err) {
      const info = extractGeminiError(err);
      console.error('Bot computer search error:', info.message);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Convert audio (uploaded file or generated WAV base64) to Ogg Opus and send as native Discord Voice Message
  app.post(
    '/api/channels/:channelId/voice-message',
    requireSession,
    audioUpload.single('audio'),
    async (req: AuthedRequest, res: Response) => {
      const session = req.botSession!;
      const { channelId } = req.params;
      if (!isSnowflake(channelId)) {
        res.status(400).json({ error: 'Invalid channel ID.' });
        return;
      }

      let inputBuffer: Buffer | null = null;
      let inputExt = '.wav';

      if (req.file?.buffer?.length) {
        const ext = inferAudioExt(req.file.originalname, req.file.mimetype);
        if (!ext) {
          res.status(400).json({ error: 'Unsupported audio file format.' });
          return;
        }
        inputBuffer = req.file.buffer;
        inputExt = ext;
      } else if (typeof req.body?.wavBase64 === 'string' && req.body.wavBase64.length > 0) {
        const b64 = req.body.wavBase64.replace(/^data:audio\/[a-z0-9.+-]+;base64,/i, '');
        if (b64.length > 14 * 1024 * 1024) {
          res.status(413).json({ error: 'Audio clip exceeds the 10 MB limit.' });
          return;
        }
        const decoded = Buffer.from(b64, 'base64');
        if (decoded.length < 44 || decoded.length > 10 * 1024 * 1024) {
          res.status(400).json({ error: 'Invalid generated audio clip.' });
          return;
        }
        inputBuffer = decoded;
        inputExt = '.wav';
      }

      if (!inputBuffer) {
        res.status(400).json({ error: 'Provide an audio file or generated voice clip to send.' });
        return;
      }

      const replyToMessageId =
        typeof req.body?.replyToMessageId === 'string' ? req.body.replyToMessageId : undefined;
      const pingRepliedUser =
        req.body?.pingRepliedUser !== false && req.body?.pingRepliedUser !== 'false';

      try {
        const processed = await processAudioForDiscordVoice(inputBuffer, inputExt);

        const discordPayload: Record<string, unknown> = {
          flags: 8192, // IS_VOICE_MESSAGE
          attachments: [
            {
              id: 0,
              filename: 'voice-message.ogg',
              duration_secs: processed.durationSecs,
              waveform: processed.waveform,
            },
          ],
        };

        if (isSnowflake(replyToMessageId)) {
          discordPayload.message_reference = {
            message_id: replyToMessageId,
            fail_if_not_exists: false,
          };
          discordPayload.allowed_mentions = {
            parse: ['users', 'roles', 'everyone'],
            replied_user: pingRepliedUser,
          };
        }

        const form = new FormData();
        form.append('payload_json', JSON.stringify(discordPayload));
        form.append(
          'files[0]',
          new Blob([new Uint8Array(processed.oggBuffer)], { type: 'audio/ogg' }),
          'voice-message.ogg'
        );

        const createdMessage = await discordFetch(
          session.botToken,
          `/channels/${channelId}/messages`,
          {
            method: 'POST',
            body: form,
          }
        );

        res.json(createdMessage);
      } catch (err) {
        if (err instanceof DiscordApiError) {
          handleRouteError(res, err);
          return;
        }
        console.error('Voice message encode/send error:', err instanceof Error ? err.message : 'Unknown error');
        res.status(500).json({
          error: 'Could not convert or send audio as a Discord voice message.',
        });
      }
    }
  );

  // Handle multer upload errors cleanly
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Each attachment must be 10 MB or smaller.' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        res.status(400).json({ error: 'You can attach up to 10 files per message.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof Error && err.message.startsWith('Unsupported audio format')) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  const server = http.createServer(app);

  // Local WebSocket server pushing live Discord Gateway events to browser
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (socket, req) => {
    // Reject cross-origin upgrades
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          socket.close(1008, 'Forbidden origin');
          return;
        }
      } catch {
        socket.close(1008, 'Invalid origin');
        return;
      }
    }

    let authedSession: BotSession | null = null;
    const authTimeout = setTimeout(() => {
      if (!authedSession) {
        socket.close(1008, 'Authentication timeout');
      }
    }, 6000);

    socket.on('message', (raw) => {
      let msg: { type?: string; sessionId?: string };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (!authedSession && msg.type === 'auth' && typeof msg.sessionId === 'string') {
        const session = sessions.get(msg.sessionId);
        if (!session || session.destroyed) {
          socket.send(JSON.stringify({ type: 'auth_error', error: 'Invalid session' }));
          socket.close(1008, 'Invalid session');
          return;
        }
        clearTimeout(authTimeout);
        authedSession = session;
        session.lastActiveAt = Date.now();
        session.clients.add(socket);
        socket.send(JSON.stringify({ type: 'sync', ...serializeSession(session) }));
        return;
      }

      if (msg.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong' }));
      }
    });

    socket.on('close', () => {
      clearTimeout(authTimeout);
      if (authedSession) {
        authedSession.clients.delete(socket);
      }
    });
  });

  // Mount Vite dev middleware in development, static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`BotDeck server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
