import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {existsSync} from "node:fs";

const local = name => fileURLToPath(new URL(name, import.meta.url));
const python = local("./.venv/Scripts/python.exe");
export const advanced = new Set(["inspect","screen","shortcut","click","scroll","brightness","project","organize","shortlist","photoshop","copy_word"]);
const busy = new Set();

export async function windowsTask(input, signal) {
  const audio = Buffer.isBuffer(input);
  if (!existsSync(python)) throw new Error("Run npm run agent:setup on the laptop first.");
  if (busy.has(audio)) throw new Error("Another laptop request is still running.");
  busy.add(audio);
  try {
    return await new Promise((resolve,reject)=>{
      const child = spawn(python, ["-X","utf8",local(audio ? "./listen.py" : "./windows.py"),process.execPath],
        {windowsHide:true,timeout:audio ? 25000 : 85000,signal,stdio:["pipe","pipe","pipe"]});
      let output="";
      child.on("error",reject);
      child.stdin.on("error",()=>{});
      child.stderr.resume();
      child.stdout.setEncoding("utf8");
      child.stdout.on("data",chunk=>{
        output+=chunk;
        if (output.length>2500000) child.kill();
      });
      child.on("close",code=>{
        try {
          if (code !== 0) throw new Error();
          const result=JSON.parse(output);
          if(result.error) reject(new Error(result.error));
          else resolve(result);
        } catch {
          reject(new Error(audio ? "Local transcription unavailable. Run npm run agent:setup." : "Windows command failed or timed out."));
        }
      });
      child.stdin.end(audio ? input : JSON.stringify(input));
    });
  } finally { busy.delete(audio); }
}
