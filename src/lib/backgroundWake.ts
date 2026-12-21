import { updateLease } from "./micLease";
import { getDesktopLink, reconnectDesktop } from "./desktop";

// A live loopback connection tells the agent when Core takes over the mic.
// Closing the tab closes the stream, even if unload handlers never run.
export function attachBackgroundWake(onWake: (command:string,started:number)=>void) {
  updateLease(true);
  const controller = new AbortController();
  const {signal} = controller;
  let timer: ReturnType<typeof setTimeout>;
  const id = location.hash.match(/^#wake=([A-Za-z0-9_-]{32})$/)?.[1];
  let consumed = false;

  async function connect() {
    if (signal.aborted) return;
    try {
      const {url,token} = getDesktopLink();
      if (!token) return;
      const path = id && !consumed ? "/core?wake=" + id : "/core";
      const response = await fetch(url+path,{
        method:"POST", headers:{"X-Ultron-Token":token},signal,redirect:"error",cache:"no-store"
      });
      if (response.status === 404) return;
      if (response.status === 401) await reconnectDesktop();
      if (response.ok && response.body) {
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let header = "";
        let first = true;
        while (!signal.aborted) {
          const {value,done} = await reader.read();
          if (done) break;
          if (!first) continue;
          header += value;
          if (!header.includes("\n")) continue;
          first=false;
          const {command,lease,startedAt}=JSON.parse(header.split("\n")[0]);
          if(signal.aborted || getDesktopLink().token!==token || typeof lease!=="string" || !lease)break;
          updateLease(true,lease);
          if (id && !consumed) {
            consumed=true;
            history.replaceState(history.state,"",location.pathname+location.search);

            if (typeof command === "string" && !signal.aborted && Number.isSafeInteger(startedAt)) onWake(command,startedAt);
          }
        }
      }
    } catch {
      // Reconnect if the local agent restarts or the device resumes from sleep.
    }
    if (!signal.aborted){updateLease(true);timer=setTimeout(connect,1500);}
  }
  void connect();
  return () => { controller.abort(); clearTimeout(timer); };
}

export function reserveBrowserMic(released:()=>void){
  const controller=new AbortController();
  const {signal}=controller;
  void (async()=>{
    try{
      const response=await fetch(getDesktopLink().url+"/browser-mic",{method:"POST",signal,redirect:"error",cache:"no-store"});
      if(!response.ok || !response.body)return;
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let header="";
      while(!signal.aborted){
        const {value,done}=await reader.read();
        if(done || signal.aborted)break;
        if(!header.includes("\n")){
          header+=value;
          if(header.includes("\n") && JSON.parse(header.split("\n")[0]).browser===true)updateLease(false);
        }
      }
    }catch{/* A failed reservation conveys no privileges. */}
    finally{if(!signal.aborted)released();}
  })();
  return ()=>controller.abort();
}
