// Only preloaded in the local production test server.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === "https://oauth2.googleapis.com/token") {
    const params = new URLSearchParams(init?.body ?? await input.text());
    return Response.json({access_token: params.get("code"), expires_in: 3600});
  }
  if (url === "https://www.googleapis.com/oauth2/v3/userinfo") {
    const headers = new Headers(init?.headers ?? input.headers);
    return Response.json({
      sub: "test-member", email: "Member@example.org",
      email_verified: headers.get("authorization") === "Bearer verified",
    });
  }
  return originalFetch(input, init);
};
