import { createPublicKey } from "node:crypto";
import { writeFileSync } from "node:fs";

const response = await fetch("https://ultron-vert-psi.vercel.app/api/desktop/link", {
  redirect: "error", signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error("Owner verification key unavailable.");
const key = createPublicKey((await response.json()).publicKey);
if (key.asymmetricKeyType !== "ed25519") throw new Error("Invalid owner key");
writeFileSync(new URL("./.owner-public.pem", import.meta.url), key.export({type:"spki",format:"pem"}));
console.log("Trusted the Ultron owner verification key. Restart the desktop agent.");
