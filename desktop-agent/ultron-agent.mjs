#!/usr/bin/env node
/**
 * ULTRON Desktop Agent
 * --------------------
 * A tiny local companion service that lets the ULTRON web app control THIS laptop.
 *
 * Security model:
 *  - Listens on 127.0.0.1 only (never reachable from the network).
 *  - Every action requires the pairing token (X-Ultron-Token header).
 *  - CORS limited to known ULTRON origins (localhost + ULTRON_ALLOWED_ORIGINS).
 *  - Only allowlisted actions run. No arbitrary shell execution, no user text passed to a shell.
 *
 * Run:  npm run agent
 */
import http from "node:http";
import { advanced, windowsTask } from "./windows.mjs";
import { backgroundWake } from "./background.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.ULTRON_AGENT_PORT || 47823);
const HOST = "127.0.0.1";
const VERSION = "2.0.0";
const IS_WIN = process.platform === "win32";
const IS_MAC = process.platform === "darwin";

// ---------- Pairing token ----------
const TOKEN_FILE = path.join(__dirname, ".agent-token");
import {readTrust} from "./trust.mjs";
const {origin:ownerOrigin, key:ownerKey} = readTrust();
const wake = IS_WIN && process.argv.includes("--tray") && !process.argv.includes("--no-wake")
  ? backgroundWake(id=>openInChrome(ownerOrigin + "/#wake=" + id)) : null;
const challenges = new Map();
let autoBlocked = false;
let paused = false;
const sessions = new Map();
function revoke(token) {
  sessions.get(token)?.controller.abort();
  sessions.delete(token);
}
let code;
function rotateCode() {
  code = crypto.randomBytes(24).toString("base64url");
  fs.writeFileSync(TOKEN_FILE, code, { mode: 0o600 });
}


// ---------- Allowed web origins ----------
const ALLOWED_ORIGINS = new Set(
  [
    ...(ownerKey ? [ownerOrigin] : []),
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    ...(process.env.ULTRON_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()),
  ].filter(Boolean)
);
function isAllowedOrigin(origin) {
  if (!origin) return false;
  return ALLOWED_ORIGINS.has(origin);
}

// ---------- Helpers ----------
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      shell: false,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
      ...opts,
    });
    child.on("error", reject);
    child.unref();
    // Resolve once the process has spawned successfully
    child.on("spawn", () => resolve(true));
  });
}

function runAndWait(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { shell: false, windowsHide: true, ...opts });
    let stderr = "";
    child.stderr?.on("data", (d) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(true) : reject(new Error(stderr || `exit ${code}`))));
  });
}

function findChrome() {
  if (IS_WIN) {
    const candidates = [
      path.join(process.env["PROGRAMFILES"] || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
      path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
      path.join(process.env["LOCALAPPDATA"] || "", "Google\\Chrome\\Application\\chrome.exe"),
    ];
    return candidates.find((p) => p && fs.existsSync(p)) || null;
  }
  if (IS_MAC) return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return "google-chrome";
}

function safeUrl(raw) {
  try {
    const url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function openInChrome(url, { newWindow = false } = {}) {
  const chrome = findChrome();
  const args = [newWindow ? "--new-window" : "--new-tab"];
  if (url) args.push(url);
  if (chrome) {
    await run(chrome, args);
    return;
  }
  // Fallback: default browser (URL passed as a single argv entry, never through a shell)
  if (url) {
    if (IS_WIN) await run("explorer.exe", [url]);
    else await run(IS_MAC ? "open" : "xdg-open", [url]);
  } else {
    throw new Error("Google Chrome was not found on this machine.");
  }
}

// Windows SendKeys escaping: wrap special characters in braces
function escapeSendKeys(text) {
  return text.replace(/[+^%~(){}[\]]/g, (c) => `{${c}}`);
}

async function powershell(script, extraEnv = {}) {
  await runAndWait(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { env: { ...process.env, ...extraEnv } }
  );
}

async function sendVirtualKey(code, times = 1) {
  if (!IS_WIN) throw new Error("Media keys are supported on Windows only.");
  // Script is static; only the numeric key code + repeat count are interpolated (validated integers)
  const script = `$w = New-Object -ComObject WScript.Shell; for ($i = 0; $i -lt ${times}; $i++) { $w.SendKeys([char]${code}) }`;
  await powershell(script);
}

// ---------- App catalogue (allowlist) ----------
const APPS = {
  chrome: { label: "Google Chrome", win: async () => openInChrome(null, { newWindow: true }), proc: "chrome.exe" },
  notepad: { label: "Notepad", win: () => run("notepad.exe", []), proc: "notepad.exe" },
  calculator: { label: "Calculator", win: () => run("calc.exe", []), proc: "CalculatorApp.exe" },
  explorer: { label: "File Explorer", win: () => run("explorer.exe", []), proc: null },
  paint: { label: "Paint", win: () => run("mspaint.exe", []), proc: "mspaint.exe" },
  vscode: { label: "VS Code", win: () => run("cmd.exe", ["/c", "start", "", "code"]), proc: "Code.exe" },
  edge: { label: "Microsoft Edge", win: () => run("cmd.exe", ["/c", "start", "", "msedge"]), proc: "msedge.exe" },
  settings: { label: "Settings", win: () => run("cmd.exe", ["/c", "start", "", "ms-settings:"]), proc: null },
  taskmanager: { label: "Task Manager", win: () => run("taskmgr.exe", []), proc: "Taskmgr.exe" },
  terminal: { label: "Terminal", win: () => run("cmd.exe", ["/c", "start", "", "wt"]), proc: "WindowsTerminal.exe" },
  spotify: { label: "Spotify", win: () => run("cmd.exe", ["/c", "start", "", "spotify:"]), proc: "Spotify.exe" },
  whatsapp: { label: "WhatsApp", win: () => run("cmd.exe", ["/c", "start", "", "whatsapp:"]), proc: "WhatsApp.exe" },
  word: { label: "Microsoft Word", win: () => run("cmd.exe", ["/c", "start", "", "winword"]), proc: "WINWORD.EXE" },
  excel: { label: "Microsoft Excel", win: () => run("cmd.exe", ["/c", "start", "", "excel"]), proc: "EXCEL.EXE" },
  powerpoint: { label: "PowerPoint", win: () => run("cmd.exe", ["/c", "start", "", "powerpnt"]), proc: "POWERPNT.EXE" },
  camera: { label: "Camera", win: () => run("cmd.exe", ["/c", "start", "", "microsoft.windows.camera:"]), proc: null },
};

const FOLDERS = {
  downloads: path.join(os.homedir(), "Downloads"),
  documents: path.join(os.homedir(), "Documents"),
  desktop: path.join(os.homedir(), "Desktop"),
  pictures: path.join(os.homedir(), "Pictures"),
  music: path.join(os.homedir(), "Music"),
  videos: path.join(os.homedir(), "Videos"),
};

// ---------- Action handlers ----------
const handlers = {
  async open_app({ app }) {
    const entry = APPS[String(app || "").toLowerCase()];
    if (!entry) throw new Error(`"${app}" is not in the allowed app list.`);
    if (!IS_WIN && app !== "chrome") throw new Error("This app shortcut is Windows-only right now.");
    await entry.win();
    return `Opened ${entry.label}.`;
  },

  async close_app({ app }) {
    const entry = APPS[String(app || "").toLowerCase()];
    if (!entry?.proc) throw new Error(`Closing "${app}" is not supported.`);
    if (!IS_WIN) throw new Error("Closing apps is Windows-only right now.");
    await runAndWait("taskkill.exe", ["/IM", entry.proc]);
    return `Closed ${entry.label}.`;
  },

  async new_tab({ url }) {
    const target = url ? safeUrl(url) : null;
    if (url && !target) throw new Error("That URL is not valid.");
    await openInChrome(target || "https://www.google.com");
    return "Opened a new Chrome tab.";
  },

  async new_window() {
    await openInChrome(null, { newWindow: true });
    return "Opened a new Chrome window.";
  },

  async open_url({ url }) {
    const target = safeUrl(String(url || ""));
    if (!target) throw new Error("That URL is not valid.");
    await openInChrome(target);
    return `Opened ${new URL(target).hostname}.`;
  },

  async google_search({ query }) {
    const q = String(query || "").trim().slice(0, 300);
    if (!q) throw new Error("Search query is empty.");
    await openInChrome(`https://www.google.com/search?q=${encodeURIComponent(q)}`);
    return `Searching Google for "${q}".`;
  },

  async youtube_search({ query }) {
    const q = String(query || "").trim().slice(0, 300);
    if (!q) throw new Error("Search query is empty.");
    await openInChrome(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
    return `Searching YouTube for "${q}".`;
  },

  async open_folder({ folder }) {
    const target = FOLDERS[String(folder || "").toLowerCase()];
    if (!target) throw new Error(`Folder "${folder}" is not supported.`);
    if (IS_WIN) await run("explorer.exe", [target]);
    else await run(IS_MAC ? "open" : "xdg-open", [target]);
    return `Opened your ${folder} folder.`;
  },

  async type_text({ text }) {
    if (!IS_WIN) throw new Error("Typing is Windows-only right now.");
    const value = String(text || "").slice(0, 2000);
    if (!value) throw new Error("Nothing to type.");
    // Text is passed via an environment variable, never interpolated into the script.
    const script =
      "Start-Sleep -Milliseconds 350; $w = New-Object -ComObject WScript.Shell; $w.SendKeys($env:ULTRON_TYPE_TEXT)";
    await powershell(script, { ULTRON_TYPE_TEXT: escapeSendKeys(value) });
    return "Typed it out.";
  },

  async media({ key }) {
    const codes = { play_pause: 179, next: 176, previous: 177, mute: 173, volume_up: 175, volume_down: 174 };
    const code = Object.hasOwn(codes, key) ? codes[key] : undefined;
    if (!code) throw new Error("Unknown media key.");
    const times = key === "volume_up" || key === "volume_down" ? 5 : 1;
    await sendVirtualKey(code, times);
    return {
      play_pause: "Toggled playback.",
      next: "Next track.",
      previous: "Previous track.",
      mute: "Toggled mute.",
      volume_up: "Volume up.",
      volume_down: "Volume down.",
    }[key];
  },

  async lock_screen() {
    if (!IS_WIN) throw new Error("Lock is Windows-only right now.");
    await run("rundll32.exe", ["user32.dll,LockWorkStation"]);
    return "Screen locked.";
  },
};

// ---------- HTTP server ----------
function send(res, status, body, origin) {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Private-Network": "true",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function validSession(token, origin) {
  const session = sessions.get(token);
  return !!session && session.origin === origin && session.until > Date.now();
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;

  if (req.method === "OPTIONS") {
    if (!isAllowedOrigin(origin)) {
      res.writeHead(403);
      res.end();
      return;
    }
    res.writeHead(204, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Ultron-Token",
      "Access-Control-Allow-Private-Network": "true",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    });
    res.end();
    return;
  }

  if (!isAllowedOrigin(origin)) {
    send(res, 403, { ok: false, error: "Origin not allowed." });
    return;
  }

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  if (req.method === "GET" && url.pathname === "/health") {
    const authed = validSession(req.headers["x-ultron-token"], origin);
    send(
      res,
      200,
      { ok: true, agent: "ultron-desktop", version: VERSION, platform: process.platform, paired: authed,
        autoLink: !!ownerKey && origin === ownerOrigin, backgroundWake: wake?.status(), windowsActions: IS_WIN && fs.existsSync(path.join(__dirname,".venv","Scripts","python.exe")) },
      origin
    );
    return;
  }

  if (paused) return send(res, 403, {ok:false,error:"Desktop control is paused."}, origin);
  if (req.method === "POST" && url.pathname === "/core") {
    const token = req.headers["x-ultron-token"];
    if (!validSession(token,origin) || origin !== ownerOrigin) return send(res,401,{ok:false},origin);
    if (!wake) return send(res,404,{ok:false},origin);
    return wake.attach(res,sessions.get(token),url.searchParams.get("wake"),origin);
  }
  if (req.method === "POST" && url.pathname === "/challenge" && origin === ownerOrigin && ownerKey && !autoBlocked) {
    for (const [key, expiry] of challenges) if (expiry <= Date.now()) challenges.delete(key);
    if (challenges.size >= 32) return send(res, 429, {ok:false}, origin);
    const challenge = crypto.randomBytes(32).toString("base64url");
    challenges.set(challenge, Date.now() + 30000);
    return send(res, 200, {challenge}, origin);
  }

  if (req.method === "POST" && ["/pair","/connect"].includes(url.pathname)) {
    if (!origin || !isAllowedOrigin(origin)) {
      send(res, 403, { ok: false, error: "Origin not allowed to auto-pair." }, origin);
      return;
    }
    if (url.pathname === "/connect") {
      const [challenge,proof] = String(req.headers["x-ultron-token"] || "").split(".");
      const expiry = challenges.get(challenge);
      challenges.delete(challenge);
      if (!ownerKey || origin !== ownerOrigin || autoBlocked || !expiry || expiry <= Date.now() ||
          !proof || !crypto.verify(null, Buffer.from(origin + "|" + challenge), ownerKey, Buffer.from(proof,"base64url"))) {
        return send(res, 401, {ok:false}, origin);
      }
    } else {
      if (req.headers["x-ultron-token"] !== code) return send(res, 401, {ok:false}, origin);
      rotateCode();
      if (origin === ownerOrigin) autoBlocked = false;
    }
    for (const [key, session] of sessions) if (session.until <= Date.now()) revoke(key);
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(token, {origin, until: Date.now() + 12 * 3600000, controller:new AbortController()});
    return send(res, 200, {ok: true, token, version:VERSION}, origin);
  }

  if (req.method === "POST" && url.pathname === "/revoke") {
    const token = req.headers["x-ultron-token"];
    if (validSession(token, origin)) revoke(token);
    return send(res, 200, {ok: true}, origin);
  }

  if (req.method === "POST" && ["/action","/transcribe"].includes(url.pathname)) {
    if (!validSession(req.headers["x-ultron-token"], origin)) {
      send(res, 401, { ok: false, error: "Invalid pairing token." }, origin);
      return;
    }
    const audio = url.pathname === "/transcribe";
    const parts = [];
    let size = 0;
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > (audio ? 480000 : 10000)) return req.destroy();
      parts.push(chunk);
    });
    req.on("end", async () => {
      try {
        if (paused || !validSession(req.headers["x-ultron-token"],origin)) return send(res,401,{ok:false},origin);
        const raw = Buffer.concat(parts);
        if (audio && (!size || size % 2)) return send(res,400,{ok:false},origin);
        const body = audio ? null : JSON.parse(raw.toString("utf8"));
        if (audio || advanced.has(body.type)) {
          const session = sessions.get(req.headers["x-ultron-token"]);
          const result = await windowsTask(audio ? raw : body,AbortSignal.any([controller.signal,session.controller.signal]));
          return send(res,200,{ok:true,...result},origin);
        }
        const handler = Object.hasOwn(handlers, body.type) ? handlers[body.type] : null;
        if (!handler) {
          send(res, 400, { ok: false, error: `Unsupported action "${body.type}".` }, origin);
          return;
        }
        const message = await handler(body);
        send(res, 200, { ok: true, message }, origin);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.log(`[ultron-agent] ✗ ${message}`);
        send(res, 500, { ok: false, error: message }, origin);
      }
    });
    return;
  }

  send(res, 404, { ok: false, error: "Not found." }, origin);
});

function showTray(attempt = 0) {
  const tray = spawn("powershell.exe", ["-NoProfile", "-STA", "-File", path.join(__dirname,"tray.ps1"),String(process.pid)], {
    windowsHide:true, stdio:["ignore","pipe","inherit"]
  });
  tray.on("error", () => console.warn("Windows tray unavailable."));
  tray.on("close", () => {
    wake?.tray(false);
    if (attempt < 3) setTimeout(() => showTray(attempt + 1), 3000);
  });
  let pending = "";
  tray.stdout.setEncoding("utf8");
  tray.stdout.on("data", chunk => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop();
    for (const line of lines) {
      if (line === "ready") wake?.tray(true);
      if (line === "mute" || line === "unmute") wake?.pause(line==="mute",true);
      if (line === "quit") { wake?.tray(false); process.exit(0); }
      if (line === "revoke" || line === "pause") {
        for (const token of sessions.keys()) revoke(token);
        challenges.clear();
        autoBlocked = line === "revoke";
        rotateCode();
      }
      if (line === "pause") { paused = true; wake?.pause(true); }
      if (line === "resume") { paused = false; wake?.pause(false); }
    }
  });
}

server.on("error", error => {
  if (error.code === "EADDRINUSE") {
    console.error("Desktop agent port is already in use:", PORT);
    process.exit(98);
  }
  throw error;
});
server.listen(PORT, HOST, () => {
  rotateCode();
  setInterval(rotateCode, 600000).unref();
  if (IS_WIN && process.argv.includes("--tray")) showTray();
  console.log("");
  console.log("  ULTRON Desktop Agent is online");
  console.log(`  Listening on  http://${HOST}:${PORT}  (local only)`);
  console.log("");
  console.log("  Read the single-use code from", TOKEN_FILE);
  console.log("  Press Ctrl+C to stop.");
  console.log("");
});
