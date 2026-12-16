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
const AGENT_SCRIPT = path.join(__dirname, "ultron-agent.mjs");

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

// Start agent right away in the background (detached, hidden)
const child = spawn(process.execPath, [AGENT_SCRIPT, "--tray", "--wake"], {
  detached: true,
  stdio: "ignore",
  windowsHide: true,
});
child.unref();
console.log("ULTRON Desktop Agent started in background (127.0.0.1:47823).");
