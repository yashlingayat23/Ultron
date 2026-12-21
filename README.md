# Ultron

Ultron is a personal Next.js assistant for voice, chat, meeting notes, Google services and optional Windows desktop control.

## Local setup

Use Node.js 22.18+ or a newer supported release with native TypeScript stripping for tests. Install with `npm ci`. Copy `.env.example` to `.env.local` if you do not already have a local configuration. Keep credentials out of Git. Run `npm run dev -- --hostname 127.0.0.1` and visit http://localhost:3000.

Development permits local AI requests without sign-in. Keep the development server private. Any verified Google account can sign in by default. Set `ULTRON_ALLOW_PUBLIC_SIGN_IN=false` to restrict login to the owner. Keep ULTRON_OWNER_EMAIL set to the owner’s exact address for the desktop verification key and shared usage reporting. Set NEXT_PUBLIC_APP_URL to the canonical origin, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the web OAuth credentials, and AUTH_SECRET to a random secret of at least 32 bytes. Keep the same secret across servers and restarts. Changing it invalidates sessions and prevents reading older encrypted Drive backups.

Register the exact origin with /api/auth/callback/google appended in Google Cloud. Enable Calendar and YouTube Data API v3. Enable Drive and Gmail APIs only for the corresponding optional features. Add test users during testing. For general sign-in, configure the Google OAuth audience as External and publish the OAuth app. Basic login requests only identity scopes. Calendar, YouTube, Drive and Gmail permissions are separate and may require Google verification. Existing Google sessions require a fresh sign-in.

Gemini uses GEMINI_API_KEY and optionally GEMINI_MODEL. Cloud speech uses ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID. Browser voice is available under Tools. Protected POST requests have body limits, a burst limit of 30 per minute and a default daily limit of 300 per process, configurable with ULTRON_DAILY_LIMIT. Each non-owner Google account also has a default limit of 6 per minute and 30 per UTC day per process (ULTRON_MEMBER_MINUTE_LIMIT and ULTRON_MEMBER_DAILY_LIMIT). Chat and cloud voice count separately. All verified accounts use the deployment’s paid provider quota. Counts reset on restart and do not aggregate across serverless instances. Configure provider quotas independently.

## Using the assistant

- Core starts in Always Listen for the signed-in owner. Allow microphone access when prompted. It accepts nearby speech without speaker identification. Tap the microphone to pause, or choose Push to talk to disable automatic listening on future launches. In wake mode say “Hey Ultron, open Chrome” or say “Hey Ultron” and give the command within eight seconds. Always Listen accepts every final phrase. Browser speech recognition may use an external speech service even in wake mode. It is not an offline wake-word engine.
- Ctrl+Space toggles the microphone or interrupts speech. Escape stops playback and listening. Use “Web latest space news” for source-backed research. Ordinary chat uses Gemini. Desktop commands use the local parser. Separate up to five recognized steps with “then” or “phir”. Each multi-step action needs approval. External typing is declined where the target cannot guarantee a revision-checked range edit. Use the native session draft. Check focus before approving.
- Calendar chat writes show a three-minute preview. Select the intended change or cancel. Updates and deletes use the event version. Matching covers the first 250 events over the next 30 days. The separate Google Hub scheduling form directly submits the details you enter.
- Meeting mode captures speech through the browser. Obtain participant consent. The latest draft, last 15 summaries and last 15 morning briefs are stored locally. Review the transcript and summary. Use Discard transcript to remove the local draft.
- Memory stores account-specific entries in this browser. Previous unscoped data remains in the local development guest profile. Export there before importing into a signed-in profile on the same origin. JSON exports contain plain text. Drive backup is opt-in and encrypted on the server. Back up on the source device and merge on the destination. A new backup replaces the previous cloud copy. Deletions do not propagate automatically.
- Tools supports a single PDF, plain text, PNG, JPEG or user-selected screen snapshot up to 2 MB. Review the selection before submitting to Gemini. Gmail access is read-only. Prepare reply copies an inbox preview into the question editor. Ask Gemini creates draft text. No email is sent.
- Reminders are local to this browser. Keep the app open for alerts. Overdue items appear on return. Mark them done in Tools.

## Desktop agent

Stop any older agent before starting this version. Run `npm run agent` for the agent without a microphone, or on Windows run `npm run agent:tray` for the tray with the microphone off. Use npm run agent:tray:wake to opt into background wake. The tray also supports copying a pairing code, pausing, revoking access and exiting.

### Hey Ultron with the app closed

After `npm run agent:setup` and laptop linking, run `npm run agent:install` once. The tray listener starts immediately and at each Windows sign-in. Allow microphone access for Windows desktop apps. Look for “Ultron – Listening for Hey Ultron” in the notification area. Listening stops during Windows lock, sleep and shutdown.

With Core closed, say **Hey Ultron, open Chrome**. Alternatively say **Hey Ultron**, wait for the chime and speak within six seconds. Local Whisper processes short microphone clips in memory. The listener does not save recordings or send ambient speech to the cloud. Anyone nearby can wake it. An accepted wake opens the production Core in Chrome. A signed-in, linked Core has 30 seconds to claim the command once. Supported desktop commands use the existing confirmation flow. Other text appears as a draft for review before sending. If sign-in is needed, sign in and repeat the command.

While a paired Core is open, it takes over according to its selected voice mode. Use **Pause Hey Ultron** in the tray to disable closed-app listening across restarts, and **Resume Hey Ultron** to restore it. Use Core's mic button separately to pause the browser. **Exit agent** stops the current process. Run `npm run agent:uninstall` to remove future automatic starts.

The agent listens only on 127.0.0.1 port 47823 by default. Set ULTRON_AGENT_PORT in the agent process to override it. The default web origins are localhost and 127.0.0.1 on port 3000. Set ULTRON_ALLOWED_ORIGINS in the agent process to a comma-separated list of exact trusted origins for other sites. The standalone agent does not load Next.js environment files. Never expose the agent via a public tunnel.

For automatic linking on this laptop, run `node desktop-agent/enable-owner-link.mjs` once and restart the agent. This pins the production public key. Only the configured Google owner can obtain a version 3 proof. The pinned site must run this version. Member chat remains available. The agent only listens on this computer. Signing in on another computer does not grant remote control. Allow local network access if prompted. Confirmed revocation blocks automatic linking until manual pairing in that agent run. Repeat setup if the owner or AUTH_SECRET changes.

For manual linking, sign in as the same owner and choose Link Laptop. The code supplements the signed proof. Paste the one-time code from the tray or desktop-agent/.agent-token. The code rotates every ten minutes and after pairing. The agent now enforces renewable two-minute site-bound sessions with renewal while linked. Disconnect to revoke a session. Restart the agent to revoke all sessions. Mobile browser actions are limited to browser fallbacks.

## Windows voice commands

For the advanced commands install Python 3.12 and run `npm run agent:setup` once from the repository root. This creates a local Python environment and downloads the English Whisper tiny model. Restart the agent after upgrading its code. Keep the agent running as your ordinary Windows user. It never needs administrator privileges. Other accounts using this Windows session can interact with the same files and open applications. Use separate Windows profiles on shared devices.

In Core, choose **Local wake · Whisper**, allow microphone and local network access, and say **Hey Ultron, open Chrome** in one phrase. It can be minimized while the browser keeps microphone capture active. Escape pauses the browser listener. Closing Core returns control to the Windows tray listener when enabled. Local mode sends bounded audio clips only to the paired loopback agent. Transcription runs on the CPU. Background speech can trigger it, and clips spoken during transcription can be missed. Normal chat, cloud speech and AI tasks still use their configured providers.

| Try saying | Expected behavior |
| --- | --- |
| Open Chrome, Spotify and VS Code | Review the ordered list before launching up to five apps. |
| List screen controls | Switch to the target window within three seconds. A Windows dialog asks before reading accessible control names into local history. |
| Enable &lt;checkbox name&gt; | Switch to a supported local app. Only an explicit verified checkbox state is supported. Arbitrary clicks are refused. |
| Scroll down or press Page Up | Focus an accessible local document. Other shortcuts and arbitrary typing are unavailable. |
| Copy this and paste it into Word | Select text first. Approval transfers an accessible selection of up to 2,000 characters directly into a new unsaved Word document. |
| Explain what's on my screen | After approval, one supported-window screenshot goes to Gemini. Hide sensitive content before approving. |
| Organize my Downloads folder | Preview a batch of supported files. Existing destinations are skipped. Say “Undo Downloads organization” to reverse the last batch. |
| Set brightness to 50 percent | Confirm the change on a supported display. The range is 5–100 percent. |
| Open Photoshop and create a new document | Opens the new document dialog in an installed Adobe Photoshop. Choose the final settings yourself. |
| Search for internships and shortlist them | Approve a public DuckDuckGo search in a separate Microsoft Edge session. Returns up to five result links without submitting applications. |
| Open my project in VS Code and run it | Opens the configured project and asks before running its npm dev script and hooks. Configure the approved project in the tray workspace first. Use only trusted code. |
| Plan a laptop task, prepare my workspace for writing and research | Gemini proposes up to five predefined actions. Review the list before execution. |

Desktop actions require an owner link. The native interface uses separate Windows consent. Application availability, accessibility support and hardware vary. Windows confirmations are required for sensitive operations. Commands cannot run arbitrary shell instructions or bypass protected Windows dialogs.

## Verification

Run these from the project root.

    npm test
    npm run lint
    npx tsc --noEmit --incremental false
    npm run build
    npm run test:production

The production smoke test uses the built app on a temporary loopback port. The desktop test uses a temporary agent copy and never invokes a desktop action. Live Google permissions, provider quotas, audio capture, Windows tray behavior and browser-specific playback require separate device checks.

## Windows Live review build

Use an unlocked, ordinary Windows account, the existing project Node dependencies and the populated Python venv. Review the limitations in [the progress log](docs/ULTRON_PROGRESS.md) before use. Keep sensitive windows closed during use. Do not run competing copies of the agent.

```powershell
Set-Location D:\Project\Ultron
npm run agent:live
```

1. The direct launcher opens Live without clicking the tray. If the agent is already running, use its existing Live window or choose **Open Ultron Live** in its tray menu; do not start a second copy. The native bar starts with microphone, speech, screen access and Gemini off. The optional shortcuts are Ctrl+Alt+U for Live and Ctrl+Alt+X for Stop. A linked Core stream reserves the microphone. Close Core to start Live.
2. Choose **Window**, focus a supported non-sensitive window within three seconds, and review the ten-minute local grant. Use **Guide** with "Point to <exact label>". Act allows narrowly scoped effects on supported native apps. Use "Enable <exact checkbox name>" or "Disable <exact checkbox name>" locally. Approximate matches are refused. Browser windows are read-only for Live control.
3. **Mic on/off** starts local English Whisper when the existing model is installed. Use Stop or Escape to interrupt work. End clears session context and releases the Live microphone. Speak replies uses Windows speech. While the mic is on, speech onset stops playback. Repeat the command after playback stops, since speaker echo can also interrupt it. To opt into separate background listening use `npm run agent:tray:wake` instead. The optional Live-on-wake switch opens a local draft for review. A wake phrase alone never grants control.
4. With Act selected, use "Session draft first version", "Revise draft revised version", "Undo draft". **Draft** shows or hides the temporary editor. Preserve important work before ending or expiry. Ultron refuses whole-document writes into external editors.
5. Enable **Gemini** only if you consent to a cloud request. Image sharing is opt-in for the next typed turn. The agent uses the local Gemini configuration. Review actual data, including any screenshot and control names. Y advances or approves the last page, N cancels. For monitored native confirmations use the keyboard shortcut indicated in the dialog. Other activity can cancel pending work. Deny unexpected prompts.
6. **Set up local workspace** selects the project, work folder, new-note directory and browser. Review the exact grant before saving. The encrypted Windows-profile grant lives in `%LOCALAPPDATA%\Ultron\workspace.bin`. Enable the approved workday in the tray for each run. "Start my workday" requests VS Code, Explorer and a browser. "New note <text>" and "Compare pages <HTTPS URL> <HTTPS URL>" require Act and local review. Comparison uses public page excerpts and keywords. In the approved work folder, use "Find files agenda", "Preview file agenda.txt", "Copy file agenda.txt" or "Open file agenda.txt". These are explicit local operations on eligible top-level text and Markdown files. Use `Revise file agenda.md replace "Monday" with "Tuesday"` to write a separate revision of a unique match. The source is preserved. With Gemini enabled, `Research pages <HTTPS URL> <HTTPS URL> <question>` reviews two page excerpts before requesting a cited synthesis. Grant edits, app updates or changes to covered scripts may require setup again. During a wake-triggered workday, sustained sound stops pending work. Use tray Stop if the microphone misses speech.

**Recovery** — Stop prevents later pending work. An OS operation or network request already submitted may finish. Inspect the target before retrying. Downloads undo consults the journal, skips changed files and refuses an unresolved previous batch. Preserve its journal after interruption. Pause and revoke from the tray, disable workday or exit the agent to suspend access. Remove automatic startup only if previously installed using `npm run agent:uninstall`. Existing credentials and project data are independent of this removal.

**Tests** — The opt-in desktop scripts are separate from unit tests. They create only disposable targets. Keep the desktop idle while they run. They never verify real speech, a personal document or provider access.

```powershell
desktop-agent/.venv/Scripts/python.exe -B desktop-agent/check_windows.py
desktop-agent/.venv/Scripts/python.exe -B desktop-agent/check_draft.py
node desktop-agent/check_live.mjs
node desktop-agent/check_cancel.mjs
node desktop-agent/check_voice_loop.mjs
desktop-agent/.venv/Scripts/python.exe -B desktop-agent/check_pages.py
```
