/** One private standard-input request per process. No listening port or cookies. */
import {readFileSync,existsSync} from "node:fs";
import {parseEnv} from "node:util";
import {liveDecision} from "../src/lib/server/gemini.ts";

try {
  const source = new URL("../.env.local",import.meta.url);
  const config = !process.env.GEMINI_API_KEY && existsSync(source) ? parseEnv(readFileSync(source,"utf8")) : {};
  for (const key of ["GEMINI_API_KEY","GEMINI_MODEL"]) {
    if (!process.env[key] && config[key]) process.env[key]=config[key];
  }
  if (!process.env.GEMINI_API_KEY) throw new Error();
  let input="";
  process.stdin.setEncoding("utf8");
  for await (const part of process.stdin) {
    input+=part;
    if(input.length>2000000) throw new Error();
  }
  const {context,image} = JSON.parse(input);
  const network=globalThis.fetch;
  let used=false;
  globalThis.fetch=async(input,init)=>{
    const request=new Request(input,init);
    if(used || !process.connected || request.method!=="POST" ||
       new URL(request.url).origin!=="https://generativelanguage.googleapis.com")throw new Error();
    used=true;
    const {checked,expires}=await new Promise((resolve,reject)=>{
      process.once("message",resolve);
      process.once("disconnect",()=>reject(new Error()));
      process.send("dispatch");
    });
    const now=Date.now();
    if(!process.connected || !Number.isSafeInteger(checked) || checked>now || now-checked>100 ||
       !Number.isSafeInteger(expires) || now>=expires)throw new Error();
    const response=network(request,{redirect:"error"});
    const receipt=new Promise((resolve,reject)=>{
      process.once("message",message=>message==="received"?resolve():reject(new Error()));
      process.once("disconnect",()=>reject(new Error()));
      process.send("submitted");
    });
    return (await Promise.all([response,receipt]))[0];
  };
  const result=await liveDecision(context,image);
  if(!used)throw new Error();
  process.stdout.write(JSON.stringify(result));
} catch {
  process.exitCode=1;
} finally { if(process.connected)process.disconnect(); }
