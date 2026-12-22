import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {matchesStock,parseFeed,recent,searchSources} from "../src/lib/server/sources.ts";
import {generateMorningBrief,research} from "../src/lib/server/gemini.ts";

const news = (title="Nvidia announces new chips") =>
  "<rss><channel><item><title>"+title+"</title><link>https://example.org/story</link><pubDate>"+
  new Date().toUTCString()+"</pubDate></item></channel></rss>";

test("Only recent, relevant, HTTPS headlines qualify",()=>{
  const [story]=parseFeed(news());
  assert.ok(matchesStock("NVDA",story));
  assert.ok(!matchesStock("TCS",story));
  assert.ok(!recent({...story,date:Date.now()-8*86400000}));
  assert.ok(!recent({...story,title:"NASA image from December 2022"}));
  assert.equal(parseFeed(news().replace("https:", "javascript:")).length,0);
  assert.equal(parseFeed("<!DOCTYPE data>"+news()).length,0);
});

test("Headlines and links survive a model outage, missing feeds never invent updates",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async input=>{
    const url=String(input.url??input);
    if(url.includes("generativelanguage.googleapis.com")) return Response.json({error:{code:429,message:"Quota exceeded",status:"RESOURCE_EXHAUSTED"}},{status:429});
    return new Response(news());
  });
  const old=process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY="fixture";
  t.after(()=>{if(old===undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY=old;});
  const result=await research("latest Nvidia chips",undefined,true);
  assert.match(result,/Nvidia announces new chips/);
  assert.match(result,/https:\/\/example.org\/story/);
  const input={watchlist:[{symbol:"NVDA",name:"Nvidia"}],calendarEvents:[],calendarAvailable:true,youtubeChannel:null};
  const brief=await generateMorningBrief(input);
  assert.equal(brief.citations.length,1);
  assert.equal(brief.stockHighlights[0].symbol,"NVDA");
  mock.mock.mockImplementation(async()=>new Response("",{status:503}));
  const empty=await generateMorningBrief(input);
  assert.equal(empty.stockHighlights.length,0);
  assert.match(empty.marketBrief,/omitted/);
  assert.deepEqual(await searchSources("latest Nvidia chips"),[]);
});

test("The meeting worklet flushes the last spoken words before stopping",()=>{
  let Worklet;
  const messages=[];
  runInNewContext(readFileSync("public/ultron-voice.js","utf8"),{
    AudioWorkletProcessor:class {port={postMessage:value=>messages.push(value)}},
    registerProcessor:(_,ctor)=>{Worklet=ctor}
  });
  const mic=new Worklet();
  mic.process([[new Float32Array(8000).fill(0.2)]]);
  mic.port.onmessage({data:"finish"});
  assert.equal(messages[0].length,8000);
  assert.equal(messages[1],"finished");
  assert.equal(mic.process([]),false);
});
