import {pythonWorker} from "./windows.mjs";
import {randomBytes} from "node:crypto";
import {existsSync,writeFileSync,unlinkSync} from "node:fs";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";

const here = name => fileURLToPath(new URL(name,import.meta.url));
const pauseFile = here(".wake-paused");
const states = new Set(["listening","locked","unavailable","awake"]);

export function createHandoff(openCore) {
  let pending,opener;
  return {
    issue(command) {
      const id = randomBytes(24).toString("base64url");
      opener?.abort();
      pending = {id,command,startedAt:Date.now()};
      if(openCore){
        const current=opener=new AbortController();
        openCore(id,AbortSignal.any([current.signal,AbortSignal.timeout(5000)])).catch(()=>{
          if(pending?.id===id)pending=undefined;
        });
      }
      setTimeout(()=>{ if (pending?.id===id) pending=undefined; },30000).unref();
      return id;
    },
    take(id,record=false) {
      if (!pending || pending.id!==id) return null;
      const result=pending;
      pending=undefined;
      return record ? result : result.command;
    },
    clear(){ pending=undefined;opener?.abort();opener=undefined; },
  };
}

export async function interruptibleRoutine(job,run,spawn=pythonWorker){
  job.signal.throwIfAborted();
  const mic=spawn("wake.py",["--interrupt"],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
  const abort=()=>job.abort();
  const release=()=>mic.kill();
  const closed=new Promise(resolve=>mic.once("close",resolve));
  const timer=setTimeout(abort,10000);
  mic.on("error",abort);
  mic.on("close",abort);
  mic.stdin.on("error",abort);
  job.signal.addEventListener("abort",release,{once:true});
  try{
    await new Promise((resolve,reject)=>{
      job.signal.addEventListener("abort",()=>reject(job.signal.reason),{once:true});
      createInterface({input:mic.stdout}).on("line",line=>{
        try{
          if(JSON.parse(line).state==="listening"){clearTimeout(timer);resolve();return;}
        }catch{/* malformed state stops the routine */}
        abort();
      });
    });
    job.signal.throwIfAborted();
    return await run(job.signal);
  }finally{
    clearTimeout(timer);
    mic.off("close",abort);
    mic.off("error",abort);
    job.signal.removeEventListener("abort",release);
    release();
    await closed;
  }
}

export function backgroundWake(openCore, local = ()=>false) {
  const handoff = createHandoff(openCore);
  const streams=new Set();
  let ready = false, blocked = false, muted = existsSync(pauseFile);
  let generation=0;
  let closing, child, timer, clients = 0, state = "starting";
  function invalidate(){
    generation++;
    handoff.clear();
    stop();
  }
  function status(value) {
    state = value;
    writeFileSync(here(".wake-status"), value);
  }
  function stop() {
    clearTimeout(timer);
    const previous=child;
    child=undefined;
    if(previous){
      closing=new Promise(resolve=>previous.once("close",()=>{
        closing=undefined;
        resolve();
      }));
      previous.kill();
    }
  }
  function reconcile() {
    if (!ready || muted || blocked || clients) {
      stop();
      status(!ready ? "offline" : muted || blocked ? "paused" : "core");
      return;
    }
    if (child)return;
    if(closing){closing.then(reconcile);return;}
    clearTimeout(timer);
    status("starting");
    let worker;
    try {worker = pythonWorker("wake.py",[],
      {windowsHide:true,stdio:["pipe","pipe","ignore"]});} catch {status("unavailable");return;}
    child=worker;
    worker.stdin.on("error",()=>{});
    worker.on("error",()=>{});
    worker.on("close",()=>{
      if (child !== worker) return;
      child=undefined;
      status("unavailable");
      timer=setTimeout(reconcile,10000);
    });
    createInterface({input:worker.stdout}).on("line",line=>{
      if (child !== worker) return;
      let event;
      try {event=JSON.parse(line);} catch {return;}
      if (states.has(event.state)) status(event.state);
      if (typeof event.command !== "string") return;
      stop();
      if(local(event.command))return;
      status("opening");
      handoff.issue(event.command);
      timer=setTimeout(reconcile,12000);
    });
  }
  return {
    cancel(){invalidate();for(const end of streams)end();if(ready)reconcile();},
    interrupting:()=>status("interrupting"),
    restore:reconcile,
    status:()=>state,
    occupied:()=>clients>0,
    settled:()=>closing || Promise.resolve(),
    tray(available) {
      ready=available;
      if (!ready) invalidate();
      reconcile();
    },
    pause(value, persistent=false) {
      if (persistent) {
        muted=value;
        if (value) writeFileSync(pauseFile,"paused");
        else if (existsSync(pauseFile)) unlinkSync(pauseFile);
      } else blocked=value;
      if (value) invalidate();
      reconcile();
    },
    async attach(res,session,id,origin,browserOnly=false) {
      const submitted=generation;
      clients++;
      reconcile();
      await closing;
      if(res.destroyed || session.controller.signal.aborted || submitted!==generation || session.until<=Date.now()){
        clients--;reconcile();res.end();return;
      }
      const lease=session.mic=randomBytes(24).toString("base64url");
      const record=browserOnly?null:handoff.take(id,true);
      res.writeHead(200,{"Content-Type":"application/x-ndjson","Cache-Control":"no-store",
        "Access-Control-Allow-Origin":origin,"Vary":"Origin"});
      res.write(JSON.stringify(browserOnly?{browser:true}:{command:record?.command,startedAt:record?.startedAt,lease})+"\n");
      const end=()=>{session.routine?.abort();session.mic=undefined;res.end();};
      streams.add(end);
      const ping=setInterval(()=>{
        if (session.until<=Date.now()) end();
        else res.write("\n");
      },15000);
      session.controller.signal.addEventListener("abort",end,{once:true});
      res.once("close",()=>{
        session.controller.signal.removeEventListener("abort",end);
        streams.delete(end);
        session.routine?.abort();
        clearInterval(ping);
        if(session.mic===lease)session.mic=undefined;
        clients--;
        reconcile();
      });
    }
  };
}
