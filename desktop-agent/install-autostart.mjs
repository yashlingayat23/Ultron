#!/usr/bin/env node
/**
 * Registers (or removes) ULTRON Desktop Agent to auto-start silently
 * whenever you log in to Windows, and starts it immediately.
 *
 * Usage:
 *   npm run agent:install
 *   npm run agent:uninstall
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AGENT_SCRIPT = path.join(__dirname, "launcher.mjs");

if (process.platform !== "win32") {
  console.log("Auto-start installer currently targets Windows. Run `npm run agent` on macOS/Linux.");
  process.exit(0);
}

const startupDir = path.join(
  process.env.APPDATA || "",
  "Microsoft",
  "Windows",
  "Start Menu",
  "Programs",
  "Startup"
);
const vbsPath = path.join(startupDir, "UltronDesktopAgent.vbs");
const uninstall = process.argv.includes("--uninstall");

if (uninstall) {
  if (fs.existsSync(vbsPath)) {
    fs.unlinkSync(vbsPath);
    console.log("Removed ULTRON Desktop Agent from Windows Startup:", vbsPath);
  } else {
    console.log("ULTRON Desktop Agent was not registered in Windows Startup.");
  }
  process.exit(0);
}

fs.mkdirSync(startupDir, { recursive: true });
const nodeExe = process.execPath.replace(/"/g, '""');
const agentArg = AGENT_SCRIPT.replace(/"/g, '""');
const vbsContent = `Set WshShell = CreateObject("WScript.Shell")\nWshShell.Run """${nodeExe}"" ""${agentArg}"" --tray --wake", 0, False\n`;

fs.writeFileSync(vbsPath, vbsContent, "utf8");
console.log("Registered Windows Startup launcher:", vbsPath);

const port = Number(process.env.ULTRON_AGENT_PORT || 47823);
async function healthy() {
  try {
    const res = await fetch("http://127.0.0.1:"+port+"/health", {
      headers:{Origin:"http://localhost:3000"}, redirect:"error", signal:AbortSignal.timeout(1200)
    });
    const data = await res.json();
    return res.ok && data.agent === "ultron-desktop" ? data : null;
  } catch { return null; }
}
if (await healthy()) {
  console.log("Agent already running. Exit it from the tray before restarting to apply updates.");
  process.exit(0);
}
const child = spawn(process.execPath, [AGENT_SCRIPT, "--tray", "--wake"], {
  detached: true,
  stdio: "ignore",
  windowsHide: true,
});
child.unref();
for (let i=0;i<20;i++) {
  await new Promise(resolve=>setTimeout(resolve,500));
  const agent = await healthy();
  if (agent && agent.backgroundWake && !["offline","starting"].includes(agent.backgroundWake)) {
    console.log("Desktop agent online. Wake state:",agent.backgroundWake);
    process.exitCode = agent.backgroundWake === "unavailable" ? 1 : 0;
    break;
  }
  if (i===19) throw new Error("Could not verify tray startup. Check the agent port, microphone and Python setup.");
}
