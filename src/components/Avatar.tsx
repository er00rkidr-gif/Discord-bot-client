import { memo, useState } from 'react';
import type { DiscordUser, PresenceStatus } from '../types/discord';
import { getAvatarUrl, getInitials, getStatusColor } from '../utils/discord';

interface AvatarProps {
  user?: DiscordUser | null;
  src?: string | null;
  name?: string;
  size?: number;
  status?: PresenceStatus;
  className?: string;
  statusRingColor?: string;
}

const FALLBACK_COLORS = [
  'bg-[#5865F2]',
  'bg-[#3BA55C]',
  'bg-[#EB459E]',
  'bg-[#FAA61A]',
  'bg-[#ED4245]',
  'bg-[#00A8FC]',
];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

export const Avatar = memo(function Avatar({
  user,
  src,
  name,
  size = 40,
  status,
  className = '',
  statusRingColor = '#1B1D23',
}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const resolvedUrl = src !== undefined ? src : getAvatarUrl(user, size > 64 ? 256 : 128);
  const displayName = name || user?.global_name || user?.username || '?';
  const seed = user?.id || displayName;
  const dotSize = Math.max(10, Math.round(size * 0.28));

  return (
    <div
      className={`relative shrink-0 inline-flex items-center justify-center rounded-full select-none ${className}`}
      style={{ width: size, height: size }}
    >
      {resolvedUrl && !failed ? (
        <img
          src={resolvedUrl}
          alt={displayName}
          referrerPolicy="no-referrer"
          decoding="async"
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full rounded-full object-cover bg-[#292C35]"
        />
      ) : (
        <div
          className={`w-full h-full rounded-full flex items-center justify-center font-semibold text-white ${pickColor(seed)}`}
          style={{ fontSize: Math.max(10, Math.round(size * 0.36)) }}
        >
          {getInitials(displayName)}
        </div>
      )}

      {status && (
        <span
          aria-label={`Status: ${status}`}
          className="absolute -bottom-0.5 -right-0.5 rounded-full"
          style={{
            width: dotSize,
            height: dotSize,
            backgroundColor: getStatusColor(status),
            boxShadow: `0 0 0 2.5px ${statusRingColor}`,
          }}
        />
      )}
    </div>
  );
});
