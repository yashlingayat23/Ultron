// The Windows startup entry runs this supervisor. A normal tray exit stays stopped.
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {setTimeout as wait} from "node:timers/promises";

const script = fileURLToPath(new URL("./ultron-agent.mjs", import.meta.url));
let failures = 0;
while (failures < 4) {
  const started = Date.now();
  const child = spawn(process.execPath, [script, ...process.argv.slice(2)], {
    windowsHide:true, stdio:"ignore"
  });
  const code = await new Promise(resolve => {
    child.once("error", () => resolve(1));
    child.once("exit", resolve);
  });
  // Don't relaunch after a deliberate exit, termination signal or duplicate launch.
  if (code === 0 || code === null || code === 98) break;
  if (Date.now() - started > 300000) failures = 0;
  if (++failures < 4) await wait(2000 * failures);
  else process.exitCode = 1;
}
