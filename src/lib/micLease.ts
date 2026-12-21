let revision=0;
export function captureMic(){
  const captured=revision;
  return ()=>revision===captured && micReady();
}
let linked=false;
let lease="";
const listeners=new Set<()=>void>();
export function updateLease(required:boolean,value=""){
  if(linked===required && lease===value)return;
  revision++;
  linked=required;
  lease=value;
  for(const notify of listeners)notify();
}
export function subscribeMic(notify:()=>void){
  listeners.add(notify);
  return ()=>{listeners.delete(notify);};
}
let suspended=false;
export function yieldToRoutine(){
  if(!lease || suspended)throw new Error("Active Core microphone lease required.");
  const original=lease;
  suspended=true;
  revision++;
  for(const notify of listeners)notify();
  return {original,release(){
    suspended=false;
    revision++;
    for(const notify of listeners)notify();
  }};
}
export const micReady=()=>!suspended && (!linked || !!lease);
export const micLease=()=>lease;
