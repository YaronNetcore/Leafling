import type { AppEnv } from "./env.ts";
import { HttpError } from "./http.ts";

// Server-side Claude integration basics (ARCHITECTURE §11–12): key only from the encrypted Worker secret,
// approved model only, one shared monthly budget, per-user rate limit, metadata-only usage rows.

export const MODEL = { id: "claude-sonnet-5", inPerM: 2, outPerM: 10 } as const;

/** Key present, monthly budget not reached (one shared cap), per-user rate limit — in ONE D1 round trip. */
export async function checkAiAllowed(env: AppEnv, userId: string, perTenMinutes = 30): Promise<void> {
  if (!env.ANTHROPIC_API_KEY) throw new HttpError(503, "ai_not_configured");
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString();
  const r = await env.DB.prepare(`SELECT (SELECT COALESCE(SUM(est_cost_usd), 0) FROM user_ai_usage WHERE at >= ?1) AS spent,
      (SELECT COUNT(*) FROM user_ai_usage WHERE user_id = ?2 AND at >= ?3) AS recent`)
    .bind(monthStart, userId, new Date(Date.now() - 10 * 60_000).toISOString()).first<{ spent: number; recent: number }>();
  if ((r?.spent ?? 0) >= (Number(env.AI_BUDGET_USD) || 0)) throw new HttpError(429, "ai_budget_reached");
  if ((r?.recent ?? 0) >= perTenMinutes) throw new HttpError(429, "ai_rate_limited");
}

export const estCost = (u: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) =>
  (u.input_tokens * MODEL.inPerM + (u.cache_creation_input_tokens ?? 0) * MODEL.inPerM * 1.25 + (u.cache_read_input_tokens ?? 0) * MODEL.inPerM * 0.1 + u.output_tokens * MODEL.outPerM) / 1_000_000;

/** Usage row — metadata only (no prompt, answer or image content). */
export function usageStatement(env: AppEnv, row: { userId: string; feature: string; plantId: string | null; inTok: number; outTok: number; images: number; cost: number; latencyMs: number; status: string; sections: string[]; firstTokenMs?: number | null; contextChars?: number | null; timings?: Record<string, number> | null }) {
  return env.DB.prepare(`INSERT INTO user_ai_usage (user_id, at, feature, model, plant_id, input_tokens, output_tokens, image_count, est_cost_usd, latency_ms, status, context_sections, first_token_ms, context_chars, timings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(row.userId, new Date().toISOString(), row.feature, MODEL.id, row.plantId, row.inTok, row.outTok, row.images, row.cost, row.latencyMs, row.status, row.sections.join(","), row.firstTokenMs ?? null, row.contextChars ?? null, row.timings ? JSON.stringify(row.timings) : null);
}
