import test from "node:test";
import assert from "node:assert/strict";
import {selectProfile} from "../src/lib/storage.ts";
import {disconnectDesktop,pairDesktopAgent,getDesktopLink,saveDesktopLink,runDesktopAction,beginDesktopTurn} from "../src/lib/desktop.ts";

const origin="https://ultron-vert-psi.vercel.app";
function setup(t){
  const storage=new Map();
  const previous=globalThis.window;
  globalThis.window={location:{origin},sessionStorage:{
    getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
  },localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},dispatchEvent(){}};
  selectProfile("fixture",true);
  t.after(()=>{globalThis.window=previous;selectProfile("");});
}

test("Abandoned pairing after profile switch revokes issued lease",async t=>{
  setup(t);
  let revoked=false;
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    const path=new URL(url,origin).pathname;
    if(path==="/challenge")return Response.json({challenge:"a".repeat(43)});
    if(path==="/api/desktop/link")return Response.json({proof:"fixture"});
    if(path==="/pair"){
      selectProfile("different");
      return Response.json({token:"discarded",version:"3.0.0"});
    }
    assert.equal(path,"/revoke");
    revoked=opts.headers["X-Ultron-Token"]==="discarded";
    return Response.json({ok:true});
  });
  await assert.rejects(pairDesktopAgent("","fixture"),/profile changed/);
  assert.ok(revoked);
  assert.equal(getDesktopLink().token,"");
});
test("A failed revoke clears local credentials without reporting confirmed revocation",async t=>{
  setup(t);
  saveDesktopLink({url:"",token:"fixture"});
  t.mock.method(globalThis,"fetch",async()=>Response.json({ok:false},{status:401}));
  await assert.rejects(disconnectDesktop(false,false),/unconfirmed/);
  assert.equal(getDesktopLink().token,"");
});
test("Each Core turn retains its original ticket across steps, without re-pair on expiry",async t=>{
  setup(t);
  const signal=new AbortController().signal;
  saveDesktopLink({url:"",token:"fixture"});
  let grants=0,actions=0;
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    if(url.endsWith("/task")){grants++;return Response.json({id:"original"});}
    assert.equal(opts.headers["X-Ultron-Task"],"original");
    if(++actions===1)return Response.json({ok:true});
    return Response.json({ok:false},{status:401});
  });
  await beginDesktopTurn(signal);
  const first=await runDesktopAction({type:"open_app",app:"calculator"},signal);
  const later=await runDesktopAction({type:"open_app",app:"notepad"},signal);
  assert.equal(first.ok,true);
  assert.equal(later.ok,false);
  assert.equal(grants,1);
  assert.equal(actions,2);
});

test("Lease loss invalidates buffered speech even after reacquisition",async()=>{
  const {captureMic,updateLease}=await import("../src/lib/micLease.ts");
  updateLease(true,"test");
  const allowed=captureMic();
  assert.ok(allowed());
  updateLease(true);
  updateLease(true,"test");
  assert.equal(allowed(),false);
  assert.ok(captureMic()());
  updateLease(false);
});

test("Revocation generation prevents delayed auto connect from saving a session",async t=>{
  setup(t);
  const {reconnectDesktop}=await import("../src/lib/desktop.ts");
  let revoked=false;
  t.mock.method(globalThis,"fetch",async url=>{
    if(url.endsWith("/health"))return Response.json({paired:false});
    if(url.endsWith("/challenge"))return Response.json({challenge:"a".repeat(43)});
    if(url.endsWith("/link"))return Response.json({proof:"test"});
    if(url.endsWith("/connect")){
      await assert.rejects(disconnectDesktop(true,false));
      return Response.json({token:"late",version:"3.0.0"});
    }
    assert.ok(url.endsWith("/revoke"));
    revoked=true;
    return Response.json({ok:true});
  });
  assert.equal(await reconnectDesktop(),false);
  assert.equal(revoked,true);
  assert.equal(getDesktopLink().token,"");
  assert.equal(await reconnectDesktop(),false);
});

test("Unpaired browser capture and meetings do not authorize desktop or local STT",async t=>{
  setup(t);
  const {micReady,micLease,updateLease,captureMic}=await import("../src/lib/micLease.ts");
  updateLease(false);
  for(const role of ["member","guest"]){
    selectProfile(role);
    assert.ok(micReady() && captureMic()());
    assert.equal(micLease(),"");
    assert.equal(await beginDesktopTurn(new AbortController().signal),null);
  }
  selectProfile("fixture",true);
  assert.ok(micReady());
  assert.equal(getDesktopLink().token,"");
  const meeting=captureMic();
  updateLease(true,"lease");
  const continuous=captureMic();
  updateLease(true,"lease");
  assert.ok(continuous());
  assert.ok(!meeting());
  updateLease(true);
  assert.ok(!continuous() && !micReady());
  updateLease(false);
});

test("Remote acknowledgement cancels late revocation proof before dispatch",async t=>{
  setup(t);
  class Channel extends EventTarget {
    postMessage({id}){queueMicrotask(()=>this.dispatchEvent(new MessageEvent("message",{data:{kind:"ack",id}})));}
  }
  const old=globalThis.BroadcastChannel;
  globalThis.BroadcastChannel=Channel;
  t.after(()=>{globalThis.BroadcastChannel=old;});
  const {disconnectDesktop}=await import("../src/lib/desktop.ts?race");
  const calls=[];
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  t.mock.method(globalThis,"fetch",async url=>{
    calls.push(new URL(url,origin).pathname);
    await pending;
    return Response.json({challenge:"a".repeat(43)});
  });
  await disconnectDesktop();
  release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["/challenge"]);
});

test("Core routine temporarily yields capture and never restores a revoked lease",async()=>{
  const {updateLease,yieldToRoutine,micReady,micLease}=await import("../src/lib/micLease.ts");
  updateLease(true,"synthetic");
  const active=yieldToRoutine();
  assert.equal(micReady(),false);
  assert.throws(yieldToRoutine);
  active.release();
  assert.ok(micReady());
  const revoked=yieldToRoutine();
  updateLease(true);
  revoked.release();
  assert.equal(micReady(),false);
  assert.equal(micLease(),"");
  updateLease(false);
});

test("Owner renewal uses the same stream token and does not interrupt a meeting",async t=>{
  setup(t);
  const {reconnectDesktop}=await import("../src/lib/desktop.ts");
  const {updateLease,captureMic}=await import("../src/lib/micLease.ts");
  saveDesktopLink({url:"",token:"fixture"});
  updateLease(true,"stream");
  const meeting=captureMic();
  const calls=[];
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    const path=new URL(url,origin).pathname;
    calls.push(path);
    if(path==="/health")return Response.json({paired:true,until:Date.now()+22000,version:"3.0.0"});
    if(path==="/challenge")return Response.json({challenge:"a".repeat(43)});
    if(path==="/api/desktop/link")return Response.json({proof:"proof"});
    assert.equal(opts.headers["X-Ultron-Token"].split(".").at(-1),"fixture");
    return Response.json({ok:true});
  });
  assert.ok(await reconnectDesktop());
  assert.deepEqual(calls,["/health","/challenge","/api/desktop/link","/renew"]);
  assert.ok(meeting());
  updateLease(false);
});
