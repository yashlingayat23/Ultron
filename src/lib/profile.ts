import {selectProfile} from "./storage.ts";

export function createProfileCheck(
  onProfile: (id: string, canSignIn: boolean) => void,
  onOnline: (online: boolean) => void,
) {
  const fallback = process.env.NODE_ENV === "development" ? "" : "guest";
  let established = false;
  let sequence = 0;
  const cancel = () => { sequence++; };
  async function check() {
    const id = ++sequence;
    try {
      const response = await fetch("/api/auth/status", {cache:"no-store", signal:AbortSignal.timeout(5000)});
      if (!response.ok) throw new Error();
      const status = await response.json();
      if (typeof status?.connected !== "boolean" ||
          (status.connected && (typeof status.profile !== "string" || !status.profile))) throw new Error();
      if (id !== sequence) return;
      established = true;
      const next = status.connected ? status.profile : fallback;
      selectProfile(next, status.connected && status.isOwner === true);
      onProfile(next, status.signInEnabled === true);
      onOnline(true);
    } catch {
      if (id !== sequence) return;
      onOnline(false);
      // Only a confirmed sign-out can switch an established workspace to guest.
      if (established) return;
      selectProfile(fallback);
      onProfile(fallback, false);
    }
  }
  return {check, cancel};
}
