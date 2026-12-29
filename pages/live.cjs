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
  assert.match(await reply.locator("small").innerText(), /AI draft · LFM2\.5/);
  console.log(await page.innerText("#decision-issue"), await reply.innerText());
  return text;
}

async function verify(page, base) {
  let downloads = 0;
  const errors = [];
  const site = new URL(base).origin;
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
    if (url.hostname === "huggingface.co") {
      downloads++;
      assert.match(url.pathname, /\.gguf$/);
      assert.ok(!url.search && !req.headers().referer);
    } else if (
      url.protocol === "https:" &&
      url.origin !== site &&
      !url.hostname.endsWith(".hf.co")
    )
      errors.push("Unexpected origin " + url.origin);
  });
  page.setDefaultTimeout(240000);
  await page.goto(new URL("#live", base).href);
  await page.waitForSelector("#live-view", { timeout: 30000 });
  assert.equal(downloads, 0);
  const before = Date.now();
  const first = await send(
    page,
    "Can I return my green boots? They are a size too big.",
  );
  assert.match(first, /boots/i);
  assert.match(first, /condition|state|worn|used/i);
  assert.doesNotMatch(first, /photos?|eligible|approved/i);
  assert.equal(downloads, 1);
  assert.equal(await page.innerText("#decision-state"), "Draft allowed");
  assert.equal(await page.innerText("#ai-status"), "Ready");
  console.log(
    "First generation with one download",
    Math.round((Date.now() - before) / 1000),
    "seconds",
  );
  await page.context().setOffline(true);
  const second = await send(
    page,
    "Actually the sole has also split. What do I do now?",
  );
  assert.notEqual(first, second);
  assert.equal(await page.innerText("#decision-state"), "Needs review");
  assert.equal(await page.innerText("#decision-issue"), "Damaged item");
  console.log("Offline follow-up changed the decision");
  await page.context().setOffline(false);
  await page.click("#chat-inbox");
  await page.waitForSelector("#case-detail", { timeout: 8000 });
  assert.equal(await page.innerText("#case-state"), "Needs review");
  assert.equal(await page.isVisible("#approve-draft"), false);
  assert.equal(await page.isVisible("#response-section"), false);
  await page.click("#try-ai");
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector("#ai-status")?.textContent === "Saved",
    null,
    { timeout: 20000 },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const third = await send(page, "Quiero devolver una camisa sin usar.");
  assert.match(third, /devol|camisa|pedido|art[ií]culo|revis/i);
  assert.equal(await page.innerText("#decision-state"), "Draft allowed");
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  assert.equal(downloads, 1);
  await page.click("#chat-inbox");
  await page.waitForSelector("#case-detail", { timeout: 8000 });
  assert.equal(await page.innerText("#case-state"), "Draft ready");
  assert.equal(await page.inputValue("#draft-text"), third);
  assert.equal(await page.isVisible("#approve-draft"), true);
  console.log(
    "Spanish reply from saved weights opened for review. No additional model download.",
  );
  await page.click("#try-ai");
  await page.context().setOffline(true);
  const stock = await send(page, "Do you have these trousers in a size XL?");
  assert.match(stock, /no access|cannot|don['’]t have|can['’]t|unable/i);
  assert.doesNotMatch(stock, /in stock|sold out/i);
  await page.click("#clear-chat");
  const terms = await send(
    page,
    "Can I send back cowboy boots with no original box?",
  );
  assert.match(terms, /check|verify|confirm|policy|unsure|not sure/i);
  assert.doesNotMatch(terms, /allowed|allows|not required|you can send/i);
  assert.equal(downloads, 1);
  assert.deepEqual(errors, []);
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
