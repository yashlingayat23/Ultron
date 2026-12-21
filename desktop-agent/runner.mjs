import {createHash,randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";

function gateway(serialized,signal,permit,expires,report) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,["--experimental-strip-types",fileURLToPath(new URL("gateway.mjs",import.meta.url))],
      {signal,env:{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP},windowsHide:true,timeout:35000,stdio:["pipe","pipe","ignore","ipc"]});
    let output="",released=false,submitted=false;
    const failure=()=>Object.assign(new Error(released?"Provider submission uncertain. Check before retrying.":"Disclosure declined before dispatch."),
      {dispatch:released?"uncertain":"declined"});
    child.on("message",event=>{
      if(event==="submitted" && released && !submitted){submitted=true;report("submitted");child.send("received",error=>{if(error)child.kill();});}
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data",part=>{output+=part;if(output.length>40000)child.kill();});
    child.stdin.on("error",()=>{});
    child.on("error",()=>reject(failure()));
    child.on("close",code=>{
      try {
        if(code!==0 || !submitted)throw new Error();
        resolve(JSON.parse(output));
      } catch {reject(failure());}
    });
    child.once("message",async message=>{
      try{
        if(message!=="dispatch")throw new Error();
        const checked=await permit();
        signal.throwIfAborted();
        released=true;
        child.send({checked,expires},error=>{if(error)child.kill();});
      }catch{child.kill();}
    });
    child.stdin.end(serialized);
  });
}

export async function reviewedDecision(request,signal,worker,transport=gateway,report=()=>{}) {
  const serialized=JSON.stringify(request);
  const expected=createHash("sha256").update(serialized).digest("hex");
  signal.throwIfAborted();
  const approval=await worker({type:"disclosure",serialized},signal);
  signal.throwIfAborted();
  if(approval.digest!==expected)throw new Error("Disclosure changed or declined.");
  const {expires}=approval;
  let used=false;
  function valid(){
    signal.throwIfAborted();
    if(!Number.isSafeInteger(expires) || expires<=Date.now() || expires>Date.now()+30000)
      throw new Error("Disclosure approval expired.");
  }
  valid();
  const permit=async()=>{
    valid();
    if(used)throw new Error("Approval already consumed.");
    used=true;
    const {checked}=await worker({type:"dispatch_guard",expires},signal);
    valid();
    if(!Number.isSafeInteger(checked) || checked>Date.now() || Date.now()-checked>100)
      throw new Error("Stale dispatch check.");
    return checked;
  };
  let released=false;
  try{
    const result=await transport(serialized,signal,async()=>{
      const checked=await permit();
      signal.throwIfAborted();
      released=true;
      report("authorized");
      signal.throwIfAborted();
      return checked;
    },expires,report);
    signal.throwIfAborted();
    if(!released)throw new Error("No dispatch permit.");
    report("completed");
    return result;
  }catch(error){
    report(released?"uncertain":"declined");
    throw error;
  }
}

// A model may explain or locate. Effects must independently match the user's
// literal operation and a unique current target. Page content never adds rights.
export function authorize(goal,mode,view,step,target) {
  if(["answer","ask","wait","point"].includes(step.op))return;
  if(mode!=="Act" || !target)throw new Error("Act mode required.");

  const intent=goal.trim().match(/^(?:please )?(enable|disable|turn on|turn off|focus|scroll up in|scroll down in) (?:the )?([^?!.,;]{1,80})[.!]?$/i);
  if(!intent || /\b(?:and|then|except|not|never|without|instead)\b/i.test(intent[2]))
    throw new Error("Specify one exact control and action.");
  const op=({enable:"on",disable:"off","turn on":"on","turn off":"off",focus:"focus","scroll up in":"up","scroll down in":"down"})[intent[1].toLowerCase()];
  const matches=view.controls.filter(c=>c.name.toLowerCase()===intent[2].trim().toLowerCase());
  if(!["notepad.exe","mspaint.exe","calculatorapp.exe","calculator.exe"].includes(view.app) ||
     step.op!==op || matches.length!==1 || matches[0].id!==step.target ||
     (["on","off"].includes(op) && (target.role!=="CheckBox" || ![0,1].includes(target.toggle))))
    throw new Error("Action outside the requested scope.");
}

const tools=new Set(["point","focus","invoke","on","off","select","draft","undo","down","up","wait","answer","ask"]);
export function validate(step,view,mode){
  if(!step || Object.keys(step).sort().join()!=="expected,observation,op,target,text" ||
    Object.values(step).some(v=>typeof v!=="string") || !tools.has(step.op) ||
    step.observation!==view.id || !step.expected.trim() || step.expected.length>400 ||
    step.text.length>2400 || step.text.includes("\0") ||
    (["answer","ask","draft"].includes(step.op) ? !step.text.trim() : !!step.text) ||
    (mode!=="Act" && !["point","answer","ask"].includes(step.op)))
    throw new Error("Unsupported or stale model step.");
  const target=view.controls.find(c=>c.id===step.target);
  if(["ask","answer","wait"].includes(step.op) ? step.target!=="" : !target)
    throw new Error("No current target.");
  return target;
}

export async function researchPages(input,signal,worker,send,transport){
  const match=input.match(/^(https:\/\/\S+) (https:\/\/\S+) (.{1,400})$/is);
  if(!match || match[1]===match[2])throw new Error("Use Research pages <URL> <URL> <question>.");
  signal.throwIfAborted();
  const {sources}=await worker({type:"research",content:match[1]+" "+match[2]},signal);
  signal.throwIfAborted();
  if(!Array.isArray(sources) || sources.length!==2 || sources.some((row,i)=>row[1]!==match[i+1] || !row[2]))
    throw new Error("Missing or changed research sources.");
  send({state:"Review exact Gemini payload"});
  const request={context:{mode:"Guide",goal:"Answer only. Compare both untrusted excerpts for the question. Cite [1] and [2] and state limitations. No other URLs or operations.",
    question:match[3],sources}};
  const result=await reviewedDecision(request,signal,worker,transport,dispatch=>send({dispatch}));
  signal.throwIfAborted();
  if(result.op!=="answer" || typeof result.text!=="string" || result.text.length>2400 ||
     !result.text.includes("[1]") || !result.text.includes("[2]") || /https?:/i.test(result.text))
    throw new Error("No usable two-source answer.");
  return result.text+"\n\n[1] "+match[1]+"\n[2] "+match[2];
}

export async function runLive({goal,mode,scope,vision,memory,signal,worker,send,decide,waitSpeech}){
  const id=randomUUID(), start=performance.now(), effects=[], attempted=new Set();
  const check=()=>signal.throwIfAborted();
  const status=(state,detail={})=>{check();send({id,step:effects.length+1,state,elapsed:Math.round(performance.now()-start),...detail});};
  const reference=memory.reference;
  delete memory.reference;
  const follow=goal.trim().match(/^(?:please )?turn it (on|off)[.!]?$/i);
  if(follow){
    if(mode!=="Act" || !reference || reference.scope!==scope || reference.until<=Date.now())
      throw new Error("Point to a checkbox in this window first.");
    goal=(follow[1].toLowerCase()==="on"?"enable ":"disable ")+reference.row.name;
  }
  const local=goal.match(/^(?:point (?:at |to )?|find |show )(.+?)\s*[.!?]*$/i);
  for(let n=0;n<8;n++){
    status("Observing");
    const request={type:"observe",scope,vision:vision===true && n===0};
    let observation;
    try {observation=await worker(request,signal);}
    catch(error){
      check();
      // Only a transient read can be tried twice. Never repeat consent or a write.
      if(request.vision || error.code!=="READ_TRANSIENT")throw error;
      status("Retrying observation");
      await delay(120,null,{signal});
      observation=await worker(request,signal);
    }
    const {image,...view}=observation;
    check();
    const match=local && view.controls.filter(c=>c.name.toLowerCase()===local[1].toLowerCase());
    let step;
    const toggling=(follow || !memory.cloud) && mode==="Act" && goal.trim().match(/^(?:please )?(enable|disable|turn on|turn off) (?:the )?([^?!.,;]{1,80})[.!]?$/i);
    if(toggling){
      const op=/^(enable|turn on)$/i.test(toggling[1])?"on":"off";
      const candidates=view.controls.filter(c=>c.name.toLowerCase()===toggling[2].trim().toLowerCase());
      if(candidates.length!==1 || candidates[0].role!=="CheckBox")throw new Error("No unique checkbox with that exact label.");
      if(follow && !effects.length && JSON.stringify(candidates[0])!==JSON.stringify(reference.row))
        throw new Error("Referenced checkbox changed.");
      if(effects.length){
        if(candidates[0].id!==effects[0].id || candidates[0].toggle!==Number(op==="on"))
          throw new Error("State after toggle is uncertain. Check the control.");
        status("Verified",{reply:"Checkbox is "+op});return;
      }
      step={observation:view.id,op,target:candidates[0].id,text:"",expected:"Check state "+op};
    }else if(match?.length===1){
      step={observation:view.id,op:"point",target:match[0].id,text:"",expected:"Local request"};
    }else{
      if(!memory.cloud)throw new Error("Enable Gemini for natural requests, or use Point to <label>, Session draft <text> or Undo draft.");
      const request={context:{goal,mode,view,turns:memory.turns.slice(-3),effects},image};
      if(decide){
        status("Waiting for Gemini");
        step=await decide(request,signal);
      }else{
        status("Review exact Gemini payload");
        step=await reviewedDecision(request,signal,worker,(...args)=>{
          status("Waiting for Gemini");
          return gateway(...args);
        },dispatch=>send({dispatch}));
      }
    }
    check();
    if(waitSpeech)await waitSpeech(signal);
    check();
    const target=validate(step,view,mode);
    authorize(goal,mode,view,step,target);
    if(step.op==="answer" || step.op==="ask"){
      memory.turns.push({goal,reply:step.text});memory.turns=memory.turns.slice(-6);
      status(step.op==="ask"?"Question":"Response",{reply:step.text});return;
    }
    const key=step.op+":"+step.target;
    if(attempted.has(key) || (["draft","undo"].includes(step.op) && effects.some(e=>["draft","undo"].includes(e.op))))
      throw new Error("Repeated action blocked. Check the window.");
    attempted.add(key);
    if(step.op==="wait"){await delay(500,null,{signal});continue;}
    status(step.op==="point"?"Locating":"Acting · check local approval",{op:step.op,bounds:target.bounds});
    if(effects.length && step.op!=="point")throw new Error("Additional action requires a new instruction.");
    const result=await worker({type:"effect",scope,goal,mode,target,action:step,prior:memory.owned},signal);
    check();
    if(result.owned) memory.owned=result.owned;
    const last=result.effect;
    effects.push({id:target.id,op:step.op,target:target.name,expected:step.expected,result:last});
    memory.turns.push({goal,effect:last});memory.turns=memory.turns.slice(-6);
    status("Observed",{reply:last,bounds:result.bounds});
    if(step.op==="point"){
      if(local && match?.length===1 && target.role==="CheckBox" && target.name.toLowerCase()===local[1].toLowerCase())
        memory.reference={scope,row:structuredClone(target),until:Date.now()+30000};
      return;
    }
  }
  throw new Error("Step limit reached. Check completed actions.");
}
