import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Hash,
  Megaphone,
  Volume2,
  MessageCircle,
  MessageSquarePlus,
  Users,
  Settings2,
  LogOut,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  Search,
  Link2,
  Copy,
  Upload,
  AlertTriangle,
  ArrowDown,
  Loader2,
  DoorOpen,
  Monitor,
} from 'lucide-react';
import type {
  BotPresence,
  ButtonClickEvent,
  DiscordChannel,
  DiscordGuild,
  DiscordMember,
  DiscordMessage,
  DiscordRole,
  DiscordUser,
  GatewayStatus,
  PendingAttachment,
  SendMessageExtras,
  TypingUser,
} from './types/discord';
import { LoginScreen } from './components/LoginScreen';
import { Avatar } from './components/Avatar';
import { BotProfileModal } from './components/BotProfileModal';
import { OpenDmModal } from './components/OpenDmModal';
import { MemberSidebar } from './components/MemberSidebar';
import { MessageComposer, type MessageComposerHandle } from './components/MessageComposer';
import { MessageRow } from './components/MessageRow';
import { VoiceMessageModal } from './components/VoiceMessageModal';
import { BotComputerModal } from './components/BotComputerModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  formatDateDivider,
  getActivityPrefix,
  getDisplayName,
  getGuildIconUrl,
  getInitials,
  getInviteUrl,
  getStatusLabel,
  hexToIntColor,
  shouldGroupMessages,
} from './utils/discord';

interface ToastItem {
  id: number;
  message: string;
  type: 'info' | 'success' | 'error';
}

const ServerIcon = memo(function ServerIcon({
  guild,
  active,
  unread,
  onClick,
}: {
  guild: DiscordGuild;
  active: boolean;
  unread: boolean;
  onClick: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const iconUrl = getGuildIconUrl(guild, 128);

  return (
    <div className="relative group flex items-center justify-center w-full">
      {/* Left active/unread rail bar */}
      <span
        className={`absolute left-0 w-1 rounded-r-full bg-white transition-all duration-150 ${
          active
            ? 'h-9 opacity-100'
            : unread
            ? 'h-2 opacity-100'
            : 'h-5 opacity-0 group-hover:opacity-60'
        }`}
      />
      <button
        type="button"
        onClick={onClick}
        title={guild.name}
        aria-label={guild.name}
        className={`w-12 h-12 flex items-center justify-center overflow-hidden transition-all duration-150 cursor-pointer select-none ${
          active
            ? 'rounded-2xl bg-[#5865F2] text-white'
            : 'rounded-full hover:rounded-2xl bg-[#292C35] hover:bg-[#5865F2] text-[#DBDEE1] hover:text-white'
        }`}
      >
        {iconUrl && !imgFailed ? (
          <img
            src={iconUrl}
            alt={guild.name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="font-display text-sm font-semibold tracking-tight">
            {getInitials(guild.name)}
          </span>
        )}
      </button>
    </div>
  );
});

export default function App() {
  // Server config & auth session (sessionId kept ONLY in memory, never localStorage)
  const [hasEnvBotToken, setHasEnvBotToken] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Bot identity & gateway state
  const [botUser, setBotUser] = useState<DiscordUser | null>(null);
  const [presence, setPresence] = useState<BotPresence>({
    status: 'online',
    activityType: 0,
    activityName: '',
  });
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatus>('disconnected');
  const [gatewayNotice, setGatewayNotice] = useState<string | null>(null);

  // Navigation & data
  const [guilds, setGuilds] = useState<DiscordGuild[]>([]);
  const [dmChannels, setDmChannels] = useState<DiscordChannel[]>([]);
  const [activeGuildId, setActiveGuildId] = useState<string | null>(null); // null = DMs view
  const [guildChannelsMap, setGuildChannelsMap] = useState<Record<string, DiscordChannel[]>>({});
  const [guildRolesMap, setGuildRolesMap] = useState<Record<string, DiscordRole[]>>({});
  const [guildMembersMap, setGuildMembersMap] = useState<Record<string, DiscordMember[]>>({});
  const [memberNoticeMap, setMemberNoticeMap] = useState<Record<string, string | null>>({});
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [unreadChannels, setUnreadChannels] = useState<Set<string>>(() => new Set());
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(() => new Set());

  // Messages
  const [messagesMap, setMessagesMap] = useState<Record<string, DiscordMessage[]>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreMap, setHasMoreMap] = useState<Record<string, boolean>>({});
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Composer state (live draft text stays inside MessageComposer for zero-lag typing)
  const [replyTo, setReplyTo] = useState<DiscordMessage | null>(null);
  const [pingRepliedUser, setPingRepliedUser] = useState(true);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [autoTyping, setAutoTyping] = useState<boolean>(() => {
    try {
      return localStorage.getItem('botdeck_auto_typing') !== 'false';
    } catch {
      return true;
    }
  });
  const [draggingFiles, setDraggingFiles] = useState(false);

  // Typing indicators per channel
  const [typingMap, setTypingMap] = useState<Record<string, TypingUser[]>>({});

  // UI overlays & sidebars
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showOpenDmModal, setShowOpenDmModal] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [showComputer, setShowComputer] = useState(false);
  const [showMembers, setShowMembers] = useState(true);
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [showServerMenu, setShowServerMenu] = useState(false);
  const [confirmLeaveGuild, setConfirmLeaveGuild] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; filename: string } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const composerRef = useRef<MessageComposerHandle | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeChannelRef = useRef<string | null>(null);
  const toastSeqRef = useRef(0);
  const dragDepthRef = useRef(0);

  activeChannelRef.current = activeChannelId;

  const pushToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // API fetch helper attaching in-memory session Bearer token
  const apiFetch = useCallback(
    async <T = unknown,>(url: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers);
      if (sessionId) {
        headers.set('Authorization', `Bearer ${sessionId}`);
      }
      const res = await fetch(url, { ...init, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg =
          typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
        throw new Error(msg);
      }
      return data as T;
    },
    [sessionId]
  );

  // Check if server has a preconfigured DISCORD_BOT_TOKEN
  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((d) => setHasEnvBotToken(Boolean(d?.hasEnvBotToken)))
      .catch(() => {});
  }, []);

  // Persist auto-typing UI preference
  useEffect(() => {
    try {
      localStorage.setItem('botdeck_auto_typing', String(autoTyping));
    } catch {
      // ignore storage errors
    }
  }, [autoTyping]);

  // Clean up expired typing indicators every second
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingMap((prev) => {
        let changed = false;
        const next: Record<string, TypingUser[]> = {};
        for (const [chId, list] of Object.entries(prev)) {
          const alive = list.filter((u) => u.expiresAt > now);
          if (alive.length !== list.length) changed = true;
          if (alive.length > 0) next[chId] = alive;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Connect bot session
  const handleConnect = async (options: { token?: string; useEnvToken?: boolean }) => {
    setIsConnecting(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/session/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not connect to Discord.');
      }
      setSessionId(data.sessionId);
      setBotUser(data.botUser);
      setGuilds(data.guilds || []);
      setDmChannels(data.dmChannels || []);
      setGatewayStatus(data.gatewayStatus || 'connecting');
      setGatewayNotice(data.gatewayNotice || null);
      if (data.presence) setPresence(data.presence);

      if (data.guilds?.length > 0) {
        setActiveGuildId(data.guilds[0].id);
      } else {
        setActiveGuildId(null);
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Failed to connect bot.');
    } finally {
      setIsConnecting(false);
    }
  };

  // Disconnect & clear session completely
  const handleDisconnect = async () => {
    if (sessionId) {
      fetch('/api/session', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionId}` },
      }).catch(() => {});
    }
    setSessionId(null);
    setBotUser(null);
    setGuilds([]);
    setDmChannels([]);
    setActiveGuildId(null);
    setActiveChannelId(null);
    setGuildChannelsMap({});
    setGuildRolesMap({});
    setGuildMembersMap({});
    setMessagesMap({});
    setUnreadChannels(new Set());
    setAttachments((prev) => {
      prev.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
      return [];
    });
    setReplyTo(null);
    composerRef.current?.clearDraft();
    setShowProfileModal(false);
    setShowOpenDmModal(false);
    setShowVoiceModal(false);
    setShowComputer(false);
    setGatewayStatus('disconnected');
    setGatewayNotice(null);
  };

  // Real-time local WebSocket connection bridging Discord Gateway events
  useEffect(() => {
    if (!sessionId) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connectWs = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'auth', sessionId }));
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (msg.type) {
          case 'sync': {
            if (msg.botUser) setBotUser(msg.botUser as DiscordUser);
            if (Array.isArray(msg.guilds)) setGuilds(msg.guilds as DiscordGuild[]);
            if (Array.isArray(msg.dmChannels)) setDmChannels(msg.dmChannels as DiscordChannel[]);
            if (msg.gatewayStatus) setGatewayStatus(msg.gatewayStatus as GatewayStatus);
            setGatewayNotice((msg.gatewayNotice as string | null) ?? null);
            if (msg.presence) setPresence(msg.presence as BotPresence);
            break;
          }

          case 'gateway_ready': {
            setGatewayStatus('connected');
            setGatewayNotice((msg.notice as string | null) ?? null);
            if (msg.botUser) setBotUser(msg.botUser as DiscordUser);
            break;
          }

          case 'gateway_status': {
            setGatewayStatus(msg.status as GatewayStatus);
            if (msg.notice !== undefined) setGatewayNotice(msg.notice as string | null);
            break;
          }

          case 'bot_user_updated': {
            if (msg.botUser) setBotUser(msg.botUser as DiscordUser);
            break;
          }

          case 'presence_updated': {
            if (msg.presence) setPresence(msg.presence as BotPresence);
            break;
          }

          case 'guild_upsert': {
            const g = msg.guild as DiscordGuild;
            setGuilds((prev) => {
              const exists = prev.some((item) => item.id === g.id);
              const next = exists
                ? prev.map((item) => (item.id === g.id ? { ...item, ...g } : item))
                : [...prev, g];
              return next.sort((a, b) => a.name.localeCompare(b.name));
            });
            if (g.roles) {
              setGuildRolesMap((prev) => ({ ...prev, [g.id]: g.roles! }));
            }
            break;
          }

          case 'guild_delete': {
            const guildId = msg.guildId as string;
            setGuilds((prev) => prev.filter((g) => g.id !== guildId));
            setActiveGuildId((curr) => (curr === guildId ? null : curr));
            break;
          }

          case 'channel_upsert': {
            const ch = msg.channel as DiscordChannel;
            if (ch.guild_id) {
              setGuildChannelsMap((prev) => {
                const list = prev[ch.guild_id!] || [];
                const exists = list.some((c) => c.id === ch.id);
                const next = exists
                  ? list.map((c) => (c.id === ch.id ? { ...c, ...ch } : c))
                  : [...list, ch];
                return { ...prev, [ch.guild_id!]: next };
              });
            }
            break;
          }

          case 'channel_delete': {
            const channelId = msg.channelId as string;
            const guildId = msg.guildId as string | undefined;
            if (guildId) {
              setGuildChannelsMap((prev) => ({
                ...prev,
                [guildId]: (prev[guildId] || []).filter((c) => c.id !== channelId),
              }));
            }
            setDmChannels((prev) => prev.filter((c) => c.id !== channelId));
            setActiveChannelId((curr) => (curr === channelId ? null : curr));
            break;
          }

          case 'dm_upsert': {
            const ch = msg.channel as DiscordChannel;
            setDmChannels((prev) => {
              const filtered = prev.filter((c) => c.id !== ch.id);
              return [ch, ...filtered];
            });
            break;
          }

          case 'member_upsert': {
            const guildId = msg.guildId as string;
            const member = msg.member as DiscordMember;
            if (!member.user?.id) break;
            setGuildMembersMap((prev) => {
              const list = prev[guildId] || [];
              const exists = list.some((m) => m.user?.id === member.user!.id);
              const next = exists
                ? list.map((m) => (m.user?.id === member.user!.id ? { ...m, ...member } : m))
                : [...list, member];
              return { ...prev, [guildId]: next };
            });
            break;
          }

          case 'message_create': {
            const message = msg.message as DiscordMessage;
            const chId = message.channel_id;
            // Idempotent insert: guard against duplicate message IDs
            setMessagesMap((prev) => {
              const list = prev[chId];
              if (!list) return prev; // Will be fetched when user opens channel
              if (list.some((m) => m.id === message.id)) return prev;
              return { ...prev, [chId]: [...list, message] };
            });

            // Remove sender from typing indicator list
            setTypingMap((prev) => {
              const list = prev[chId];
              if (!list) return prev;
              return { ...prev, [chId]: list.filter((u) => u.userId !== message.author.id) };
            });

            // Mark unread if arriving in another channel
            if (activeChannelRef.current !== chId) {
              setUnreadChannels((prev) => {
                const next = new Set(prev);
                next.add(chId);
                return next;
              });
            }

            // Cache author into guild members if not yet present
            if (message.guild_id && message.author?.id) {
              const gid = message.guild_id;
              setGuildMembersMap((prev) => {
                const list = prev[gid] || [];
                if (list.some((m) => m.user?.id === message.author.id)) return prev;
                const entry: DiscordMember = message.member
                  ? { ...message.member, user: message.author }
                  : { user: message.author, roles: [] };
                return { ...prev, [gid]: [...list, entry] };
              });
            }
            break;
          }

          case 'message_update': {
            const patch = msg.message as Partial<DiscordMessage> & { id: string; channel_id: string };
            setMessagesMap((prev) => {
              const list = prev[patch.channel_id];
              if (!list) return prev;
              return {
                ...prev,
                [patch.channel_id]: list.map((m) => (m.id === patch.id ? { ...m, ...patch } : m)),
              };
            });
            break;
          }

          case 'message_delete': {
            const chId = msg.channelId as string;
            const messageId = msg.messageId as string;
            setMessagesMap((prev) => {
              const list = prev[chId];
              if (!list) return prev;
              return { ...prev, [chId]: list.filter((m) => m.id !== messageId) };
            });
            break;
          }

          case 'reaction_add': {
            const chId = msg.channelId as string;
            const messageId = msg.messageId as string;
            const emoji = msg.emoji as { id: string | null; name: string | null; animated?: boolean };
            const isMe = Boolean(msg.isMe);
            setMessagesMap((prev) => {
              const list = prev[chId];
              if (!list) return prev;
              return {
                ...prev,
                [chId]: list.map((m) => {
                  if (m.id !== messageId) return m;
                  const rxList = [...(m.reactions || [])];
                  const idx = rxList.findIndex(
                    (r) => r.emoji.id === emoji.id && r.emoji.name === emoji.name
                  );
                  if (idx >= 0) {
                    rxList[idx] = {
                      ...rxList[idx],
                      count: rxList[idx].count + 1,
                      me: rxList[idx].me || isMe,
                    };
                  } else {
                    rxList.push({ count: 1, me: isMe, emoji });
                  }
                  return { ...m, reactions: rxList };
                }),
              };
            });
            break;
          }

          case 'reaction_remove': {
            const chId = msg.channelId as string;
            const messageId = msg.messageId as string;
            const emoji = msg.emoji as { id: string | null; name: string | null };
            const isMe = Boolean(msg.isMe);
            setMessagesMap((prev) => {
              const list = prev[chId];
              if (!list) return prev;
              return {
                ...prev,
                [chId]: list.map((m) => {
                  if (m.id !== messageId) return m;
                  const rxList = (m.reactions || [])
                    .map((r) => {
                      if (r.emoji.id === emoji.id && r.emoji.name === emoji.name) {
                        return {
                          ...r,
                          count: r.count - 1,
                          me: isMe ? false : r.me,
                        };
                      }
                      return r;
                    })
                    .filter((r) => r.count > 0);
                  return { ...m, reactions: rxList };
                }),
              };
            });
            break;
          }

          case 'typing_start': {
            const chId = msg.channelId as string;
            const userId = msg.userId as string;
            const username = msg.username as string;
            setTypingMap((prev) => {
              const existing = (prev[chId] || []).filter((u) => u.userId !== userId);
              return {
                ...prev,
                [chId]: [...existing, { userId, username, expiresAt: Date.now() + 8500 }],
              };
            });
            break;
          }

          case 'interaction_click': {
            const ev = msg.event as ButtonClickEvent | undefined;
            if (ev) {
              pushToast(`${ev.username} clicked "${ev.label}"`, 'success');
            }
            break;
          }

          case 'auth_error': {
            pushToast('Session expired. Please reconnect your bot.', 'error');
            handleDisconnect();
            break;
          }

          default:
            break;
        }
      };

      ws.onclose = () => {
        if (!closed) {
          retryTimer = window.setTimeout(connectWs, 2500);
        }
      };
    };

    connectWs();

    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [sessionId]);

  // Load guild channels, roles, and members when switching servers
  useEffect(() => {
    if (!sessionId || !activeGuildId) return;
    setShowServerMenu(false);
    setConfirmLeaveGuild(false);

    let cancelled = false;
    apiFetch<{ guild: DiscordGuild; channels: DiscordChannel[] }>(`/api/guilds/${activeGuildId}`)
      .then((data) => {
        if (cancelled) return;
        setGuildChannelsMap((prev) => ({ ...prev, [activeGuildId]: data.channels }));
        if (data.guild.roles) {
          setGuildRolesMap((prev) => ({ ...prev, [activeGuildId]: data.guild.roles! }));
        }
        // Automatically select the first text channel if none selected in this guild
        setActiveChannelId((curr) => {
          const belongs = data.channels.some((c) => c.id === curr);
          if (belongs) return curr;
          const sorted = data.channels
            .filter((c) => c.type === 0 || c.type === 5)
            .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
          return sorted[0]?.id || null;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          pushToast(err instanceof Error ? err.message : 'Failed to load server channels.', 'error');
        }
      });

    apiFetch<{ members: DiscordMember[]; notice: string | null }>(
      `/api/guilds/${activeGuildId}/members`
    )
      .then((data) => {
        if (cancelled) return;
        setGuildMembersMap((prev) => ({ ...prev, [activeGuildId]: data.members }));
        setMemberNoticeMap((prev) => ({ ...prev, [activeGuildId]: data.notice }));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [sessionId, activeGuildId, apiFetch, pushToast]);

  // Load messages when selecting a channel
  useEffect(() => {
    if (!sessionId || !activeChannelId) return;
    setReplyTo(null);
    setMessagesError(null);
    setShowSearch(false);
    setSearchQuery('');

    // Clear unread indicator
    setUnreadChannels((prev) => {
      if (!prev.has(activeChannelId)) return prev;
      const next = new Set(prev);
      next.delete(activeChannelId);
      return next;
    });

    if (messagesMap[activeChannelId]) {
      requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView());
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    apiFetch<DiscordMessage[]>(`/api/channels/${activeChannelId}/messages?limit=50`)
      .then((list) => {
        if (cancelled) return;
        setMessagesMap((prev) => ({ ...prev, [activeChannelId]: list }));
        setHasMoreMap((prev) => ({ ...prev, [activeChannelId]: list.length >= 50 }));
        requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView());
      })
      .catch((err) => {
        if (!cancelled) {
          setMessagesError(err instanceof Error ? err.message : 'Unable to load messages.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId, activeChannelId, apiFetch]);

  // Auto-scroll when new message arrives in current channel (only if near bottom)
  const activeMessages = activeChannelId ? messagesMap[activeChannelId] || [] : [];
  const lastMessageId = activeMessages[activeMessages.length - 1]?.id;
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !lastMessageId) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 220) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [lastMessageId]);

  const handleLoadOlder = async () => {
    if (!activeChannelId || loadingOlder) return;
    const oldest = messagesMap[activeChannelId]?.[0];
    if (!oldest) return;
    const container = scrollContainerRef.current;
    const prevHeight = container?.scrollHeight || 0;

    setLoadingOlder(true);
    try {
      const older = await apiFetch<DiscordMessage[]>(
        `/api/channels/${activeChannelId}/messages?limit=50&before=${oldest.id}`
      );
      setMessagesMap((prev) => {
        const curr = prev[activeChannelId] || [];
        const existingIds = new Set(curr.map((m) => m.id));
        const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
        return { ...prev, [activeChannelId]: [...uniqueOlder, ...curr] };
      });
      setHasMoreMap((prev) => ({ ...prev, [activeChannelId]: older.length >= 50 }));
      requestAnimationFrame(() => {
        if (container) {
          container.scrollTop = container.scrollHeight - prevHeight;
        }
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load older messages.', 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  // Derived active objects
  const activeGuild = activeGuildId ? guilds.find((g) => g.id === activeGuildId) || null : null;
  const activeGuildChannels = activeGuildId ? guildChannelsMap[activeGuildId] || [] : [];
  const activeRoles = activeGuildId ? guildRolesMap[activeGuildId] || [] : [];
  const activeMembers = activeGuildId ? guildMembersMap[activeGuildId] || [] : [];

  const activeChannel = useMemo(() => {
    if (!activeChannelId) return null;
    if (activeGuildId) {
      return activeGuildChannels.find((c) => c.id === activeChannelId) || null;
    }
    return dmChannels.find((c) => c.id === activeChannelId) || null;
  }, [activeChannelId, activeGuildId, activeGuildChannels, dmChannels]);

  const usersMap = useMemo(() => {
    const map = new Map<string, DiscordUser>();
    if (botUser) map.set(botUser.id, botUser);
    for (const m of activeMembers) {
      if (m.user) map.set(m.user.id, m.user);
    }
    for (const msg of activeMessages) {
      if (msg.author) map.set(msg.author.id, msg.author);
      for (const u of msg.mentions || []) map.set(u.id, u);
    }
    for (const dm of dmChannels) {
      for (const u of dm.recipients || []) map.set(u.id, u);
    }
    return map;
  }, [botUser, activeMembers, activeMessages, dmChannels]);

  const membersByUserId = useMemo(() => {
    const map = new Map<string, DiscordMember>();
    for (const m of activeMembers) {
      if (m.user?.id) map.set(m.user.id, m);
    }
    return map;
  }, [activeMembers]);

  const rolesMap = useMemo(() => new Map(activeRoles.map((r) => [r.id, r])), [activeRoles]);

  const channelsMap = useMemo(
    () => new Map(activeGuildChannels.map((c) => [c.id, c])),
    [activeGuildChannels]
  );

  // Organize guild channels into categories
  const categorizedChannels = useMemo(() => {
    const categories = activeGuildChannels
      .filter((c) => c.type === 4)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const visible = activeGuildChannels
      .filter((c) => c.type === 0 || c.type === 5 || c.type === 2)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

    const uncategorized = visible.filter((c) => !c.parent_id);
    const groups = categories
      .map((cat) => ({
        id: cat.id,
        name: cat.name || 'Category',
        channels: visible.filter((c) => c.parent_id === cat.id),
      }))
      .filter((g) => g.channels.length > 0);

    return { uncategorized, groups };
  }, [activeGuildChannels]);

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeMessages;
    return activeMessages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        getDisplayName(m.author, m.member).toLowerCase().includes(q) ||
        m.attachments.some((a) => a.filename.toLowerCase().includes(q))
    );
  }, [activeMessages, searchQuery]);

  // Add attachment files with validation
  const handleAddFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      setAttachments((prev) => {
        const remaining = 10 - prev.length;
        if (remaining <= 0) {
          pushToast('You can attach up to 10 files per message.', 'error');
          return prev;
        }
        const next = [...prev];
        for (const file of list.slice(0, remaining)) {
          if (file.size > 10 * 1024 * 1024) {
            pushToast(`${file.name} exceeds the 10 MB upload limit.`, 'error');
            continue;
          }
          const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
          next.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            file,
            previewUrl,
            spoiler: false,
          });
        }
        return next;
      });
    },
    [pushToast]
  );

  const handleRemoveAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const handleToggleSpoiler = useCallback((id: string) => {
    setAttachments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, spoiler: !a.spoiler } : a))
    );
  }, []);

  // Keep latest reply/attachment refs for stable send callback
  const replyToRef = useRef<DiscordMessage | null>(replyTo);
  replyToRef.current = replyTo;
  const pingReplyRef = useRef<boolean>(pingRepliedUser);
  pingReplyRef.current = pingRepliedUser;
  const attachmentsRef = useRef<PendingAttachment[]>(attachments);
  attachmentsRef.current = attachments;

  // Send message (text + reply + mentions + embeds + poll + buttons + silent + tts + attachments)
  const handleSendMessage = useCallback(
    async (content: string, extras?: SendMessageExtras): Promise<boolean> => {
      const chId = activeChannelRef.current;
      if (!chId) return false;
      const currentAttachments = attachmentsRef.current;
      const currentReplyTo = replyToRef.current;
      const currentPingReply = pingReplyRef.current;
      const embedDraft = extras?.embed;

      const embeds =
        embedDraft &&
        (embedDraft.title.trim() ||
          embedDraft.description.trim() ||
          embedDraft.imageUrl.trim() ||
          embedDraft.footer.trim())
          ? [
              {
                title: embedDraft.title.trim() || undefined,
                description: embedDraft.description.trim() || undefined,
                color: hexToIntColor(embedDraft.color),
                image: embedDraft.imageUrl.trim() ? { url: embedDraft.imageUrl.trim() } : undefined,
                footer: embedDraft.footer.trim() ? { text: embedDraft.footer.trim() } : undefined,
              },
            ]
          : undefined;

      setSending(true);
      try {
        const payload = {
          content,
          replyToMessageId: currentReplyTo?.id,
          pingRepliedUser: currentPingReply,
          embeds,
          poll: extras?.poll || undefined,
          buttons: extras?.buttons?.map((b) => ({
            label: b.label,
            style: b.style,
            url: b.url,
            replyText: b.replyText,
          })),
          tts: Boolean(extras?.tts),
          silent: Boolean(extras?.silent),
          spoilerFlags: currentAttachments.map((a) => a.spoiler),
        };

        let sent: DiscordMessage;
        if (currentAttachments.length > 0) {
          const form = new FormData();
          form.append('payload_json', JSON.stringify(payload));
          currentAttachments.forEach((a) => form.append('files', a.file, a.file.name));
          sent = await apiFetch<DiscordMessage>(`/api/channels/${chId}/messages`, {
            method: 'POST',
            body: form,
          });
        } else {
          sent = await apiFetch<DiscordMessage>(`/api/channels/${chId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
        }

        // Idempotent optimistic reconciliation (in case Gateway already delivered it)
        setMessagesMap((prev) => {
          const curr = prev[chId] || [];
          if (curr.some((m) => m.id === sent.id)) return prev;
          return { ...prev, [chId]: [...curr, sent] };
        });
        setReplyTo(null);
        setAttachments((prev) => {
          prev.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
          return [];
        });
        requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
        return true;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
        return false;
      } finally {
        setSending(false);
      }
    },
    [apiFetch, pushToast]
  );

  const handleEditMessage = useCallback(
    async (messageId: string, content: string) => {
      const chId = activeChannelRef.current;
      if (!chId) return;
      try {
        const updated = await apiFetch<DiscordMessage>(
          `/api/channels/${chId}/messages/${messageId}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content }),
          }
        );
        setMessagesMap((prev) => ({
          ...prev,
          [chId]: (prev[chId] || []).map((m) =>
            m.id === messageId ? { ...m, ...updated } : m
          ),
        }));
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not edit message.', 'error');
      }
    },
    [apiFetch, pushToast]
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      const chId = activeChannelRef.current;
      if (!chId) return;
      try {
        await apiFetch(`/api/channels/${chId}/messages/${messageId}`, {
          method: 'DELETE',
        });
        setMessagesMap((prev) => ({
          ...prev,
          [chId]: (prev[chId] || []).filter((m) => m.id !== messageId),
        }));
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not delete message.', 'error');
      }
    },
    [apiFetch, pushToast]
  );

  const handleToggleReaction = useCallback(
    async (messageId: string, emoji: string, hasReacted: boolean) => {
      const chId = activeChannelRef.current;
      if (!chId) return;
      try {
        await apiFetch(
          `/api/channels/${chId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
          { method: hasReacted ? 'DELETE' : 'PUT' }
        );
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not update reaction.', 'error');
      }
    },
    [apiFetch, pushToast]
  );

  const handleTogglePin = useCallback(
    async (messageId: string, isPinned: boolean) => {
      const chId = activeChannelRef.current;
      if (!chId) return;
      try {
        await apiFetch(`/api/channels/${chId}/pins/${messageId}`, {
          method: isPinned ? 'DELETE' : 'PUT',
        });
        setMessagesMap((prev) => ({
          ...prev,
          [chId]: (prev[chId] || []).map((m) =>
            m.id === messageId ? { ...m, pinned: !isPinned } : m
          ),
        }));
        pushToast(isPinned ? 'Message unpinned.' : 'Message pinned.', 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not update pin state.', 'error');
      }
    },
    [apiFetch, pushToast]
  );

  const handleTyping = useCallback(() => {
    const chId = activeChannelRef.current;
    if (!chId || !sessionId) return;
    fetch(`/api/channels/${chId}/typing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessionId}` },
    }).catch(() => {});
  }, [sessionId]);

  const handleMentionUser = useCallback((userId: string) => {
    if (!activeChannelRef.current) return;
    composerRef.current?.insertText(`<@${userId}> `);
  }, []);

  const handleOpenDm = useCallback(
    async (userId: string) => {
      const channel = await apiFetch<DiscordChannel>('/api/dms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientId: userId }),
      });
      setDmChannels((prev) => [channel, ...prev.filter((c) => c.id !== channel.id)]);
      setActiveGuildId(null);
      setActiveChannelId(channel.id);
      setShowMobileNav(false);
    },
    [apiFetch]
  );

  const handleUpdateProfile = useCallback(
    async (payload: { username?: string; avatar?: string | null }) => {
      const updated = await apiFetch<DiscordUser>('/api/bot/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      setBotUser(updated);
    },
    [apiFetch]
  );

  const handleUpdatePresence = useCallback(
    async (next: BotPresence) => {
      const updated = await apiFetch<BotPresence>('/api/bot/presence', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      setPresence(updated);
    },
    [apiFetch]
  );

  const handleUpdateGuildNick = useCallback(
    async (guildId: string, nick: string | null) => {
      await apiFetch(`/api/guilds/${guildId}/nick`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nick }),
      });
    },
    [apiFetch]
  );

  const handleLeaveGuild = useCallback(
    async (guildId: string) => {
      try {
        await apiFetch(`/api/guilds/${guildId}`, { method: 'DELETE' });
        setGuilds((prev) => prev.filter((g) => g.id !== guildId));
        setActiveGuildId(null);
        setActiveChannelId(null);
        setShowServerMenu(false);
        setConfirmLeaveGuild(false);
        pushToast('Bot left the server.', 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to leave server.', 'error');
      }
    },
    [apiFetch, pushToast]
  );

  const handleCopyId = useCallback(
    (id: string) => {
      navigator.clipboard.writeText(id).then(() => {
        pushToast('ID copied to clipboard.', 'success');
      });
    },
    [pushToast]
  );

  const handleReplyMessage = useCallback((m: DiscordMessage) => {
    setReplyTo(m);
    setPingRepliedUser(true);
    composerRef.current?.focus();
  }, []);

  const handleSelectChannelById = useCallback((chId: string) => {
    setActiveChannelId(chId);
  }, []);

  const handlePreviewImage = useCallback((url: string, filename: string) => {
    setLightboxImage({ url, filename });
  }, []);

  const handleTogglePingReply = useCallback(() => {
    setPingRepliedUser((v) => !v);
  }, []);

  const handleCancelReply = useCallback(() => {
    setReplyTo(null);
  }, []);

  const handleToggleAutoTyping = useCallback(() => {
    setAutoTyping((v) => !v);
  }, []);

  const handleOpenVoiceModal = useCallback(() => {
    setShowVoiceModal(true);
  }, []);

  const handleVoiceMessageSent = useCallback((sent: DiscordMessage) => {
    const chId = sent.channel_id || activeChannelRef.current;
    if (!chId) return;
    setMessagesMap((prev) => {
      const curr = prev[chId] || [];
      if (curr.some((m) => m.id === sent.id)) return prev;
      return { ...prev, [chId]: [...curr, sent] };
    });
    setReplyTo(null);
    requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
  }, []);

  const handleJumpToMessage = useCallback(
    (messageId: string) => {
      const el = document.getElementById(`msg-${messageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedMsgId(messageId);
        setTimeout(() => setHighlightedMsgId(null), 1800);
      } else {
        pushToast('Referenced message is older than loaded history.');
      }
    },
    [pushToast]
  );

  // Drag-and-drop file handlers for the chat pane
  const onDragEnter = (e: React.DragEvent) => {
    if (!activeChannelId) return;
    e.preventDefault();
    dragDepthRef.current++;
    if (e.dataTransfer.types.includes('Files')) setDraggingFiles(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDraggingFiles(false);
  };

  const onDragOver = (e: React.DragEvent) => {
    if (activeChannelId) e.preventDefault();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDraggingFiles(false);
    if (activeChannelId && e.dataTransfer.files?.length) {
      handleAddFiles(e.dataTransfer.files);
    }
  };

  // Show LoginScreen when not connected
  if (!sessionId || !botUser) {
    return (
      <LoginScreen
        hasEnvBotToken={hasEnvBotToken}
        isConnecting={isConnecting}
        error={loginError}
        onConnect={handleConnect}
      />
    );
  }

  const activeChannelName = activeChannel
    ? activeGuildId
      ? `#${activeChannel.name || 'channel'}`
      : getDisplayName(activeChannel.recipients?.[0])
    : 'Select a channel';

  const activeTypingUsers = activeChannelId ? typingMap[activeChannelId] || [] : [];
  const currentGuildNick = activeGuildId ? membersByUserId.get(botUser.id)?.nick ?? null : null;
  const botStatusText = presence.activityName
    ? `${getActivityPrefix(presence.activityType)} ${presence.activityName}`.trim()
    : getStatusLabel(presence.status);

  const renderChannelButton = (channel: DiscordChannel) => {
    const isActive = channel.id === activeChannelId;
    const isUnread = unreadChannels.has(channel.id);
    const Icon = channel.type === 5 ? Megaphone : channel.type === 2 ? Volume2 : Hash;
    return (
      <button
        key={channel.id}
        type="button"
        onClick={() => {
          setActiveChannelId(channel.id);
          setShowMobileNav(false);
        }}
        className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm transition-colors cursor-pointer ${
          isActive
            ? 'bg-white/[0.1] text-white font-medium'
            : isUnread
            ? 'text-white font-medium hover:bg-white/[0.05]'
            : 'text-[#949BA4] hover:text-[#DBDEE1] hover:bg-white/[0.04]'
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[#80848E]'}`} />
        <span className="truncate flex-1 text-left">{channel.name || 'channel'}</span>
        {isUnread && !isActive && <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />}
      </button>
    );
  };

  const sidebarContent = (
    <div className="flex h-full shrink-0">
      {/* Far-left Server Rail */}
      <nav
        aria-label="Servers"
        className="w-[70px] shrink-0 bg-[#141519] flex flex-col items-center py-3 gap-2 overflow-y-auto scrollbar-none border-r border-white/[0.04]"
      >
        {/* DMs button */}
        <div className="relative flex items-center justify-center w-full">
          <span
            className={`absolute left-0 w-1 rounded-r-full bg-white transition-all duration-150 ${
              activeGuildId === null ? 'h-9 opacity-100' : 'h-5 opacity-0'
            }`}
          />
          <button
            type="button"
            title="Direct Messages"
            aria-label="Direct Messages"
            onClick={() => {
              setActiveGuildId(null);
              if (dmChannels.length > 0 && !dmChannels.some((c) => c.id === activeChannelId)) {
                setActiveChannelId(dmChannels[0].id);
              }
            }}
            className={`w-12 h-12 flex items-center justify-center transition-all duration-150 cursor-pointer ${
              activeGuildId === null
                ? 'rounded-2xl bg-[#5865F2] text-white'
                : 'rounded-full hover:rounded-2xl bg-[#292C35] hover:bg-[#5865F2] text-[#DBDEE1] hover:text-white'
            }`}
          >
            <MessageCircle className="w-5 h-5" />
          </button>
        </div>

        <div className="w-8 h-px bg-white/[0.09] my-1 shrink-0" />

        {guilds.map((guild) => {
          const hasUnread = (guildChannelsMap[guild.id] || []).some((c) =>
            unreadChannels.has(c.id)
          );
          return (
            <ServerIcon
              key={guild.id}
              guild={guild}
              active={activeGuildId === guild.id}
              unread={hasUnread}
              onClick={() => {
                setActiveGuildId(guild.id);
              }}
            />
          );
        })}
      </nav>

      {/* Channels / DMs Column */}
      <aside className="w-60 shrink-0 bg-[#1B1D23] flex flex-col border-r border-white/[0.06]">
        {/* Header */}
        {activeGuild ? (
          <div className="relative h-12 px-3.5 flex items-center justify-between border-b border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setShowServerMenu((v) => !v);
                setConfirmLeaveGuild(false);
              }}
              className="flex items-center justify-between w-full min-w-0 gap-2 text-left cursor-pointer group"
            >
              <span className="font-display text-[14.5px] font-semibold text-[#F2F3F5] truncate">
                {activeGuild.name}
              </span>
              <ChevronDown className="w-4 h-4 text-[#949BA4] group-hover:text-white shrink-0" />
            </button>

            {showServerMenu && (
              <div className="absolute top-12 left-2 right-2 bg-[#141519] border border-white/[0.09] rounded-xl p-1.5 shadow-xl z-30 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowServerMenu(false);
                    setShowProfileModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#DBDEE1] hover:bg-[#5865F2] hover:text-white transition-colors cursor-pointer"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  Edit Server Nickname
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(getInviteUrl(botUser.id));
                    pushToast('Bot invite link copied.', 'success');
                    setShowServerMenu(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#DBDEE1] hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Copy Invite Link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCopyId(activeGuild.id);
                    setShowServerMenu(false);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#DBDEE1] hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Server ID
                </button>
                <div className="h-px bg-white/[0.07] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    if (confirmLeaveGuild) handleLeaveGuild(activeGuild.id);
                    else setConfirmLeaveGuild(true);
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    confirmLeaveGuild
                      ? 'bg-[#F23F43] text-white'
                      : 'text-[#F23F43] hover:bg-[#F23F43]/15'
                  }`}
                >
                  <DoorOpen className="w-3.5 h-3.5" />
                  {confirmLeaveGuild ? 'Confirm Leave Server' : 'Leave Server'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="h-12 px-3.5 flex items-center justify-between border-b border-white/[0.06]">
            <span className="font-display text-[14.5px] font-semibold text-[#F2F3F5]">
              Direct Messages
            </span>
            <button
              type="button"
              onClick={() => setShowOpenDmModal(true)}
              title="Start new DM"
              className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* List area */}
        <div className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          {activeGuild ? (
            activeGuildChannels.length === 0 ? (
              <div className="px-2 py-6 text-center text-xs text-[#80848E]">
                Loading channels...
              </div>
            ) : (
              <>
                {categorizedChannels.uncategorized.length > 0 && (
                  <div className="space-y-0.5">
                    {categorizedChannels.uncategorized.map(renderChannelButton)}
                  </div>
                )}

                {categorizedChannels.groups.map((group) => {
                  const collapsed = collapsedCategories.has(group.id);
                  return (
                    <div key={group.id} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCollapsedCategories((prev) => {
                            const next = new Set(prev);
                            if (next.has(group.id)) next.delete(group.id);
                            else next.add(group.id);
                            return next;
                          });
                        }}
                        className="w-full flex items-center gap-1 px-1.5 py-1 text-[11px] font-semibold text-[#80848E] hover:text-[#DBDEE1] transition-colors cursor-pointer"
                      >
                        {collapsed ? (
                          <ChevronRight className="w-3 h-3 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">{group.name}</span>
                      </button>
                      {!collapsed && group.channels.map(renderChannelButton)}
                    </div>
                  );
                })}
              </>
            )
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setShowOpenDmModal(true)}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 mb-2 rounded-lg bg-[#292C35] hover:bg-[#323642] text-xs font-medium text-[#F2F3F5] transition-colors cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                Open DM by User ID
              </button>

              {dmChannels.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs leading-relaxed text-[#80848E]">
                  No active DM threads yet. Open a DM with a user ID or click a member inside any server.
                </p>
              ) : (
                dmChannels.map((dm) => {
                  const recipient = dm.recipients?.[0];
                  const isActive = dm.id === activeChannelId;
                  const isUnread = unreadChannels.has(dm.id);
                  return (
                    <button
                      key={dm.id}
                      type="button"
                      onClick={() => {
                        setActiveChannelId(dm.id);
                        setShowMobileNav(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-white/[0.1] text-white'
                          : 'text-[#B5BAC1] hover:bg-white/[0.04] hover:text-white'
                      }`}
                    >
                      <Avatar user={recipient} size={30} />
                      <div className="min-w-0 flex-1">
                        <div className={`text-sm truncate ${isUnread && !isActive ? 'font-semibold text-white' : ''}`}>
                          {getDisplayName(recipient)}
                        </div>
                        {recipient && (
                          <div className="text-[11px] text-[#80848E] truncate">
                            @{recipient.username}
                          </div>
                        )}
                      </div>
                      {isUnread && !isActive && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Bottom Bot Account Dock */}
        <div className="p-2.5 bg-[#141519]/90 border-t border-white/[0.06] flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowProfileModal(true)}
            title="Edit bot profile and status"
            className="flex-1 min-w-0 flex items-center gap-2.5 p-1 rounded-lg hover:bg-white/[0.06] transition-colors text-left cursor-pointer"
          >
            <Avatar
              user={botUser}
              size={34}
              status={presence.status}
              statusRingColor="#141519"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[#F2F3F5] truncate leading-tight">
                {currentGuildNick || botUser.username}
              </div>
              <div className="text-[11px] text-[#80848E] truncate leading-tight mt-0.5">
                {botStatusText}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowProfileModal(true)}
            title="Edit avatar, username & status"
            className="p-2 rounded-lg text-[#949BA4] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            title="Disconnect bot"
            className="p-2 rounded-lg text-[#949BA4] hover:text-[#F23F43] hover:bg-[#F23F43]/12 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>
    </div>
  );

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#22242B] text-[#F2F3F5]">
      {/* Desktop sidebar */}
      <div className="hidden md:flex h-full shrink-0">{sidebarContent}</div>

      {/* Mobile slide-over drawer */}
      {showMobileNav && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setShowMobileNav(false)} />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Chat Canvas */}
      <main
        className="flex-1 min-w-0 flex flex-col h-full bg-[#22242B] relative"
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        {/* Drag-and-drop overlay */}
        {draggingFiles && (
          <div className="absolute inset-0 z-40 bg-[#5865F2]/20 backdrop-blur-[2px] border-2 border-dashed border-[#5865F2] flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Upload className="w-10 h-10 text-white" />
            <div className="font-display text-lg font-semibold text-white">
              Drop files to upload to {activeChannelName}
            </div>
            <div className="text-sm text-white/80">Up to 10 files · 10 MB each</div>
          </div>
        )}

        {/* Top Channel Header */}
        <header className="h-12 px-4 shrink-0 border-b border-white/[0.06] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setShowMobileNav(true)}
              aria-label="Open navigation"
              className="md:hidden p-1.5 -ml-1.5 rounded-md text-[#B5BAC1] hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            {activeChannel ? (
              <div className="flex items-center gap-2 min-w-0">
                {activeGuildId ? (
                  <Hash className="w-4.5 h-4.5 text-[#80848E] shrink-0" />
                ) : (
                  <Avatar user={activeChannel.recipients?.[0]} size={24} />
                )}
                <h1 className="font-display text-[15px] font-semibold text-[#F2F3F5] truncate whitespace-nowrap">
                  {activeGuildId
                    ? activeChannel.name || 'channel'
                    : getDisplayName(activeChannel.recipients?.[0])}
                </h1>
                {activeChannel.topic && (
                  <>
                    <span className="hidden lg:inline h-4 w-px bg-white/[0.1] shrink-0" />
                    <span className="hidden lg:inline text-xs text-[#949BA4] truncate">
                      {activeChannel.topic}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <span className="font-display text-[15px] font-semibold text-[#949BA4]">
                BotDeck
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />

            {gatewayStatus !== 'connected' && (
              <span className="text-xs text-[#F0B232] mr-1 whitespace-nowrap">
                {gatewayStatus === 'reconnecting'
                  ? 'Reconnecting'
                  : gatewayStatus === 'connecting'
                  ? 'Connecting'
                  : 'Offline'}
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowComputer(true)}
              title="Open Bot Computer"
              aria-label="Open Bot Computer"
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                showComputer
                  ? 'bg-[#5865F2]/25 text-[#C9CDFB]'
                  : 'text-[#B5BAC1] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <Monitor className="w-4 h-4" />
            </button>

            {activeChannel && (
              <button
                type="button"
                onClick={() => {
                  setShowSearch((v) => !v);
                  if (showSearch) setSearchQuery('');
                }}
                title="Filter messages"
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  showSearch
                    ? 'bg-white/[0.1] text-white'
                    : 'text-[#B5BAC1] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>
            )}

            {activeGuild && (
              <button
                type="button"
                onClick={() => setShowMembers((v) => !v)}
                title="Toggle member list"
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  showMembers
                    ? 'bg-white/[0.1] text-white'
                    : 'text-[#B5BAC1] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Users className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Optional intent / gateway notice banner */}
        {gatewayNotice && (
          <div className="px-4 py-2 bg-[#F0B232]/12 border-b border-[#F0B232]/25 flex items-center justify-between gap-3 text-xs text-[#F8D06B]">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{gatewayNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setGatewayNotice(null)}
              aria-label="Dismiss notice"
              className="p-0.5 rounded hover:bg-white/10 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Inline Message Filter Bar */}
        {showSearch && (
          <div className="px-4 py-2 border-b border-white/[0.06] bg-[#1B1D23]/60 flex items-center gap-2">
            <Search className="w-4 h-4 text-[#80848E]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter loaded messages..."
              className="flex-1 bg-transparent text-sm text-[#F2F3F5] placeholder:text-[#80848E] focus:outline-none"
            />
            {searchQuery && (
              <span className="text-xs text-[#949BA4] font-mono tabular-nums">
                {filteredMessages.length} matches
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setShowSearch(false);
              }}
              className="p-1 text-[#949BA4] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Message Timeline */}
        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
            const shouldShow = dist > 450;
            setShowScrollBottom((prev) => (prev === shouldShow ? prev : shouldShow));
          }}
          className="flex-1 overflow-y-auto relative"
          style={{ contain: 'layout style' }}
        >
          {!activeChannel ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-[#292C35] flex items-center justify-center text-[#949BA4]">
                <MessageCircle className="w-7 h-7" />
              </div>
              <h2 className="font-display text-lg font-semibold text-[#F2F3F5]">
                {activeGuildId ? 'Choose a channel' : 'Pick a conversation'}
              </h2>
              <p className="text-sm text-[#949BA4] max-w-sm">
                {activeGuildId
                  ? 'Select any text channel from the left sidebar to read messages and chat as your bot.'
                  : 'Open a DM using a Discord User ID or choose a server from the rail on the left.'}
              </p>
              {!activeGuildId && (
                <button
                  type="button"
                  onClick={() => setShowOpenDmModal(true)}
                  className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                  Start Direct Message
                </button>
              )}
            </div>
          ) : loadingMessages ? (
            <div className="p-6 space-y-5">
              {[...Array(6)].map((_, idx) => (
                <div key={idx} className="flex gap-3.5 animate-pulse">
                  <div className="w-10 h-10 rounded-full bg-white/[0.06] shrink-0" />
                  <div className="space-y-2 flex-1 max-w-md pt-1">
                    <div className="h-3.5 w-32 bg-white/[0.08] rounded" />
                    <div className="h-3.5 w-full bg-white/[0.05] rounded" />
                    {idx % 2 === 0 && <div className="h-3.5 w-2/3 bg-white/[0.04] rounded" />}
                  </div>
                </div>
              ))}
            </div>
          ) : messagesError ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-2">
              <AlertTriangle className="w-7 h-7 text-[#F23F43]" />
              <div className="text-sm font-medium text-[#F2F3F5]">Couldn’t load messages</div>
              <p className="text-xs text-[#949BA4] max-w-sm">{messagesError}</p>
            </div>
          ) : (
            <div className="py-4">
              {/* Load older messages */}
              {hasMoreMap[activeChannel.id] && !searchQuery && (
                <div className="flex justify-center pb-3">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={handleLoadOlder}
                    className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#1B1D23] hover:bg-[#292C35] text-xs font-medium text-[#DBDEE1] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {loadingOlder && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Load older messages
                  </button>
                </div>
              )}

              {/* Welcome header when at start of channel */}
              {!hasMoreMap[activeChannel.id] && !searchQuery && (
                <div className="px-4 pt-6 pb-5 mb-2 border-b border-white/[0.06] space-y-1.5">
                  {activeGuildId ? (
                    <div className="w-14 h-14 rounded-full bg-[#292C35] flex items-center justify-center text-[#F2F3F5] mb-3">
                      <Hash className="w-7 h-7" />
                    </div>
                  ) : (
                    <div className="mb-3">
                      <Avatar user={activeChannel.recipients?.[0]} size={56} />
                    </div>
                  )}
                  <h2 className="font-display text-2xl font-bold text-[#F2F3F5]">
                    {activeGuildId
                      ? `Welcome to #${activeChannel.name || 'channel'}`
                      : getDisplayName(activeChannel.recipients?.[0])}
                  </h2>
                  <p className="text-sm text-[#949BA4]">
                    {activeGuildId
                      ? activeChannel.topic || `This is the start of #${activeChannel.name || 'channel'}.`
                      : `This is the beginning of your direct message history as ${botUser.username}.`}
                  </p>
                </div>
              )}

              {filteredMessages.length === 0 ? (
                <div className="px-4 py-12 text-center text-sm text-[#80848E]">
                  {searchQuery ? 'No messages match that filter.' : 'No messages yet. Say hello!'}
                </div>
              ) : (
                filteredMessages.map((msg, idx) => {
                  const prev = filteredMessages[idx - 1];
                  const showDateDivider =
                    !prev ||
                    formatDateDivider(prev.timestamp) !== formatDateDivider(msg.timestamp);
                  const grouped = !showDateDivider && shouldGroupMessages(prev, msg);

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateDivider && (
                        <div className="my-4 px-4 flex items-center gap-3">
                          <span className="flex-1 h-px bg-white/[0.07]" />
                          <span className="text-[11px] font-medium text-[#80848E] tabular-nums">
                            {formatDateDivider(msg.timestamp)}
                          </span>
                          <span className="flex-1 h-px bg-white/[0.07]" />
                        </div>
                      )}
                      <MessageRow
                        message={msg}
                        grouped={grouped}
                        isOwnMessage={msg.author.id === botUser.id}
                        highlighted={highlightedMsgId === msg.id}
                        botUserId={botUser.id}
                        member={membersByUserId.get(msg.author.id) || msg.member}
                        roles={activeRoles}
                        usersMap={usersMap}
                        rolesMap={rolesMap}
                        channelsMap={channelsMap}
                        onReply={handleReplyMessage}
                        onEdit={handleEditMessage}
                        onDelete={handleDeleteMessage}
                        onToggleReaction={handleToggleReaction}
                        onTogglePin={handleTogglePin}
                        onSelectChannel={handleSelectChannelById}
                        onMentionUser={handleMentionUser}
                        onJumpToMessage={handleJumpToMessage}
                        onCopyId={handleCopyId}
                        onPreviewImage={handlePreviewImage}
                      />
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Scroll to bottom button */}
        {showScrollBottom && activeChannel && (
          <button
            type="button"
            onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
            className="absolute bottom-28 right-6 w-9 h-9 rounded-full bg-[#1B1D23] hover:bg-[#5865F2] border border-white/[0.1] text-[#F2F3F5] flex items-center justify-center shadow-lg transition-colors cursor-pointer z-20"
            title="Jump to latest"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
        )}

        {/* Live typing indicators */}
        {activeChannel && activeTypingUsers.length > 0 && (
          <div className="px-5 h-5 flex items-center text-xs text-[#B5BAC1] shrink-0">
            <span className="font-semibold text-[#F2F3F5] mr-1">
              {activeTypingUsers.map((u) => u.username).join(', ')}
            </span>
            {activeTypingUsers.length === 1 ? 'is typing...' : 'are typing...'}
          </div>
        )}

        {/* Composer */}
        {activeChannel && (
          <MessageComposer
            ref={composerRef}
            channelId={activeChannel.id}
            channelLabel={activeChannelName}
            replyTo={replyTo}
            pingRepliedUser={pingRepliedUser}
            onTogglePingReply={handleTogglePingReply}
            onCancelReply={handleCancelReply}
            attachments={attachments}
            onAddFiles={handleAddFiles}
            onRemoveAttachment={handleRemoveAttachment}
            onToggleSpoiler={handleToggleSpoiler}
            members={activeMembers}
            roles={activeRoles}
            channels={activeGuildChannels}
            sending={sending}
            onSend={handleSendMessage}
            onTyping={handleTyping}
            autoTyping={autoTyping}
            onToggleAutoTyping={handleToggleAutoTyping}
            onOpenVoiceModal={handleOpenVoiceModal}
          />
        )}
      </main>

      {/* Right Member Sidebar (desktop inline, mobile overlay) */}
      {activeGuild && showMembers && (
        <>
          <div className="hidden lg:flex h-full shrink-0">
            <MemberSidebar
              members={activeMembers}
              roles={activeRoles}
              botUserId={botUser.id}
              notice={memberNoticeMap[activeGuild.id] || null}
              onMentionUser={handleMentionUser}
              onOpenDm={handleOpenDm}
              onCopyId={handleCopyId}
            />
          </div>
          <div className="fixed inset-0 z-40 lg:hidden flex justify-end">
            <div className="fixed inset-0 bg-black/60" onClick={() => setShowMembers(false)} />
            <div className="relative z-10 h-full">
              <MemberSidebar
                members={activeMembers}
                roles={activeRoles}
                botUserId={botUser.id}
                notice={memberNoticeMap[activeGuild.id] || null}
                onMentionUser={handleMentionUser}
                onOpenDm={handleOpenDm}
                onCopyId={handleCopyId}
                onCloseMobile={() => setShowMembers(false)}
              />
            </div>
          </div>
        </>
      )}

      {/* Bot Profile & Status Modal */}
      {showProfileModal && (
        <BotProfileModal
          botUser={botUser}
          presence={presence}
          activeGuild={activeGuild}
          currentGuildNick={currentGuildNick}
          onClose={() => setShowProfileModal(false)}
          onUpdateProfile={handleUpdateProfile}
          onUpdatePresence={handleUpdatePresence}
          onUpdateGuildNick={handleUpdateGuildNick}
          onToast={(msg, type) => pushToast(msg, type || 'info')}
        />
      )}

      {/* Start DM Modal */}
      {showOpenDmModal && (
        <OpenDmModal
          onClose={() => setShowOpenDmModal(false)}
          onOpenDm={handleOpenDm}
        />
      )}

      {/* Voice Message Studio Modal */}
      {showVoiceModal && activeChannel && (
        <VoiceMessageModal
          sessionId={sessionId}
          channelId={activeChannel.id}
          channelLabel={activeChannelName}
          replyTo={replyTo}
          pingRepliedUser={pingRepliedUser}
          onClose={() => setShowVoiceModal(false)}
          onMessageSent={handleVoiceMessageSent}
          onToast={pushToast}
        />
      )}

      {/* Bot Computer Digital Desktop */}
      {showComputer && (
        <BotComputerModal
          sessionId={sessionId}
          botUser={botUser}
          presence={presence}
          guilds={guilds}
          dmChannels={dmChannels}
          activeGuild={activeGuild}
          activeChannel={activeChannel}
          activeChannelName={activeChannelName}
          activeMessages={activeMessages}
          onClose={() => setShowComputer(false)}
          onSelectGuild={(guildId) => setActiveGuildId(guildId)}
          onSelectDm={(channelId) => {
            setActiveGuildId(null);
            setActiveChannelId(channelId);
          }}
          onSendMessage={(text) => handleSendMessage(text)}
          onInsertIntoComposer={(text) => composerRef.current?.insertText(text)}
          onUpdatePresence={handleUpdatePresence}
          onUpdateGuildNick={handleUpdateGuildNick}
          onOpenVoiceStudio={() => setShowVoiceModal(true)}
          onOpenBotSettings={() => setShowProfileModal(true)}
          onPreviewImage={handlePreviewImage}
          onToast={pushToast}
        />
      )}

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close preview"
            className="absolute top-5 right-5 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="flex flex-col items-center gap-3 max-w-full max-h-full" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.filename}
              referrerPolicy="no-referrer"
              className="max-w-[90vw] max-h-[82vh] object-contain rounded-lg"
            />
            <a
              href={lightboxImage.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#B5BAC1] hover:text-white hover:underline"
            >
              Open original · {lightboxImage.filename}
            </a>
          </div>
        </div>
      )}

      {/* Non-blocking Toasts */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`px-4 py-2 rounded-lg text-sm font-medium shadow-xl border ${
                toast.type === 'error'
                  ? 'bg-[#2B1618] border-[#F23F43]/40 text-[#FF9B9E]'
                  : toast.type === 'success'
                  ? 'bg-[#16271D] border-[#23A55A]/40 text-[#86EFAC]'
                  : 'bg-[#1B1D23] border-white/[0.12] text-[#F2F3F5]'
              }`}
            >
              {toast.message}
            </div>
          ))}
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
