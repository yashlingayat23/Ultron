import { getDesktopLink, reconnectDesktop } from "./desktop";
import { micLease } from "./micLease";
import { wakeCommand } from "./validation";

export function listenLocally(ready:()=>void, command:(text:string,started:number)=>void, fail:(message:string)=>void) {
  const controller = new AbortController();
  const {signal} = controller;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let processor: AudioWorkletNode | undefined;
  let waiting = false;
  let wakeUntil = 0;
  function close() {
    controller.abort();
    processor?.disconnect();
    stream?.getTracks().forEach(track=>track.stop());
    if (context?.state !== "closed") void context?.close();
  }
  function report(error: unknown) {
    if (signal.aborted) return;
    close();
    fail(error instanceof Error ? error.message : "Local speech unavailable.");
  }
  async function start() {
    if (!await reconnectDesktop()) throw new Error("Link your laptop before using local wake mode.");
    if (signal.aborted) return;
    context = new AudioContext({sampleRate:16000});
    await context.audioWorklet.addModule("/ultron-voice.js");
    if (signal.aborted) return;
    const lease=micLease();
    if(!lease)throw new Error("Waiting for the microphone lease.");
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    if (signal.aborted || lease!==micLease()) { close(); return; }
    processor = new AudioWorkletNode(context,"ultron-speech");
    processor.port.onmessage = async ({data}: MessageEvent<Int16Array>) => {
      if (waiting || signal.aborted || lease!==micLease()) return;
      const started=Date.now()-Math.ceil(data.length/16);
      waiting = true;
      try {
        const {url,token} = getDesktopLink();
        if (!token) throw new Error("Laptop disconnected.");
        const response = await fetch(url+"/transcribe",{
          method:"POST",body:new Int16Array(data),redirect:"error",
          headers:{"Content-Type":"application/octet-stream","X-Ultron-Token":token,"X-Ultron-Mic":lease},
          signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Restart the updated laptop agent and reconnect.");
        if (!result.text || signal.aborted || lease!==micLease()) return;
        const text = result.text.trim().replace(/[.!?]+$/,"");
        const match = wakeCommand(text);
        const phrase = match ?? (Date.now()<wakeUntil ? text : null);
        if (phrase === null) return;
        if (!phrase) { wakeUntil = Date.now()+8000; return; }
        wakeUntil = 0;
        command(phrase,started);
      } catch (error) { report(error); }
      finally { waiting = false; }
    };
    context.createMediaStreamSource(stream).connect(processor).connect(context.destination);
    await context.resume();
    if (!signal.aborted) ready();
  }
  void start().catch(report);
  return close;
}
