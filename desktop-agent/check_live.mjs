import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {pythonWorker} from "./windows.mjs";
import {openLive} from "./live.mjs";

const options={windowsHide:true,stdio:["pipe","pipe","inherit"]};
const tray=spawn("powershell.exe",["-NoProfile","-STA","-File",fileURLToPath(new URL("check_tray.ps1",import.meta.url))],{...options,timeout:7000});
let fixture,identity,session,finish;
const done=new Promise(resolve=>{finish=resolve;});
const effects=[],goals=[],states=[];
async function worker(body,signal,activity){
  if(body.type==="effect") effects.push(body.action.op);
  const child=pythonWorker("check_effect.py",[],{...options,signal,timeout:5000});
  let out="";
  child.stdout.on("data",chunk=>out+=chunk);
  child.stdin.end(JSON.stringify([...identity,body,activity]));
  const [code]=await once(child,"close");
  assert.equal(code,0);
  return JSON.parse(out);
}
async function decide({context:{view,goal,effects}}){
  goals.push(goal);
  if(goal!=="enable Amber")await delay(450); // deliberately ignores abort
  const finish=effects.length>0;
  const checkbox=view.controls.find(c=>c.name==="Amber");
  if(finish)assert.equal(checkbox.toggle,1);
  return {op:finish?"answer":"on",observation:view.id,target:finish?"":checkbox.id,
    expected:"Enabled",text:finish?"Complete":""};
}
function observe(e){
  if(e.state){states.push(e.state);console.log(e.state);}
  if(e.state?.startsWith("Stopped ·")){
    console.log(e.reply?.includes("User activity")?"Monitor interrupted":e.reply?.includes("timed out")?"Timeout":"Fixture worker failed");
    setTimeout(()=>session.end(),250);
  }
  if(e.mic)assert.equal(e.mic,"Muted");
  if(e.state?.startsWith("Switch to")){
    fixture=pythonWorker("fixture_windows.py",[],{...options,timeout:25000});
    fixture.stdout.once("data",data=>{
      const [pid,windows]=JSON.parse(data.toString());
      assert.equal(pid,fixture.pid);
      identity=[pid,windows[0][0]];
      fixture.stdin.write("0\n");
    });
  }
}
let events="";
tray.stdout.on("data",chunk=>{
  events+=chunk;
  if(!session && events.split(/\r?\n/).includes("live")){
    session=openLive("",finish,{worker,decide,observe,overlay:"check_overlay.py"});
  }
});
try {
  const [code]=await once(tray,"close");
  assert.equal(code,0);
  assert.deepEqual(events.trim().split(/\r?\n/),["ready","live","quit"]);
  console.log("PASS tray ready, menu launch and exit events");
  const timeout=setTimeout(()=>session?.end(),22000);
  await done;
  clearTimeout(timeout);
  assert.deepEqual(goals,["old request","change this","enable Amber","enable Amber"]);
  assert.deepEqual(effects,["on","point"]);
  assert.equal(states.filter(s=>s==="Verified session draft").length,3);
  assert.ok(states.includes("Response"));
  console.log("PASS muted overlay, delayed Stop and revision dropped, verified single toggle, fresh observation, guide highlight, draft revision, undo and End");
} finally {
  session?.end();
  fixture?.stdin.end();
}
