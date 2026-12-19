# BotDeck — Discord Bot Client (Web, PWA & Android APK)

A real-time browser, installable web app (PWA), and Android APK client for controlling official Discord bots.

## Features

- **Live Discord Chat**: Control your bot across servers and DMs with real-time WebSocket updates, replies, `@` mentions, `#` channel references, reactions, pins, and drag-and-drop attachments (up to 10 files, 10 MB each).
- **Identity & Presence**: Update bot username, avatar, server nickname, status (`Online`, `Idle`, `Do Not Disturb`, `Invisible`), and custom activities including Streaming mode. Save reusable bot personas locally.
- **Interactive Tools**: Realistic typing delay before send, native Discord polls, clickable action-row buttons with secret ephemeral replies, quick phrase macros, Silent mode, and Discord TTS.
- **Voice Message Studio**: Generate TTS voice messages, match speaking style and vibe from a reference audio clip, save voice presets, and send native Discord Ogg Opus voice messages (requires `ffmpeg`).
- **Bot Computer Desktop**: Built-in virtual desktop with draggable windows: live Google Search / URL reader Browser, Discord Hub, channel Files & Media viewer, saved Notes, and an interactive bot command Terminal.
- **Installable App (PWA)**: Install BotDeck directly to desktop or mobile home screens via the **Install App** button.

## Building & Releasing the Android APK on GitHub

Because BotDeck uses a live Node.js server (for Discord WebSockets, `ffmpeg` voice encoding, and web search), the Android APK wraps your published HTTPS BotDeck URL inside a full-screen Capacitor native shell.

1. **Publish BotDeck** to get your live `https://...` URL.
2. **Push this repo to GitHub**.
3. On GitHub, open **Settings → Secrets and variables → Actions → Variables** and create a variable named **`BOTDECK_APP_URL`** set to your live `https://...` URL.
4. **Create a Release** by pushing a version tag:
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
   GitHub Actions automatically builds and attaches both **`BotDeck-v1.0.0.apk`** and **`botdeck-v1.0.0.zip`** to your GitHub Release.
5. You can also go to the **Actions** tab → **Build & Release BotDeck (Web + Android APK)** → **Run workflow** to build a downloadable APK anytime without creating a tag.

> **Installing the APK on Android**: Download `BotDeck-v1.0.0.apk` on your phone, tap it, and allow installing apps from your browser or Files app when prompted.

## Running Locally

Requires **Node.js 22+** and **ffmpeg** (for native Discord voice message encoding).

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure:
   - `GEMINI_API_KEY` (required for Voice Message Studio and Bot Computer web search)
   - `DISCORD_BOT_TOKEN` (optional — users can also paste their own token on the sign-in screen)
3. Start dev server:
   ```bash
   npm run dev
   ```
4. Build and run in production:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```
