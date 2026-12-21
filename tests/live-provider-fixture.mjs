import assert from "node:assert/strict";
globalThis.fetch=async(input,init)=>{
  const req=new Request(input,init);
  assert.equal(new URL(req.url).hostname,"generativelanguage.googleapis.com");
  const body=await req.json();
  assert.equal(body.generationConfig.responseMimeType,"application/json");
  const parts=body.contents[0].parts;
  assert.equal(JSON.parse(parts[0].text).goal,"synthetic test");
  assert.equal(parts[1].inlineData.mimeType,"image/jpeg");
  assert.equal(parts[1].inlineData.data,"AQID");
  const step={observation:"a",op:"ask",target:"",text:"Which control?",expected:"clarification"};
  return Response.json({candidates:[{content:{role:"model",parts:[{text:JSON.stringify(step)}]}}]});
};
