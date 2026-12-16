import {generateKeyPairSync,sign} from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {copyFile,readFile,writeFile,mkdtemp,unlink,rmdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";

test("Pairing is explicit, single use, origin bound and revocable", {timeout:12000}, async t => {
  const dir = await mkdtemp(join(tmpdir(),"ultron-test-"));
  const script = join(dir,"ultron-agent.mjs");
  const key = join(dir,".agent-token");
  const {privateKey,publicKey} = generateKeyPairSync("ed25519");
  const pin = join(dir,".owner-public.pem");
  await writeFile(pin,publicKey.export({type:"spki",format:"pem"}));
  await copyFile("desktop-agent/ultron-agent.mjs",script);
  const port = 51000+Math.floor(Math.random()*10000);
  const base = "http://127.0.0.1:"+port;
  const child = spawn(process.execPath,[script],{windowsHide:true,env:{...process.env,ULTRON_AGENT_PORT:String(port),ULTRON_ALLOWED_ORIGINS:""}});
  t.after(async()=>{
    if (child.exitCode===null && !child.killed) {const exit=once(child,"exit");child.kill();await exit;}
    await unlink(pin);
    await unlink(key);
    await unlink(script);
    await rmdir(dir);
  });
  await once(child.stdout,"data");
  const request = (path,token="",origin="http://localhost:3000") => fetch(base+path,{
    method:path==="/health"?"GET":"POST",headers:{origin,"X-Ultron-Token":token},signal:AbortSignal.timeout(2000)});
  const code=await readFile(key,"utf8");
  assert.equal((await request("/pair")).status,401);
  assert.equal((await request("/pair",code,"https://example.org")).status,403);
  const {token}=await (await request("/pair",code)).json();
  assert.ok(token && token!==code);
  assert.equal((await request("/pair",code)).status,401);
  assert.equal((await (await request("/health",token)).json()).paired,true);
  assert.equal((await (await request("/health",token,"http://127.0.0.1:3000")).json()).paired,false);
  await request("/revoke",token);
  assert.equal((await (await request("/health",token)).json()).paired,false);
  const site = "https://ultron-vert-psi.vercel.app";
  const getChallenge = async () => (await (await request("/challenge","",site)).json()).challenge;
  const challenge = await getChallenge();
  const proof = sign(null,Buffer.from(site+"|"+challenge),privateKey).toString("base64url");
  const link = await request("/connect", challenge+"."+proof,site);
  assert.equal(link.status,200);
  const paired = await link.json();
  assert.equal((await (await request("/health",paired.token,site)).json()).paired,true);
  assert.equal((await request("/connect",challenge+"."+proof,site)).status,401);
  assert.equal((await request("/connect",(await getChallenge())+"."+proof,site)).status,401);
  assert.equal((await request("/challenge","","https://ultron-other.vercel.app")).status,403);
  await request("/revoke",paired.token,site);
  assert.equal((await (await request("/health",paired.token,site)).json()).paired,false);
});
