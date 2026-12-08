# ULTRON — Next-Generation Personal Voice AI & Desktop Command Center

A dark futuristic personal AI assistant built with **Next.js 16 (App Router, TypeScript)**, **Tailwind CSS**, **Google Gemini**, **ElevenLabs Streaming TTS**, **Google Workspace (Calendar + YouTube)**, and a **local Laptop Desktop Automation Agent**, installable as a mobile PWA.

---

## What's New in This Generation

- **3D Interactive AI Orb & Split Tactical Dashboard (`/`)**
  - Perspective-projected **3D Fibonacci sphere** with depth-sorted nodes, dual tilted 3D orbital rings, and live mic/speech audio-reactive displacement.
  - Fixed-height scrollable **Tactical Comms** panel on the right (Boss messages on the right, ULTRON responses on the left) paired with redesigned **Activate Core**, **Meeting**, and **Morning Brief** controls on the left.
  - Self-hosted variable typography (`Inter`, `Space Grotesk`, `JetBrains Mono`).
- **2–3 Second Voice Response Pipeline**
  - Uses `gemini-3-flash-preview` with `ThinkingLevel.MINIMAL` + automatic multi-model fallback, conditional Calendar pre-fetch, and ElevenLabs `optimize_streaming_latency=4` audio streaming (`mp3_22050_32`) with browser `speechSynthesis` fallback.
  - Local regex **fast-path** executes common laptop commands in `<50ms` without waiting on an LLM round-trip.
- **Desktop Automation Agent (`npm run agent`)**
  - Local-only companion server (`127.0.0.1:47823`) paired via token from the **Link Laptop** modal.
  - Voice & text commands: *"Ultron, open Chrome"*, *"Open Notepad"*, *"New tab"*, *"Search Next.js 16 on Google"*, *"Open YouTube"*, *"Volume up"*, *"Lock screen"*, and more.
- **Natural-Language Google Calendar Voice Commands**
  - Create, list, reschedule/update, and cancel/delete events by voice in English or Hinglish (*"Meeting kal 4 baje set karo"*, *"What's on my calendar today?"*, *"Cancel my standup"*).
- **Fixed Microphone & Wake Word Engine**
  - Secure-context checks, live `getUserMedia` audio-level metering, fallback to interim speech on manual stop, and expanded wake-phrase detection (`"Hey Ultron"` / `"Ultron"`).
- **Mobile Fingerprint Unlock Feasibility**
  - Architecture and security analysis for unlocking a laptop via mobile WebAuthn biometrics in [docs/MOBILE_FINGERPRINT_AUTH.md](docs/MOBILE_FINGERPRINT_AUTH.md).

---

## Core Modules

| Route | Purpose |
| --- | --- |
| `/` | 3D Orb, Voice Core, Desktop Automation Link, Meeting Mode, & Tactical Comms |
| `/memory` | Persistent Neural Memory Vault (auto-saved from chats & meetings, searchable, editable) |
| `/google` | Google Command Hub (read-only OAuth first, Calendar agenda/events, YouTube stats & AI comment drafts) |
| `/brief` | One-tap Pre-Market Morning Brief (Calendar + YouTube + Google Search-grounded watchlist intel) |
| `/api/health` | Non-secret environment variable status check (`true`/`false` per key) |

---

## Local Setup

1. Copy `.env.example` to `.env.local` and fill in your keys:
   ```bash
   cp .env.example .env.local
   ```
2. Install dependencies and start the web app:
   ```bash
   npm install
   npm run dev
   ```
3. *(Optional)* Start the **Desktop Automation Agent** on your laptop in a second terminal:
   ```bash
   npm run agent
   ```
   Open `http://localhost:3000`, click **Link Laptop**, and paste the pairing token printed in the terminal.

---

## Deploying on Vercel

1. Push to GitHub (`.env.local` and `desktop-agent/.agent-token` are excluded by `.gitignore`).
2. Import the repo in **Vercel Dashboard → Add New Project**.
3. Under **Settings → Environment Variables** (Production), add:
   - `GEMINI_API_KEY`
   - `ELEVENLABS_API_KEY`
   - `ELEVENLABS_VOICE_ID`
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `AUTH_SECRET`
   - `NEXT_PUBLIC_APP_URL` (your `https://<project>.vercel.app` URL)
4. Redeploy and verify `https://<project>.vercel.app/api/health` returns `true` for all keys.

## Google Cloud OAuth Setup

1. Enable **YouTube Data API v3** and **Google Calendar API** in Google Cloud Console.
2. Under **Google Auth Platform → Audience**, add your Gmail(s) to **Test users** (or click **Publish app**).
3. Under **Credentials → OAuth 2.0 Client IDs**, add your **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/callback/google`
   - `https://<your-vercel-domain>.vercel.app/api/auth/callback/google`
