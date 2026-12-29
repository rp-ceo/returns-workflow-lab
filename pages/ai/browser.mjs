import { issueWith, prompt } from "./reply.mjs";

export async function browserDraft(run, turns, signal, timeout = 1250) {
  const api = globalThis.LanguageModel;
  if (!api?.availability || !api.create || signal.aborted) return;
  if (
    run.route === "human_review" &&
    !["Unclear detail", "Unclear request", "Other request"].includes(
      run.issue_name,
    )
  )
    return;
  const task = new AbortController();
  const stop = () => task.abort();
  const options = {
    expectedInputs: [{ type: "text", languages: ["en", "es"] }],
    expectedOutputs: [{ type: "text", languages: [run.extraction.language] }],
  };
  signal.addEventListener("abort", stop, { once: true });
  let timer = setTimeout(stop, Math.min(150, timeout));
  async function tryNative() {
    if (
      (await api.availability(options)) !== "available" ||
      task.signal.aborted
    )
      return;
    clearTimeout(timer);
    timer = setTimeout(stop, timeout);
    const [system, user] = prompt(run, turns);
    const session = await api.create({
      ...options,
      initialPrompts: [system],
      signal: task.signal,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) => {
          if (event.loaded < 1) stop();
        });
      },
    });
    try {
      task.signal.throwIfAborted();
      const text = (
        await session.prompt(user.content, { signal: task.signal })
      ).trim();
      if (
        text.length < 15 ||
        text.length > 410 ||
        /[<>{}]|https?:|[\r\n]|(?:^| )system:/i.test(text) ||
        issueWith(text, run, turns.at(-1))
      )
        return;
      if (
        run.issue_name === "Return request" &&
        run.details.item &&
        !run.details.condition &&
        !text.toLowerCase().includes(run.details.name.split(" ").at(-1))
      )
        return;
      return text;
    } finally {
      session.destroy();
    }
  }
  try {
    return await Promise.race([
      tryNative(),
      new Promise((resolve) =>
        task.signal.addEventListener("abort", () => resolve(), { once: true }),
      ),
    ]);
  } catch {
    return;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
