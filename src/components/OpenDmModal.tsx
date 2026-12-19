import React, { useState } from 'react';
import { X, Loader2, MessageSquarePlus } from 'lucide-react';

interface OpenDmModalProps {
  onClose: () => void;
  onOpenDm: (userId: string) => Promise<void>;
}

export function OpenDmModal({ onClose, onOpenDm }: OpenDmModalProps) {
  const [userId, setUserId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = userId.trim();
    if (!/^\d{17,22}$/.test(clean)) {
      setError('Enter a valid numeric Discord User ID (17–22 digits).');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await onOpenDm(clean);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open DM with this user.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Open Direct Message"
        className="w-full max-w-md bg-[#1B1D23] border border-white/[0.08] rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 flex items-center justify-between border-b border-white/[0.07]">
          <h2 className="font-display text-lg font-semibold text-[#F2F3F5]">Start Direct Message</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-[#949BA4] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-sm text-[#949BA4] leading-relaxed">
            Paste a Discord User ID to open a DM channel. The recipient must share at least one server with your bot and accept DMs.
          </p>

          <div className="space-y-1.5">
            <label htmlFor="dm-user-id" className="block text-sm font-medium text-[#DBDEE1]">
              Discord User ID
            </label>
            <input
              id="dm-user-id"
              type="text"
              autoFocus
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="e.g. 123456789012345678"
              className="w-full bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg px-3.5 py-2.5 text-sm font-mono text-[#F2F3F5] placeholder:font-sans placeholder:text-[#6D717A]"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-[#F23F43]/12 border border-[#F23F43]/30 px-3.5 py-2.5 text-sm text-[#FF9B9E]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-transparent hover:bg-white/[0.06] text-sm font-medium text-[#B5BAC1] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !userId.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquarePlus className="w-4 h-4" />}
              Open DM
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
