import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {once} from "node:events";
const port=40000+Math.floor(Math.random()*10000);
const origin="http://127.0.0.1:"+port;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],{
  env:{...process.env,NEXT_PUBLIC_APP_URL:origin,ULTRON_OWNER_EMAIL:"test@example.org",GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"test",GEMINI_API_KEY:"",ELEVENLABS_API_KEY:""},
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
  assert.equal(status.ownerConfigured,true);
  const login = await fetch(origin+"/api/auth/google?mode=identity&returnTo=/",{redirect:"manual"});
  const google = new URL(login.headers.get("location"));
  assert.equal(google.origin,"https://accounts.google.com");
  assert.equal(google.searchParams.get("scope"),"openid email profile");
  assert.equal(google.searchParams.get("redirect_uri"),status.redirectUri);
  assert.ok(login.headers.get("set-cookie")?.includes("ultron_google_oauth_state"));
  const site = new URL(status.redirectUri).origin;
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
