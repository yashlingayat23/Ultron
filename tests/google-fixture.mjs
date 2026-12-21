// Only preloaded in the local production test server.

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith("https://generativelanguage.googleapis.com/")) {
    return Response.json({candidates:[{content:{role:"model",parts:[{text:JSON.stringify({reply:"Hello from the test provider."})}]}}]});
  }
  if (url.startsWith("https://api.elevenlabs.io/")) {
    return new Response("test-audio",{headers:{"Content-Type":"audio/mpeg"}});
  }
  if (url === "https://oauth2.googleapis.com/token") {
    const params = new URLSearchParams(init?.body ?? await input.text());
    if (params.has("refresh_token")) return Response.json({}, {status:401});
    return Response.json({access_token: params.get("code"), expires_in: 3600});
  }
  if (url === "https://www.googleapis.com/oauth2/v3/userinfo") {
    const headers = new Headers(init?.headers ?? input.headers);
    if (headers.get("authorization")==="Bearer dummy")
      return Response.json({sub:"test-owner",email:"test@example.org",email_verified:true});
    return Response.json({
      sub: "test-member", email: "Member@example.org",
      email_verified: headers.get("authorization") === "Bearer verified",
    });
  }
  throw new Error("Unexpected external request in fixture");
};
