import {directOpenApp} from "../src/lib/desktopCommands.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {parseDesktopCommand,normalizeAgentUrl,parseDesktopSteps,runDesktopAction,getDesktopLink} from "../src/lib/desktop.ts";
import {matches,validIntent,wakeCommand} from "../src/lib/validation.ts";
import {addOrUpdateMemories,restoreMemories,getMemories,selectProfile,saveVoicePrefs,getVoicePrefs} from "../src/lib/storage.ts";
import {createCalendarEvent,fetchTodaysCalendarEvents} from "../src/lib/server/google-apis.ts";
import {encryptJson,decryptJson} from "../src/lib/server/crypto.ts";

for (const example of ["Don't close Chrome","How do I lock my laptop?","Write a poem about rain","How can I mute this video?","Chrome mat kholo","Never open Chrome","I might close Word"]) {
  test("No action for "+example,()=>assert.equal(parseDesktopCommand(example),null));
}
test("Explicit English and Hinglish",()=>{
  assert.deepEqual(parseDesktopCommand("open Chrome"),{type:"open_app",app:"chrome"});
  assert.equal(parseDesktopCommand("YouTube kholo").type,"open_url");
  assert.equal(parseDesktopCommand("type karo Hello").text,"Hello");
});
test("Only local agent URLs",()=>{
  assert.throws(()=>normalizeAgentUrl("https://example.org"));
  assert.equal(normalizeAgentUrl("localhost:47823"),"http://localhost:47823");
});
test("Wake phrase",()=>{
  assert.equal(wakeCommand("background speech"),null);
  assert.equal(wakeCommand("Hey Ultron, open Chrome"),"open Chrome");
  assert.equal(wakeCommand("Ultron"),"");
});
test("Never guess calendar target",()=>{
  const list=["Design review","Budget review"].map(summary=>({summary,etag:"v1"}));
  assert.deepEqual(matches(list,""),[]);
  assert.deepEqual(matches(list,"quarterly review"),[]);
  assert.equal(matches(list,"review").length,2);
  assert.equal(matches(list,"Design review").length,1);
});
test("Reject missing and reversed dates",async()=>{
  assert.equal(validIntent({}),false);
  assert.equal(validIntent({action:"delete",query:" "}),false);
  assert.equal(validIntent({action:"create",title:"A",startIso:"2026-01-01T13:00Z",endIso:"2026-01-01T12:00Z"}),false);
  await assert.rejects(createCalendarEvent("mock",{}));
});
test("Local day handles DST",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-03-08T12:00Z")});
  t.mock.method(globalThis,"fetch",async url=>{
    const params=new URL(url).searchParams;
    assert.equal(Date.parse(params.get("timeMax"))-Date.parse(params.get("timeMin")),23*3600000);
    return Response.json({items:[]});
  });
  await fetchTodaysCalendarEvents("mock","America/New_York");
});
test("Profile separation and preserving memory details",()=>{
  const map=new Map();
  globalThis.window={localStorage:{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)},dispatchEvent(){}};
  assert.equal(getVoicePrefs().alwaysListen,false);
  addOrUpdateMemories(["Call Sam tomorrow","Call Sam","Call Sam"].map(content=>({category:"task",content})));
  assert.equal(getMemories().length,2);
  assert.throws(()=>restoreMemories([{}]));
  selectProfile("another");
  assert.equal(getMemories().length,0);
});
test("Modified confirmation fails authentication",()=>{
  const ticket=encryptJson({kind:"calendar"});
  assert.equal(decryptJson(ticket).kind,"calendar");
  assert.equal(decryptJson((ticket[0]==="a"?"b":"a")+ticket.slice(1)),null);
});

test("Only execute fully recognized plans",()=>{
  assert.equal(parseDesktopSteps("open Chrome then open Notepad").length,2);
  assert.equal(parseDesktopSteps("open Chrome then don't close Word").length,0);
});

test("Hands-free launches for owner only and honors later manual mode",()=>{
  const map = new Map();
  globalThis.window = {localStorage:{getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}};
  selectProfile("guest");
  assert.equal(getVoicePrefs().alwaysListen,false);
  selectProfile("member");
  assert.equal(getVoicePrefs().alwaysListen,false);
  selectProfile("owner", true);
  assert.equal(getVoicePrefs().alwaysListen,true);
  assert.equal(getVoicePrefs().wakeWordEnabled,false);
  saveVoicePrefs({...getVoicePrefs(),alwaysListen:false});
  assert.equal(getVoicePrefs().alwaysListen,false);
});

test("Only the owner can request a desktop link",async t=>{
  const storage = new Map();
  const previous = globalThis.window;
  t.after(()=>{globalThis.window=previous;selectProfile("");});
  globalThis.window = {
    location:{origin:"https://ultron-vert-psi.vercel.app"},
    dispatchEvent(){},
    localStorage:{getItem:()=>null},
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}
  };
  const calls=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const path = new URL(url,window.location.origin).pathname;
    calls.push(path);
    if(path==="/health") return Response.json({paired:false});
    if(path==="/challenge") return Response.json({challenge:"a".repeat(43)});
    if(path==="/api/desktop/link") return Response.json({proof:"proof"});
    if(path==="/task")return Response.json({id:"test"});
    if(path==="/connect") return Response.json({version:"3.0.0",token:"owner-token"});
    assert.equal(options.headers["X-Ultron-Token"],"owner-token");
    assert.deepEqual(JSON.parse(options.body),{type:"open_app",app:"chrome"});
    return Response.json({ok:true});
  });
  const [command]=parseDesktopSteps("Ultron, open Chrome");
  selectProfile("guest");
  assert.equal((await runDesktopAction(command)).ok,false);
  assert.equal(calls.length,0);
  selectProfile("member");
  assert.equal((await runDesktopAction(command)).ok,false);
  assert.equal(calls.length,0);
  selectProfile("owner",true);
  assert.equal((await runDesktopAction(command)).ok,true);
  assert.deepEqual(calls,["/health","/challenge","/api/desktop/link","/connect","/task","/action"]);
  selectProfile("another");
  assert.equal(getDesktopLink().token,"");
});

test("Direct owner launches bind the exact original command to one ordinary app",()=>{
  assert.equal(directOpenApp("Ultron, open Chrome."),"chrome");
  assert.equal(directOpenApp("Notepad kholo"),"notepad");
  assert.equal(directOpenApp("Open WhatsApp"),"whatsapp");
  assert.equal(directOpenApp("Whats app kholo"),"whatsapp");
  assert.equal(directOpenApp("Open WhatsApp and send hi"),undefined);
  for(const text of ["Don't open Chrome","open this","open Chrome then open Notepad","open cmd",
    "open Chrome with https://example.org","plan a desktop task: open Chrome","open notepad and delete files"])
    assert.equal(directOpenApp(text),undefined);
});
