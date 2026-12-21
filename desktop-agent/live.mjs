import {randomUUID} from "node:crypto";
import {createInterface} from "node:readline";
import {setTimeout as delay} from "node:timers/promises";
import {pythonWorker,windowsTask,withActivity} from "./windows.mjs";
import {runLive,researchPages} from "./runner.mjs";

const pipes={windowsHide:true,stdio:["pipe","pipe","ignore"]};
const appNames=new Map([
  ["chrome","chrome"],["google chrome","chrome"],["notepad","notepad"],["note pad","notepad"],
  ["calculator","calculator"],["calc","calculator"],["paint","paint"],
  ["whatsapp","whatsapp"],["whats app","whatsapp"],
  ["edge","edge"],["microsoft edge","edge"],["file explorer","explorer"],
  ["explorer","explorer"],["vs code","vscode"],["visual studio code","vscode"],
]);

export function directLiveApp(goal) {
  const text=goal.trim().toLowerCase().replace(/[.!]+$/,"").replace(/\s+/g," ");
  const match=text.match(/^(?:please )?(?:open|launch) (?:the )?([a-z ]+)$/)
    || text.match(/^(?:please )?([a-z ]+) (?:kholo|khol do|open karo)$/);
  return match ? appNames.get(match[1]) : undefined;
}
function receive(child,fn){
  child.stdin.on("error",()=>{});
  child.on("error",()=>{});
  createInterface({input:child.stdout}).on("line",line=>{
    let e;
    try {e=JSON.parse(line);}catch{return;}
    fn(e);
  });
}

export function openLive(draft,closed,{worker=windowsTask,decide,overlay="overlay.py",observe=()=>{},ready=Promise.resolve(),spawn=pythonWorker,monitor=withActivity,focusDelay=3000}={}){
  const ui=spawn(overlay,[],pipes);
  let closingMic=ready;
  let previousGoal="";
  let pendingDraft,snapshot;
  let uncertain=false,effectUnverified=false,hold,changedAt=Date.now(),grantUntil=0;
  const waitSpeech=async signal=>{
    while(hold && !signal.aborted)await hold.done;
    signal.throwIfAborted();
  };
  function resume(){
    if(hold){clearTimeout(hold.timer);hold.resolve();hold=undefined;}
  }
  let mic, job, scope, expiry, ended=false, mute=true, speak=false, mode="Guide", talking=false;
  let memory={turns:[],cloud:false}, queue=Promise.resolve(), status="Ready", revision=0;
  const send=event=>{
    if(ended)return;
    if(event.dispatch){
      uncertain=["authorized","submitted","uncertain"].includes(event.dispatch);
      if(event.dispatch==="submitted")event.state="Submitted to provider";
    }
    if(event.state)status=event.state;
    observe(event);
    ui.stdin.write(JSON.stringify({...event,revision})+"\n");
  };
  function microphone(){
    if(ended || mute || !scope){
      if(mic){
        closingMic=new Promise(resolve=>mic.once("close",resolve));
        mic.kill();mic=undefined;
      }
      send({mic:"Muted"});
      return;
    }
    if(mic)return;
    if(closingMic){
      const exiting=closingMic;
      exiting.then(()=>{if(closingMic===exiting){closingMic=undefined;microphone();}});
      return;
    }
    send({mic:"Loading local Whisper"});
    const child=mic=spawn("wake.py",["--live"],pipes);
    child.on("close",()=>{
      if(child===mic){mic=undefined;mute=true;stop();send({mic:"Unavailable"});}
    });
    let speechRevision,speechSnapshot,echo=false;
    receive(child,e=>{
      if(child!==mic)return;
      if(e.state==="locked")return end();
      if(e.state==="unavailable"){mute=true;stop();send({mic:"Unavailable"});return;}
      if(e.state==="overflow"){speechRevision=undefined;stop();return;}
      if(e.state==="speech"){
        if(e.acquired!==undefined && e.acquired<=changedAt){speechRevision=undefined;stop();return;}
        echo=talking;
        if(talking || uncertain || pendingDraft)stop();
        resume();
        const gate=Promise.withResolvers();
        hold={...gate,done:gate.promise,timer:setTimeout(stop,18000)};
        hold.acquired=e.acquired;
        speechSnapshot=snapshot;
        speechRevision=revision;
        send({mic:"Hearing speech"});
      }else if(e.state)send({mic:e.state});
      if(speechRevision!==revision || !hold || e.acquired!==hold.acquired)return;
      if(e.state==="empty"){resume();return;}
      if(!e.command)return;
      resume();
      speechRevision=undefined;
      const goal=e.command.replace(/^(?:hey )?ultron[ ,]+/i,"").trim();
      send({mic:"Listening"});
      if(/^(stop|cancel)[.!]?$/i.test(goal))return stop();
      if(/^pause listening[.!]?$/i.test(goal)){mute=true;stop();return;}
      if(/^end session[.!]?$/i.test(goal))return end();
      if(/^what(?:'s| is) the status[?!.]?$/i.test(goal))return send({reply:status});
      if(echo)return send({state:"Playback interrupted. Please repeat your instruction."});
      if(job && previousGoal)memory.turns=[...memory.turns.slice(-4),{superseded:previousGoal}];
      if(job)stop();
      submit(goal,false,speechSnapshot);
    });
  }
  function stop(preserveReference=false){
    if(!preserveReference)delete memory.reference;
    changedAt=Date.now();
    resume();
    revision++;
    uncertain=!!job && uncertain;
    job?.abort();
    job=undefined;
    talking=false;
    send({stop:true,state:uncertain || effectUnverified?"Stopped - outcome uncertain, check the target":"Stopped"});
    microphone();
  }
  function end(){
    if(ended)return;
    mute=true;
    stop();
    clearTimeout(expiry);
    memory={turns:[],cloud:false};scope=undefined;
    send({end:true});ended=true;
    ui.stdin.end();
    setTimeout(()=>ui.kill(),600).unref();
    Promise.allSettled([queue,closingMic]).then(closed);
  }
  function start(fn){
    stop(true);
    uncertain=false;
    effectUnverified=false;
    const current=job=new AbortController();
    const signal=AbortSignal.any([current.signal,AbortSignal.timeout(90000)]);
    queue=queue.then(async()=>{
      if(signal.aborted)return;
      try{await waitSpeech(signal);await fn(signal);}
      catch(error){
        if(!current.signal.aborted)send({state:"Stopped · check window",reply:uncertain || effectUnverified?"Outcome uncertain if dispatched. Check the target before retrying.":signal.aborted?"Task timed out.":error.message});
      }finally{if(job===current)job=undefined;}
    });
  }
  function submit(goal,vision,submitted=snapshot){
    if(!/^turn it (on|off)[.!]?$/i.test(goal))delete memory.reference;
    if(/^(?:please )?open (?:this|that|it)[.!]?$/i.test(goal))
      return send({state:"Choose an app",reply:"Which app should I open? Say the name, for example 'Open Chrome'."});
    const app=directLiveApp(goal);
    if(app){
      if(mode!=="Act" || !scope)
        return send({state:"Local action not started",reply:"Choose an approved window and Act mode first. Then say 'Open "+app+"'. If Windows asks, press Y to approve."});
      previousGoal="";
      start(async signal=>{
        send({goal,state:"Opening "+app,reply:"If Windows asks, press Y to approve.",});
        const result=await monitor(signal,async(active,name)=>{
          await waitSpeech(active);
          if(Date.now()>=grantUntil)throw new Error("Window permission expired. Select Window again.");
          uncertain=true;
          const direct=["chrome","notepad","calculator","paint","whatsapp"].includes(app);
          const output=await worker(direct?{type:"open_app",app,_directOpen:true}:{type:"open_app",app},active,name);
          active.throwIfAborted();
          uncertain=false;
          return output;
        });
        signal.throwIfAborted();
        send({state:"Desktop response",reply:result.message});
      });
      return;
    }
    if(/^(?:session draft|revise draft|dictate|undo draft|new note|compare pages|research pages|find files|preview file|copy file|revise file|edit file|open file)\b/i.test(goal))previousGoal="";
    const draft=goal.match(/^(?:session draft|revise draft|dictate) (.+)$/is);
    if(draft || /^undo (?:session )?draft[.!]?$/i.test(goal)){
      if(mode!=="Act" || !scope)return send({draft:goal,state:"Choose a window and Act mode first"});
      start(async signal=>{
        const id=randomUUID(),issued=revision;
        await monitor(signal,(active,name)=>new Promise((resolve,reject)=>{
          active.throwIfAborted();
          pendingDraft={id,resolve,reject,commit(){
            if(active.aborted || issued!==revision || JSON.stringify(snapshot)!==JSON.stringify(submitted))
              return reject(new Error("Stopped or changed draft."));
            uncertain=true;
            send({draftRequest:{id,session:name,revision:issued,snapshot:submitted,op:draft?"draft":"undo",text:draft?.[1]||""}});
          }};
          active.addEventListener("abort",()=>reject(active.reason),{once:true});
          send({prepareDraft:id});
        }).finally(()=>{pendingDraft=undefined;}));
        uncertain=false;
        send({state:"Verified session draft",reply:"External documents unchanged."});
      });
      return;
    }
    const local=/^check outputs$/i.test(goal)?[goal,"check outputs","work"]:goal.match(/^(new note|compare pages|research pages|find files|preview file|copy file|revise file|edit file|open file)\s+(.+)$/is);
    if(local && (!scope || mode!=="Act"))return send({draft:goal,state:"Choose a window and Act mode first"});
    if(local){
      start(async signal=>{
        send({goal,state:"Local workspace",reply:""});
        const operation=local[1].toLowerCase();
        if(operation==="research pages"){
          if(!memory.cloud)throw new Error("Enable Gemini first. Page excerpts need a separate disclosure review.");
          const result=await monitor(signal,(active,name)=>researchPages(local[2],active,
            async(body,s)=>{
              await waitSpeech(s);
              if(Date.now()>=grantUntil)throw new Error("Expired window grant.");
              uncertain=true;
              const result=await worker({...body,scope,mode},s,name);
              await waitSpeech(s);
              uncertain=false;
              return result;
            },send));
          signal.throwIfAborted();
          send({state:"Research summary",reply:result});
          return;
        }
        const type=operation==="new note"?"note":operation==="compare pages"?"compare":"files";
        uncertain=true;
        const result=await monitor(signal,(active,name)=>worker({type,operation,content:local[2],scope,mode},active,name));
        uncertain=false;
        signal.throwIfAborted();
        send({state:type==="files"?"Local files":"Verified",reply:result.message});
      });
      return;
    }
    if(!scope)return send({draft:goal,state:"Choose a window first"});
    if(vision && !memory.cloud)return send({draft:goal,state:"Enable Gemini before sharing an image"});
    if(!goal || goal.length>800)return;
    if(previousGoal && job)memory.turns=[...memory.turns.slice(-4),{superseded:previousGoal}];
    previousGoal=goal;
    start(async signal=>{
      uncertain=false;
      send({goal,state:"Starting",reply:""});
      let final;
      await monitor(signal,(active,name)=>runLive({
        goal,mode,scope,vision,memory,signal:active,waitSpeech,
        worker:async(body,s)=>{
          await waitSpeech(s);
          if(body.type==="dispatch_guard"){
            if(!scope || Date.now()>=grantUntil)throw new Error("Expired window grant.");
            body={...body,scope};
          }
          if(body.type==="dispatch_guard")uncertain=true;
          if(body.type==="effect" && body.action.op!=="point")effectUnverified=true;
          const result=await worker(body,s,name);
          await waitSpeech(s);
          if(body.type!=="dispatch_guard")uncertain=false;
          return result;
        },decide,
        send:e=>{
          if(active.aborted)return;
          if(e.state==="Verified")effectUnverified=false;
          send(e);
          if(e.reply)final=e.reply;
        }
      }));
      signal.throwIfAborted();
      if(speak && final){
        talking=true;send({say:final,mic:mute?"Muted":"Listening for interruption"});
      }
    });
  }
  function choose(){
    mute=true;
    previousGoal="";scope=undefined;mode="Guide";memory={turns:[],cloud:false};
    clearTimeout(expiry);
    start(async signal=>{
      send({scope:"Screen off",state:"Switch to a non-sensitive window · 3 seconds",reply:"",goal:""});
      await delay(focusDelay,null,{signal});
      const selected=await worker({type:"bind"},signal);
      await worker({type:"authorize",key:"Allow 10 minutes of local control discovery and highlighting in "+selected.app+" — "+selected.title+"? Act mode also allows focus and scrolling. Explicit checkbox changes need review. Drafts stay in Live. No upload until you enable Gemini."},signal);
      signal.throwIfAborted();
      scope=selected;
      grantUntil=Date.now()+600000;
      expiry=setTimeout(end,600000);
      send({scope:"Screen · "+scope.app+" · "+scope.title,hwnd:scope.key[0],state:"Ready · 10 min"});
    });
  }
  ui.on("close",end);
  receive(ui,e=>{
    if(ended)return;
    if(e.snapshot)snapshot=e.snapshot;
    if(e.prepared && pendingDraft?.id===e.prepared)pendingDraft.commit();
    if(e.receipt && pendingDraft?.id===e.receipt){
      if(e.ok)pendingDraft.resolve();else pendingDraft.reject(new Error("Inspect the session draft."));
    }
    if(e.ready)send({draft,mic:"Muted",scope:"Screen off",state:"Choose Window · mic and cloud off"});
    if(e.end)return end();
    if(e.stop)stop();
    if(e.choose)choose();
    if(e.mode){stop();mode=e.mode==="Act"?"Act":"Guide";send({state:"Ready"});}
    if("cloud" in e){stop();memory.cloud=!!scope && e.cloud===true;send({state:memory.cloud?"Gemini enabled":"Local only"});}
    if("speak" in e){speak=e.speak;if(!speak)stop();}
    if(e.spoken && e.spoken===revision){talking=false;send({mic:mute?"Muted":"Listening"});}
    if(e.mute){
      if(!scope)return send({state:"Choose Window before enabling microphone"});
      mute=!mute;if(mute)stop();else microphone();
    }
    if(e.goal){
      const goal=e.goal.trim();
      if(/^(stop|cancel)[.!]?$/i.test(goal))return stop();
      if(/^end session[.!]?$/i.test(goal))return end();
      submit(goal,!!e.vision);
    }
  });
  return {stop,end};
}
