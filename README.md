# BotDeck — Installable Discord Bot Client

A real-time browser & installable desktop/mobile web app (PWA) for controlling official Discord bots.

## Features

- **Live Discord Chat**: Control your bot across servers and DMs with real-time WebSocket updates, replies, `@` mentions, `#` channel references, reactions, pins, and drag-and-drop attachments (up to 10 files, 10 MB each).
- **Identity & Presence**: Update bot username, avatar, server nickname, status (`Online`, `Idle`, `Do Not Disturb`, `Invisible`), and custom activities including Streaming mode. Save reusable bot personas locally.
- **Interactive Tools**: Realistic typing delay before send, native Discord polls, clickable action-row buttons with secret ephemeral replies, quick phrase macros, Silent mode, and Discord TTS.
- **Voice Message Studio**: Generate expressive TTS voice messages, match speaking style and vibe from a reference audio clip, save voice presets, and send native Discord Ogg Opus voice messages (requires `ffmpeg`).
- **Bot Computer Desktop**: Built-in virtual desktop with draggable windows: live Google Search / URL reader Browser, Discord Hub, channel Files & Media viewer, saved Notes, and an interactive bot command Terminal.
- **Installable App (PWA)**: Install BotDeck directly to desktop or mobile home screens via the **Install App** button.

## Running Locally

Requires **Node.js 22+** and **ffmpeg** (for native Discord voice message encoding).

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and add your keys:
   - `GEMINI_API_KEY` (required for Voice Message Studio TTS/style matching and Bot Computer web search)
   - `DISCORD_BOT_TOKEN` (optional — users can also paste their own token on the sign-in screen)
3. Start development server:
   ```bash
   npm run dev
   ```
4. Build and run in production:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## Publishing GitHub Releases

This repo includes `.github/workflows/release.yml`. Every time you push a version tag (`v1.0.0`, `v1.1.0`, etc.), GitHub Actions automatically type-checks, builds, packages `botdeck-<tag>.zip`, and creates a GitHub Release with generated release notes.

```bash
git tag v1.0.0
git push origin v1.0.0
```
