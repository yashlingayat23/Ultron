import {pythonWorker} from "./windows.mjs";
import {once} from "node:events";
import assert from "node:assert/strict";

const controller = new AbortController();
const child = pythonWorker("check_windows.py",["--wait"],{
  signal:controller.signal,windowsHide:true,stdio:["ignore","pipe","inherit"],timeout:6000
});
child.on("error",e=>assert.equal(e.name,"AbortError"));
const closed = new Promise(resolve=>child.on("close",resolve));
const [output] = await once(child.stdout,"data",{signal:AbortSignal.timeout(5000)});
assert.equal(Number(output.toString().trim()),child.pid);
const start = performance.now();
controller.abort();
await closed;
assert.throws(()=>process.kill(child.pid,0),{code:"ESRCH"});
console.log("PASS active Python PID exited in "+Math.round(performance.now()-start)+" ms");
