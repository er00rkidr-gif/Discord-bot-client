import { memo, useMemo, useState } from 'react';
import { AtSign, Copy, MessageSquare, Search, X } from 'lucide-react';
import type { DiscordMember, DiscordRole } from '../types/discord';
import { Avatar } from './Avatar';
import { getDisplayName, getHighestRoleColor } from '../utils/discord';

interface MemberSidebarProps {
  members: DiscordMember[];
  roles: DiscordRole[];
  botUserId: string;
  notice: string | null;
  onMentionUser: (userId: string) => void;
  onOpenDm: (userId: string) => void;
  onCopyId: (id: string) => void;
  onCloseMobile?: () => void;
}

export const MemberSidebar = memo(function MemberSidebar({
  members,
  roles,
  botUserId,
  notice,
  onMentionUser,
  onOpenDm,
  onCopyId,
  onCloseMobile,
}: MemberSidebarProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...members]
      .filter((m) => {
        if (!m.user) return false;
        if (!q) return true;
        const display = getDisplayName(m.user, m).toLowerCase();
        return (
          display.includes(q) ||
          m.user.username.toLowerCase().includes(q) ||
          m.user.id.includes(q)
        );
      })
      .sort((a, b) => {
        const nameA = getDisplayName(a.user, a).toLowerCase();
        const nameB = getDisplayName(b.user, b).toLowerCase();
        return nameA.localeCompare(nameB);
      });
  }, [members, query]);

  return (
    <aside className="w-64 shrink-0 bg-[#1B1D23] border-l border-white/[0.06] flex flex-col h-full">
      <div className="px-4 h-12 flex items-center justify-between border-b border-white/[0.06]">
        <span className="text-xs font-semibold text-[#B5BAC1] tabular-nums">
          Members · {filtered.length}
        </span>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close members"
            className="lg:hidden p-1.5 rounded text-[#949BA4] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#80848E] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a member"
            className="w-full bg-[#141519] border border-white/[0.06] focus:border-[#5865F2] focus:outline-none rounded-md pl-8 pr-3 py-1.5 text-xs text-[#F2F3F5] placeholder:text-[#6D717A]"
          />
        </div>
      </div>

      {notice && (
        <div className="mx-3 mb-2 rounded-lg bg-[#292C35] px-3 py-2 text-[11px] leading-relaxed text-[#B5BAC1]">
          {notice}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-0.5">
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-[#80848E]">
            No members match your filter yet.
          </p>
        ) : (
          filtered.map((member) => {
            const user = member.user!;
            const name = getDisplayName(user, member);
            const roleColor = getHighestRoleColor(member, roles);
            const isSelected = selectedId === user.id;
            const isSelf = user.id === botUserId;

            return (
              <div key={user.id} className="rounded-lg">
                <button
                  type="button"
                  onClick={() => setSelectedId(isSelected ? null : user.id)}
                  className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <Avatar user={user} name={name} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-[13.5px] font-medium truncate"
                        style={{ color: roleColor || '#DBDEE1' }}
                      >
                        {name}
                      </span>
                      {user.bot && (
                        <span className="text-[10px] font-semibold text-[#C9CDFB] bg-[#5865F2]/30 rounded px-1 py-px shrink-0">
                          BOT
                        </span>
                      )}
                    </div>
                    {member.nick && (
                      <div className="text-[11px] text-[#80848E] truncate">{user.username}</div>
                    )}
                  </div>
                </button>

                {isSelected && (
                  <div className="px-2 pb-2 pt-1 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onMentionUser(user.id);
                        setSelectedId(null);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md bg-[#292C35] hover:bg-[#5865F2] text-[11px] font-medium text-[#F2F3F5] transition-colors cursor-pointer"
                    >
                      <AtSign className="w-3 h-3" />
                      Ping
                    </button>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDm(user.id);
                          setSelectedId(null);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md bg-[#292C35] hover:bg-[#323642] text-[11px] font-medium text-[#F2F3F5] transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" />
                        DM
                      </button>
                    )}
                    <button
                      type="button"
                      title="Copy User ID"
                      onClick={() => onCopyId(user.id)}
                      className="p-1.5 rounded-md bg-[#292C35] hover:bg-[#323642] text-[#B5BAC1] hover:text-white transition-colors cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
});
