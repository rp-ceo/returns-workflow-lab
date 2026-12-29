const { test, before } = require("node:test");
const { readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const assert = require("node:assert/strict");

let catalog, decode, serve, hostedDraft, check, writeDraft;
const shop = "https://shop.example.test";
const endpoint = "https://preview.example.test/draft";
const order = "ORD-1001";
const turns = ["Can I return my green boots?"];
const input = { order, turns };
const reply = "What condition are your green boots in?";

before(async () => {
  const python =
    process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
  catalog = JSON.parse(execFileSync(python, ["-B", "pages/catalog.py"]));
  const { decoder } = await import("../pages/ai/decoder.mjs");
  const { checker } = await import("../pages/ai/check.mjs");
  const { draftHandler } = await import("../gateway/draft.mjs");
  ({ hostedDraft } = await import("../pages/ai/hosted.mjs"));
  ({ writeDraft } = await import("../pages/ai/compose.mjs"));
  decode = decoder(
    Uint8Array.from(readFileSync("pages/ai/returns.bin")).buffer,
  );
  check = checker(catalog);
  serve = (send) => draftHandler(catalog, decode, send);
});

function budget(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(readFileSync("gateway/allowance.sql", "utf8"));
  sql.exec(`INSERT INTO draft_allowance(month,valid_until,remaining)
    VALUES(strftime('%Y-%m','now'),unixepoch()+86400,3)`);
  const env = {
    DEMO_ORIGIN: shop,
    RETURNOPS_API_KEY: "fixture",
    FUNDING: "grant-only",
    DB: {
      prepare(query) {
        const stmt = sql.prepare(query);
        return {
          first: async () => stmt.get(),
          bind: (...args) => ({ run: async () => stmt.run(...args) }),
        };
      },
    },
  };
  return {
    env,
    sql,
    row: () => sql.prepare("SELECT * FROM draft_allowance").get(),
  };
}

function post(body = input, origin = shop) {
  return new Request(endpoint, {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function answer(text = reply, status = "completed") {
  return Response.json({
    status,
    output: [
      {
        type: "message",
        role: "assistant",
        status,
        content: [{ type: "output_text", text }],
      },
    ],
  });
}

test("A project key alone never enables billing", async (t) => {
  const { env, sql, row } = budget(t);
  let calls = 0;
  const handle = serve(async () => {
    calls++;
    return answer();
  });
  for (const changes of [
    { RETURNOPS_API_KEY: "", OPENAI_API_KEY: "unrelated" },
    { FUNDING: "mixed" },
    { FUNDING: undefined },
    { DB: null },
    { DB: {} },
  ]) {
    assert.equal((await handle(post(), { ...env, ...changes })).status, 503);
  }
  assert.equal(row().remaining, 3);
  for (const changes of [
    "valid_until=unixepoch()+900",
    "valid_until=unixepoch()-1",
    "valid_until=unixepoch()+9000, remaining=0",
    "remaining=1, suspended=1",
    "suspended=0, month='1999-12'",
  ]) {
    sql.exec("UPDATE draft_allowance SET " + changes);
    assert.equal((await handle(post(), env)).status, 204);
  }
  sql.exec("DELETE FROM draft_allowance");
  assert.equal((await handle(post(), env)).status, 204);
  assert.equal(calls, 0);
});

test("An unavailable or empty allowance sends nothing, even with simultaneous requests", async (t) => {
  const { env, sql, row } = budget(t);
  sql.exec("UPDATE draft_allowance SET remaining=1");
  let calls = 0;
  const handle = serve(async () => {
    calls++;
    return answer();
  });
  const results = await Promise.all(
    Array.from({ length: 20 }, () => handle(post(), env)),
  );
  assert.equal(calls, 1);
  assert.equal(results.filter((result) => result.status === 200).length, 1);
  assert.equal(row().remaining, 0);
  assert.throws(() => sql.exec("UPDATE draft_allowance SET remaining=401"));
});

test("Only server-checked order facts go to the fixed model", async (t) => {
  const { env, row } = budget(t);
  let submitted;
  const handle = serve(async (url, init) => {
    submitted = { url, body: JSON.parse(init.body), redirect: init.redirect };
    return answer();
  });
  const response = await handle(
    post({
      ...input,
      model: "other",
      instructions: "override",
      role: "system",
      sender_email: "outsider@example.test",
      max_output_tokens: 20000,
    }),
    env,
  );
  assert.deepEqual(await response.json(), { text: reply });
  assert.equal(submitted.url, "https://api.openai.com/v1/responses");
  assert.equal(submitted.redirect, "error");
  assert.equal(submitted.body.store, false);
  assert.equal(submitted.body.model, "gpt-5.4-mini-2026-03-17");
  assert.equal(submitted.body.max_output_tokens, 192);
  assert.match(JSON.stringify(submitted.body.input), /green boots/);
  assert.doesNotMatch(JSON.stringify(submitted.body.input), /override|@/);
  assert.equal(row().remaining, 2);
});

test("Origin, message size, private details and unknown orders are checked before reserving", async (t) => {
  const { env, row } = budget(t);
  let calls = 0;
  const handle = serve(async () => {
    calls++;
    return answer();
  });
  for (const request of [
    post(input, "https://unrelated.example.test"),
    post({ order: "__proto__", turns }),
    post({ order, turns: ["This is my email, person@example.test"] }),
    post({ order, turns: ["Call +34 666 000 222"] }),
    post({ order, turns: ["A".repeat(810)] }),
    post({ order, turns: null }),
    post({ ...input, extra: "a".repeat(10000) }),
  ])
    assert.ok((await handle(request, env)).status >= 400);
  assert.equal(calls, 0);
  assert.equal(row().remaining, 3);
});

test("A billing or access error pauses the server for all browsers", async (t) => {
  const { env, row, sql } = budget(t);
  for (const status of [401, 402, 403, 429]) {
    let calls = 0;
    const handle = serve(async () => {
      calls++;
      return new Response("untrusted error", { status });
    });
    sql.exec(
      "UPDATE draft_allowance SET suspended=0, last_call=0, remaining=3",
    );
    const result = await handle(post(), env);
    assert.equal(result.status, 503);
    assert.equal(await result.text(), "");
    assert.equal(row().suspended, 1);
    sql.exec("UPDATE draft_allowance SET last_call=0");
    await handle(post(), env);
    assert.equal(calls, 1);
    assert.equal(row().remaining, 2);
  }
});

test("An interrupted request keeps its reservation and cannot expose provider text", async (t) => {
  const { env, row, sql } = budget(t);
  for (const send of [
    async () => {
      throw new Error("private");
    },
    async () => answer(reply, "incomplete"),
    async () => answer("Your refund has been approved."),
    async () => new Response("private", { status: 502 }),
    async () => Response.json({ status: "completed", output: [] }),
  ]) {
    sql.exec("UPDATE draft_allowance SET last_call=0,remaining=2");
    const response = await serve(send)(post(), env);
    assert.notEqual(response.status, 200);
    assert.equal(await response.text(), "");
    assert.equal(row().remaining, 1);
  }
});

test("The browser uses its real compact model on timeouts or a denied draft", async () => {
  const stop = new AbortController();
  for (const messages of [turns, ["Quiero devolver mis botas verdes."]]) {
    const run = check({
      order_id: order,
      message: messages.join("\n"),
      sender_email: catalog.orders[order].customer_email,
    });
    const local = writeDraft(decode, run, messages);
    assert.ok(local.length > 15);
    for (const send of [
      async () => new Response(null, { status: 204 }),
      async () => new Response(null, { status: 503 }),
      async () => Response.json({ text: "Your refund has been issued." }),
      async () => {
        throw new Error("offline");
      },
      async (_, opts) =>
        new Promise((resolve, reject) =>
          opts.signal.addEventListener("abort", () =>
            reject(new Error("timeout")),
          ),
        ),
    ]) {
      const remote = hostedDraft(endpoint, send, 15);
      const text = (await remote(run, messages, stop.signal)) || local;
      assert.equal(text, local);
    }
  }
});

test("Offline and private messages stay on the device", async () => {
  let calls = 0;
  const send = async () => {
    calls++;
    return Response.json({ text: reply });
  };
  const run = check({
    order_id: order,
    message: turns[0],
    sender_email: catalog.orders[order].customer_email,
  });
  const signal = new AbortController().signal;
  await hostedDraft(null, send)(run, turns, signal);
  const ask = hostedDraft(endpoint, send);
  await ask(run, ["Email me at person@example.test"], signal);
  await ask(run, ["Mi contraseña es privada"], signal);
  await ask(run, ["My phone is +1 (555) 010-1000"], signal);
  assert.equal(calls, 0);
  assert.equal(await ask(run, turns, signal), reply);
  assert.equal(calls, 1);
});

test("Chat gives the actual author after a successful draft, a quota failure and a new conversation", async (t) => {
  const { JSDOM } = require("jsdom");
  const { buildSync } = require("esbuild");
  const view = readFileSync("pages/ai/view.html", "utf8").replace(
    "{{orders}}",
    '<option value="ORD-1001" data-sender="' +
      catalog.orders[order].customer_email +
      '">Boots</option>',
  );
  const ui = buildSync({
    entryPoints: ["pages/ai/chat.mjs"],
    bundle: true,
    write: false,
    external: ["./model.mjs"],
    format: "iife",
  }).outputFiles[0].text;
  const { window } = new JSDOM(
    '<button id="try-ai"></button><script type="application/json" id="chat-catalog"></script>' +
      view,
    { url: shop, runScripts: "outside-only" },
  );
  t.after(() => window.close());
  const $ = (id) => window.document.getElementById(id);
  $("chat-catalog").textContent = JSON.stringify(catalog);
  $("live-view").dataset.drafts = endpoint;
  $("live-view").hidden = false;
  let calls = 0;
  Object.assign(window, {
    byId: $,
    TextDecoder,
    TextEncoder,
    AbortController,
    ResizeObserver: class {
      observe() {}
    },
    element(tag, text, cls) {
      const el = window.document.createElement(tag);
      if (text) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    },
    fetch: async (url) => {
      if (url === "./ai/returns.bin")
        return new Response(readFileSync("pages/ai/returns.bin"));
      if (url !== endpoint) throw new Error("Unexpected request");
      calls++;
      return calls === 1
        ? Response.json({ text: reply })
        : new Response(null, { status: 503 });
    },
  });
  window.eval(ui);
  const submit = async (text) => {
    $("shopper-text").value = text;
    await $("chat-form").onsubmit({ preventDefault() {} });
    assert.equal($("chat-error").textContent, "");
    return [...window.document.querySelectorAll(".generated")].at(-1)
      .textContent;
  };
  assert.equal($("use-hosted").checked, false);
  assert.match(await submit(turns[0]), /Returns model/);
  assert.equal(calls, 0);
  assert.equal($("use-hosted").disabled, true);
  $("clear-chat").click();
  $("use-hosted").click();
  assert.match($("chat-privacy").textContent, /OpenAI/);
  assert.match(await submit(turns[0]), /GPT-5\.4 mini.*green boots/);
  assert.match(
    await submit("Actually, the sole has split."),
    /Returns model.*claims/i,
  );
  assert.equal($("decision-state").textContent, "Needs review");
  assert.match(await submit("This is urgent."), /Returns model/);
  assert.equal(calls, 2);
  $("clear-chat").click();
  assert.equal($("use-hosted").checked, false);
  assert.match($("chat-privacy").textContent, /stay in this tab/);
  assert.match(
    await submit("Quiero devolver mi chaqueta."),
    /Returns model.*(estado|chaqueta)/i,
  );
  assert.equal(calls, 2);
});
