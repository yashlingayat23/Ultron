import test from "node:test";
import assert from "node:assert/strict";
import { createUsage } from "../src/lib/server/usage.ts";
import { getChatHistory, saveChatHistory, selectProfile } from "../src/lib/storage.ts";

test("Member allowance is isolated and blocked requests do not consume shared capacity",()=>{
  const usage=createUsage(10,3,2);
  assert.equal(usage.consume("a",0),null);
  assert.equal(usage.consume("a",1),null);
  assert.equal(usage.consume("a",1000).retryAfter,59);
  assert.equal(usage.consume("b",1000),null);
  assert.equal(usage.consume(undefined,1000),null);
  assert.deepEqual(usage.snapshot(undefined,1000),{count:4,limit:10});
  assert.equal(usage.consume("a",60000),null);
  assert.equal(usage.consume("a",61000).retryAfter,86339);
  assert.deepEqual(usage.snapshot("b",61000),{count:1,limit:3});
  assert.equal(usage.snapshot("a",86400000).count,0);
  assert.equal(usage.snapshot(undefined,86400000).count,0);
});

test("Shared ceiling applies across accounts and to the owner",()=>{
  const usage=createUsage(31,30,6);
  for(let i=0;i<30;i++) assert.equal(usage.consume(String(i),0),null);
  assert.equal(usage.consume(undefined,0).retryAfter,60);
  assert.equal(usage.consume(undefined,60000),null);
  assert.equal(usage.consume("other",60000).retryAfter,86340);
});

test("Hide only stale owner alerts from assistant messages",()=>{
  const store=new Map();
  globalThis.window={localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}};
  selectProfile("member");
  const content="Neural core alert, Boss: Cloud AI and cloud voice are available to the workspace owner only.";
  const history=[{role:"user",content},{role:"assistant",content:"Welcome!"}];
  saveChatHistory([...history,{role:"assistant",content}]);
  assert.deepEqual(getChatHistory(),history);
});
