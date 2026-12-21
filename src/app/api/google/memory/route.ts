import {validateBackup} from "@/lib/payload";
import {protectedPost} from "@/lib/server/guard";
import {getValidGoogleAccessToken} from "@/lib/server/google-oauth";
import {encryptJson,decryptJson} from "@/lib/server/crypto";

export const POST = protectedPost(async request => {
  const auth = await getValidGoogleAccessToken();
  if (!auth?.session.scopes.includes("https://www.googleapis.com/auth/drive.appdata"))
    return Response.json({error:"Grant Drive app data access first."},{status:403});
  const {items,mode} = await request.json();
  const headers = {Authorization:"Bearer " + auth.accessToken};
  const fail = () => Response.json({error:"Could not access the memory backup. Check Drive access and the server encryption key."},{status:502});
  const query = new URLSearchParams({spaces:"appDataFolder", q:"name='ultron-memory-v1' and trashed=false",fields:"files(id)",orderBy:"modifiedTime desc"});
  const root = "https://www.googleapis.com/drive/v3/files";
  const result = await fetch(root+"?"+query,{headers,cache:"no-store"});
  if (!result.ok) return fail();
  let id = (await result.json()).files?.[0]?.id;
  if (mode === "read") {
    if (!id) return Response.json({items:[]});
    const file = await fetch(root+"/"+encodeURIComponent(id)+"?alt=media",{headers,cache:"no-store"});
    if (!file.ok) return fail();
    const data = decryptJson<{owner:string;items:unknown[]}>(await file.text());
    if (!data || data.owner !== auth.session.subject || !Array.isArray(data.items)) return fail();
    return Response.json({items:data.items});
  }
  if (mode !== "save") return Response.json({error:"Invalid mode."},{status:400});
  try { validateBackup(items); }
  catch { return Response.json({error:"Invalid backup."},{status:400}); }
  if (!id) {
    const created = await fetch(root,{method:"POST",headers:{...headers,"Content-Type":"application/json"},
      body:JSON.stringify({name:"ultron-memory-v1",parents:["appDataFolder"]})});
    if (!created.ok) return fail();
    id = (await created.json()).id;
  }
  const upload = await fetch("https://www.googleapis.com/upload/drive/v3/files/"+encodeURIComponent(id)+"?uploadType=media",{
    method:"PATCH",headers:{...headers,"Content-Type":"application/octet-stream"},
    body:encryptJson({owner:auth.session.subject,items})});
  return upload.ok ? Response.json({ok:true}) : fail();
});
