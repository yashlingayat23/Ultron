type Counter = { count: number; burst: number };
const empty = (): Counter => ({count: 0, burst: 0});

function limit(value: string | undefined, fallback: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

export function createUsage(sharedDaily: number, memberDaily: number, memberMinute: number) {
  const members = new Map<string, Counter>();
  let shared = empty();
  let day = -1;
  let minute = -1;

  function reset(now: number) {
    const today = Math.floor(now / 86400000);
    if (today !== day) {
      members.clear();
      shared = empty();
      day = today;
    }
    const current = Math.floor(now / 60000);
    if (current !== minute) {
      minute = current;
      shared.burst = 0;
      for (const counter of members.values()) counter.burst = 0;
    }
  }

  return {
    snapshot(subject?: string, now = Date.now()) {
      reset(now);
      return subject
        ? { count: members.get(subject)?.count ?? 0, limit: Math.min(memberDaily, sharedDaily) }
        : { count: shared.count, limit: sharedDaily };
    },
    consume(subject?: string, now = Date.now()) {
      reset(now);
      const member = subject ? members.get(subject) ?? empty() : undefined;
      const daily = shared.count >= sharedDaily || (member && member.count >= memberDaily);
      if (daily || shared.burst >= 30 || (member && member.burst >= memberMinute)) {
        const period = daily ? 86400000 : 60000;
        return {
          error: daily ? "Daily request limit reached. Try again after midnight UTC."
            : "Too many requests. Try again in a minute.",
          retryAfter: Math.ceil((period - now % period) / 1000),
        };
      }
      if (subject && member) {
        member.count++;
        member.burst++;
        members.set(subject, member);
      }
      shared.count++;
      shared.burst++;
      return null;
    },
  };
}

// Shared across route bundles in one server process. Provider quotas remain
// necessary across multiple serverless instances and process restarts.
const runtime = globalThis as typeof globalThis & { ultronLimits?: ReturnType<typeof createUsage> };
export const usage = runtime.ultronLimits ??= createUsage(
  limit(process.env.ULTRON_DAILY_LIMIT, 300),
  limit(process.env.ULTRON_MEMBER_DAILY_LIMIT, 30),
  limit(process.env.ULTRON_MEMBER_MINUTE_LIMIT, 6),
);
