const source =
  "https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/8ed288026e23958ad9dfa92d53ed773a8eee7125/LFM2.5-1.2B-Instruct-Q4_K_M.gguf";
const digest =
  "b1b3de114215d9507409a662a501a631095a479a419584e8a2ded6304b19b4f5";
const bytes = 730895168;
const asset = (file) => new URL(file, import.meta.url).href;
const key = "returnops-" + digest + ".gguf";

async function savedFile() {
  try {
    const root = await navigator.storage.getDirectory();
    const entry = await root.getFileHandle(key);
    return await entry.getFile();
  } catch {
    return null;
  }
}

export async function hasModel() {
  return (await savedFile())?.size === bytes;
}

export async function clearModel() {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(key);
}

async function save(file, signal) {
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(key, { create: true });
    const writer = await handle.createWritable();
    await file.stream().pipeTo(writer, { signal });
    return await hasModel();
  } catch {
    signal.throwIfAborted();
    return false;
  }
}

async function download(signal, update) {
  const abort = new AbortController();
  let timer;
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), 60000);
  };
  const cancel = () => abort.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort", cancel);
  reset();
  try {
    const response = await fetch(source, {
      signal: abort.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
    if (!response.ok || !response.body) throw new Error();
    let received = 0;
    const stream = response.body.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          reset();
          received += chunk.byteLength;
          if (received > bytes) throw new Error();
          update("Downloading model", received / bytes);
          controller.enqueue(chunk);
        },
      }),
    );
    return await new Response(stream).blob();
  } catch {
    signal.throwIfAborted();
    throw new Error(
      "The download stopped. Check your connection to Hugging Face or try the inbox without a download.",
    );
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}

async function verified(file) {
  if (file.size !== bytes) return false;
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return (
    Array.from(new Uint8Array(hash), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("") === digest
  );
}

async function weights(signal, update) {
  const saved = await savedFile();
  if (saved?.size === bytes) {
    update("Checking saved model");
    if (await verified(saved)) return { file: saved, cached: true };
    await clearModel().catch(() => {});
    throw new Error(
      "The saved file was incomplete. Start again to download a fresh copy.",
    );
  }
  update("Connecting to Hugging Face", 0);
  const file = await download(signal, update);
  signal.throwIfAborted();
  update("Verifying download");
  if (!(await verified(file)))
    throw new Error("The downloaded model failed verification. Please retry.");
  signal.throwIfAborted();
  update("Saving model for next time");
  const cached = await save(file, signal);
  return { file, cached };
}

export async function loadModel(signal, update) {
  if (
    !globalThis.crypto?.subtle ||
    !globalThis.WebAssembly ||
    !globalThis.Worker ||
    !globalThis.TransformStream
  )
    throw new Error(
      "This browser cannot run the model. Try a current desktop version of Chrome or use the inbox.",
    );
  const { Wllama } = await import("./wllama.js");
  const { file, cached } = await weights(signal, update);
  signal.throwIfAborted();
  update("Starting LFM2.5 on this device");
  const model = new Wllama(
    { default: asset("wllama.wasm") },
    { suppressNativeLog: true },
  );
  model.setCompat({ wasm: asset("compat.wasm") });
  try {
    await model.loadModel([file], {
      n_threads: 1,
      n_gpu_layers: 0,
      n_ctx: 2048,
      n_batch: 256,
      n_ubatch: 128,
      n_parallel: 1,
      warmup: false,
      reasoning: false,
    });
    signal.throwIfAborted();
    return { model, cached };
  } catch {
    await model.exit().catch(() => {});
    signal.throwIfAborted();
    throw new Error(
      "This device could not start LFM2.5. Close unused tabs, try desktop Chrome or use the regular inbox.",
    );
  }
}

export async function generate(model, messages, signal, progress) {
  signal.throwIfAborted();
  const tokens = await model.tokenize(
    messages.map((m) => m.content).join("\n"),
  );
  if (tokens.length > 1800)
    throw new Error(
      "This message is too long for the local model. Shorten it and try again.",
    );
  const stream = await model.createChatCompletion({
    messages,
    temperature: 0.1,
    top_k: 50,
    repeat_penalty: 1.05,
    seed: 42,
    max_tokens: 120,
    stream: true,
    cache_prompt: true,
    abortSignal: signal,
  });
  let text = "";
  let count = 0;
  let finished;
  for await (const chunk of stream) {
    const part = chunk.choices?.[0];
    if (part?.delta?.content) {
      text += part.delta.content;
      progress(++count);
    }
    if (part?.finish_reason) finished = part.finish_reason;
    count =
      chunk.timings?.predicted_n || chunk.usage?.completion_tokens || count;
  }
  signal.throwIfAborted();
  if (!text.trim() || finished !== "stop")
    throw new Error("No complete reply. Try a shorter question.");
  return { text: text.trim(), count };
}
