"use client";

import { isOwnerProfile, profileKey } from "./storage.ts";

/**
 * Desktop automation client.
 * Talks to the local ULTRON Desktop Agent (desktop-agent/ultron-agent.mjs) on 127.0.0.1.
 * Includes an instant regex "fast path" so common voice commands never wait on the LLM.
 */

import {yieldToRoutine} from "./micLease.ts";
import type { DesktopAction } from "./desktopCommands.ts";
export * from "./desktopCommands.ts";

export interface DesktopLinkSettings {
  url: string;
  token: string;
}

export interface DesktopActionResult {
  ok: boolean;
  message: string;
  action: DesktopAction;
}

const SETTINGS_KEY = "ultron_desktop_link_v3";
const REVOCATION="ultron_desktop_revocation";
const DISABLED = "ultron_desktop_auto_disabled";
let pendingLink: Promise<boolean> | undefined;
function mayUseDesktop() {
  return isOwnerProfile();
}
let generation = 0;
const revokeChannel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
  ? new BroadcastChannel("ultron-owner-revocation-v3") : null;
if (revokeChannel) revokeChannel.onmessage = event => {
  if(event.data?.kind==="revoke") void disconnectDesktop(false,false)
    .then(()=>revokeChannel.postMessage({kind:"ack",id:event.data.id})).catch(()=>undefined);
};
async function revokeLink({url,token}: DesktopLinkSettings, parent?:AbortSignal) {
  parent?.throwIfAborted();
  const response = await fetch(url+"/revoke",{method:"POST",redirect:"error",keepalive:true,
    headers:{"X-Ultron-Token":token},signal:parent?AbortSignal.any([parent,AbortSignal.timeout(3500)]):AbortSignal.timeout(3500)});
  if (!response.ok || (await response.json()).ok !== true) throw new Error("Revocation unconfirmed.");
}


async function revokeAsOwner(url:string,parent:AbortSignal){
  parent.throwIfAborted();
  if(!mayUseDesktop() || window.location.origin!=="https://ultron-vert-psi.vercel.app")throw new Error("Owner unavailable.");
  const signal=AbortSignal.any([parent,AbortSignal.timeout(6000)]);
  const result=await fetch(url+"/challenge",{method:"POST",redirect:"error",signal});
  if(!result.ok)throw new Error("Agent unavailable.");
  const {challenge}=await result.json();
  if(!/^[\w-]{43}$/.test(challenge))throw new Error("Invalid challenge.");
  signal.throwIfAborted();
  const signed=await fetch("/api/desktop/link",{method:"POST",redirect:"error",signal,
    headers:{"X-Ultron-Challenge":challenge,"X-Ultron-Purpose":"revoke"}});
  if(!signed.ok)throw new Error("Owner unavailable.");
  const {proof}=await signed.json();
  return revokeLink({url,token:challenge+"."+proof},signal);
}

export function autoLinkDisabled() {
  return window.localStorage.getItem(DISABLED) === "yes";
}

export async function reconnectDesktop(explicit = false): Promise<boolean> {
  if (isMobileBrowser() || !mayUseDesktop()) return false;
  if (explicit) window.localStorage.removeItem(DISABLED);
  if (autoLinkDisabled()) return false;
  if (pendingLink) return pendingLink;
  const epoch = generation;
  const fence=window.localStorage.getItem(REVOCATION);
  const stale=()=>generation!==epoch || window.localStorage.getItem(REVOCATION)!==fence;
  const key = profileKey(SETTINGS_KEY);
  pendingLink = (async () => {
    const settings = getDesktopLink();
    if (!isOwnerProfile() && !settings.token) return false;
    const health = await pingDesktopAgent(settings);
    if(stale() || autoLinkDisabled())return false;
    if (health.paired && (!health.until || health.until-Date.now()>45000)) return true;
    if (!health.online || !isOwnerProfile() || window.location.origin !== "https://ultron-vert-psi.vercel.app") return false;
    const post = async (url: string, headers: Record<string,string> = {}) => {
      const response = await fetch(url, {method:"POST", headers, redirect:"error", signal:AbortSignal.timeout(6000)});
      if (!response.ok) throw new Error("Desktop connection unavailable");
      return response.json();
    };
    const {challenge} = await post(settings.url + "/challenge");
    if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return false;
    const {proof} = await post("/api/desktop/link", {"X-Ultron-Challenge":challenge});
    if (stale() || autoLinkDisabled()) return false;
    if(health.paired){
      const renewed=await post(settings.url+"/renew",{"X-Ultron-Token":[challenge,proof,settings.token].join(".")});
      return renewed.ok===true && !stale() && !autoLinkDisabled() && getDesktopLink().token===settings.token;
    }
    const {token,version} = await post(settings.url + "/connect", {"X-Ultron-Token":challenge + "." + proof});
    if (version !== "3.0.0" || typeof token !== "string" || !token) return false;
    if (stale() || key !== profileKey(SETTINGS_KEY) || !mayUseDesktop() || autoLinkDisabled()) {
      await revokeLink({url:settings.url,token});
      return false;
    }
    saveDesktopLink({url:settings.url,token});
    return true;
  })().catch(async () => {
    if(stale() || autoLinkDisabled())return false;
    const current=getDesktopLink();
    return !!current.token && (await pingDesktopAgent(current)).paired && !stale();
  }).finally(() => {pendingLink = undefined;});
  return pendingLink;
}
export const DEFAULT_AGENT_URL = "http://127.0.0.1:47823";

export function normalizeAgentUrl(raw?: string): string {
  const value = raw?.trim() || DEFAULT_AGENT_URL;
  const url = new URL(value.includes("://") ? value : "http://" + value);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.protocol !== "http:" ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use a local laptop agent URL.");
  }
  return url.origin;
}

export function getDesktopLink(): DesktopLinkSettings {
  if (typeof window === "undefined" || !mayUseDesktop()) return { url: DEFAULT_AGENT_URL, token: "" };
  try {
    const raw = window.sessionStorage.getItem(profileKey(SETTINGS_KEY));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DesktopLinkSettings>;
      return {
        url: normalizeAgentUrl(parsed.url),
        token: parsed.token?.trim() || "",
      };
    }
  } catch {
    // ignore
  }
  return { url: DEFAULT_AGENT_URL, token: "" };
}

export function saveDesktopLink(settings: DesktopLinkSettings): void {
  window.sessionStorage.setItem(
    profileKey(SETTINGS_KEY),
    JSON.stringify({
      url: normalizeAgentUrl(settings.url),
      token: settings.token.trim(),
    })
  );
  window.dispatchEvent(new Event("ultron-desktop-link-changed"));
}

export async function pingDesktopAgent(
  settings = getDesktopLink()
): Promise<{ online: boolean; paired: boolean; nativeMic?:boolean; until?:number; platform?: string }> {
  try {
    const res = await fetch(`${settings.url}/health`, {
      headers: settings.token ? { "X-Ultron-Token": settings.token } : {},
      redirect:"error", signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return { online: false, paired: false };
    const data = (await res.json()) as { paired?: boolean; nativeMic?:boolean; until?:number; platform?: string };
    return { online: true, nativeMic:data.nativeMic===true, until:data.until, paired: Boolean(data.paired && (data as {version?:string}).version === "3.0.0"), platform: data.platform };
  } catch {
    return { online: false, paired: false };
  }
}

export function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export async function pairDesktopAgent(raw: string, code: string) {
  if (!mayUseDesktop()) throw new Error("Sign in as the configured owner to pair this laptop.");
  const key = profileKey(SETTINGS_KEY);
  const url = normalizeAgentUrl(raw);
  const epoch = generation;
  const fence=window.localStorage.getItem(REVOCATION);
  const stale=()=>generation!==epoch || window.localStorage.getItem(REVOCATION)!==fence;
  const challengeResponse = await fetch(url + "/challenge", {method:"POST",redirect:"error",signal:AbortSignal.timeout(5000)});
  if (!challengeResponse.ok) throw new Error("Owner verification unavailable.");
  const {challenge} = await challengeResponse.json();
  const signed = await fetch("/api/desktop/link",{method:"POST",headers:{"X-Ultron-Challenge":challenge},redirect:"error",signal:AbortSignal.timeout(5000)});
  if (!signed.ok || stale()) throw new Error("Sign in as the configured owner.");
  const {proof} = await signed.json();
  const res = await fetch(url + "/pair", {method:"POST", redirect:"error",
    headers: {"X-Ultron-Token":[challenge,proof,code.trim()].join(".")}, signal:AbortSignal.timeout(3500)});
  if (!res.ok) throw new Error("Check the current code and allowed site.");
  const data = await res.json();
  if (data.version !== "3.0.0" || typeof data.token !== "string" || !data.token) throw new Error("Restart the updated desktop agent before pairing.");
  if (stale() || !mayUseDesktop() || key !== profileKey(SETTINGS_KEY)) {
    await revokeLink({url,token:data.token});
    throw new Error("Your profile changed. Try again.");
  }
  window.localStorage.removeItem(DISABLED);
  saveDesktopLink({url, token:data.token});
}

export async function disconnectDesktop(disable = true, broadcast = true) {
  if(broadcast && !disable && !mayUseDesktop())return;
  generation++;
  if(disable || broadcast){
    window.localStorage.setItem(DISABLED,"yes");
    window.localStorage.setItem(REVOCATION,crypto.randomUUID());
  }
  window.dispatchEvent(new Event("ultron-revoked"));
  const {url, token} = getDesktopLink();
  window.sessionStorage.removeItem(profileKey(SETTINGS_KEY));
  window.sessionStorage.removeItem(SETTINGS_KEY);
  window.localStorage.removeItem(SETTINGS_KEY);
  if (!broadcast) {
    if (!token) throw new Error("No local session.");
    return revokeLink({url,token});
  }
  const id=crypto.randomUUID();
  const race=new AbortController();
  const remote=new Promise<void>((resolve,reject)=>{
    const receive=(event:MessageEvent)=>{
      if(event.data?.kind==="ack" && event.data.id===id){cleanup();resolve();}
    };
    const timer=setTimeout(()=>{cleanup();reject(new Error("Revocation unconfirmed."));},3700);
    function cleanup(){clearTimeout(timer);revokeChannel?.removeEventListener("message",receive);}
    race.signal.addEventListener("abort",cleanup,{once:true});
    revokeChannel?.addEventListener("message",receive);
    revokeChannel?.postMessage({kind:"revoke",id});
  });
  try {
    const local=token?revokeLink({url,token},race.signal).catch(()=>revokeAsOwner(url,race.signal)):revokeAsOwner(url,race.signal);
    await Promise.any([remote,local]);
  } catch {
    console.warn("Desktop revocation unconfirmed. Use the tray to revoke all access.");
    throw new Error("Desktop revocation unconfirmed.");
  } finally { race.abort(); }
}

type Ticket = DesktopLinkSettings & {id:string};
const turns = new WeakMap<AbortSignal,Promise<Ticket|null>>();
export function beginDesktopTurn(signal:AbortSignal,started=Date.now(),intent="") {
  const existing=turns.get(signal);
  if(existing)return existing;
  const task=(async()=>{
    signal.throwIfAborted();
    if (!mayUseDesktop() || isMobileBrowser() || autoLinkDisabled())return null;
    if (!getDesktopLink().token && !await reconnectDesktop())return null;
    const settings=getDesktopLink();
    if (!settings.token)return null;
    const response=await fetch(settings.url+"/task",{method:"POST",redirect:"error",
      signal:AbortSignal.any([signal,AbortSignal.timeout(4500)]),headers:{"X-Ultron-Token":settings.token,
        "X-Ultron-Started":String(started),"X-Ultron-Intent":encodeURIComponent(intent)}});
    if(!response.ok)throw new Error("Desktop lease expired. Reconnect before retrying.");
    const {id}=await response.json();
    if(typeof id!=="string" || !id)throw new Error("Restart the updated agent.");
    return {...settings,id};
  })();
  turns.set(signal,task);
  return task;
}

function tryBrowserFallback(action: DesktopAction): DesktopActionResult | null {
  if (typeof window === "undefined") return null;
  let targetUrl: string | null = null;
  let msg = "";

  if (action.type === "google_search" && action.query) {
    targetUrl = `https://www.google.com/search?q=${encodeURIComponent(action.query)}`;
    msg = `Opened Google search for "${action.query}" in a new tab.`;
  } else if (action.type === "youtube_search" && action.query) {
    targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(action.query)}`;
    msg = `Opened YouTube search for "${action.query}" in a new tab.`;
  } else if (action.type === "open_url" && action.url) {
    targetUrl = action.url.startsWith("http") ? action.url : `https://${action.url}`;
    msg = `Opened ${targetUrl} in a new tab.`;
  } else if (action.type === "new_tab") {
    targetUrl = action.url
      ? action.url.startsWith("http")
        ? action.url
        : `https://${action.url}`
      : "https://www.google.com";
    msg = "Opened a new browser tab.";
  } else if (
    isMobileBrowser() &&
    action.type === "open_app" &&
    action.app === "chrome"
  ) {
    targetUrl = "https://www.google.com";
    msg = "Opened a new Chrome tab on mobile.";
  }

  if (!targetUrl) return null;
  if (!/^https?:\/\//i.test(targetUrl)) return null;
  window.open(targetUrl, "_blank", "noopener,noreferrer");
  return { ok: true, action, message: msg };
}

export async function runDesktopAction(
  action: DesktopAction, signal?: AbortSignal
): Promise<DesktopActionResult> {
  const turn=signal ?? new AbortController().signal;
  let routine:ReturnType<typeof yieldToRoutine>|undefined;
  if (turn.aborted)return {ok:false,action,message:"Cancelled."};
  if (isMobileBrowser())return tryBrowserFallback(action) ?? {ok:false,action,message:"Use your linked laptop."};
  try {
    const ticket=await beginDesktopTurn(turn);
    turn.throwIfAborted();
    if(!ticket || autoLinkDisabled() || !mayUseDesktop() || getDesktopLink().token!==ticket.token)
      return {ok:false,action,message:"An active owner link is required."};
    if(action.type==="workday")routine=yieldToRoutine();
    const res=await fetch(ticket.url+"/action",{
      method:"POST",redirect:"error",body:JSON.stringify(action),
      headers:{"Content-Type":"application/json","X-Ultron-Token":ticket.token,"X-Ultron-Task":ticket.id,...(routine?{"X-Ultron-Mic":routine.original}:{})},
      signal:AbortSignal.any([turn,AbortSignal.timeout(90000)])
    });
    const data = (await res.json()) as { ok?: boolean; message?: string; error?: string; image?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, action, message: data.error || "Desktop agent refused the command." };
    }
    if(data.image)return {ok:false,action,message:"Raw screen data refused. Update the agent."};
    return { ok: true, action, message: data.message || "Done." };
  } catch {
    return {
      ok: false,
      action,
      message: "Request interrupted. Outcome uncertain if already dispatched. Check the target before retrying.",
    };
  } finally { routine?.release(); }
}
