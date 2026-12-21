import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {existsSync,readFileSync} from "node:fs";

const local = name => fileURLToPath(new URL(name, import.meta.url));
const python = local("./.venv/Scripts/python.exe");
// Target the interpreter itself. The Windows venv launcher may leave its child
// running after an AbortSignal terminates only the launcher.
export function pythonWorker(script, args, options) {
  const cfg = readFileSync(local(".venv/pyvenv.cfg"),"utf8");
  const exe = cfg.match(/^executable\s*=\s*(.+)$/mi)?.[1].trim();
  if (!exe || !existsSync(exe)) throw new Error("Python interpreter unavailable.");
  const bootstrap = "import sys,site,runpy,os;site.addsitedir(sys.argv.pop(1));sys.argv.pop(0);sys.path.insert(0,os.path.dirname(sys.argv[0]));runpy.run_path(sys.argv[0],run_name='__main__')";
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    /^(systemroot|windir|comspec|path|pathext|temp|tmp|userprofile|localappdata|appdata|programdata|programfiles(?:\(x86\))?|programw6432|commonprogramfiles|homedrive|homepath|processor_architecture|number_of_processors)$/i.test(key)));
  return spawn(exe,["-I","-S","-B","-X","utf8","-u","-c",bootstrap,local(".venv/Lib/site-packages"),local(script),...args],{...options,env});
}

export const advanced = new Set(["inspect","screen","shortcut","click","scroll","brightness","project","organize","shortlist","photoshop","copy_word"]);
const busy = new Set();

export async function windowsTask(input, signal, activity) {
  const audio = Buffer.isBuffer(input);
  if (!existsSync(python)) throw new Error("Run npm run agent:setup on the laptop first.");
  if (busy.has(audio)) throw new Error("Another laptop request is still running.");
  busy.add(audio);
  try {
    return await new Promise((resolve,reject)=>{
      signal?.throwIfAborted();
      const child = pythonWorker(audio ? "./listen.py" : "./windows.py",[process.execPath],
        {windowsHide:true,timeout:audio ? 25000 : 85000,signal,stdio:["pipe","pipe","pipe"]});
      let output="";
      child.on("error",error=>{if(!signal?.aborted) reject(error);});
      child.stdin.on("error",()=>{});
      child.stderr.resume();
      child.stdout.setEncoding("utf8");
      child.stdout.on("data",chunk=>{
        output+=chunk;
        if (output.length>2500000) child.kill();
      });
      child.on("close",code=>{
        try {
          if (signal?.aborted) return reject(signal.reason);
          if (code !== 0) throw new Error();
          const result=JSON.parse(output);
          if(result.error) reject(Object.assign(new Error(result.error),{code:result.code}));
          else resolve(result);
        } catch {
          reject(new Error(audio ? "Local transcription unavailable. Run npm run agent:setup." : "Windows command failed or timed out."));
        }
      });
      child.stdin.end(audio ? input : JSON.stringify({...input,_activity:activity}));
    });
  } finally { busy.delete(audio); }
}

export async function withActivity(parent, run){
  parent.throwIfAborted();
  const name=randomBytes(16).toString("hex");
  const controller=new AbortController();
  const signal=AbortSignal.any([parent,controller.signal]);
  const child=pythonWorker("activity.py",[],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
  const interrupt=()=>controller.abort(new Error("User activity or monitor interruption. Review before retrying."));
  let timer=setTimeout(interrupt,3000);
  child.on("error",interrupt);
  child.on("exit",interrupt);
  child.stdin.on("error",interrupt);
  child.stdin.write(name+"\n");
  const release=()=>child.stdin.end();
  signal.addEventListener("abort",release,{once:true});
  const closed=new Promise(resolve=>child.once("close",resolve));
  const lines=createInterface({input:child.stdout});
  try {
    await new Promise((resolve,reject)=>{
      const failed=()=>reject(signal.reason);
      signal.addEventListener("abort",failed,{once:true});
      lines.on("line",line=>{
        if(line!=="alive" && line!=="ready")return interrupt();
        clearTimeout(timer);
        timer=setTimeout(interrupt,450);
        if(line==="ready"){signal.removeEventListener("abort",failed);resolve();}
      });
    });
    signal.throwIfAborted();
    const result=await run(signal,name);
    signal.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
    lines.close();
    signal.removeEventListener("abort",release);
    release();
    const kill=setTimeout(()=>child.kill(),200);
    await closed;
    clearTimeout(kill);
  }
}
