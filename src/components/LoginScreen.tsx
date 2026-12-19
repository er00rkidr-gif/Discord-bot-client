import React, { useState } from 'react';
import { Eye, EyeOff, ExternalLink, Lock, Loader2, ArrowRight, Bot } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';

interface LoginScreenProps {
  hasEnvBotToken: boolean;
  isConnecting: boolean;
  error: string | null;
  onConnect: (options: { token?: string; useEnvToken?: boolean }) => Promise<void>;
}

export function LoginScreen({ hasEnvBotToken, isConnecting, error, onConnect }: LoginScreenProps) {
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim() || isConnecting) return;
    await onConnect({ token: token.trim() });
  };

  return (
    <div className="min-h-screen w-full bg-[#141519] text-[#F2F3F5] flex flex-col">
      {/* Minimal clean top bar */}
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#5865F2] flex items-center justify-center">
            <Bot className="w-4.5 h-4.5 text-white" strokeWidth={2.2} />
          </div>
          <span className="font-display text-lg font-bold tracking-tight">BotDeck</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <a
            href="https://discord.com/developers/applications"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-[#B5BAC1] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <span className="hidden sm:inline">Discord Developer Portal</span>
            <span className="sm:hidden">Dev Portal</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </header>

      {/* Main 2-column centered workspace */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-12 lg:gap-16 items-center">
        {/* Left: editorial introduction & 3 crisp setup steps */}
        <section className="lg:col-span-6 space-y-8">
          <div className="space-y-4">
            <h1 className="font-display text-[clamp(2.1rem,4vw,3.25rem)] font-bold leading-[1.08] tracking-tight text-balance">
              Step into Discord as your own bot.
            </h1>
            <p className="text-[16px] leading-relaxed text-[#B5BAC1] max-w-[52ch]">
              A live browser client built for testing official Discord bots. Swap avatars, usernames, nicknames, and status, chat in servers and DMs, drop attachments, mention people, and reply in real time.
            </p>
          </div>

          <div className="space-y-5 pt-2 border-t border-white/[0.07]">
            <div className="flex gap-4">
              <span className="font-mono tabular-nums text-xs font-medium text-[#80848E] pt-1 shrink-0">01</span>
              <div>
                <h2 className="text-sm font-semibold text-[#F2F3F5]">Create or open an application</h2>
                <p className="text-sm text-[#949BA4] mt-0.5 leading-relaxed">
                  Visit the Discord Developer Portal, open your bot’s settings, and copy its Bot Token.
                </p>
              </div>
            </div>

            <div className="flex gap-4">
              <span className="font-mono tabular-nums text-xs font-medium text-[#80848E] pt-1 shrink-0">02</span>
              <div>
                <h2 className="text-sm font-semibold text-[#F2F3F5]">Enable Message Content Intent</h2>
                <p className="text-sm text-[#949BA4] mt-0.5 leading-relaxed">
                  Turn on Message Content and Server Members intents so full messages and member lists stream live.
                </p>
              </div>
            </div>

            <div className="flex gap-4">
              <span className="font-mono tabular-nums text-xs font-medium text-[#80848E] pt-1 shrink-0">03</span>
              <div>
                <h2 className="text-sm font-semibold text-[#F2F3F5]">Invite the bot to your test server</h2>
                <p className="text-sm text-[#949BA4] mt-0.5 leading-relaxed">
                  Add it through OAuth2 URL Generator, then sign in here to control the bot directly.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Single elevated sign-in surface */}
        <section className="lg:col-span-6 lg:pl-6">
          <div className="w-full max-w-md mx-auto bg-[#1B1D23] border border-white/[0.08] rounded-xl p-7 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-semibold tracking-tight text-[#F2F3F5]">
                Connect Bot
              </h2>
              <p className="text-sm text-[#949BA4]">
                Sign in with an official Discord Bot Token.
              </p>
            </div>

            {hasEnvBotToken && (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={isConnecting}
                  onClick={() => onConnect({ useEnvToken: true })}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  {isConnecting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      Connect Configured Bot
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
                <div className="flex items-center gap-3 text-xs text-[#80848E]">
                  <span className="flex-1 h-px bg-white/[0.07]" />
                  <span>or enter another token</span>
                  <span className="flex-1 h-px bg-white/[0.07]" />
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="bot-token" className="block text-sm font-medium text-[#DBDEE1]">
                  Bot Token
                </label>
                <div className="relative">
                  <input
                    id="bot-token"
                    type={showToken ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Paste your Discord bot token"
                    className="w-full bg-[#141519] border border-white/[0.1] focus:border-[#5865F2] focus:outline-none rounded-lg pl-3.5 pr-11 py-2.5 text-sm font-mono text-[#F2F3F5] placeholder:font-sans placeholder:text-[#6D717A] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    aria-label={showToken ? 'Hide token' : 'Show token'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded text-[#80848E] hover:text-[#F2F3F5] transition-colors cursor-pointer"
                  >
                    {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg bg-[#F23F43]/12 border border-[#F23F43]/30 px-3.5 py-2.5 text-sm text-[#FF9B9E]"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={isConnecting || !token.trim()}
                className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  hasEnvBotToken
                    ? 'bg-[#292C35] hover:bg-[#323642] text-[#F2F3F5]'
                    : 'bg-[#5865F2] hover:bg-[#4752C4] text-white'
                }`}
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Connecting...
                  </>
                ) : (
                  <>
                    Sign in as Bot
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="pt-4 border-t border-white/[0.07] flex items-start gap-2.5 text-xs leading-relaxed text-[#80848E]">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#949BA4]" />
              <span>
                Your token stays strictly in server memory for this active session and is never stored in your browser or written to disk. Clicking Disconnect immediately clears it.
              </span>
            </div>
          </div>
        </section>
      </main>
      <OfflineIndicator />
    </div>
  );
}
