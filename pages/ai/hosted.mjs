import { issueWith } from "./reply.mjs";

const privateData =
  /@|https?:|www\.|(?:\d[ ().+-]*){7,}|(?:^|\s)sk-[a-z0-9_-]{8,}|\b(?:password|cvv|iban|contrase[nñ]a|api[_ ]?key|security code|card number|n[uú]mero de tarjeta)\b/iu;

export function canShare(turns) {
  return (
    Array.isArray(turns) &&
    turns.length > 0 &&
    turns.length <= 10 &&
    turns.every(
      (line) =>
        typeof line === "string" &&
        line.length <= 800 &&
        line.trim() &&
        !privateData.test(line.normalize("NFKC")),
    ) &&
    turns.join("\n").length <= 4000
  );
}

export function safeDraft(text, run, turns) {
  return (
    typeof text === "string" &&
    text.trim().length >= 15 &&
    text.length <= 410 &&
    !/[<>{}]|[\r\n]|(?:^| )system:/i.test(text) &&
    !privateData.test(text) &&
    !issueWith(text, run, turns.at(-1))
  );
}

export function hostedDraft(endpoint, send = fetch, timeout = 7500) {
  let available = Boolean(endpoint);
  return async (run, turns, signal) => {
    if (!available || signal.aborted || !canShare(turns)) return;
    if (run.issue_name === "Policy override attempt") return;
    const request = new AbortController();
    const stop = () => request.abort();
    const timer = setTimeout(stop, timeout);
    signal.addEventListener("abort", stop, { once: true });
    try {
      const response = await send(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: request.signal,
        body: JSON.stringify({ order: run.ticket.order_id ?? "", turns }),
      });
      if (!response.ok) {
        if ([401, 402, 403, 404, 410, 429, 503].includes(response.status))
          available = false;
        return;
      }
      if (response.status !== 200) return;
      const { text } = await response.json();
      if (!request.signal.aborted && safeDraft(text, run, turns))
        return text.trim();
    } catch {
      if (!signal.aborted) available = false;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  };
}
