import { useEffect, useRef, useState } from "react";
import { maskPrices } from "../../shared/collection.ts";
import { opErrorText } from "../../shared/ops.ts";
import type { ChatMessage, OpRecord } from "../../shared/types.ts";
import { errorText, undoOp } from "../data/ops.ts";
import { useAssistantMessages, useOps, useProfile } from "../data/store.ts";
import { AuthRequired, api, syncNow } from "../data/sync.ts";
import { getScreenContext } from "../data/ui-state.ts";
import { Icon } from "../ui/icons.tsx";
import { useAssistant } from "../ui/Shell.tsx";
import { Button, Sheet, Spinner, cx, useToast } from "../ui/ui.tsx";

// The personal collection assistant (server-side Claude). Overlay over the current screen — closing it returns
// to exactly the same place. It answers from the user's own records and PROPOSES changes as cards; a change is
// made only after "אישור", and the card then shows the server's actual result (with undo).

interface Proposal {
  id: string; title: string; count: number; items: string[]; details: [string, string][];
  status: "pending" | "done" | "cancelled" | "failed" | "stale";
  result?: { summary: string; plants: number; records: number; undoable: boolean } | null; error?: string | null;
}
const AI_ERRORS: Record<string, string> = {
  ai_not_configured: "העוזר עוד לא הוגדר בשרת. שאר האפליקציה עובדת כרגיל.",
  ai_budget_reached: "הגענו לתקציב ה-AI החודשי. אפשר להמשיך להשתמש בכל השאר.",
  ai_rate_limited: "הרבה בקשות בזמן קצר — אפשר לנסות שוב בעוד כמה דקות.",
  offline: "צריך חיבור לאינטרנט כדי לדבר עם העוזר.",
  needs_login: "צריך להתחבר מחדש.",
  proposal_stale: "הכרטיס הזה כבר לא בתוקף — יש בקשה חדשה יותר.",
  proposal_closed: "הכרטיס הזה כבר נסגר.",
};
const aiError = (c: string) => AI_ERRORS[c] ?? (c.startsWith("ai_") ? "העוזר לא זמין כרגע. אפשר לנסות שוב בעוד רגע." : opErrorText(c));

const SUGGESTIONS = ["כמה צמחים יש לי מכל סוג?", "כמה שילמתי על צמחים החודש?", "מתי השקיתי בפעם האחרונה?"];

export function AssistantSheet() {
  const { open, setOpen } = useAssistant();
  const messages = useAssistantMessages();
  const ops = useOps();
  const profile = useProfile();
  const toast = useToast();
  const hide = Boolean(profile?.hidePrices);
  const [text, setText] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setTimeout(() => end.current?.scrollIntoView({ block: "end" }), 50); }, [open, messages?.length, pending]);

  const send = async (q: string) => {
    const t = q.trim();
    if (!t || pending) return;
    if (!navigator.onLine) { setErr(aiError("offline")); return; }
    setErr(null); setPending(t); setText("");
    const messageId = crypto.randomUUID();
    try {
      const res = await api("/api/v1/assistant", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId, text: t, context: getScreenContext(), hidePrices: hide, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) { setErr(aiError(body.error ?? "ai_request_failed")); setText(t); return; }
      await syncNow();
    } catch (e) { setErr(aiError(e instanceof AuthRequired ? "needs_login" : "offline")); setText(t); }
    finally { setPending(null); }
  };

  const decide = async (m: ChatMessage, p: Proposal, decision: "confirm" | "cancel") => {
    try {
      const res = await api("/api/v1/assistant/confirm", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messageId: m.id, proposalId: p.id, decision }) });
      const body = (await res.json().catch(() => ({}))) as { error?: string; proposal?: Proposal };
      if (!res.ok) { toast(aiError(body.error ?? "x")); await syncNow(); return; }
      await syncNow();
      if (body.proposal?.status === "done") toast(body.proposal.result?.summary ?? "בוצע");
      else if (body.proposal?.status === "failed") toast(aiError(body.proposal.error ?? "x"));
    } catch (e) { toast(errorText(e)); }
  };

  const list = messages ?? [];
  return (
    <Sheet open={open} onClose={() => setOpen(false)} title="העוזר האישי" full>
      <div className="flex h-full flex-col" data-testid="assistant">
        <div className="flex-1 space-y-3 overflow-y-auto pb-3">
          {!list.length && !pending && (
            <div className="rounded-2xl bg-card p-4 text-[15px] leading-relaxed text-ink">
              <p>אפשר לשאול על האוסף, או לבקש לעדכן אותו: "השקיתי את כל האלוקסיות", "תשני את המחיר שלו ל־150", "תעבירי את המונסטרות לסלון".</p>
              <p className="mt-1 text-[13.5px] text-muted">כל שינוי מוצג קודם לאישור — שום דבר לא נשמר בלי "אישור".</p>
              <div className="mt-3 flex flex-wrap gap-2">{SUGGESTIONS.map((s) => <button key={s} type="button" className="rounded-full bg-bg px-3 py-1.5 text-[14px] text-ink" onClick={() => void send(s)}>{s}</button>)}</div>
            </div>
          )}
          {list.map((m) => <Bubble key={m.id} m={m} hide={hide} ops={ops ?? []} onDecide={decide} />)}
          {pending && (
            <>
              <div className="ms-auto max-w-[85%] rounded-2xl rounded-ee-md bg-ink px-3.5 py-2.5 text-[15.5px] text-on-ink"><bdi>{pending}</bdi></div>
              <div className="flex items-center gap-2 text-[14.5px] text-muted" aria-live="polite"><Spinner />בודקת באוסף…</div>
            </>
          )}
          <div ref={end} />
        </div>
        {err && <p role="alert" className="mb-2 rounded-2xl bg-danger-bg p-3 text-[14.5px] text-danger">{err}</p>}
        <form className="flex items-end gap-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="שאלה או בקשה…" aria-label="הודעה לעוזר"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }}
            className="max-h-32 min-h-12 flex-1 resize-none rounded-2xl bg-card px-4 py-3 text-[16px] text-ink outline-none placeholder:text-faint" />
          <button type="submit" aria-label="שליחה" disabled={!text.trim() || Boolean(pending)} className="pressable grid size-12 shrink-0 place-items-center rounded-full bg-ink text-on-ink disabled:opacity-50">
            <Icon name="send" />
          </button>
        </form>
      </div>
    </Sheet>
  );
}

function Bubble({ m, hide, ops, onDecide }: { m: ChatMessage; hide: boolean; ops: OpRecord[]; onDecide: (m: ChatMessage, p: Proposal, d: "confirm" | "cancel") => Promise<void> }) {
  const p = m.proposal as unknown as Proposal | null | undefined;
  const mine = m.role === "user";
  const text = hide ? maskPrices(m.text) : m.text;
  return (
    <div className={cx("flex flex-col", mine ? "items-end" : "items-start")}>
      <div className={cx("max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[15.5px] leading-relaxed", mine ? "rounded-ee-md bg-ink text-on-ink" : "rounded-es-md bg-card text-ink")}><bdi>{text}</bdi></div>
      {p && <ProposalCard m={m} p={p} hide={hide} op={ops.find((o) => o.id === p.id)} onDecide={onDecide} />}
    </div>
  );
}

function ProposalCard({ m, p, hide, op, onDecide }: { m: ChatMessage; p: Proposal; hide: boolean; op?: OpRecord; onDecide: (m: ChatMessage, p: Proposal, d: "confirm" | "cancel") => Promise<void> }) {
  const [busy, setBusy] = useState<"confirm" | "cancel" | "undo" | null>(null);
  const [all, setAll] = useState(false);
  const toast = useToast();
  const run = async (d: "confirm" | "cancel") => { setBusy(d); try { await onDecide(m, p, d); } finally { setBusy(null); } };
  const undone = op?.status === "undone";
  const items = all ? p.items : p.items.slice(0, 6);
  return (
    <div className="mt-2 w-full max-w-[92%] rounded-2xl border border-line-strong bg-bg p-3" data-testid="proposal" data-status={undone ? "undone" : p.status}>
      <div className="text-[15.5px] font-semibold text-ink"><bdi>{hide ? maskPrices(p.title) : p.title}</bdi></div>
      {p.details.length > 0 && (
        <dl className="mt-1.5 space-y-0.5 text-[14.5px]">
          {p.details.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-muted">{k}:</dt><dd className="font-semibold text-ink"><bdi>{hide ? maskPrices(v) : v}</bdi></dd></div>)}
        </dl>
      )}
      {items.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {items.map((n, i) => <li key={`${n}${i}`} className="rounded-full bg-card px-2.5 py-1 text-[13px] text-ink"><bdi>{n}</bdi></li>)}
          {p.items.length > 6 && <li><button type="button" className="rounded-full px-2 py-1 text-[13px] font-semibold text-ink underline" onClick={() => setAll(!all)}>{all ? "פחות" : `ועוד ${p.items.length - 6}`}</button></li>}
        </ul>
      )}
      {p.status === "pending" && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" className="flex-1" loading={busy === "confirm"} disabled={Boolean(busy)} onClick={() => void run("confirm")} data-testid="proposal-confirm">אישור</Button>
          <Button size="sm" variant="secondary" className="flex-1" loading={busy === "cancel"} disabled={Boolean(busy)} onClick={() => void run("cancel")}>ביטול</Button>
        </div>
      )}
      {p.status === "done" && (
        <div className="mt-2 text-[14px]">
          <p className="font-semibold text-ink" data-testid="proposal-result">{undone ? "הפעולה בוטלה" : `✓ ${p.result?.summary ?? "בוצע"}`}</p>
          {!undone && p.result?.undoable && (
            <button type="button" disabled={busy === "undo"} className="mt-1 text-[14px] font-semibold text-ink underline" onClick={async () => {
              setBusy("undo");
              try { const r = await undoOp(p.id); toast(r.summary); } catch (e) { toast(errorText(e)); } finally { setBusy(null); }
            }}>ביטול הפעולה</button>
          )}
        </div>
      )}
      {p.status === "cancelled" && <p className="mt-2 text-[14px] text-muted">בוטל — לא שונה דבר.</p>}
      {p.status === "stale" && <p className="mt-2 text-[14px] text-muted">הכרטיס הוחלף בבקשה חדשה יותר.</p>}
      {p.status === "failed" && <p className="mt-2 text-[14px] text-danger">לא בוצע: {aiError(p.error ?? "x")}</p>}
    </div>
  );
}

