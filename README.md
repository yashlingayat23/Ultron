# Ultron

Ultron is a personal Next.js assistant for voice, chat, meeting notes, Google services and optional Windows desktop control.

## Local setup

Use Node.js 22.18+ or a newer supported release with native TypeScript stripping for tests. Install with `npm ci`. Copy `.env.example` to `.env.local` if you do not already have a local configuration. Keep credentials out of Git. Run `npm run dev -- --hostname 127.0.0.1` and visit http://localhost:3000.

Development permits local AI requests without sign-in. Keep the development server private. Any verified Google account can sign in by default. Set `ULTRON_ALLOW_PUBLIC_SIGN_IN=false` to restrict login to the owner. Keep ULTRON_OWNER_EMAIL set to the owner’s exact address for the desktop verification key and shared usage reporting. Set NEXT_PUBLIC_APP_URL to the canonical origin, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the web OAuth credentials, and AUTH_SECRET to a random secret of at least 32 bytes. Keep the same secret across servers and restarts. Changing it invalidates sessions and prevents reading older encrypted Drive backups.

Register the exact origin with /api/auth/callback/google appended in Google Cloud. Enable Calendar and YouTube Data API v3. Enable Drive and Gmail APIs only for the corresponding optional features. Add test users during testing. For general sign-in, configure the Google OAuth audience as External and publish the OAuth app. Basic login requests only identity scopes. Calendar, YouTube, Drive and Gmail permissions are separate and may require Google verification. Existing Google sessions require a fresh sign-in.

Gemini uses GEMINI_API_KEY and optionally GEMINI_MODEL. Cloud speech uses ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID. Browser voice is available under Tools. Protected POST requests have body limits, a burst limit of 30 per minute and a default daily limit of 300 per process, configurable with ULTRON_DAILY_LIMIT. Each non-owner Google account also has a default limit of 6 per minute and 30 per UTC day per process (ULTRON_MEMBER_MINUTE_LIMIT and ULTRON_MEMBER_DAILY_LIMIT). Chat and cloud voice count separately. All verified accounts use the deployment’s paid provider quota. Counts reset on restart and do not aggregate across serverless instances. Configure provider quotas independently.

## Using the assistant

- Core starts in Always Listen for the signed-in owner. Allow microphone access when prompted. It accepts nearby speech without speaker identification. Tap the microphone to pause, or choose Push to talk to disable automatic listening on future launches. In wake mode say “Hey Ultron, open Chrome” or say “Hey Ultron” and give the command within eight seconds. Always Listen accepts every final phrase. Browser speech recognition may use an external speech service even in wake mode. It is not an offline wake-word engine.
- Ctrl+Space toggles the microphone or interrupts speech. Escape stops playback and listening. Use “Web latest space news” for source-backed research. Ordinary chat uses Gemini. Desktop commands use the local parser. Separate up to five recognized steps with “then” or “phir”. Each multi-step action needs approval. Typing targets the active window after a three-second delay. Check focus before approving.
- Calendar chat writes show a three-minute preview. Select the intended change or cancel. Updates and deletes use the event version. Matching covers the first 250 events over the next 30 days. The separate Google Hub scheduling form directly submits the details you enter.
- Meeting mode captures speech through the browser. Obtain participant consent. The latest draft, last 15 summaries and last 15 morning briefs are stored locally. Review the transcript and summary. Use Discard transcript to remove the local draft.
- Memory stores account-specific entries in this browser. Previous unscoped data remains in the local development guest profile. Export there before importing into a signed-in profile on the same origin. JSON exports contain plain text. Drive backup is opt-in and encrypted on the server. Back up on the source device and merge on the destination. A new backup replaces the previous cloud copy. Deletions do not propagate automatically.
- Tools supports a single PDF, plain text, PNG, JPEG or user-selected screen snapshot up to 2 MB. Review the selection before submitting to Gemini. Gmail access is read-only. Prepare reply copies an inbox preview into the question editor. Ask Gemini creates draft text. No email is sent.
- Reminders are local to this browser. Keep the app open for alerts. Overdue items appear on return. Mark them done in Tools.

## Live research and briefings

Search web sends public query terms to Google News, Bing and Wikipedia. NASA's daily picture page supplies its own title. Gemini summarizes retrieved excerpts where possible. If Gemini is rate-limited, the app returns the source list directly. Search does not require the Gemini Google Search tool. Avoid including personal details in web queries.

Morning Brief looks for recent public reports for up to eight watchlist symbols through Yahoo Finance, Google News and Bing News. No calendar, YouTube or memory data is included in those requests. Google Hub requests read-only Calendar and YouTube access separately from basic sign-in. Missing reports are omitted. Headlines are neither real-time quotes nor independently verified facts.

Meeting Mode supports browser recognition or English transcription on a paired laptop. Only record with permission. Turn off saving before entering a transcript for a temporary preview. Summarization still sends the transcript to Gemini.

## Desktop agent

The installed Windows launcher retries unexpected agent failures up to three times. Exit agent in the tray stops it until the next launch. Stop any older agent before starting this version. Run `npm run agent` for the agent without a microphone, or on Windows run `npm run agent:tray` for the tray and wake listener. The Windows `--tray` flag enables background wake by default. Use `--tray --no-wake` for a tray without listening. The tray also supports copying a pairing code, pausing, revoking access and exiting.

### Hey Ultron with the app closed

After `npm run agent:setup` and laptop linking, run `npm run agent:install` once. The tray listener starts immediately and at each Windows sign-in. Allow microphone access for Windows desktop apps. Look for “Ultron – Listening for Hey Ultron” in the notification area. Listening stops during Windows lock, sleep and shutdown.

With Core closed, say **Hey Ultron, open Chrome**. Alternatively say **Hey Ultron**, wait for the chime and speak within six seconds. Local Whisper processes short microphone clips in memory. The listener does not save recordings or send ambient speech to the cloud. Anyone nearby can wake it. An accepted wake opens the production Core in Chrome or the default browser. A signed-in, linked Core has 30 seconds to claim the command once. Supported desktop commands use the existing confirmation flow. Other text appears as a draft for review before sending. If sign-in is needed, sign in and repeat the command.

While a paired Core is open, it takes over according to its selected voice mode. Use **Pause Hey Ultron** in the tray to disable closed-app listening across restarts, and **Resume Hey Ultron** to restore it. Use Core's mic button separately to pause the browser. **Exit agent** stops the current process. Run `npm run agent:uninstall` to remove future automatic starts.

The agent listens only on 127.0.0.1 port 47823 by default. Set ULTRON_AGENT_PORT in the agent process to override it. The default web origins are localhost and 127.0.0.1 on port 3000. Set ULTRON_ALLOWED_ORIGINS in the agent process to a comma-separated list of exact trusted origins for other sites. The standalone agent does not load Next.js environment files. Never expose the agent via a public tunnel.

For automatic linking on this laptop, run `node desktop-agent/enable-owner-link.mjs` once and restart the agent. This pins the production public key. For a different trusted site, pass its exact origin, for example `node desktop-agent/enable-owner-link.mjs http://localhost:3000`. The origin must match NEXT_PUBLIC_APP_URL. This replaces the automatic link for this laptop. Restart the agent to apply it. Any verified Google account signed in on this laptop can then use all supported desktop commands through a short-lived, single-use challenge. The agent only listens on this computer. Signing in on another computer does not grant remote control. Allow local network access if prompted. Disconnect disables automatic linking until you select Reconnect automatically. Repeat setup if the owner or AUTH_SECRET changes.

For manual linking, choose Link Laptop. Paste the one-time code from the tray or desktop-agent/.agent-token. The code rotates every ten minutes and after pairing. Sessions are bound to the site and last up to 12 hours in the tab. Disconnect to revoke a session. Restart the agent to revoke all sessions. Mobile browser actions are limited to browser fallbacks.

## Windows voice commands

For the advanced commands install Python 3.12 and run `npm run agent:setup` once from the repository root. This creates a local Python environment and downloads the English Whisper tiny model. Restart the agent after upgrading its code. Keep the agent running as your ordinary Windows user. It never needs administrator privileges. Other accounts using this Windows session can interact with the same files and open applications. Use separate Windows profiles on shared devices.

In Core, choose **Local wake · Whisper**, allow microphone and local network access, and say **Hey Ultron, open Chrome** in one phrase. It can be minimized while the browser keeps microphone capture active. Escape pauses the browser listener. Closing Core returns control to the Windows tray listener when enabled. Local mode sends bounded audio clips only to the paired loopback agent. Transcription runs on the CPU. Background speech can trigger it, and clips spoken during transcription can be missed. Normal chat, cloud speech and AI tasks still use their configured providers.

| Try saying | Expected behavior |
| --- | --- |
| Open Chrome, Spotify and VS Code | Review the ordered list before launching up to five apps. |
| List screen controls | Switch to the target window within three seconds. A Windows dialog asks before reading accessible control names into local history. |
| Click the Download button | Switch to the target window and confirm. The control must have a unique matching accessible name. |
| Scroll down, press next tab, or press save | Say one shortcut at a time. Check the target title before confirming. |
| Copy this and paste it into Word | Select text first. Approving replaces clipboard contents and inserts plain text into a new unsaved Word document. |
| Explain what's on my screen | After approval, one primary-display screenshot goes to Gemini. Hide sensitive content before approving. |
| Organize my Downloads folder | Preview a batch of supported files. Existing destinations are skipped. Say “Undo Downloads organization” to reverse the last batch. |
| Set brightness to 50 percent | Confirm the change on a supported display. The range is 5–100 percent. |
| Open Photoshop and create a new document | Opens the new document dialog in an installed Adobe Photoshop. Choose the final settings yourself. |
| Search for internships and shortlist them | Approve a public DuckDuckGo search in a separate Microsoft Edge session. Returns up to five result links without submitting applications. |
| Open my project in VS Code and run it | Opens the configured project and asks before running its npm dev script and hooks. Set ULTRON_PROJECT_DIR in the agent environment to change the default Ultron repository. Use only trusted code. |
| Plan a laptop task, prepare my workspace for writing and research | Gemini proposes up to five predefined actions. Review the list before execution. |

All verified accounts can use cloud planning and vision. The local commands use the signed-in laptop link. Application availability, accessibility support and hardware vary. Windows confirmations are required for sensitive operations. Commands cannot run arbitrary shell instructions or bypass protected Windows dialogs.

## Verification

Run these from the project root.

    npm test
    npm run lint
    npx tsc --noEmit --incremental false
    npm run build
    npm run test:production

The production smoke test uses the built app on a temporary loopback port. The desktop test uses a temporary agent copy and never invokes a desktop action. Live Google permissions, provider quotas, audio capture, Windows tray behavior and browser-specific playback require separate device checks.
