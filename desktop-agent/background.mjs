import {spawn} from "node:child_process";
import {randomBytes} from "node:crypto";
import {existsSync,writeFileSync,unlinkSync} from "node:fs";
import {createInterface} from "node:readline";
import {fileURLToPath} from "node:url";

const here = name => fileURLToPath(new URL(name,import.meta.url));
const pauseFile = here(".wake-paused");
const states = new Set(["listening","locked","unavailable","awake"]);

export function createHandoff() {
  let pending;
  return {
    issue(command) {
      const id = randomBytes(24).toString("base64url");
      pending = {id,command};
      setTimeout(()=>{ if (pending?.id===id) pending=undefined; },30000).unref();
      return id;
    },
    take(id) {
      if (!pending || pending.id!==id) return null;
      const {command}=pending;
      pending=undefined;
      return command;
    },
    clear(){ pending=undefined; },
  };
}

export function backgroundWake(openCore) {
  const handoff = createHandoff();
  let ready = false, blocked = false, muted = existsSync(pauseFile);
  let child, timer, clients = 0, state = "starting";
  function status(value) {
    state = value;
    writeFileSync(here(".wake-status"), value);
  }
  function stop() {
    clearTimeout(timer);
    const previous=child;
    child=undefined;
    previous?.stdin.end();
  }
  function reconcile() {
    if (!ready || muted || blocked || clients) {
      stop();
      status(!ready ? "offline" : muted || blocked ? "paused" : "core");
      return;
    }
    if (child) return;
    clearTimeout(timer);
    status("starting");
    const worker = spawn(here(".venv/Scripts/python.exe"),["-X","utf8","-u",here("wake.py")],
      {windowsHide:true,stdio:["pipe","pipe","ignore"]});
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
      status("opening");
      const id=handoff.issue(event.command);
      openCore(id).catch(()=>status("unavailable"));
      timer=setTimeout(reconcile,12000);
    });
  }
  return {
    status:()=>state,
    tray(available) {
      ready=available;
      if (!ready) handoff.clear();
      reconcile();
    },
    pause(value, persistent=false) {
      if (persistent) {
        muted=value;
        if (value) writeFileSync(pauseFile,"paused");
        else if (existsSync(pauseFile)) unlinkSync(pauseFile);
      } else blocked=value;
      if (value) handoff.clear();
      reconcile();
    },
    attach(res,session,id,origin) {
      clients++;
      reconcile();
      const command=handoff.take(id);
      res.writeHead(200,{"Content-Type":"application/x-ndjson","Cache-Control":"no-store",
        "Access-Control-Allow-Origin":origin,"Vary":"Origin"});
      res.write(JSON.stringify({command})+"\n");
      const end=()=>res.end();
      const ping=setInterval(()=>{
        if (session.until<=Date.now()) end();
        else res.write("\n");
      },15000);
      session.controller.signal.addEventListener("abort",end,{once:true});
      res.once("close",()=>{
        session.controller.signal.removeEventListener("abort",end);
        clearInterval(ping);
        clients--;
        reconcile();
      });
    }
  };
}
