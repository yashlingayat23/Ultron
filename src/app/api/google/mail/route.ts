import {protectedPost} from "@/lib/server/guard";
import {getValidGoogleAccessToken} from "@/lib/server/google-oauth";

export const POST = protectedPost(async () => {
  const auth = await getValidGoogleAccessToken();
  if (!auth?.session.scopes.includes("https://www.googleapis.com/auth/gmail.readonly"))
    return Response.json({error:"Grant read-only Gmail access first."},{status:403});
  const get = async (path:string) => {
    const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages"+path,{
      headers:{Authorization:"Bearer "+auth.accessToken},cache:"no-store",signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw new Error("Gmail unavailable");
    return response.json();
  };
  const list = await get("?maxResults=5&labelIds=INBOX");
  const messages = await Promise.all((list.messages || []).map(async ({id}:{id:string}) => {
    const item = await get("/"+encodeURIComponent(id)+"?format=metadata&metadataHeaders=Subject&metadataHeaders=From");
    const header = (name:string) => item.payload?.headers?.find((h:{name:string}) => h.name.toLowerCase() === name)?.value || "";
    return {id,subject:header("subject"),from:header("from"),snippet:item.snippet || ""};
  }));
  return Response.json({messages});
}, "account");
