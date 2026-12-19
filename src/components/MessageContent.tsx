import React, { memo, useMemo, useState } from 'react';
import type { DiscordChannel, DiscordRole, DiscordUser } from '../types/discord';
import { intToHexColor, isSafeHttpUrl } from '../utils/discord';

interface MessageContentProps {
  content: string;
  usersMap: Map<string, DiscordUser>;
  rolesMap: Map<string, DiscordRole>;
  channelsMap: Map<string, DiscordChannel>;
  onSelectChannel?: (channelId: string) => void;
  onMentionClick?: (userId: string) => void;
}

const CODE_BLOCK_SOURCE = '```(?:([a-zA-Z0-9_+-]+)\\n)?([\\s\\S]*?)```';
const INLINE_PATTERN_SOURCE =
  '(`[^`\\n]+`)|(\\|\\|[\\s\\S]+?\\|\\|)|(\\*\\*[\\s\\S]+?\\*\\*)|(__[\\s\\S]+?__)|(~~[\\s\\S]+?~~)|(\\*[^*\\n]+\\*)|(<@!?(\\d{17,22})>)|(<@&(\\d{17,22})>)|(<#(\\d{17,22})>)|(@everyone|@here)|(https?:\\/\\/[^\\s<>()]+)';

function SpoilerSpan({ children }: { children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setRevealed((v) => !v)}
      title={revealed ? 'Hide spoiler' : 'Reveal spoiler'}
      className={`rounded px-1 transition-colors cursor-pointer ${
        revealed
          ? 'bg-white/10 text-[#F2F3F5]'
          : 'bg-[#141519] text-transparent hover:bg-[#1A1C22] select-none'
      }`}
    >
      {children}
    </button>
  );
}

export const MessageContent = memo(function MessageContent({
  content,
  usersMap,
  rolesMap,
  channelsMap,
  onSelectChannel,
  onMentionClick,
}: MessageContentProps) {
  const renderedBlocks = useMemo(() => {
    if (!content) return null;

    function renderInline(text: string): React.ReactNode[] {
      const pattern = new RegExp(INLINE_PATTERN_SOURCE, 'g');
      const parts: React.ReactNode[] = [];
      let cursor = 0;
      let m: RegExpExecArray | null;
      let k = 0;

      while ((m = pattern.exec(text)) !== null) {
        if (m.index > cursor) {
          parts.push(text.slice(cursor, m.index));
        }

        if (m[1]) {
          parts.push(
            <code
              key={`ic-${k++}`}
              className="rounded bg-[#141519] px-1.5 py-0.5 text-[12.5px] font-mono text-[#E3E5E8]"
            >
              {m[1].slice(1, -1)}
            </code>
          );
        } else if (m[2]) {
          parts.push(<SpoilerSpan key={`sp-${k++}`}>{renderInline(m[2].slice(2, -2))}</SpoilerSpan>);
        } else if (m[3]) {
          parts.push(
            <strong key={`b-${k++}`} className="font-semibold text-[#F2F3F5]">
              {renderInline(m[3].slice(2, -2))}
            </strong>
          );
        } else if (m[4]) {
          parts.push(
            <span key={`u-${k++}`} className="underline">
              {renderInline(m[4].slice(2, -2))}
            </span>
          );
        } else if (m[5]) {
          parts.push(
            <del key={`s-${k++}`} className="line-through text-[#949BA4]">
              {renderInline(m[5].slice(2, -2))}
            </del>
          );
        } else if (m[6]) {
          parts.push(
            <em key={`i-${k++}`} className="italic">
              {renderInline(m[6].slice(1, -1))}
            </em>
          );
        } else if (m[7]) {
          const userId = m[8];
          const user = usersMap.get(userId);
          const label = user?.global_name || user?.username || `user-${userId.slice(-4)}`;
          parts.push(
            <button
              key={`mu-${k++}`}
              type="button"
              onClick={() => onMentionClick?.(userId)}
              className="rounded px-1 py-px bg-[#5865F2]/25 hover:bg-[#5865F2]/45 text-[#C9CDFB] font-medium transition-colors cursor-pointer"
            >
              @{label}
            </button>
          );
        } else if (m[9]) {
          const roleId = m[10];
          const role = rolesMap.get(roleId);
          const hex = intToHexColor(role?.color);
          parts.push(
            <span
              key={`mr-${k++}`}
              className="rounded px-1 py-px font-medium"
              style={
                hex
                  ? { backgroundColor: `${hex}26`, color: hex }
                  : { backgroundColor: 'rgba(88,101,242,0.2)', color: '#C9CDFB' }
              }
            >
              @{role?.name || `role-${roleId.slice(-4)}`}
            </span>
          );
        } else if (m[11]) {
          const chId = m[12];
          const ch = channelsMap.get(chId);
          parts.push(
            <button
              key={`mc-${k++}`}
              type="button"
              onClick={() => onSelectChannel?.(chId)}
              className="rounded px-1 py-px bg-[#5865F2]/20 hover:bg-[#5865F2]/40 text-[#C9CDFB] font-medium transition-colors cursor-pointer"
            >
              #{ch?.name || `channel-${chId.slice(-4)}`}
            </button>
          );
        } else if (m[13]) {
          parts.push(
            <span
              key={`me-${k++}`}
              className="rounded px-1 py-px bg-[#F0B232]/20 text-[#F8D06B] font-medium"
            >
              {m[13]}
            </span>
          );
        } else if (m[14] && isSafeHttpUrl(m[14])) {
          parts.push(
            <a
              key={`a-${k++}`}
              href={m[14]}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#4EA8FF] hover:underline break-all"
            >
              {m[14]}
            </a>
          );
        } else {
          parts.push(m[0]);
        }

        cursor = m.index + m[0].length;
      }

      if (cursor < text.length) {
        parts.push(text.slice(cursor));
      }

      return parts;
    }

    function renderLines(segment: string): React.ReactNode[] {
      const lines = segment.split('\n');
      const nodes: React.ReactNode[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith('> ')) {
          nodes.push(
            <span key={`q-${i}`} className="flex items-start my-0.5 pl-3 border-l-2 border-white/25 text-[#B5BAC1]">
              <span>{renderInline(line.slice(2))}</span>
            </span>
          );
        } else {
          nodes.push(<React.Fragment key={`l-${i}`}>{renderInline(line)}</React.Fragment>);
          if (i < lines.length - 1) {
            nodes.push(<br key={`br-${i}`} />);
          }
        }
      }
      return nodes;
    }

    const codeBlockRegex = new RegExp(CODE_BLOCK_SOURCE, 'g');
    const blocks: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let keyCounter = 0;

    while ((match = codeBlockRegex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        blocks.push(
          <React.Fragment key={`txt-${keyCounter++}`}>
            {renderLines(content.slice(lastIndex, match.index))}
          </React.Fragment>
        );
      }
      const lang = match[1];
      const code = match[2].replace(/\n$/, '');
      blocks.push(
        <pre
          key={`pre-${keyCounter++}`}
          className="my-1.5 rounded-lg bg-[#141519] border border-white/[0.06] px-3 py-2.5 text-[13px] leading-relaxed font-mono text-[#E3E5E8] overflow-x-auto max-w-full"
        >
          {lang && <div className="text-[11px] text-[#80848E] mb-1">{lang}</div>}
          <code>{code}</code>
        </pre>
      );
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < content.length) {
      blocks.push(
        <React.Fragment key={`txt-${keyCounter++}`}>
          {renderLines(content.slice(lastIndex))}
        </React.Fragment>
      );
    }

    return blocks;
  }, [content, usersMap, rolesMap, channelsMap, onSelectChannel, onMentionClick]);

  if (!renderedBlocks) return null;

  return <div className="text-[14.5px] leading-[1.45] text-[#DBDEE1] break-words whitespace-pre-wrap">{renderedBlocks}</div>;
});
