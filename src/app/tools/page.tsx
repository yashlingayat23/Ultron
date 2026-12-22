"use client";

import {useEffect,useState} from "react";
import {getVoicePrefs,saveVoicePrefs,getReminders,saveReminders} from "@/lib/storage";
import type {VoicePrefs} from "@/lib/types";

type Mail = {id:string;subject:string;from:string;snippet:string};
type Attachment = {mimeType:string;data:string};
const field = "w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-sm";
const button = "rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 px-4 py-2 text-sm disabled:opacity-50";
const panel = "hud-panel rounded-3xl p-5 space-y-4";
const heading = "font-display font-bold text-lg";
function encode(file:Blob) {
  return new Promise<Attachment>((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve({mimeType:file.type,data:String(reader.result).split(",")[1]});
    reader.readAsDataURL(file);
  });
}

export default function ToolsPage() {
  const [usage,setUsage] = useState<{count:number;limit:number}>();
  const [prefs,setPrefs] = useState<VoicePrefs>();
  const [mail,setMail] = useState<Mail[]>([]);
  const [prompt,setPrompt] = useState("");
  const [attachment,setAttachment] = useState<Attachment>();
  const [label,setLabel] = useState("");
  const [answer,setAnswer] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [task,setTask] = useState("");
  const [due,setDue] = useState("");
  const [tasks,setTasks] = useState<{title:string;at:number}[]>([]);
  useEffect(() => {
    void fetch("/api/auth/status",{cache:"no-store"}).then(res=>res.json()).then(data=>setUsage(data.usage)).catch(()=>{});
    const id = requestAnimationFrame(() => {
      setPrefs(getVoicePrefs());
      setTasks(getReminders());
    });
    return () => cancelAnimationFrame(id);
  },[]);
  function saveTasks(next:typeof tasks) {
    if (!saveReminders(next)) return false;
    setTasks(next);
    window.dispatchEvent(new Event("ultron-reminders"));
    return true;
  }
  async function request(path:string,body:object) {
    if (path === "/api/research") setAnswer("");
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (data.messages) {
        setMail(data.messages);
        if (!data.messages.length) setNotice("Your inbox is empty.");
      } else setAnswer(data.answer);
    } catch (e) {setNotice(e instanceof Error ? e.message : "Request failed.");}
    finally {setBusy(false);}
  }
  async function attach(file:Blob,name:string) {
    if (file.size > 2000000 || !["image/png","image/jpeg","application/pdf","text/plain"].includes(file.type)) {
      setNotice("Choose a PDF, text, PNG or JPEG up to 2 MB."); return;
    }
    setAttachment(await encode(file));
    setLabel(name);
    setNotice("");
  }
  async function screenshot() {
    let stream:MediaStream|undefined;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
      const video = document.createElement("video");
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(video.videoWidth,1600);
      canvas.height = canvas.width * video.videoHeight / video.videoWidth;
      canvas.getContext("2d")?.drawImage(video,0,0,canvas.width,canvas.height);
      const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve,"image/jpeg",0.85));
      if (blob) await attach(blob,"Screen snapshot");
    } catch {setNotice("Screen capture cancelled or unavailable.");}
    finally {stream?.getTracks().forEach(track=>track.stop());}
  }
  return <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
    <h1 className="font-display text-2xl font-bold">Assistant tools</h1>
    {usage && <p className="text-xs text-zinc-400">Requests used today on this server · {usage.count} / {usage.limit} · resets at midnight UTC or restart</p>}
    {notice && <p role="status" className="text-amber-300 text-sm">{notice}</p>}
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <section className={panel}>
        <h2 className={heading}>Research and documents</h2>
        <p className="text-sm text-zinc-400">Review a PDF, image, text file or single screen snapshot. Ask Gemini sends the question and attachment to Gemini. Search web uses public search providers and Gemini. Keep private data out of searches.</p>
        <div className="flex gap-2 flex-wrap">
          <label className={button}>Choose file<input className="sr-only" type="file" accept=".pdf,.txt,.jpg,.jpeg,.png"
            onChange={e=>{const file=e.target.files?.[0];if(file) void attach(file,file.name);e.target.value="";}}/></label>
          <button className={button} onClick={screenshot}>Capture screen</button>
        </div>
        {attachment && <div className="space-y-2">
          {attachment.mimeType.startsWith("image/") && <div role="img" aria-label="Snapshot preview" className="h-52 bg-center bg-contain bg-no-repeat" style={{backgroundImage:"url(data:"+attachment.mimeType+";base64,"+attachment.data+")"}}/>}
          <button className={button} onClick={()=>setAttachment(undefined)}>{label} × Remove</button>
        </div>}
        <textarea className={field} aria-label="Research question" rows={5} placeholder="What would you like to know?" value={prompt} onChange={e=>setPrompt(e.target.value)}/>
        <div className="flex gap-2">
          <button className={button} disabled={busy||!prompt.trim()} onClick={()=>void request("/api/research",{prompt,file:attachment})}>{busy?"Working…":"Ask Gemini"}</button>
          <button className={button} disabled={busy||!!attachment||!prompt.trim()} onClick={()=>void request("/api/research",{prompt,web:true})}>Search web</button>
        </div>
        {answer && <div aria-live="polite" className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{answer.split("\n").map((line,i)=>
          <div key={i}>{/^https:\/\/\S+$/.test(line)
            ? <a href={line} target="_blank" rel="noreferrer" className="text-cyan-300 underline">{line.split("/")[2]}</a>
            : line}</div>)}</div>}
      </section>
      <div className="space-y-5">
        <section className={panel}>
          <h2 className={heading}>Reminders</h2>
          <p className="text-xs text-zinc-400">Local reminders appear while Ultron is open. Overdue reminders appear when you return.</p>
          <form className="space-y-2" onSubmit={e=>{e.preventDefault(); if(task.trim() && due) {
            if (saveTasks([...tasks,{title:task.trim(),at:Date.parse(due)}].sort((a,b)=>a.at-b.at))) {setTask("");setDue("");}
          }}}>
            <input required className={field} placeholder="Remind me to…" aria-label="Reminder" value={task} onChange={e=>setTask(e.target.value)}/>
            <input required className={field} type="datetime-local" aria-label="Reminder time" value={due} onChange={e=>setDue(e.target.value)}/>
            <button className={button}>Add reminder</button>
          </form>
          {tasks.map((t,i)=><div key={i} className="flex items-center justify-between gap-3 text-sm">
            <div>{t.title}<p className="text-xs text-zinc-400">{new Date(t.at).toLocaleString()}</p></div>
            <button className={button} onClick={()=>saveTasks(tasks.filter((_,idx)=>idx!==i))}>Done</button>
          </div>)}
        </section>
        <section className={panel}>
          <h2 className={heading}>Gmail previews</h2>
          <p className="text-xs text-zinc-400">Select a preview to prepare a reply in the question box. Review it before asking Gemini. Nothing is sent to the recipient.</p>
          <div className="flex gap-3 items-center">
            <a className="text-sm underline" href="/api/auth/google?mode=mail&returnTo=/tools">Connect read-only Gmail</a>
            <button className={button} disabled={busy} onClick={()=>void request("/api/google/mail",{})}>Load latest five</button>
          </div>
          {mail.map(m=><article key={m.id} className="text-sm space-y-2 border-t border-white/10 pt-3">
            <strong>{m.subject}</strong><p>{m.from}</p><p className="text-zinc-400">{m.snippet}</p>
            <button className={button} onClick={()=>{setAttachment(undefined);setPrompt("Draft a concise reply to this email preview. Ask for clarification if needed.\n"+m.subject+"\n"+m.snippet);window.scrollTo({top:0});}}>Prepare reply</button>
          </article>)}
        </section>
        {prefs && <section className={panel}>
          <h2 className={heading}>Voice settings</h2>
          <label className="block text-sm">Speech engine
            <select className={field} value={prefs.engine || "cloud"} onChange={e=>{
              const next = {...prefs,engine:e.target.value};saveVoicePrefs(next);setPrefs(next);
            }}><option value="cloud">ElevenLabs with browser fallback</option><option value="browser">Browser voice only</option></select>
          </label>
          <label className="block text-sm">Playback speed · {prefs.rate || 1}×
            <input className="w-full accent-red-500" type="range" min="0.7" max="1.6" step="0.1" value={prefs.rate || 1}
              onChange={e=>{const next={...prefs,rate:Number(e.target.value)};saveVoicePrefs(next);setPrefs(next);}}/>
          </label>
        </section>}
      </div>
    </div>
  </div>;
}
