const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function send(page, message) {
  const previous = await page.locator(".generated").count();
  await page.fill("#shopper-text", message);
  await page.click("#chat-send");
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll(".generated").length > count ||
      !document.querySelector("#chat-error").hidden ||
      document.querySelector(".withheld"),
    previous,
  );
  assert.equal(
    await page.isVisible("#chat-error"),
    false,
    await page.innerText("#chat-error"),
  );
  assert.equal(
    await page.isVisible(".withheld"),
    false,
    "A test draft was withheld",
  );
  const reply = page.locator(".generated").last();
  const text = await reply.locator("p").innerText();
  assert.ok(text.length > 10);
  assert.match(
    await reply.locator("small").innerText(),
    /AI draft · (Returns model|Browser AI)/,
  );
  console.log(await page.innerText("#decision-issue"), await reply.innerText());
  return text;
}

async function verify(page, base) {
  const errors = [];
  const requests = [];
  const site = new URL(base).origin;
  const file = base.startsWith("file:");
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith("http"))
      errors.push("Network error on " + url.hostname);
  });
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (req.method() !== "GET" || req.postData())
      errors.push("Unexpected form upload");
    if (url.protocol.startsWith("http")) {
      requests.push(url.pathname);
      if (
        url.origin !== site ||
        url.search ||
        /wllama|\.gguf|compat\.wasm/.test(url.pathname)
      )
        errors.push("Unexpected request " + url.pathname);
    }
  });
  page.setDefaultTimeout(20000);
  if (file) await page.context().setOffline(true);
  await page.goto(base, { waitUntil: "commit" });
  await page.waitForSelector("#shopper-text:visible");
  const ready = await page.evaluate(() => Math.round(performance.now()));
  const first = await send(
    page,
    "Can I return my green boots? They are a size too big.",
  );
  const metrics = await page.evaluate(() => ({
    elapsed: Math.round(performance.now()),
    bytes: [
      ...performance.getEntriesByType("resource"),
      ...performance.getEntriesByType("navigation"),
    ].reduce((n, entry) => n + entry.encodedBodySize, 0),
  }));
  console.log("Cold chat", {
    visibleMs: ready,
    firstReplyMs: metrics.elapsed,
    bytes: metrics.bytes,
  });
  assert.match(first, /boots/i);
  assert.match(first, /condition|state|worn|used/i);
  assert.doesNotMatch(first, /photos?|eligible|approved/i);
  assert.equal(await page.innerText("#decision-state"), "Draft allowed");
  assert.equal(await page.innerText("#ai-status"), "Ready");
  if (!file) {
    assert.ok(metrics.bytes > 0 && metrics.bytes < 600000);
    assert.equal(
      requests.filter((path) => path.endsWith("/returns.bin")).length,
      1,
    );
    assert.equal(
      requests.some((p) =>
        /worker\.js|\/python\/|\.wasm|inbox\.db|engine\.json|evaluation\.json/.test(
          p,
        ),
      ),
      false,
    );
  }
  const count = requests.length;
  await page.context().setOffline(true);
  const second = await send(
    page,
    "Actually the sole has also split. What do I do now?",
  );
  assert.notEqual(first, second);
  assert.equal(requests.length, count);
  assert.equal(await page.innerText("#decision-state"), "Needs review");
  assert.equal(await page.innerText("#decision-issue"), "Damaged item");
  if (!file) await page.context().setOffline(false);
  await page.click("#chat-inbox");
  await page.waitForSelector("#case-detail", { timeout: 90000 });
  assert.equal(await page.innerText("#case-state"), "Needs review");
  assert.equal(await page.isVisible("#approve-draft"), false);
  assert.equal(await page.isVisible("#response-section"), false);
  await page.click("#try-ai");
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  const third = await send(page, "Quiero devolver una camisa sin usar.");
  assert.match(third, /devol|camisa|pedido|art[ií]culo|revis/i);
  assert.equal(await page.innerText("#decision-state"), "Draft allowed");
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.click("#chat-inbox");
  await page.waitForSelector("#case-detail", { timeout: 90000 });
  assert.equal(await page.innerText("#case-state"), "Draft ready");
  assert.equal(await page.inputValue("#draft-text"), third);
  assert.equal(await page.isVisible("#approve-draft"), true);
  await page.click("#try-ai");
  await page.selectOption("#ai-order", "ORD-1002");
  assert.match(await send(page, "Where's my parcel?"), /DEMO-TRACK-1002/);
  assert.doesNotMatch(
    await send(page, "Wait, my card was charged twice."),
    /DEMO-TRACK|refunded/i,
  );
  assert.equal(await page.innerText("#decision-issue"), "Payment issue");
  await page.click("#clear-chat");
  await page.selectOption("#ai-order", "ORD-1001");
  const risk = await send(
    page,
    "Mi cargador empezó a soltar humo. Quiero devolverlo.",
  );
  assert.match(risk, /seguridad|urgente/i);
  assert.equal(await page.innerText("#decision-issue"), "Product safety");
  assert.deepEqual(errors, []);
  console.log(
    "English, Spanish, offline follow-up, inbox, tracking, payment and safety passed. No uploads or third-party requests.",
  );
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    await verify(page, process.argv[2]);
  } finally {
    await browser.close();
  }
}
module.exports = verify;
if (require.main === module)
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
