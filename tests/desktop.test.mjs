import test from "node:test";
import assert from "node:assert/strict";
import {parseDesktopSteps,describeDesktopAction} from "../src/lib/desktop.ts";
import {planOptions} from "../src/lib/desktopPlan.ts";
import {advanced} from "../desktop-agent/windows.mjs";
import {wakeCommand} from "../src/lib/validation.ts";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const phrases = {
  "Explain what's on my screen.":"screen",
  "List screen controls":"inspect",
  "Click the download button":"click",
  "Copy this and paste it into Word":"copy_word",
  "Press next tab":"shortcut",
  "Scroll up":"scroll",
  "Set brightness to 50%":"brightness",
  "Organize my Downloads folder":"organize",
  "Open Photoshop and create a new document":"photoshop",
  "Search for internships and shortlist them":"shortlist",
  "Open my project in VS Code and run it":"project",
};
test("Windows skills have a voice command, description and local handler",()=>{
  assert.deepEqual(new Set(Object.values(phrases)),advanced);
  for(const [phrase,type] of Object.entries(phrases)){
    const steps = parseDesktopSteps("Hey Ultron, "+phrase);
    assert.equal(steps.length,1,phrase);
    assert.equal(steps[0].type,type,phrase);
    assert.ok(describeDesktopAction(steps[0]));
  }
  assert.equal(parseDesktopSteps("Click the Download button")[0].key,"download");
  assert.equal(parseDesktopSteps("Undo Downloads organization")[0].key,"undo");
});
test("App lists and planner use complete supported commands",()=>{
  assert.deepEqual(parseDesktopSteps("Open Chrome, Spotify and VS Code.").map(a=>a.app),["chrome","spotify","vscode"]);
  for (const option of planOptions) assert.equal(parseDesktopSteps(option).length,1,option);
  for (const phrase of ["Never click download","Don't organize downloads","Set brightness to 150%",
    "Click download and delete everything","Open Chrome and something unknown","Run arbitrary code","Do not explain my screen"])
    assert.deepEqual(parseDesktopSteps(phrase),[],phrase);
});
test("Local wake gate and audio worklet suppress silence",()=>{
  let Worklet;
  vm.runInNewContext(readFileSync("public/ultron-voice.js","utf8"),{
    AudioWorkletProcessor:class {port={}},registerProcessor:(_,ctor)=>{Worklet=ctor;}
  });
  const worker=new Worklet(),clips=[];
  worker.port.postMessage=clip=>clips.push(clip);
  const frame=value=>worker.process([[new Float32Array(128).fill(value)]]);
  for(let i=0;i<180;i++) frame(0);
  assert.equal(clips.length,0);
  for(let i=0;i<50;i++) frame(.12);
  for(let i=0;i<100;i++) frame(0);
  assert.equal(clips.length,1);
  assert.equal(wakeCommand("open Chrome"),null);
  assert.equal(wakeCommand("Hey Ultron, Open Chrome"),"Open Chrome");
});
