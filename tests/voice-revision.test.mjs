import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import {setTimeout as delay} from "node:timers/promises";
import {interruptibleRoutine} from "../desktop-agent/background.mjs";
import {directLiveApp,openLive} from "../desktop-agent/live.mjs";

function pipe(){
  const child=new EventEmitter();
  child.stdin=new PassThrough();
  child.stdout=new PassThrough();
  child.event=e=>child.stdout.write(JSON.stringify(e)+"\n");
  child.kill=()=>{child.stdout.end();child.emit("close");};
  return child;
}
test("Wake workday waits for interrupt listener and stops on speech or lost listener",async()=>{
  for(const event of ["speech","loss","ready"]){
    const mic=pipe(),job=new AbortController();
    let steps=0;
    const result=interruptibleRoutine(job,async s=>{
      steps++;
      if(event==="speech")mic.event({state:"interrupt"});
      if(event==="loss")mic.kill();
      await delay(5);
      s.throwIfAborted();
      steps++;
    },()=>mic);
    assert.equal(steps,0);
    mic.event({state:"listening"});
    if(event==="ready")await result;
    else await assert.rejects(result);
    assert.equal(steps,event==="ready"?2:1);
  }
});

test("Live pipe drops stale voice, remembers superseded goal and refuses playback echo",async t=>{
  const ui=pipe(),mic=pipe(),states=[],requests=[];
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const wait=async fn=>{
    for(let n=0;n<100;n++){if(fn())return;await delay(5);}
    assert.fail("Timed out");
  };
  const session=openLive("",()=>{},{
    spawn:name=>name==="wake.py"?mic:ui,observe:e=>states.push(e),focusDelay:0,
    monitor:(s,run)=>run(s,"fixture"),
    worker:async b=>b.type==="bind"?{key:[1],app:"notepad.exe",title:"fixture"}:{id:"a",controls:[]},
    decide:async({context})=>{
      requests.push(structuredClone(context));
      if(context.goal==="first")await pending;
      return {op:"answer",observation:"a",expected:"reply",text:"fixture reply",target:""};
    }
  });
  t.after(()=>{release();session.end();});
  ui.event({ready:true});
  ui.event({choose:true});
  await wait(()=>states.some(e=>e.hwnd));
  assert.ok(!states.some(e=>e.mic==="Loading local Whisper"));
  ui.event({cloud:true});
  ui.event({speak:true});
  ui.event({mute:true});
  await wait(()=>states.some(e=>e.mic==="Loading local Whisper"));
  mic.event({state:"speech"});
  session.stop();
  mic.event({command:"stale"});
  mic.event({state:"speech",acquired:1});
  mic.event({command:"stale",acquired:1});
  ui.event({goal:"first"});
  await wait(()=>requests.length===1);
  mic.event({state:"speech"});
  mic.event({command:"what is the status"});
  await wait(()=>states.some(e=>e.reply==="Waiting for Gemini"));
  mic.event({state:"speech"});
  mic.event({command:"replacement"});
  release();
  await wait(()=>states.some(e=>e.say));
  assert.deepEqual(requests.map(r=>r.goal),["first","replacement"]);
  assert.deepEqual(requests[1].turns,[{superseded:"first"}]);
  mic.event({state:"speech"});
  mic.event({command:"enable Amber"});
  await delay(20);
  assert.equal(requests.length,2);
  assert.equal(states.filter(e=>e.say).length,1);
  assert.ok(states.some(e=>e.state?.includes("repeat")));
  ui.event({goal:"last"});
  mic.kill();
  await delay(15);
  assert.equal(requests.length,2);
  assert.ok(states.some(e=>e.mic==="Unavailable"));
});

test("Stop keeps an unverified desktop effect visible without repeating it",async t=>{
  const ui=pipe(), states=[];
  const checked=Promise.withResolvers();
  const blocked=Promise.withResolvers();
  const selected=Promise.withResolvers();
  let reads=0,writes=0;
  const session=openLive("",()=>{},{
    spawn:()=>ui,observe:e=>{states.push(e);if(e.hwnd)selected.resolve();},focusDelay:0,
    monitor:(s,run)=>run(s,"fixture"),
    worker:async b=>{
      if(b.type==="bind")return {key:[1],app:"notepad.exe",title:"fixture"};
      if(b.type==="authorize")return {};
      if(b.type==="effect"){writes++;return {effect:"Checkbox toggled"};}
      if(++reads===2){checked.resolve();await blocked.promise;}
      return {id:"a",app:"notepad.exe",controls:[{id:"b",name:"Amber",role:"CheckBox",toggle:Number(reads>1)}]};
    },
  });
  t.after(()=>{session.end();blocked.resolve();});
  ui.event({choose:true});
  await selected.promise;
  ui.event({mode:"Act"});
  ui.event({goal:"enable Amber"});
  await checked.promise;
  ui.event({goal:"Stop!"});
  assert.match(states.filter(e=>e.stop).at(-1).state,/outcome uncertain/);
  session.stop();
  assert.match(states.filter(e=>e.stop).at(-1).state,/outcome uncertain/);
  blocked.resolve();
  await delay(20);
  assert.equal(writes,1);
  assert.ok(!states.some(e=>e.state==="Verified"));
});

test("Live named open commands are exact and local",()=>{
  assert.equal(directLiveApp("Open Google Chrome"),"chrome");
  assert.equal(directLiveApp("Notepad kholo!"),"notepad");
  for(const goal of ["Open this","Don’t open Chrome","Chrome and Notepad kholo","Open Chrome and run a script","Open a.exe","Should I open Chrome?"])
    assert.equal(directLiveApp(goal),undefined);
});
test("Live asks about unclear targets and opens one named app only in Act",async t=>{
  const ui=pipe(), selected=Promise.withResolvers(), finished=Promise.withResolvers(), calls=[], states=[];
  const session=openLive("",()=>{},{spawn:()=>ui,focusDelay:0,
    observe:e=>{states.push(e);if(e.hwnd)selected.resolve();if(e.state==="Desktop response")finished.resolve(e.reply);},
    monitor:(s,run)=>run(s,"fixture"),
    worker:async b=>{
      if(b.type==="bind")return {key:[1],app:"notepad.exe",title:"fixture"};
      if(b.type==="authorize")return {};
      calls.push(b);
      return {message:"Chrome is already open."};
    }});
  t.after(()=>session.end());
  ui.event({goal:"Open this"});
  assert.match(states.at(-1).reply,/Which app/);
  ui.event({choose:true});
  await selected.promise;
  ui.event({goal:"Open Chrome"});
  assert.match(states.at(-1).reply,/Act mode/);
  assert.equal(calls.length,0);
  ui.event({mode:"Act"});
  ui.event({goal:"Open Chrome"});
  assert.equal(await finished.promise,"Chrome is already open.");
  assert.deepEqual(calls,[{type:"open_app",app:"chrome",_directOpen:true}]);
});
