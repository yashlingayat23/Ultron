import assert from "node:assert/strict";
import test from "node:test";
import {trustedOrigin} from "../desktop-agent/trust.mjs";
import {createProfileCheck} from "../src/lib/profile.ts";
import {isOwnerProfile,profileKey} from "../src/lib/storage.ts";
import {CHAT_BYTES,serializeChat} from "../src/lib/payload.ts";
import {getReminders,saveReminders,selectProfile,addOrUpdateMemories,
  getMemories,restoreMemories,editMemory} from "../src/lib/storage.ts";

function browser(t) {
  const data = new Map();
  globalThis.window = {
    localStorage:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)},
    dispatchEvent(){}
  };
  selectProfile("");
  t.after(()=>{delete globalThis.window;selectProfile("");});
  return data;
}

test("Failed and stale auth checks preserve a verified profile until confirmed sign-out",async t=>{
  browser(t);
  const profiles = [];
  let online;
  const {check} = createProfileCheck(id=>profiles.push(id),value=>{online=value;});
  let resolveOld;
  const old = new Promise(resolve=>{resolveOld=resolve;});
  const request = t.mock.method(globalThis,"fetch",()=>old);
  const pending = check();
  request.mock.mockImplementation(async()=>Response.json({connected:true,profile:"user",isOwner:true}));
  await check();
  resolveOld(Response.json({connected:false}));
  await pending;
  request.mock.mockImplementation(async()=>new Response(null,{status:503}));
  await check();
  assert.equal(online,false);
  assert.equal(isOwnerProfile(),true);
  assert.equal(profileKey("test"),"ultron_user_test");
  assert.deepEqual(profiles,["user"]);
  request.mock.mockImplementation(async()=>Response.json({connected:false}));
  await check();
  assert.equal(online,true);
  assert.equal(isOwnerProfile(),false);
  assert.notEqual(profiles.at(-1),"user");
});

test("Large multibyte context fits the request while preserving the current message",()=>{
  const input = {
    message:"hello", timeZone:"UTC", currentTimeIso:new Date().toISOString(),
    history:Array.from({length:6},(_,i)=>({role:"user",content:i+"中".repeat(6000)})),
    relevantMemories:Array.from({length:12},(_,i)=>({content:i+"😀".repeat(2500)}))
  };
  const body = serializeChat(input);
  assert.ok(Buffer.byteLength(body)<=CHAT_BYTES);
  const parsed = JSON.parse(body);
  assert.equal(parsed.message,input.message);
  assert.deepEqual(parsed.history.at(-1),input.history.at(-1));
  assert.deepEqual(parsed.relevantMemories[0],input.relevantMemories[0]);
  assert.equal(input.history.length,6);
  assert.throws(()=>serializeChat({...input,message:"x".repeat(CHAT_BYTES)}),/shorten/);
});

test("Long manual memories survive export and restore and oversized edits are atomic",t=>{
  browser(t);
  const content = "x".repeat(10001);
  addOrUpdateMemories([{category:"identity",source:"manual",content}]);
  const backup = JSON.stringify(getMemories());
  selectProfile("new");
  const [item] = restoreMemories(JSON.parse(backup));
  assert.equal(item.content,content);
  assert.throws(()=>editMemory(item.id,{content:"中".repeat(700000)}),/limit/);
  assert.equal(getMemories()[0].content,content);
  assert.throws(()=>restoreMemories([null]),/Invalid/);
});

test("Malformed reminders and inaccessible storage do not break the shell",t=>{
  const data = browser(t);
  for (const value of ["{","null","{}",'[null,{},{"title":"bad","at":"later"}]']) {
    data.set("reminders",value);
    assert.deepEqual(getReminders(),[]);
  }
  const valid = {title:"Call",at:100};
  assert.ok(saveReminders([valid,null]));
  assert.deepEqual(getReminders(),[valid]);
  selectProfile("other");
  assert.deepEqual(getReminders(),[]);
  window.localStorage.setItem=()=>{throw new Error("full");};
  assert.equal(saveReminders([valid]),false);
});

test("Pinning accepts exact HTTPS and local origins only",()=>{
  assert.equal(trustedOrigin("http://localhost:3000/"),"http://localhost:3000");
  assert.equal(trustedOrigin("https://custom.example/"),"https://custom.example");
  for (const value of ["http://custom.example","https://example.org/path","https://user@example.org"])
    assert.throws(()=>trustedOrigin(value));
});
