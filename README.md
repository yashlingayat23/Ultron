# Ultron

Ultron is a personal Next.js assistant for voice, chat, meeting notes, Google services and optional Windows desktop control.

## Local setup

Use Node.js 22.18+ or a newer supported release with native TypeScript stripping for tests. Install with `npm ci`. Copy `.env.example` to `.env.local` if you do not already have a local configuration. Keep credentials out of Git. Run `npm run dev -- --hostname 127.0.0.1` and visit http://localhost:3000.

Development permits local AI requests without sign-in. Keep the development server private. Any verified Google account can sign in by default. Set `ULTRON_ALLOW_PUBLIC_SIGN_IN=false` to restrict login to the owner. Keep ULTRON_OWNER_EMAIL set to the owner’s exact address for the desktop verification key, cloud speech and paid AI. Set NEXT_PUBLIC_APP_URL to the canonical origin, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the web OAuth credentials, and AUTH_SECRET to a random secret of at least 32 bytes. Keep the same secret across servers and restarts. Changing it invalidates sessions and prevents reading older encrypted Drive backups.

Register the exact origin with /api/auth/callback/google appended in Google Cloud. Enable Calendar and YouTube Data API v3. Enable Drive and Gmail APIs only for the corresponding optional features. Add test users during testing. For general sign-in, configure the Google OAuth audience as External and publish the OAuth app. Basic login requests only identity scopes. Calendar, YouTube, Drive and Gmail permissions are separate and may require Google verification. Existing Google sessions require a fresh sign-in.

Gemini uses GEMINI_API_KEY and optionally GEMINI_MODEL. Cloud speech uses ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID. Browser voice is available under Tools. Protected POST requests have body limits, a burst limit of 30 per minute and a default daily limit of 300 per process, configurable with ULTRON_DAILY_LIMIT. Counts reset on restart and do not aggregate across serverless instances. Configure provider quotas independently.

## Using the assistant

- Core starts in Always Listen for the signed-in owner. Allow microphone access when prompted. It accepts nearby speech without speaker identification. Tap the microphone to pause, or choose Push to talk to disable automatic listening on future launches. In wake mode say “Hey Ultron, open Chrome” or say “Hey Ultron” and give the command within eight seconds. Always Listen accepts every final phrase. Browser speech recognition may use an external speech service even in wake mode. It is not an offline wake-word engine.
- Ctrl+Space toggles the microphone or interrupts speech. Escape stops playback and listening. Use “Web latest space news” for source-backed research. Ordinary chat uses Gemini. Desktop commands use the local parser. Separate up to five recognized steps with “then” or “phir”. Each multi-step action needs approval. Typing targets the active window after a three-second delay. Check focus before approving.
- Calendar chat writes show a three-minute preview. Select the intended change or cancel. Updates and deletes use the event version. Matching covers the first 250 events over the next 30 days. The separate Google Hub scheduling form directly submits the details you enter.
- Meeting mode captures speech through the browser. Obtain participant consent. The latest draft, last 15 summaries and last 15 morning briefs are stored locally. Review the transcript and summary. Use Discard transcript to remove the local draft.
- Memory stores account-specific entries in this browser. Previous unscoped data remains in the local development guest profile. Export there before importing into a signed-in profile on the same origin. JSON exports contain plain text. Drive backup is opt-in and encrypted on the server. Back up on the source device and merge on the destination. A new backup replaces the previous cloud copy. Deletions do not propagate automatically.
- Tools supports a single PDF, plain text, PNG, JPEG or user-selected screen snapshot up to 2 MB. Review the selection before submitting to Gemini. Gmail access is read-only. Prepare reply copies an inbox preview into the question editor. Ask Gemini creates draft text. No email is sent.
- Reminders are local to this browser. Keep the app open for alerts. Overdue items appear on return. Mark them done in Tools.

## Desktop agent

Stop any older agent before starting this version. Run `npm run agent` or on Windows `npm run agent:tray`. The optional tray has controls for copying a code, pausing, revoking access and exiting. The separate Windows auto-start scripts use the headless agent. Removing auto-start does not terminate a running process.

The agent listens only on 127.0.0.1 port 47823 by default. Set ULTRON_AGENT_PORT in the agent process to override it. The default web origins are localhost and 127.0.0.1 on port 3000. Set ULTRON_ALLOWED_ORIGINS in the agent process to a comma-separated list of exact trusted origins for other sites. The standalone agent does not load Next.js environment files. Never expose the agent via a public tunnel.

For automatic linking on this laptop, run `node desktop-agent/enable-owner-link.mjs` once and restart the agent. This pins the production public key. Any verified Google account signed in on this laptop can then use all supported desktop commands through a short-lived, single-use challenge. The agent only listens on this computer. Signing in on another computer does not grant remote control. Allow local network access if prompted. Disconnect disables automatic linking until you select Reconnect automatically. Repeat setup if the owner or AUTH_SECRET changes.

For manual linking, choose Link Laptop. Paste the one-time code from the tray or desktop-agent/.agent-token. The code rotates every ten minutes and after pairing. Sessions are bound to the site and last up to 12 hours in the tab. Disconnect to revoke a session. Restart the agent to revoke all sessions. Mobile browser actions are limited to browser fallbacks.

## Verification

Run these from the project root.

    npm test
    npm run lint
    npx tsc --noEmit --incremental false
    npm run build
    npm run test:production

The production smoke test uses the built app on a temporary loopback port. The desktop test uses a temporary agent copy and never invokes a desktop action. Live Google permissions, provider quotas, audio capture, Windows tray behavior and browser-specific playback require separate device checks.
