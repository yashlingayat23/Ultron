import {existsSync, readFileSync} from "node:fs";
import {createPublicKey} from "node:crypto";

export const legacyOrigin = "https://ultron-vert-psi.vercel.app";
export const linkFile = new URL("./.owner-link.json", import.meta.url);

export function trustedOrigin(value) {
  const url = new URL(value);
  const local = ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("Use an HTTPS site origin or a local development origin.");
  return url.origin;
}

export function readTrust() {
  if (existsSync(linkFile)) {
    const {origin, publicKey} = JSON.parse(readFileSync(linkFile, "utf8"));
    return {origin:trustedOrigin(origin), key:createPublicKey(publicKey)};
  }
  // Existing installations pinned a PEM for the original production site only.
  const pem = new URL("./.owner-public.pem", import.meta.url);
  return {origin:legacyOrigin, key:existsSync(pem) ? createPublicKey(readFileSync(pem)) : null};
}
