import { createPublicKey } from "node:crypto";
import { writeFileSync } from "node:fs";

import {legacyOrigin, linkFile, trustedOrigin} from "./trust.mjs";

const origin = trustedOrigin(process.argv[2] || process.env.NEXT_PUBLIC_APP_URL || legacyOrigin);
const response = await fetch(origin + "/api/desktop/link", {
  redirect: "error", signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error("Owner verification key unavailable.");
const key = createPublicKey((await response.json()).publicKey);
if (key.asymmetricKeyType !== "ed25519") throw new Error("Invalid owner key");
writeFileSync(linkFile, JSON.stringify({origin, publicKey:key.export({type:"spki",format:"pem"})}));
console.log("Trusted the Ultron owner verification key. Restart the desktop agent.");
