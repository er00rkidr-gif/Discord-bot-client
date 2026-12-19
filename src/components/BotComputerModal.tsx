import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Minus,
  Square,
  Globe,
  MessageSquare,
  FolderOpen,
  FileText,
  Terminal as TerminalIcon,
  Mic,
  Settings2,
  Search,
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Home,
  ExternalLink,
  Send,
  Copy,
  Plus,
  Trash2,
  Loader2,
  Download,
  Image as ImageIcon,
  Volume2,
  File as FileIcon,
  Power,
  AlertCircle,
  Hash,
  User,
} from 'lucide-react';
import type {
  BotPresence,
  DiscordChannel,
  DiscordGuild,
  DiscordMessage,
  DiscordUser,
  PresenceStatus,
} from '../types/discord';
import { Avatar } from './Avatar';
import {
  formatFileSize,
  getActivityPrefix,
  getDisplayName,
  getGuildIconUrl,
  getInitials,
  getStatusColor,
  getStatusLabel,
  isAudioAttachment,
  isImageAttachment,
  isSafeHttpUrl,
} from '../utils/discord';

type AppId = 'browser' | 'discord' | 'files' | 'notes' | 'terminal';

interface WindowState {
  id: AppId;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minimized: boolean;
  maximized: boolean;
  z: number;
}

interface SearchSource {
  url: string;
  title: string;
}

interface BrowserPage {
  mode: 'search' | 'url';
  query: string;
  answer: string;
  sources: SearchSource[];
}

interface ComputerNote {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

interface TerminalLine {
  id: number;
  kind: 'cmd' | 'out' | 'err' | 'ok';
  text: string;
}

const NOTES_STORAGE_KEY = 'botdeck_computer_notes';

function loadNotes(): ComputerNote[] {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) {
      return [
        {
          id: 'welcome-note',
          title: 'Bot Ideas',
          body: 'Try searching something in Browser and sending it straight to chat, or open Terminal and type `help` to control the bot with commands.',
          updatedAt: Date.now(),
        },
      ];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n) => n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string'
    );
  } catch {
    return [];
  }
}

function saveNotes(notes: ComputerNote[]) {
  try {
    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // ignore storage errors
  }
}

const BOOKMARKS = [
  { label: 'Discord status', query: 'discord service status right now' },
  { label: 'Gaming news', query: 'latest gaming news today' },
  { label: 'Random fun fact', query: 'weird unbelievable true fun fact to share on discord' },
  { label: 'Minecraft recipes', query: 'most useful minecraft crafting recipes' },
];

const INITIAL_WINDOWS: Record<AppId, Omit<WindowState, 'z'>> = {
  browser: { id: 'browser', title: 'Browser', x: 112, y: 26, w: 680, h: 480, minimized: false, maximized: false },
  discord: { id: 'discord', title: 'Discord Hub', x: 148, y: 52, w: 580, h: 420, minimized: false, maximized: false },
  files: { id: 'files', title: 'Files & Media', x: 176, y: 74, w: 560, h: 400, minimized: false, maximized: false },
  notes: { id: 'notes', title: 'Notes', x: 204, y: 60, w: 560, h: 410, minimized: false, maximized: false },
  terminal: { id: 'terminal', title: 'Terminal', x: 160, y: 88, w: 560, h: 370, minimized: false, maximized: false },
};

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// Lightweight safe text formatter (no raw HTML injection)
function FormattedBrowserAnswer({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-2 text-[13.5px] leading-relaxed text-[#DBDEE1]">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const isBullet = /^[-*•]\s+/.test(trimmed);
        const clean = isBullet ? trimmed.replace(/^[-*•]\s+/, '') : trimmed;
        const headingMatch = clean.match(/^#{1,3}\s+(.*)$/);
        if (headingMatch) {
          return (
            <h4 key={i} className="font-display text-sm font-semibold text-white pt-1">
              {headingMatch[1].replace(/\*\*/g, '')}
            </h4>
          );
        }
        const parts = clean.split(/(\*\*[^*]+\*\*)/g);
        const content = parts.map((part, idx) =>
          part.startsWith('**') && part.endsWith('**') ? (
            <strong key={idx} className="font-semibold text-white">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          )
        );
        if (isBullet) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-[#80848E] shrink-0">•</span>
              <span>{content}</span>
            </div>
          );
        }
        return <p key={i}>{content}</p>;
      })}
    </div>
  );
}

interface BotComputerModalProps {
  sessionId: string;
  botUser: DiscordUser;
  presence: BotPresence;
  guilds: DiscordGuild[];
  dmChannels: DiscordChannel[];
  activeGuild: DiscordGuild | null;
  activeChannel: DiscordChannel | null;
  activeChannelName: string;
  activeMessages: DiscordMessage[];
  onClose: () => void;
  onSelectGuild: (guildId: string) => void;
  onSelectDm: (channelId: string) => void;
  onSendMessage: (text: string) => Promise<boolean>;
  onInsertIntoComposer: (text: string) => void;
  onUpdatePresence: (next: BotPresence) => Promise<void>;
  onUpdateGuildNick: (guildId: string, nick: string | null) => Promise<void>;
  onOpenVoiceStudio: () => void;
  onOpenBotSettings: () => void;
  onPreviewImage: (url: string, filename: string) => void;
  onToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

export function BotComputerModal({
  sessionId,
  botUser,
  presence,
  guilds,
  dmChannels,
  activeGuild,
  activeChannel,
  activeChannelName,
  activeMessages,
  onClose,
  onSelectGuild,
  onSelectDm,
  onSendMessage,
  onInsertIntoComposer,
  onUpdatePresence,
  onUpdateGuildNick,
  onOpenVoiceStudio,
  onOpenBotSettings,
  onPreviewImage,
  onToast,
}: BotComputerModalProps) {
  const [windows, setWindows] = useState<WindowState[]>([
    { ...INITIAL_WINDOWS.browser, z: 10 },
  ]);
  const zCounterRef = useRef(11);
  const desktopRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    id: AppId;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Clock
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(t);
  }, []);

  // Close on Escape only if not typing in an input? Always let user click X or press Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Browser state
  const [addressInput, setAddressInput] = useState('');
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [history, setHistory] = useState<BrowserPage[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [sendingFromBrowser, setSendingFromBrowser] = useState(false);

  // Notes state
  const [notes, setNotes] = useState<ComputerNote[]>(() => loadNotes());
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(() => loadNotes()[0]?.id || null);

  // Terminal state
  const termSeqRef = useRef(2);
  const [termLines, setTermLines] = useState<TerminalLine[]>([
    { id: 1, kind: 'out', text: `Bot OS Shell connected as @${botUser.username}. Type "help" for commands.` },
  ]);
  const [termInput, setTermInput] = useState('');
  const termEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    termEndRef.current?.scrollIntoView();
  }, [termLines.length]);

  // Window drag listeners
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const bounds = desktopRef.current?.getBoundingClientRect();
      const maxX = Math.max(0, (bounds?.width || 900) - 240);
      const maxY = Math.max(0, (bounds?.height || 600) - 100);
      const nx = Math.max(0, Math.min(maxX, drag.origX + (e.clientX - drag.startX)));
      const ny = Math.max(0, Math.min(maxY, drag.origY + (e.clientY - drag.startY)));
      setWindows((prev) =>
        prev.map((w) => (w.id === drag.id ? { ...w, x: nx, y: ny } : w))
      );
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const focusWindow = (id: AppId) => {
    const nextZ = ++zCounterRef.current;
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, z: nextZ, minimized: false } : w))
    );
  };

  const openApp = (id: AppId) => {
    const nextZ = ++zCounterRef.current;
    setWindows((prev) => {
      const existing = prev.find((w) => w.id === id);
      if (existing) {
        return prev.map((w) => (w.id === id ? { ...w, z: nextZ, minimized: false } : w));
      }
      const offset = (prev.length % 4) * 24;
      const base = INITIAL_WINDOWS[id];
      return [...prev, { ...base, x: base.x + offset, y: base.y + offset, z: nextZ }];
    });
  };

  const closeWindow = (id: AppId) => {
    setWindows((prev) => prev.filter((w) => w.id !== id));
  };

  const toggleMinimize = (id: AppId) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, minimized: !w.minimized } : w))
    );
  };

  const toggleMaximize = (id: AppId) => {
    const nextZ = ++zCounterRef.current;
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized, z: nextZ } : w))
    );
  };

  const currentPage = historyIdx >= 0 ? history[historyIdx] || null : null;

  const runBrowserSearch = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    setAddressInput(q);
    setBrowserError(null);
    setBrowserLoading(true);
    openApp('browser');

    try {
      const res = await fetch('/api/computer/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionId}`,
        },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Search failed.');
      }
      const page: BrowserPage = {
        mode: data.mode === 'url' ? 'url' : 'search',
        query: data.query || q,
        answer: typeof data.answer === 'string' ? data.answer : '',
        sources: Array.isArray(data.sources) ? data.sources : [],
      };
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        return [...sliced, page];
      });
      setHistoryIdx((prev) => prev + 1);
    } catch (err) {
      setBrowserError(err instanceof Error ? err.message : 'Could not load results.');
    } finally {
      setBrowserLoading(false);
    }
  };

  const handleSendBrowserResult = async (mode: 'send' | 'draft') => {
    if (!currentPage) return;
    const shortAnswer = currentPage.answer.replace(/\s+/g, ' ').trim().slice(0, 1400);
    const topLink = currentPage.sources[0]?.url;
    const text = topLink ? `${shortAnswer}\n${topLink}` : shortAnswer;
    if (mode === 'draft') {
      onInsertIntoComposer(text);
      onToast('Pasted into message box.', 'success');
      onClose();
      return;
    }
    if (!activeChannel) {
      onToast('Pick a channel or DM first.', 'error');
      return;
    }
    setSendingFromBrowser(true);
    const ok = await onSendMessage(text);
    setSendingFromBrowser(false);
    if (ok) {
      onToast(`Sent to ${activeChannelName}!`, 'success');
    }
  };

  // Real media & files from the currently loaded channel messages
  const channelFiles = useMemo(() => {
    const out: Array<{
      id: string;
      filename: string;
      url: string;
      size: number;
      author: string;
      kind: 'image' | 'audio' | 'file';
    }> = [];
    for (let i = activeMessages.length - 1; i >= 0; i--) {
      const m = activeMessages[i];
      for (const att of m.attachments || []) {
        if (!isSafeHttpUrl(att.url)) continue;
        out.push({
          id: `${m.id}-${att.id}`,
          filename: att.filename,
          url: att.url,
          size: att.size,
          author: getDisplayName(m.author, m.member),
          kind: isImageAttachment(att) ? 'image' : isAudioAttachment(att) ? 'audio' : 'file',
        });
      }
    }
    return out;
  }, [activeMessages]);

  // Notes helpers
  const activeNote = notes.find((n) => n.id === selectedNoteId) || null;
  const updateNote = (id: string, patch: Partial<Pick<ComputerNote, 'title' | 'body'>>) => {
    setNotes((prev) => {
      const next = prev.map((n) =>
        n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n
      );
      saveNotes(next);
      return next;
    });
  };
  const createNote = () => {
    const note: ComputerNote = {
      id: `${Date.now()}`,
      title: `Note ${notes.length + 1}`,
      body: '',
      updatedAt: Date.now(),
    };
    const next = [note, ...notes];
    setNotes(next);
    saveNotes(next);
    setSelectedNoteId(note.id);
  };
  const deleteNote = (id: string) => {
    const next = notes.filter((n) => n.id !== id);
    setNotes(next);
    saveNotes(next);
    if (selectedNoteId === id) {
      setSelectedNoteId(next[0]?.id || null);
    }
  };

  // Terminal runner
  const pushTerm = (kind: TerminalLine['kind'], text: string) => {
    setTermLines((prev) => [...prev.slice(-80), { id: termSeqRef.current++, kind, text }]);
  };

  const runTerminalCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = termInput.trim();
    if (!raw) return;
    setTermInput('');
    pushTerm('cmd', `> ${raw}`);

    const spaceIdx = raw.indexOf(' ');
    const cmd = (spaceIdx >= 0 ? raw.slice(0, spaceIdx) : raw).toLowerCase();
    const arg = spaceIdx >= 0 ? raw.slice(spaceIdx + 1).trim() : '';

    switch (cmd) {
      case 'help':
        pushTerm(
          'out',
          [
            'Available commands:',
            '  whoami                         Show connected bot info',
            '  servers                        List connected Discord servers',
            '  dms                            List open DM channels',
            '  search <query or url>          Google it in the Browser app',
            '  say <message>                  Send a message to the active channel',
            '  status <online|idle|dnd|invisible>  Update bot presence',
            '  nick <name>                    Set bot nickname in active server',
            '  echo <text>                    Print text',
            '  clear                          Clear terminal',
          ].join('\n')
        );
        break;
      case 'whoami':
        pushTerm(
          'out',
          `${botUser.global_name || botUser.username} (@${botUser.username})\nID: ${botUser.id}\nStatus: ${getStatusLabel(presence.status)}${presence.activityName ? ` · ${getActivityPrefix(presence.activityType)} ${presence.activityName}` : ''}`
        );
        break;
      case 'servers':
        if (guilds.length === 0) {
          pushTerm('out', 'No servers found.');
        } else {
          pushTerm('out', guilds.map((g, i) => `${i + 1}. ${g.name} (${g.id})`).join('\n'));
        }
        break;
      case 'dms':
        if (dmChannels.length === 0) {
          pushTerm('out', 'No open DMs yet.');
        } else {
          pushTerm(
            'out',
            dmChannels
              .map((c, i) => `${i + 1}. ${getDisplayName(c.recipients?.[0])} (${c.id})`)
              .join('\n')
          );
        }
        break;
      case 'search':
        if (!arg) {
          pushTerm('err', 'Usage: search <query or url>');
        } else {
          pushTerm('ok', `Opening Browser for "${arg}"...`);
          runBrowserSearch(arg);
        }
        break;
      case 'say':
        if (!arg) {
          pushTerm('err', 'Usage: say <message>');
        } else if (!activeChannel) {
          pushTerm('err', 'No active channel selected.');
        } else {
          const ok = await onSendMessage(arg);
          pushTerm(ok ? 'ok' : 'err', ok ? `Sent to ${activeChannelName}.` : 'Failed to send message.');
        }
        break;
      case 'status': {
        const allowed: PresenceStatus[] = ['online', 'idle', 'dnd', 'invisible'];
        const s = arg.toLowerCase() as PresenceStatus;
        if (!allowed.includes(s)) {
          pushTerm('err', 'Usage: status <online|idle|dnd|invisible>');
        } else {
          try {
            await onUpdatePresence({ ...presence, status: s });
            pushTerm('ok', `Status updated to ${getStatusLabel(s)}.`);
          } catch (err) {
            pushTerm('err', err instanceof Error ? err.message : 'Failed to update status.');
          }
        }
        break;
      }
      case 'nick':
        if (!activeGuild) {
          pushTerm('err', 'Open a server channel first to change nickname.');
        } else {
          try {
            await onUpdateGuildNick(activeGuild.id, arg || null);
            pushTerm('ok', arg ? `Nickname updated to "${arg}".` : 'Nickname reset.');
          } catch (err) {
            pushTerm('err', err instanceof Error ? err.message : 'Failed to update nickname.');
          }
        }
        break;
      case 'echo':
        pushTerm('out', arg);
        break;
      case 'clear':
        setTermLines([]);
        break;
      default:
        pushTerm('err', `Unknown command "${cmd}". Type "help" for available commands.`);
        break;
    }
  };

  const topZ = windows.reduce((m, w) => Math.max(m, w.z), 0);

  const desktopIcons: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    accent: string;
    onClick: () => void;
  }> = [
    {
      id: 'browser',
      label: 'Browser',
      icon: <Globe className="w-6 h-6" />,
      accent: 'bg-[#2563EB]/25 text-[#93C5FD] border-[#3B82F6]/30',
      onClick: () => openApp('browser'),
    },
    {
      id: 'discord',
      label: 'Discord Hub',
      icon: <MessageSquare className="w-6 h-6" />,
      accent: 'bg-[#5865F2]/25 text-[#C9CDFB] border-[#5865F2]/35',
      onClick: () => openApp('discord'),
    },
    {
      id: 'files',
      label: 'Files',
      icon: <FolderOpen className="w-6 h-6" />,
      accent: 'bg-[#F0B232]/20 text-[#FCD34D] border-[#F0B232]/30',
      onClick: () => openApp('files'),
    },
    {
      id: 'notes',
      label: 'Notes',
      icon: <FileText className="w-6 h-6" />,
      accent: 'bg-[#23A55A]/20 text-[#86EFAC] border-[#23A55A]/30',
      onClick: () => openApp('notes'),
    },
    {
      id: 'terminal',
      label: 'Terminal',
      icon: <TerminalIcon className="w-6 h-6" />,
      accent: 'bg-white/10 text-[#F2F3F5] border-white/15',
      onClick: () => openApp('terminal'),
    },
    {
      id: 'voice',
      label: 'Voice Studio',
      icon: <Mic className="w-6 h-6" />,
      accent: 'bg-[#EB459E]/20 text-[#F9A8D4] border-[#EB459E]/30',
      onClick: () => {
        if (!activeChannel) {
          onToast('Select a channel or DM first to send a voice message.', 'error');
          return;
        }
        onClose();
        onOpenVoiceStudio();
      },
    },
    {
      id: 'settings',
      label: 'Bot Settings',
      icon: <Settings2 className="w-6 h-6" />,
      accent: 'bg-[#949BA4]/20 text-[#DBDEE1] border-white/15',
      onClick: () => {
        onClose();
        onOpenBotSettings();
      },
    },
  ];

  const renderWindowContent = (id: AppId) => {
    switch (id) {
      case 'browser':
        return (
          <div className="flex flex-col h-full bg-[#141519]">
            {/* Address / Search Toolbar */}
            <div className="px-3 py-2 border-b border-white/[0.07] bg-[#1B1D23] flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={historyIdx <= 0}
                onClick={() => {
                  const nextIdx = historyIdx - 1;
                  setHistoryIdx(nextIdx);
                  setAddressInput(history[nextIdx]?.query || '');
                  setBrowserError(null);
                }}
                className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 cursor-pointer"
                title="Back"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={historyIdx >= history.length - 1}
                onClick={() => {
                  const nextIdx = historyIdx + 1;
                  setHistoryIdx(nextIdx);
                  setAddressInput(history[nextIdx]?.query || '');
                  setBrowserError(null);
                }}
                className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 cursor-pointer"
                title="Forward"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!currentPage || browserLoading}
                onClick={() => currentPage && runBrowserSearch(currentPage.query)}
                className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.07] disabled:opacity-30 cursor-pointer"
                title="Refresh"
              >
                <RotateCw className={`w-3.5 h-3.5 ${browserLoading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setHistoryIdx(-1);
                  setAddressInput('');
                  setBrowserError(null);
                }}
                className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.07] cursor-pointer"
                title="Home"
              >
                <Home className="w-3.5 h-3.5" />
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runBrowserSearch(addressInput);
                }}
                className="flex-1 flex items-center bg-[#141519] border border-white/[0.09] focus-within:border-[#5865F2] rounded-lg px-2.5 py-1 gap-2 ml-1"
              >
                <Search className="w-3.5 h-3.5 text-[#80848E] shrink-0" />
                <input
                  type="text"
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  placeholder="Search Google or paste a https:// URL..."
                  className="flex-1 bg-transparent text-xs text-[#F2F3F5] placeholder:text-[#6D717A] focus:outline-none min-w-0"
                />
              </form>
            </div>

            {/* Viewport */}
            <div className="flex-1 overflow-y-auto p-5">
              {browserLoading ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-xs text-[#949BA4]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#5865F2]" />
                  <span>Searching the web…</span>
                </div>
              ) : browserError ? (
                <div className="max-w-md mx-auto mt-8 rounded-xl bg-[#2B1618] border border-[#F23F43]/35 p-4 flex items-start gap-2.5 text-xs text-[#FF9B9E]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{browserError}</span>
                </div>
              ) : !currentPage ? (
                <div className="h-full flex flex-col items-center justify-center text-center space-y-5 max-w-md mx-auto">
                  <div className="space-y-1">
                    <h3 className="font-display text-2xl font-bold text-[#F2F3F5] tracking-tight">
                      Bot Browser
                    </h3>
                    <p className="text-xs text-[#949BA4]">
                      Search live web results or paste any link, then drop the answer right into Discord.
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runBrowserSearch(addressInput);
                    }}
                    className="w-full flex gap-2"
                  >
                    <input
                      type="text"
                      value={addressInput}
                      onChange={(e) => setAddressInput(e.target.value)}
                      placeholder="What do you want to google?"
                      className="flex-1 bg-[#1B1D23] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-xl px-4 py-2.5 text-sm text-[#F2F3F5] placeholder:text-[#6D717A]"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-xs font-semibold text-white cursor-pointer shrink-0"
                    >
                      Search
                    </button>
                  </form>

                  <div className="flex flex-wrap justify-center gap-2">
                    {BOOKMARKS.map((bm) => (
                      <button
                        key={bm.label}
                        type="button"
                        onClick={() => runBrowserSearch(bm.query)}
                        className="px-3 py-1.5 rounded-lg bg-[#1B1D23] hover:bg-[#292C35] border border-white/[0.07] text-xs text-[#DBDEE1] transition-colors cursor-pointer"
                      >
                        {bm.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-w-2xl mx-auto space-y-5">
                  <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] pb-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-[#80848E]">
                        {currentPage.mode === 'url' ? 'Page summary' : 'Web search results'}
                      </div>
                      <h3 className="font-display text-base font-semibold text-white truncate">
                        {currentPage.query}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(currentPage.answer);
                          onToast('Result copied.', 'success');
                        }}
                        className="p-1.5 rounded-lg bg-[#1B1D23] hover:bg-[#292C35] border border-white/[0.08] text-[#B5BAC1] hover:text-white cursor-pointer"
                        title="Copy answer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendBrowserResult('draft')}
                        className="px-2.5 py-1.5 rounded-lg bg-[#1B1D23] hover:bg-[#292C35] border border-white/[0.08] text-[11px] font-medium text-[#DBDEE1] cursor-pointer"
                      >
                        Paste in chat
                      </button>
                      {activeChannel && (
                        <button
                          type="button"
                          disabled={sendingFromBrowser}
                          onClick={() => handleSendBrowserResult('send')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          {sendingFromBrowser ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Send className="w-3 h-3" />
                          )}
                          Send
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#1B1D23] border border-white/[0.07] p-4">
                    <FormattedBrowserAnswer text={currentPage.answer} />
                  </div>

                  {currentPage.sources.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold text-[#949BA4]">Sources</div>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {currentPage.sources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-3 rounded-xl bg-[#1B1D23] hover:bg-[#252832] border border-white/[0.07] transition-colors flex items-start justify-between gap-2 min-w-0"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#4EA8FF] truncate">
                                {src.title}
                              </div>
                              <div className="text-[11px] text-[#80848E] truncate mt-0.5">
                                {getHostname(src.url)}
                              </div>
                            </div>
                            <ExternalLink className="w-3.5 h-3.5 text-[#80848E] shrink-0 mt-0.5" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );

      case 'discord':
        return (
          <div className="h-full overflow-y-auto bg-[#141519] p-4 space-y-5">
            {/* Bot Identity Card */}
            <div className="rounded-xl bg-[#1B1D23] border border-white/[0.07] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <Avatar user={botUser} size={46} />
                  <span
                    className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#1B1D23]"
                    style={{ backgroundColor: getStatusColor(presence.status) }}
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F2F3F5] truncate">
                    {botUser.global_name || botUser.username}
                  </div>
                  <div className="text-xs text-[#949BA4] truncate">
                    {presence.activityName
                      ? `${getActivityPrefix(presence.activityType)} ${presence.activityName}`
                      : getStatusLabel(presence.status)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBotSettings();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#292C35] hover:bg-[#343844] text-xs font-medium text-[#F2F3F5] shrink-0 cursor-pointer"
              >
                Edit profile
              </button>
            </div>

            {/* Servers List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#949BA4]">
                <span>Servers</span>
                <span className="font-mono tabular-nums">{guilds.length}</span>
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                {guilds.map((g) => {
                  const icon = getGuildIconUrl(g, 64);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        onSelectGuild(g.id);
                        onClose();
                      }}
                      className="p-2.5 rounded-xl bg-[#1B1D23] hover:bg-[#292C35] border border-white/[0.06] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                    >
                      {icon ? (
                        <img
                          src={icon}
                          alt={g.name}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-lg bg-[#5865F2]/25 text-[#C9CDFB] flex items-center justify-center text-xs font-semibold shrink-0">
                          {getInitials(g.name)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[#F2F3F5] truncate">{g.name}</div>
                        <div className="text-[10.5px] text-[#80848E] flex items-center gap-1">
                          <Hash className="w-2.5 h-2.5" />
                          Open server
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Open DMs */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#949BA4]">
                <span>Recent DMs</span>
                <span className="font-mono tabular-nums">{dmChannels.length}</span>
              </div>
              {dmChannels.length === 0 ? (
                <div className="text-xs text-[#80848E] bg-[#1B1D23] border border-white/[0.06] rounded-xl p-3">
                  No direct messages opened yet in this session.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 gap-2">
                  {dmChannels.map((dm) => {
                    const user = dm.recipients?.[0];
                    return (
                      <button
                        key={dm.id}
                        type="button"
                        onClick={() => {
                          onSelectDm(dm.id);
                          onClose();
                        }}
                        className="p-2.5 rounded-xl bg-[#1B1D23] hover:bg-[#292C35] border border-white/[0.06] flex items-center gap-2.5 text-left transition-colors cursor-pointer"
                      >
                        {user ? (
                          <Avatar user={user} size={30} />
                        ) : (
                          <User className="w-6 h-6 text-[#949BA4]" />
                        )}
                        <span className="text-xs font-medium text-[#F2F3F5] truncate">
                          {getDisplayName(user)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );

      case 'files':
        return (
          <div className="h-full overflow-y-auto bg-[#141519] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-[#949BA4]">
              <span>
                Files from <strong className="text-[#F2F3F5]">{activeChannelName}</strong>
              </span>
              <span className="font-mono tabular-nums">{channelFiles.length} items</span>
            </div>

            {channelFiles.length === 0 ? (
              <div className="h-56 flex flex-col items-center justify-center text-center text-xs text-[#80848E] space-y-1">
                <FolderOpen className="w-8 h-8 text-[#6D717A] mb-1" />
                <div>No attachments loaded in this channel yet.</div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {channelFiles.map((f) => (
                  <div
                    key={f.id}
                    className="rounded-xl bg-[#1B1D23] border border-white/[0.07] overflow-hidden flex flex-col"
                  >
                    {f.kind === 'image' ? (
                      <button
                        type="button"
                        onClick={() => onPreviewImage(f.url, f.filename)}
                        className="h-24 bg-[#0E1016] flex items-center justify-center overflow-hidden cursor-pointer"
                      >
                        <img
                          src={f.url}
                          alt={f.filename}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover hover:scale-105 transition-transform"
                        />
                      </button>
                    ) : (
                      <div className="h-24 bg-[#0E1016] flex items-center justify-center text-[#949BA4]">
                        {f.kind === 'audio' ? (
                          <Volume2 className="w-7 h-7 text-[#C9CDFB]" />
                        ) : (
                          <FileIcon className="w-7 h-7 text-[#4EA8FF]" />
                        )}
                      </div>
                    )}
                    <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[#F2F3F5] truncate">
                          {f.filename}
                        </div>
                        <div className="text-[10px] text-[#80848E] truncate">
                          {f.author} · {formatFileSize(f.size)}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-[#6D717A] inline-flex items-center gap-1">
                          {f.kind === 'image' ? <ImageIcon className="w-3 h-3" /> : null}
                          {f.kind}
                        </span>
                        <a
                          href={f.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#4EA8FF] hover:underline"
                        >
                          <Download className="w-3 h-3" />
                          Open
                        </a>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'notes':
        return (
          <div className="h-full flex bg-[#141519]">
            {/* Sidebar list */}
            <div className="w-40 shrink-0 border-r border-white/[0.07] bg-[#1B1D23] flex flex-col">
              <div className="p-2 border-b border-white/[0.06]">
                <button
                  type="button"
                  onClick={createNote}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New note
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                {notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setSelectedNoteId(n.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      n.id === selectedNoteId
                        ? 'bg-white/[0.1] text-white font-medium'
                        : 'text-[#B5BAC1] hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="truncate">{n.title || 'Untitled'}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Editor */}
            <div className="flex-1 flex flex-col min-w-0">
              {activeNote ? (
                <>
                  <div className="px-3.5 py-2 border-b border-white/[0.07] flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={activeNote.title}
                      onChange={(e) => updateNote(activeNote.id, { title: e.target.value })}
                      placeholder="Note title"
                      className="flex-1 bg-transparent text-sm font-semibold text-[#F2F3F5] focus:outline-none min-w-0"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={!activeNote.body.trim()}
                        onClick={() => {
                          onInsertIntoComposer(activeNote.body);
                          onToast('Dropped note into chat box.', 'success');
                          onClose();
                        }}
                        className="px-2 py-1 rounded bg-[#292C35] hover:bg-[#343844] disabled:opacity-40 text-[11px] font-medium text-[#DBDEE1] cursor-pointer"
                      >
                        Use in chat
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteNote(activeNote.id)}
                        className="p-1.5 rounded text-[#80848E] hover:text-[#F23F43] cursor-pointer"
                        title="Delete note"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={activeNote.body}
                    onChange={(e) => updateNote(activeNote.id, { body: e.target.value })}
                    placeholder="Write copypastas, message drafts, voice scripts, or ideas..."
                    className="flex-1 bg-transparent p-3.5 text-sm text-[#DBDEE1] placeholder:text-[#6D717A] focus:outline-none resize-none leading-relaxed"
                  />
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-[#80848E]">
                  Create a note to get started.
                </div>
              )}
            </div>
          </div>
        );

      case 'terminal':
        return (
          <div className="h-full flex flex-col bg-[#0C0E13] font-mono text-xs">
            <div className="flex-1 overflow-y-auto p-3.5 space-y-1.5">
              {termLines.map((line) => (
                <pre
                  key={line.id}
                  className={`whitespace-pre-wrap break-words leading-relaxed ${
                    line.kind === 'cmd'
                      ? 'text-[#93C5FD]'
                      : line.kind === 'err'
                      ? 'text-[#FF9B9E]'
                      : line.kind === 'ok'
                      ? 'text-[#86EFAC]'
                      : 'text-[#DBDEE1]'
                  }`}
                >
                  {line.text}
                </pre>
              ))}
              <div ref={termEndRef} />
            </div>
            <form
              onSubmit={runTerminalCommand}
              className="px-3.5 py-2.5 border-t border-white/[0.08] bg-[#141519] flex items-center gap-2"
            >
              <span className="text-[#86EFAC] shrink-0">bot@{botUser.username.toLowerCase()}$</span>
              <input
                type="text"
                autoFocus
                value={termInput}
                onChange={(e) => setTermInput(e.target.value)}
                placeholder='Type "help" or "search memes"'
                className="flex-1 bg-transparent text-[#F2F3F5] placeholder:text-[#6D717A] focus:outline-none min-w-0"
              />
            </form>
          </div>
        );
    }
  };

  const formattedTime = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-5">
      {/* Desktop Frame */}
      <div className="relative w-full h-full max-w-[1280px] max-h-[820px] rounded-2xl overflow-hidden border border-white/[0.14] shadow-2xl flex flex-col bg-[#0E1016]">
        {/* Wallpaper Canvas */}
        <div
          ref={desktopRef}
          className="relative flex-1 overflow-hidden select-none"
          style={{
            background:
              'radial-gradient(ellipse at 18% 20%, rgba(88, 101, 242, 0.24), transparent 52%), radial-gradient(ellipse at 82% 78%, rgba(35, 165, 90, 0.14), transparent 48%), linear-gradient(155deg, #101219 0%, #0B0D12 100%)',
          }}
        >
          {/* Desktop Icons Grid */}
          <div className="p-4 flex flex-col flex-wrap gap-3 h-full w-fit content-start">
            {desktopIcons.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="w-[82px] py-2 px-1 rounded-xl hover:bg-white/[0.08] active:bg-white/[0.12] flex flex-col items-center gap-1.5 transition-colors cursor-pointer"
              >
                <div
                  className={`w-12 h-12 rounded-2xl border flex items-center justify-center shadow-md ${item.accent}`}
                >
                  {item.icon}
                </div>
                <span className="text-[11px] font-medium text-[#F2F3F5] leading-tight text-center drop-shadow">
                  {item.label}
                </span>
              </button>
            ))}
          </div>

          {/* Open Windows */}
          {windows.map((win) => {
            if (win.minimized) return null;
            const isTop = win.z === topZ;
            return (
              <div
                key={win.id}
                onPointerDown={() => focusWindow(win.id)}
                className={`absolute flex flex-col rounded-xl overflow-hidden border shadow-2xl select-text ${
                  isTop ? 'border-white/[0.2]' : 'border-white/[0.09]'
                } ${win.maximized ? 'inset-2 sm:inset-3' : 'max-md:inset-2'}`}
                style={
                  win.maximized
                    ? { zIndex: win.z }
                    : {
                        left: `${win.x}px`,
                        top: `${win.y}px`,
                        width: `${win.w}px`,
                        height: `${win.h}px`,
                        maxWidth: 'calc(100% - 16px)',
                        maxHeight: 'calc(100% - 16px)',
                        zIndex: win.z,
                      }
                }
              >
                {/* Title Bar */}
                <div
                  onPointerDown={(e) => {
                    if (win.maximized) return;
                    if ((e.target as HTMLElement).closest('button')) return;
                    focusWindow(win.id);
                    dragRef.current = {
                      id: win.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: win.x,
                      origY: win.y,
                    };
                  }}
                  onDoubleClick={() => toggleMaximize(win.id)}
                  className={`h-9 px-3 shrink-0 flex items-center justify-between gap-2 border-b border-white/[0.08] cursor-grab active:cursor-grabbing ${
                    isTop ? 'bg-[#1F222A]' : 'bg-[#181A20]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {win.id === 'browser' && <Globe className="w-3.5 h-3.5 text-[#93C5FD]" />}
                    {win.id === 'discord' && <MessageSquare className="w-3.5 h-3.5 text-[#C9CDFB]" />}
                    {win.id === 'files' && <FolderOpen className="w-3.5 h-3.5 text-[#FCD34D]" />}
                    {win.id === 'notes' && <FileText className="w-3.5 h-3.5 text-[#86EFAC]" />}
                    {win.id === 'terminal' && <TerminalIcon className="w-3.5 h-3.5 text-[#F2F3F5]" />}
                    <span className="text-xs font-semibold text-[#F2F3F5] truncate">
                      {win.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleMinimize(win.id)}
                      aria-label="Minimize"
                      className="w-6 h-6 rounded hover:bg-white/[0.1] text-[#B5BAC1] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleMaximize(win.id)}
                      aria-label="Maximize"
                      className="hidden md:flex w-6 h-6 rounded hover:bg-white/[0.1] text-[#B5BAC1] hover:text-white items-center justify-center cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => closeWindow(win.id)}
                      aria-label="Close window"
                      className="w-6 h-6 rounded hover:bg-[#F23F43] text-[#B5BAC1] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* App Body */}
                <div className="flex-1 min-h-0 overflow-hidden">{renderWindowContent(win.id)}</div>
              </div>
            );
          })}
        </div>

        {/* Bottom Taskbar */}
        <div className="h-11 px-3 shrink-0 bg-[#141519]/95 border-t border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={onClose}
              title="Exit Bot Computer"
              className="h-8 px-2.5 rounded-lg bg-[#5865F2]/20 hover:bg-[#5865F2]/35 text-[#C9CDFB] hover:text-white inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer transition-colors"
            >
              <Power className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Back to Chat</span>
            </button>

            <span className="h-5 w-px bg-white/[0.1] mx-1 shrink-0" />

            {windows.map((win) => {
              const active = !win.minimized && win.z === topZ;
              return (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => {
                    if (active) toggleMinimize(win.id);
                    else focusWindow(win.id);
                  }}
                  className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/[0.12] text-white'
                      : win.minimized
                      ? 'text-[#80848E] hover:bg-white/[0.06] hover:text-[#DBDEE1]'
                      : 'text-[#B5BAC1] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  {win.id === 'browser' && <Globe className="w-3.5 h-3.5 text-[#93C5FD]" />}
                  {win.id === 'discord' && <MessageSquare className="w-3.5 h-3.5 text-[#C9CDFB]" />}
                  {win.id === 'files' && <FolderOpen className="w-3.5 h-3.5 text-[#FCD34D]" />}
                  {win.id === 'notes' && <FileText className="w-3.5 h-3.5 text-[#86EFAC]" />}
                  {win.id === 'terminal' && <TerminalIcon className="w-3.5 h-3.5 text-[#F2F3F5]" />}
                  <span className="hidden sm:inline">{win.title}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#DBDEE1]">
              <div className="relative">
                <Avatar user={botUser} size={22} />
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[#141519]"
                  style={{ backgroundColor: getStatusColor(presence.status) }}
                />
              </div>
              <span className="truncate max-w-[120px]">{botUser.username}</span>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#B5BAC1]">{formattedTime}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
