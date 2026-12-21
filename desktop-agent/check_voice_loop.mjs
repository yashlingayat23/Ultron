import {once} from "node:events";
import assert from "node:assert/strict";
import {pythonWorker,withActivity} from "./windows.mjs";
import {runLive} from "./runner.mjs";

const options={windowsHide:true,stdio:["pipe","pipe","inherit"],timeout:16000};
async function read(child){
  let output="";
  child.stdout.on("data",chunk=>output+=chunk);
  const [code]=await once(child,"close");
  assert.equal(code,0);
  return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}
const {command}=await read(pythonWorker("check_speech.py",["--calendar"],options));
console.log("PASS offline speech and exact wake command in memory");
const child=pythonWorker("fixture_windows.py",["--calendar"],options);
try{
  const [line]=await once(child.stdout,"data");
  const [pid,windows]=JSON.parse(line.toString());
  assert.equal(pid,child.pid);
  child.stdin.write("0\n");
  await once(child.stdout,"data");
  const calls=[];
  await withActivity(AbortSignal.timeout(10000),async(signal,name)=>{
    const worker=async body=>{
      calls.push(body.type);
      const w=pythonWorker("check_effect.py",[],{...options,signal});
      w.stdin.end(JSON.stringify([pid,windows[0][0],body,name]));
      return read(w);
    };
    const scope=await worker({type:"bind"});
    let last;
    await runLive({goal:command,mode:"Act",scope,signal,memory:{turns:[],cloud:false},worker,send:e=>{last=e;}});
    assert.equal(last.state,"Verified");
    assert.equal(last.reply,"Checkbox is on");
  });
  assert.deepEqual(calls,["bind","observe","effect","observe"]);
  console.log("PASS real fixture checkbox changed once and reobserved. Synthetic voice and approval only.");
} finally {
  child.stdin.end();
}
