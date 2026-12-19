import { memo, useState } from 'react';
import {
  Reply,
  Pencil,
  Trash2,
  SmilePlus,
  Copy,
  FileText,
  Download,
  CornerUpLeft,
  Check,
  X,
  Pin,
  ExternalLink,
  VolumeX,
  Mic,
} from 'lucide-react';
import type {
  DiscordAttachment,
  DiscordChannel,
  DiscordEmbed,
  DiscordMember,
  DiscordMessage,
  DiscordRole,
  DiscordUser,
} from '../types/discord';
import { Avatar } from './Avatar';
import { MessageContent } from './MessageContent';
import {
  QUICK_EMOJIS,
  formatFileSize,
  formatMessageTime,
  formatShortTime,
  getDisplayName,
  getHighestRoleColor,
  intToHexColor,
  isAudioAttachment,
  isImageAttachment,
  isSafeHttpUrl,
  isVideoAttachment,
} from '../utils/discord';

interface MessageRowProps {
  message: DiscordMessage;
  grouped: boolean;
  isOwnMessage: boolean;
  highlighted: boolean;
  botUserId: string;
  member?: DiscordMember;
  roles: DiscordRole[];
  usersMap: Map<string, DiscordUser>;
  rolesMap: Map<string, DiscordRole>;
  channelsMap: Map<string, DiscordChannel>;
  onReply: (msg: DiscordMessage) => void;
  onEdit: (messageId: string, content: string) => Promise<void>;
  onDelete: (messageId: string) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string, hasReacted: boolean) => Promise<void>;
  onTogglePin: (messageId: string, isPinned: boolean) => Promise<void>;
  onSelectChannel?: (channelId: string) => void;
  onMentionUser?: (userId: string) => void;
  onJumpToMessage?: (messageId: string) => void;
  onCopyId: (id: string) => void;
  onPreviewImage: (url: string, filename: string) => void;
}

function AttachmentItem({
  att,
  onPreviewImage,
}: {
  att: DiscordAttachment;
  onPreviewImage: (url: string, filename: string) => void;
}) {
  const isSpoiler = att.filename.startsWith('SPOILER_');
  const [revealed, setRevealed] = useState(!isSpoiler);
  const safeUrl = isSafeHttpUrl(att.url) ? att.url : null;

  if (!safeUrl) return null;

  if (isImageAttachment(att)) {
    return (
      <div className="relative inline-block max-w-md rounded-lg overflow-hidden bg-[#141519] border border-white/[0.06]">
        <img
          src={safeUrl}
          alt={att.filename}
          referrerPolicy="no-referrer"
          loading="lazy"
          onClick={() => {
            if (!revealed) setRevealed(true);
            else onPreviewImage(safeUrl, att.filename);
          }}
          className={`max-h-80 w-auto object-contain cursor-pointer transition-all ${
            !revealed ? 'blur-2xl scale-105 opacity-70' : ''
          }`}
        />
        {!revealed && (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="absolute inset-0 flex items-center justify-center bg-black/30 cursor-pointer"
          >
            <span className="px-3 py-1 rounded-full bg-[#141519]/90 text-xs font-semibold text-white">
              Spoiler — Click to view
            </span>
          </button>
        )}
      </div>
    );
  }

  if (isVideoAttachment(att)) {
    return (
      <div className="max-w-md rounded-lg overflow-hidden bg-[#141519] border border-white/[0.06]">
        <video src={safeUrl} controls preload="metadata" className="max-h-80 w-full" />
      </div>
    );
  }

  if (isAudioAttachment(att)) {
    return (
      <div className="max-w-sm rounded-lg bg-[#1B1D23] border border-white/[0.07] p-3 space-y-2">
        <div className="text-xs font-medium text-[#DBDEE1] truncate">{att.filename}</div>
        <audio src={safeUrl} controls preload="metadata" className="w-full h-8" />
      </div>
    );
  }

  return (
    <a
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-3 max-w-sm rounded-lg bg-[#1B1D23] hover:bg-[#292C35] border border-white/[0.07] px-3.5 py-2.5 transition-colors"
    >
      <FileText className="w-7 h-7 text-[#5865F2] shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-[#4EA8FF] truncate">{att.filename}</div>
        <div className="text-xs text-[#80848E] tabular-nums">{formatFileSize(att.size)}</div>
      </div>
      <Download className="w-4 h-4 text-[#949BA4] shrink-0" />
    </a>
  );
}

function EmbedCard({
  embed,
  usersMap,
  rolesMap,
  channelsMap,
  onSelectChannel,
  onMentionUser,
  onPreviewImage,
}: {
  embed: DiscordEmbed;
  usersMap: Map<string, DiscordUser>;
  rolesMap: Map<string, DiscordRole>;
  channelsMap: Map<string, DiscordChannel>;
  onSelectChannel?: (id: string) => void;
  onMentionUser?: (id: string) => void;
  onPreviewImage: (url: string, filename: string) => void;
}) {
  const accent = intToHexColor(embed.color) || '#5865F2';
  const titleUrl = isSafeHttpUrl(embed.url) ? embed.url : null;
  const imgUrl = isSafeHttpUrl(embed.image?.url) ? embed.image!.url : null;
  const thumbUrl = isSafeHttpUrl(embed.thumbnail?.url) ? embed.thumbnail!.url : null;

  return (
    <div
      className="max-w-lg rounded-lg bg-[#1B1D23] border border-white/[0.06] overflow-hidden flex"
      style={{ borderLeftWidth: '3px', borderLeftColor: accent }}
    >
      <div className="p-3.5 flex-1 min-w-0 space-y-2">
        <div className="flex gap-3 justify-between">
          <div className="min-w-0 space-y-1.5 flex-1">
            {embed.author?.name && (
              <div className="text-xs font-semibold text-[#F2F3F5]">{embed.author.name}</div>
            )}
            {embed.title && (
              <div className="text-sm font-semibold text-[#F2F3F5]">
                {titleUrl ? (
                  <a
                    href={titleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#4EA8FF] hover:underline"
                  >
                    {embed.title}
                  </a>
                ) : (
                  embed.title
                )}
              </div>
            )}
            {embed.description && (
              <div className="text-[13.5px] leading-relaxed text-[#DBDEE1]">
                <MessageContent
                  content={embed.description}
                  usersMap={usersMap}
                  rolesMap={rolesMap}
                  channelsMap={channelsMap}
                  onSelectChannel={onSelectChannel}
                  onMentionClick={onMentionUser}
                />
              </div>
            )}
          </div>
          {thumbUrl && (
            <img
              src={thumbUrl}
              alt="Thumbnail"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded object-cover shrink-0 bg-[#141519]"
            />
          )}
        </div>

        {embed.fields && embed.fields.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {embed.fields.map((field, idx) => (
              <div key={idx} className={field.inline ? '' : 'sm:col-span-2'}>
                <div className="text-xs font-semibold text-[#F2F3F5]">{field.name}</div>
                <div className="text-xs text-[#B5BAC1] whitespace-pre-wrap">{field.value}</div>
              </div>
            ))}
          </div>
        )}

        {imgUrl && (
          <img
            src={imgUrl}
            alt={embed.title || 'Embed image'}
            referrerPolicy="no-referrer"
            onClick={() => onPreviewImage(imgUrl, embed.title || 'embed-image')}
            className="max-h-72 w-auto rounded object-contain cursor-pointer bg-[#141519]"
          />
        )}

        {embed.footer?.text && (
          <div className="text-[11px] text-[#80848E] pt-0.5">{embed.footer.text}</div>
        )}
      </div>
    </div>
  );
}

export const MessageRow = memo(function MessageRow({
  message,
  grouped,
  isOwnMessage,
  highlighted,
  botUserId,
  member,
  roles,
  usersMap,
  rolesMap,
  channelsMap,
  onReply,
  onEdit,
  onDelete,
  onToggleReaction,
  onTogglePin,
  onSelectChannel,
  onMentionUser,
  onJumpToMessage,
  onCopyId,
  onPreviewImage,
}: MessageRowProps) {
  const [showReactPicker, setShowReactPicker] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(message.content);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const authorName = getDisplayName(message.author, member || message.member);
  const roleColor = getHighestRoleColor(member || message.member, roles);
  const isMentioningBot =
    message.mention_everyone || message.mentions?.some((u) => u.id === botUserId);

  const handleSaveEdit = async () => {
    const trimmed = editValue.trim();
    if (!trimmed) return;
    await onEdit(message.id, trimmed);
    setIsEditing(false);
  };

  const replyRef = message.referenced_message;

  return (
    <div
      id={`msg-${message.id}`}
      className={`msg-row-contain group relative px-4 ${grouped ? 'py-0.5' : 'pt-3 pb-1 mt-1'} transition-colors ${
        highlighted
          ? 'bg-[#5865F2]/20'
          : isMentioningBot
          ? 'bg-[#F0B232]/[0.07] hover:bg-[#F0B232]/[0.11]'
          : 'hover:bg-white/[0.025]'
      }`}
      onMouseLeave={() => {
        setShowReactPicker(false);
        setConfirmDelete(false);
      }}
    >
      {/* Reply reference line */}
      {message.message_reference?.message_id && (
        <div className="flex items-center gap-2 ml-4 mb-1 text-xs text-[#949BA4] min-w-0">
          <CornerUpLeft className="w-3.5 h-3.5 shrink-0 text-[#6D717A]" />
          {replyRef ? (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(replyRef.id)}
              className="flex items-center gap-1.5 min-w-0 hover:text-[#F2F3F5] transition-colors cursor-pointer"
            >
              <Avatar user={replyRef.author} size={16} />
              <span className="font-semibold text-[#DBDEE1] shrink-0">
                {getDisplayName(replyRef.author, replyRef.member)}
              </span>
              <span className="truncate max-w-md">
                {replyRef.content || (replyRef.attachments?.length ? 'Click to see attachment' : 'Embedded message')}
              </span>
            </button>
          ) : (
            <span>Original message unavailable</span>
          )}
        </div>
      )}

      <div className="flex gap-3.5 items-start">
        {/* Avatar or hover timestamp */}
        {grouped ? (
          <div className="w-10 shrink-0 text-right pt-1">
            <span className="opacity-0 group-hover:opacity-100 text-[10.5px] font-mono tabular-nums text-[#80848E] transition-opacity">
              {formatShortTime(message.timestamp)}
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onMentionUser?.(message.author.id)}
            className="shrink-0 mt-0.5 cursor-pointer"
            title={`Mention @${message.author.username}`}
          >
            <Avatar user={message.author} name={authorName} size={40} />
          </button>
        )}

        {/* Body */}
        <div className="min-w-0 flex-1 space-y-1">
          {!grouped && (
            <div className="flex items-baseline gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onMentionUser?.(message.author.id)}
                className="font-medium text-[15px] leading-tight hover:underline cursor-pointer"
                style={{ color: roleColor || '#F2F3F5' }}
              >
                {authorName}
              </button>
              {message.author.bot && (
                <span className="text-[10px] font-semibold leading-none text-white bg-[#5865F2] rounded px-1.5 py-0.5 -translate-y-px">
                  BOT
                </span>
              )}
              <span className="text-[11.5px] text-[#80848E] font-mono tabular-nums">
                {formatMessageTime(message.timestamp)}
              </span>
              {Boolean(message.flags && (message.flags & 4096) !== 0) && (
                <span title="Silent message" className="inline-flex items-center gap-0.5 text-[11px] text-[#80848E]">
                  <VolumeX className="w-3 h-3" />
                  Silent
                </span>
              )}
              {Boolean(message.flags && (message.flags & 8192) !== 0) && (
                <span title="Voice message" className="inline-flex items-center gap-0.5 text-[11px] text-[#C9CDFB]">
                  <Mic className="w-3 h-3" />
                  Voice message
                </span>
              )}
              {message.pinned && (
                <span title="Pinned" className="inline-flex items-center gap-0.5 text-[11px] text-[#F0B232]">
                  <Pin className="w-3 h-3" />
                  Pinned
                </span>
              )}
            </div>
          )}

          {isEditing ? (
            <div className="space-y-1.5 max-w-2xl">
              <textarea
                rows={2}
                value={editValue}
                autoFocus
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSaveEdit();
                  } else if (e.key === 'Escape') {
                    setIsEditing(false);
                    setEditValue(message.content);
                  }
                }}
                className="w-full bg-[#141519] border border-[#5865F2] focus:outline-none rounded-lg px-3 py-2 text-sm text-[#F2F3F5] resize-none"
              />
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#5865F2] hover:bg-[#4752C4] text-white font-medium cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(false);
                    setEditValue(message.content);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#292C35] hover:bg-[#323642] text-[#DBDEE1] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            message.content && (
              <div>
                <MessageContent
                  content={message.content}
                  usersMap={usersMap}
                  rolesMap={rolesMap}
                  channelsMap={channelsMap}
                  onSelectChannel={onSelectChannel}
                  onMentionClick={onMentionUser}
                />
                {message.edited_timestamp && (
                  <span className="text-[10.5px] text-[#80848E] ml-1.5">(edited)</span>
                )}
              </div>
            )
          )}

          {/* Attachments */}
          {message.attachments?.length > 0 && (
            <div className="flex flex-col items-start gap-2 pt-1">
              {message.attachments.map((att) => (
                <AttachmentItem key={att.id} att={att} onPreviewImage={onPreviewImage} />
              ))}
            </div>
          )}

          {/* Embeds */}
          {message.embeds?.length > 0 && (
            <div className="flex flex-col gap-2 pt-1">
              {message.embeds.map((emb, idx) => (
                <EmbedCard
                  key={idx}
                  embed={emb}
                  usersMap={usersMap}
                  rolesMap={rolesMap}
                  channelsMap={channelsMap}
                  onSelectChannel={onSelectChannel}
                  onMentionUser={onMentionUser}
                  onPreviewImage={onPreviewImage}
                />
              ))}
            </div>
          )}

          {/* Native Discord Poll */}
          {message.poll && (
            <div className="max-w-md rounded-xl bg-[#1B1D23] border border-white/[0.08] p-4 space-y-2.5 mt-1">
              <div className="text-sm font-semibold text-[#F2F3F5]">
                {message.poll.question?.text || 'Poll'}
              </div>
              <div className="space-y-1.5">
                {message.poll.answers?.map((ans, idx) => {
                  const answerId = ans.answer_id ?? idx + 1;
                  const countObj = message.poll?.results?.answer_counts?.find(
                    (c) => c.id === answerId
                  );
                  const totalVotes = (message.poll?.results?.answer_counts || []).reduce(
                    (sum, c) => sum + c.count,
                    0
                  );
                  const votes = countObj?.count || 0;
                  const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;

                  return (
                    <div
                      key={answerId}
                      className="relative rounded-lg bg-[#141519] border border-white/[0.06] overflow-hidden px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div
                        className="absolute inset-y-0 left-0 bg-[#5865F2]/25 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                      <span className="relative text-[#F2F3F5] font-medium truncate">
                        {ans.poll_media?.text || `Option ${idx + 1}`}
                      </span>
                      <span className="relative text-[#949BA4] font-mono tabular-nums shrink-0">
                        {votes > 0 ? `${pct}% (${votes})` : '0'}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="text-[11px] text-[#80848E]">
                {message.poll.allow_multiselect ? 'Multiple choices allowed' : 'Single choice poll'}
              </div>
            </div>
          )}

          {/* Interactive Action Row Buttons */}
          {message.components && message.components.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-1">
              {message.components.map((row, rIdx) => (
                <div key={rIdx} className="flex flex-wrap gap-2">
                  {row.components?.map((btn, bIdx) => {
                    const bgClass =
                      btn.style === 1
                        ? 'bg-[#5865F2] text-white'
                        : btn.style === 3
                        ? 'bg-[#248046] text-white'
                        : btn.style === 4
                        ? 'bg-[#DA373C] text-white'
                        : 'bg-[#4E5058] text-white';
                    if (btn.style === 5 && isSafeHttpUrl(btn.url)) {
                      return (
                        <a
                          key={bIdx}
                          href={btn.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium ${bgClass} hover:opacity-90`}
                        >
                          {btn.label || 'Link'}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      );
                    }
                    return (
                      <span
                        key={bIdx}
                        title="Live Discord button — clicks notify you in BotDeck"
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium ${bgClass} select-none`}
                      >
                        {btn.label || 'Button'}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* Reactions */}
          {message.reactions && message.reactions.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {message.reactions.map((rx) => {
                const emojiKey = rx.emoji.id
                  ? `${rx.emoji.name}:${rx.emoji.id}`
                  : rx.emoji.name || '';
                if (!emojiKey) return null;
                return (
                  <button
                    key={emojiKey}
                    type="button"
                    onClick={() => onToggleReaction(message.id, emojiKey, rx.me)}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                      rx.me
                        ? 'bg-[#5865F2]/25 border-[#5865F2]/60 text-white'
                        : 'bg-[#1B1D23] border-white/[0.08] text-[#B5BAC1] hover:border-white/20'
                    }`}
                  >
                    <span>{rx.emoji.id ? `:${rx.emoji.name}:` : rx.emoji.name}</span>
                    <span className="font-mono tabular-nums text-[11.5px]">{rx.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Hover Action Bar */}
      {!isEditing && (
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 absolute -top-3 right-4 flex items-center gap-0.5 bg-[#1B1D23] border border-white/[0.09] rounded-lg p-0.5 shadow-lg transition-opacity z-10">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowReactPicker((v) => !v)}
              title="Add reaction"
              className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <SmilePlus className="w-4 h-4" />
            </button>
            {showReactPicker && (
              <div className="absolute right-0 bottom-full mb-1.5 flex items-center gap-0.5 bg-[#1B1D23] border border-white/[0.1] rounded-lg p-1 shadow-xl z-20">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setShowReactPicker(false);
                      onToggleReaction(message.id, emoji, false);
                    }}
                    className="w-7 h-7 rounded hover:bg-white/[0.08] flex items-center justify-center text-base cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onReply(message)}
            title="Reply"
            className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Reply className="w-4 h-4" />
          </button>

          {isOwnMessage && (
            <button
              type="button"
              onClick={() => {
                setEditValue(message.content);
                setIsEditing(true);
              }}
              title="Edit"
              className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onTogglePin(message.id, Boolean(message.pinned))}
            title={message.pinned ? 'Unpin message' : 'Pin message'}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              message.pinned
                ? 'text-[#F0B232] bg-[#F0B232]/15 hover:bg-[#F0B232]/25'
                : 'text-[#B5BAC1] hover:text-white hover:bg-white/[0.08]'
            }`}
          >
            <Pin className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onCopyId(message.id)}
            title="Copy message ID"
            className="p-1.5 rounded-md text-[#B5BAC1] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Copy className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (confirmDelete) {
                setConfirmDelete(false);
                onDelete(message.id);
              } else {
                setConfirmDelete(true);
              }
            }}
            title={confirmDelete ? 'Click again to delete' : 'Delete message'}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              confirmDelete
                ? 'bg-[#F23F43] text-white'
                : 'text-[#B5BAC1] hover:text-[#F23F43] hover:bg-[#F23F43]/15'
            }`}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
});
