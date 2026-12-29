import { checker } from "../pages/ai/check.mjs";
import { writeDraft } from "../pages/ai/compose.mjs";
import { prompt } from "../pages/ai/reply.mjs";
import { canShare, safeDraft } from "../pages/ai/hosted.mjs";

const reserve = `UPDATE draft_allowance
  SET remaining = remaining - 1, last_call = unixepoch()
  WHERE month = strftime('%Y-%m','now') AND suspended = 0
  AND remaining BETWEEN 1 AND 400 AND valid_until > unixepoch() + 3600
  AND last_call < unixepoch()
  RETURNING month`;

const size = (value) => new TextEncoder().encode(value).byteLength;

async function read(request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return;
  const length = Number(request.headers.get("content-length"));
  if (length > 9000) return;
  const reader = request.body?.getReader();
  if (!reader) return;
  let contents = "";
  let bytes = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 9000) {
      await reader.cancel();
      return;
    }
    contents += decoder.decode(value, { stream: true });
  }
  return JSON.parse(contents + decoder.decode());
}

export function draftHandler(catalog, decode, send = fetch) {
  const check = checker(catalog);
  return async (request, env) => {
    const headers = {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": env.DEMO_ORIGIN,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin",
    };
    const empty = (status) => new Response(null, { status, headers });
    if (!env.DEMO_ORIGIN || request.headers.get("origin") !== env.DEMO_ORIGIN)
      return new Response(null, { status: 403 });
    if (new URL(request.url).pathname !== "/draft") return empty(404);
    if (request.method === "OPTIONS") return empty(204);
    if (request.method !== "POST") return empty(405);
    if (env.FUNDING !== "grant-only" || !env.RETURNOPS_API_KEY || !env.DB)
      return empty(503);
    try {
      const data = await read(request).catch(() => null);
      if (!data || !canShare(data.turns) || typeof data.order !== "string")
        return empty(400);
      const { turns, order } = data;
      if (order && !Object.hasOwn(catalog.orders, order)) return empty(400);
      const run = check({
        ticket_id: "PREVIEW",
        order_id: order,
        sender_email:
          catalog.orders[order]?.customer_email || "alex@example.com",
        message: turns.join("\n"),
      });
      if (run.issue_name === "Policy override attempt") return empty(204);
      writeDraft(decode, run, turns);
      const input = prompt(run, turns);
      if (size(JSON.stringify(input)) > 4096) return empty(204);
      const slot = await env.DB.prepare(reserve).first();
      if (!slot) return empty(204);
      const response = await send("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + env.RETURNOPS_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-5.4-mini-2026-03-17",
          service_tier: "default",
          store: false,
          reasoning: { effort: "none" },
          max_output_tokens: 192,
          input,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(3600),
      });
      if ([401, 402, 403, 429].includes(response.status)) {
        await env.DB.prepare(
          "UPDATE draft_allowance SET suspended = 1 WHERE month = ?",
        )
          .bind(slot.month)
          .run();
        return empty(503);
      }
      if (!response.ok) return empty(502);
      const result = await response.json();
      if (result.status !== "completed" || result.error) return empty(204);
      const messages = result.output.filter((item) => item.type === "message");
      const [message] = messages;
      if (
        messages.length !== 1 ||
        message.role !== "assistant" ||
        message.status !== "completed" ||
        message.content?.length !== 1
      )
        return empty(204);
      const [{ type, text }] = message.content;
      if (type !== "output_text" || !safeDraft(text, run, turns))
        return empty(204);
      return Response.json({ text: text.trim() }, { headers });
    } catch {
      return empty(503);
    }
  };
}
