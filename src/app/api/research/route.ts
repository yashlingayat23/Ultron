import {protectedPost} from "@/lib/server/guard";
import {research} from "@/lib/server/gemini";

export const POST = protectedPost(async request => {
  const {prompt,file,web} = await request.json();
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 16000 ||
      (file && (web || !["image/png","image/jpeg","application/pdf","text/plain"].includes(file.mimeType) ||
      typeof file.data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(file.data))))
    return Response.json({error:"Invalid question or document."},{status:400});
  return Response.json({answer:await research(prompt,file,web === true)});
});
