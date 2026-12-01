# ULTRON — Personal Voice AI Assistant

Dark futuristic personal voice AI assistant built with Next.js (App Router, TypeScript), Tailwind CSS, Google Gemini (`gemini-2.5-flash`), ElevenLabs streaming TTS, and Google Workspace (YouTube Data API v3 + Google Calendar API), installable as a mobile PWA.

## Features

- **Futuristic Red/Cyan Core UI**: Audio-reactive animated core (`/`), big push-to-talk mic button, and transmission log.
- **Voice & Wake Phrase**: Web Speech API (`en-IN` for English + Hinglish, toggleable to `en-US`), optional `"Hey Ultron"` continuous wake-word listener, and fast streamed audio replies via ElevenLabs (`/api/tts`) with automatic browser speech fallback.
- **Gemini Brain + Persistent Memory**: Powered by `gemini-2.5-flash` (`/api/chat`) with automatic extraction of personal facts (name, goals, preferences, people, tasks), editable on `/memory`, and relevant memories sent on every request.
- **Google Hub (`/google`)**: OAuth 2.0 sign-in starting with **read-only scopes first** (`youtube.readonly`, `calendar.readonly`) and optional incremental write consent (`calendar.events`, `youtube.force-ssl`). View channel stats, latest videos, top comments, AI video ideas, and draft comment replies (requires explicit approval before posting). Read today's meetings or schedule via voice (`"meeting kal 4 baje set karo"`).
- **Meeting Mode**: Continuous speaker capture on `/`, structured summary + action items via Gemini (`/api/meeting/summarize`), auto-archived to Memory.
- **Morning Brief (`/brief`)**: One-tap pre-market briefing combining today's Calendar, YouTube numbers, and a **Google Search-grounded** market/news brief for your watchlist stocks, always labeled *"General info, not investment advice"*.

## Local Setup

1. Copy `.env.example` to `.env.local` and fill in your keys:
   ```bash
   cp .env.example .env.local
   ```
2. Install dependencies and run locally:
   ```bash
   npm install
   npm run dev
   ```
3. Open `http://localhost:3000`.

## Deploying on Vercel

1. Push this repository to GitHub/GitLab/Bitbucket (`.env.local` is ignored by `.gitignore` and must never be committed).
2. In **Vercel Dashboard → Add New Project**, import your repository.
3. Add all environment variables from `.env.example` in **Project Settings → Environment Variables**:
   - `GEMINI_API_KEY`
   - `ELEVENLABS_API_KEY`
   - `ELEVENLABS_VOICE_ID`
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `AUTH_SECRET` (generate with `openssl rand -hex 32`)
   - `NEXT_PUBLIC_APP_URL` (set to your production URL, e.g. `https://your-ultron-app.vercel.app`)
4. Deploy!

## Google Cloud OAuth Redirect URL Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Library**, and enable:
   - **YouTube Data API v3**
   - **Google Calendar API**
2. Go to **OAuth consent screen**, configure your app, and add your Google account under **Test users** (while in Testing mode).
3. Go to **Credentials → Create Credentials → OAuth client ID → Web application**.
4. Under **Authorized JavaScript origins**, add:
   - `http://localhost:3000`
   - `https://your-ultron-app.vercel.app`
5. Under **Authorized redirect URIs**, add:
   - `http://localhost:3000/api/auth/callback/google`
   - `https://your-ultron-app.vercel.app/api/auth/callback/google`
6. Copy the Client ID and Client Secret into `.env.local` and Vercel Environment Variables (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
