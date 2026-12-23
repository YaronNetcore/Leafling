import { opErrorText, type Op, type OpResult } from "../../shared/ops.ts";
import { AuthRequired, UserChanged, api, syncNow } from "./sync.ts";

// Client for collection operations (POST /api/v1/ops). Success is reported ONLY after the server confirmed the
// atomic write; then the local copy is synced so every screen shows the real records. Each call has its own
// operation id: a retry of the SAME call (network hiccup) is recognised by the server and never doubles anything.

export class OpFailure extends Error {
  code: string;
  constructor(code: string) { super(opErrorText(code)); this.code = code; }
}

const inFlight = new Map<string, Promise<OpResult>>();

/** Runs one operation. `key` (optional) de-duplicates repeated taps of the same button while it runs. */
export async function runOp(op: Op, key?: string): Promise<OpResult> {
  if (key && inFlight.has(key)) return inFlight.get(key)!;
  const p = (async () => {
    if (!navigator.onLine) throw new OpFailure("offline");
    const opId = crypto.randomUUID();
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await api("/api/v1/ops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ opId, op }) });
        if (res.status === 409 && attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); continue; }
        break;
      } catch (e) {
        if (e instanceof AuthRequired) throw new OpFailure("needs_login");
        if (e instanceof UserChanged) throw new OpFailure("needs_login");
        if (attempt >= 2) throw new OpFailure(navigator.onLine ? "network" : "offline");
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1))); // same opId → safe to repeat
      }
    }
    const body = (await res!.json().catch(() => ({}))) as { result?: OpResult; error?: string };
    if (!res!.ok || !body.result) throw new OpFailure(body.error ?? `http_${res!.status}`);
    await syncNow(); // bring the confirmed records into this device's copy before reporting success
    return body.result;
  })();
  if (key) { inFlight.set(key, p); p.finally(() => inFlight.delete(key)).catch(() => {}); }
  return p;
}

export const undoOp = (opId: string) => runOp({ kind: "undo", opId }, `undo:${opId}`);
export const errorText = (e: unknown) => (e instanceof OpFailure ? e.message : opErrorText("unknown"));
