import {randomBytes,verify} from "node:crypto";
import {encryptJson} from "../src/lib/server/crypto.ts";
import {spawn} from "node:child_process";
import {serializeChat} from "../src/lib/payload.ts";
import assert from "node:assert/strict";
import {once} from "node:events";
const port=40000+Math.floor(Math.random()*10000);
const origin="http://127.0.0.1:"+port;
process.env.AUTH_SECRET = randomBytes(32).toString("hex");
const server=spawn(process.execPath,["--import","./tests/google-fixture.mjs","node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],{
  env:{...process.env,NEXT_PUBLIC_APP_URL:origin,ULTRON_OWNER_EMAIL:"test@example.org",ULTRON_ALLOW_PUBLIC_SIGN_IN:"true",GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"test",GEMINI_API_KEY:"test",ELEVENLABS_API_KEY:"test",ELEVENLABS_VOICE_ID:"test",ULTRON_MEMBER_DAILY_LIMIT:"3",ULTRON_MEMBER_MINUTE_LIMIT:"6"},
  windowsHide:true,stdio:["ignore","pipe","inherit"]
});
try {
  let ready=false;
  for(let attempt=0;attempt<50;attempt++){
    try {if ((await fetch(origin+"/api/auth/status")).ok) {ready=true;break;}} catch {}
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  assert.ok(ready,"Preview did not start");
  const status = await (await fetch(origin+"/api/auth/status")).json();
  assert.equal(status.signInEnabled,true);
  assert.equal(status.publicSignIn,true);
  assert.equal(status.isOwner,false);
  const site = new URL(status.redirectUri).origin;
  const challenge = randomBytes(32).toString("base64url");
  const cookie = encryptJson({subject:"test-owner",email:"test@example.org",accessToken:"dummy",
    expiresAt:Date.now()+60000,scopes:[]});
  const ownerHeaders = {origin:site,cookie:"ultron_google_session="+cookie,"Content-Type":"application/json"};
  const ownerStatus = await (await fetch(origin+"/api/auth/status",{headers:ownerHeaders})).json();
  assert.equal(ownerStatus.isOwner,true);
  const large = {message:"hello",history:[],relevantMemories:Array.from({length:7},(_,i)=>({
    category:"identity",content:i+"x".repeat(9499)
  }))};
  const sendChat = body => fetch(origin+"/api/chat",{method:"POST",headers:ownerHeaders,body});
  assert.equal((await sendChat(JSON.stringify(large))).status,413);
  assert.equal((await sendChat(serializeChat(large))).status,200);
  const connect = await fetch(origin+"/api/auth/google?mode=readonly&returnTo=/brief",{headers:ownerHeaders,redirect:"manual"});
  const scopes = new URL(connect.headers.get("location")).searchParams.get("scope").split(" ");
  assert.deepEqual(scopes.filter(s=>s.startsWith("https://")).sort(),[
    "https://www.googleapis.com/auth/calendar.readonly","https://www.googleapis.com/auth/youtube.readonly"
  ]);
  const brief = await fetch(origin+"/api/brief",{method:"POST",headers:ownerHeaders,
    body:JSON.stringify({watchlist:[{symbol:"NVDA"}],timeZone:"UTC"})});
  assert.equal(brief.status,200);
  const report = await brief.json();
  assert.equal(report.citations[0].uri,"https://example.org/market");
  assert.match(report.calendarSummary,/unavailable/);
  const key = await (await fetch(origin+"/api/desktop/link")).json();
  const link = await fetch(origin+"/api/desktop/link",{method:"POST",headers:{
    origin: site, "X-Ultron-Challenge":challenge, cookie:"ultron_google_session="+cookie,
  }});
  assert.equal(link.status,200);
  assert.ok(verify(null, Buffer.from(site+"|"+challenge),key.publicKey,Buffer.from((await link.json()).proof,"base64url")));
  const memberCookie = encryptJson({subject:"test-member",email:"member@example.org",accessToken:"dummy",expiresAt:Date.now()+60000,scopes:[]});
  const memberStatus = await (await fetch(origin+"/api/auth/status",{headers:{cookie:"ultron_google_session="+memberCookie}})).json();
  assert.equal(memberStatus.profile,"test-member");
  assert.equal(memberStatus.connected,true);
  assert.equal(memberStatus.isOwner,false);
  const memberHeaders = {origin:site,"X-Ultron-Challenge":challenge,cookie:"ultron_google_session="+memberCookie};
  const memberLink = await fetch(origin+"/api/desktop/link",{method:"POST",headers:memberHeaders});
  assert.equal(memberLink.status,200);
  assert.ok(verify(null, Buffer.from(site+"|"+challenge),key.publicKey,Buffer.from((await memberLink.json()).proof,"base64url")));
  const foreign = await fetch(origin+"/api/desktop/link",{method:"POST",headers:{...memberHeaders,origin:"https://other.example"}});
  assert.equal(foreign.status,401);
  const login = await fetch(origin+"/api/auth/google?mode=identity&returnTo=/",{redirect:"manual"});
  const google = new URL(login.headers.get("location"));
  assert.equal(google.origin,"https://accounts.google.com");
  assert.equal(google.searchParams.get("scope"),"openid email profile");
  assert.equal(google.searchParams.get("redirect_uri"),status.redirectUri);
  assert.ok(login.headers.get("set-cookie")?.includes("ultron_google_oauth_state"));
  assert.ok(google.searchParams.get("prompt").includes("select_account"));
  const state = google.searchParams.get("state");
  const callback = code => fetch(origin+"/api/auth/callback/google?state="+state+"&code="+code,{
    redirect:"manual",headers:{cookie:"ultron_google_oauth_state="+state+"; ultron_google_session="+cookie}
  });
  const result = await callback("verified");
  const sessionCookie = result.headers.getSetCookie().find(c=>c.startsWith("ultron_google_session="));
  assert.ok(sessionCookie, result.headers.get("location"));
  const headers = {cookie:sessionCookie.split(";")[0], origin:site, "Content-Type":"application/json"};
  const signedIn = await (await fetch(origin+"/api/auth/status",{headers})).json();
  assert.equal(signedIn.email,"member@example.org");
  assert.equal(signedIn.connected,true);
  assert.equal(signedIn.isOwner,false);
  assert.deepEqual(signedIn.usage,{count:0,limit:3});
  const post = (path,body) => fetch(origin+"/api/"+path,{method:"POST",headers,body:JSON.stringify(body)});
  const chat = await post("chat",{message:"Hello"});
  assert.equal(chat.status,200);
  assert.equal((await chat.json()).reply,"Hello from the test provider.");
  const voice = await post("tts",{text:"Hello"});
  assert.equal(voice.status,200);
  assert.equal(await voice.text(),"test-audio");
  assert.equal((await post("desktop/plan",{})).status,400);
  const limited = await post("chat",{message:"Hello again"});
  assert.equal(limited.status,429);
  assert.ok(Number(limited.headers.get("Retry-After"))>0);
  assert.equal((await (await fetch(origin+"/api/auth/status",{headers})).json()).usage.count,3);
  assert.match((await callback("unverified")).headers.get("location"),/verified_email_required/);
  assert.equal((await fetch(origin+"/api/desktop/link",{method:"POST"})).status,401);
  for(const path of ["/","/google","/memory","/brief","/tools"]) {
    assert.equal((await fetch(origin+path)).status,200,path);
  }
  for(const path of ["chat","tts","research","brief","meeting/summarize","google/mail","google/memory","google/calendar/events","google/calendar/confirm","google/youtube/reply","google/youtube/assist"]){
    const response=await fetch(origin+"/api/"+path,{method:"POST",headers:{origin:site,"Content-Type":"application/json"},body:"{}"});
    assert.equal(response.status,401,path);
  }
  console.log("Five pages available. Eleven signed-out API requests rejected.");
} finally {
  if(server.exitCode===null){const exit=once(server,"exit");server.kill();await exit;}
}
