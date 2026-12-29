const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

async function verify(page, url) {
  const offline = url.startsWith("file:");
  const problems = [];
  page.on("request", (req) => {
    if (req.method() !== "GET" || req.postData())
      problems.push("Unexpected submission");
    if (
      /^https?:/.test(req.url()) &&
      (offline || new URL(req.url()).origin !== new URL(url).origin)
    )
      problems.push("Unexpected external request");
  });
  page.on("pageerror", (error) => problems.push(error.message));
  if (offline) await page.context().setOffline(true);
  const click = (s) => page.locator(s).first().click();
  const text = (s) => page.locator(s).first().innerText();
  const enter = async (name) => {
    await page.goto(new URL("#" + name, url).href);
    await page.waitForSelector('html[data-chapter="' + name + '"]');
    if (name === "evaluation") await page.waitForSelector("#lab-detail");
    if (name === "failures") await page.waitForSelector("#fault-detail");
  };
  await enter("live");
  await page.waitForSelector(".outcome h2");
  assert.match(await text("#turn-result"), /Return draft ready/);
  for (const lang of ["en", "es"]) {
    await click('[data-lang="' + lang + '"]');
    for (const [index, expected] of [
      [1, "Return draft ready"],
      [2, "Claims investigation"],
      [3, "Payments investigation"],
      [4, "Return draft ready"],
    ]) {
      await click('[data-reply="' + index + '"]');
      assert.equal(await text(".outcome h2"), expected);
      assert.match(
        await text(".out-label"),
        index === 2 || index === 3 ? /V1 draft blocked/ : /V1 draft replaced/,
      );
    }
    await click("#turn-reset");
    assert.match(await text(".out-label"), /V1 · Draft/);
  }
  await click('[data-lang="en"]');
  for (const [message, expected] of [
    ["No damage to the packaging but the strap has snapped.", /Claims/],
    ["It's not damaged, just too big.", /Return draft/],
    ["No damage, just the wrong size.", /Return draft/],
    ["I was charged twice.", /Payments/],
    ["The order is ORD-1002.", /review|investigation/i],
    ["Thanks!", /Return draft/],
  ]) {
    await page.fill("#turn-input", message);
    await page.press("#turn-input", "Enter");
    assert.match(await text(".outcome h2"), expected, message);
  }
  await click("#try-damage");
  await click("#turn-result .trace-link");
  await page.waitForSelector("#st-log");
  assert.equal(await page.locator("details.point").count(), 9);
  assert.match(await text('[data-point="4"]'), /Skipped/);
  assert.match(await text('[data-point="3"]'), /sole has split/);
  await click("#expand-log");
  assert.equal(await page.locator("details.point[open]").count(), 9);
  await click('[data-trace-choice="3"]');
  await click("#st-content [data-commit]");
  await page.waitForSelector("#queue-view.reading", { timeout: 90000 });
  assert.match(await text("#case-title"), /Payment issue/);
  assert.match(await text("#case-meta"), /Attempt 2/);
  assert.equal(await page.isVisible("#approve-draft"), false);
  assert.match(await text("#case-progress"), /Payments/);
  await click(".brand");
  await page.waitForSelector("#turn-options");
  await click('[data-reply="1"]');
  await click("#turn-result [data-commit]");
  await page.waitForSelector("#queue-view.reading");
  assert.equal(await page.isVisible("#approve-draft"), true);
  assert.match(await text("#case-progress"), /Not confirmed/);
  await enter("trace");
  await click("#st-more");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#st-directory"), false);
  await enter("evaluation");
  for (const id of ["COLD-07", "COLD-08", "COLD-11"]) {
    await click('[data-quick="' + id + '"]');
    assert.match(await text("#lab-detail"), new RegExp(id));
  }
  assert.match(await text(".lab-table"), /30\/32/);
  for (const id of ["rules", "qwen", "classifier"])
    await click('[data-option="' + id + '"]');
  for (const option of await page
    .locator("#lab-set option")
    .evaluateAll((nodes) => nodes.map((n) => n.value))) {
    await page.selectOption("#lab-set", option);
    await page.selectOption("#lab-filter", "different");
    assert.ok((await text("#lab-detail")).length > 10);
    await page.selectOption("#lab-filter", "wrong");
    await page.selectOption("#lab-filter", "risk");
    assert.ok((await text("#lab-detail")).length > 10);
  }
  await enter("failures");
  await click('[data-failure="4"]');
  assert.match(await text("#fault-detail"), /El asa/);
  assert.match(await text("#fault-detail"), /Claims/);
  await enter("policy");
  await click("#more-value");
  assert.match(await text("#policy-result"), /€299 in affected orders/);
  await page.uncheck('#st-policy [value="ES"]');
  assert.match(await text("#policy-result"), /2 moved/);
  await click("#st-policy [type=reset]");
  assert.match(await text("#policy-result"), /0 route changes/);
  await enter("impact");
  assert.match(await text("#model-result"), /700.00/);
  await click("#loss-scenario");
  assert.match(await text("#model-result"), /extra hours/);
  await page.fill("#volume", "0");
  assert.match(await text("#model-result"), /No drafts/);
  await click("#cost-model [type=reset]");
  assert.match(await text("#model-result"), /100 usable/);
  await enter("architecture");
  for (let i = 0; i < 8; i++) {
    await click('[data-node="' + i + '"]');
    await click("#arch-explain [data-file]");
    await page.waitForFunction(
      () => document.querySelector("#st-reader pre")?.textContent.length > 200,
    );
    await page.keyboard.press("Escape");
  }
  for (const section of ["project", "pilot", "reliability", "evaluation"]) {
    await enter(section);
    for (const handle of await page.locator("#st-content [data-file]").all()) {
      await handle.evaluate((a) => {
        const parent = a.closest("details");
        if (parent) parent.open = true;
      });
      await handle.click();
      const file = await handle.getAttribute("data-file");
      await page.waitForFunction(
        () =>
          document.querySelector("#st-reader pre")?.textContent.length > 120,
      );
      assert.equal(await text("#reader-title"), file);
      assert.doesNotMatch(
        await text("#st-reader pre"),
        /isn't included in the local edition/,
      );
      await page.keyboard.press("Escape");
    }
  }
  await enter("playground");
  await page.fill("#shopper-text", "I want to return my boots.");
  await click("#chat-send");
  await page.waitForSelector(".generated");
  await page.fill("#shopper-text", "Thank you!");
  await click("#chat-send");
  await page.waitForSelector("#chat-log .generated:nth-last-child(1)");
  assert.match(await text("#chat-log"), /No decision change/);
  await click("#chat-trace");
  await page.waitForSelector("#st-log");
  assert.match(await text(".trace-top"), /V1/);
  assert.match(await text(".st-heading"), /Free chat/i);
  await enter("playground");
  await page.fill("#shopper-text", "The sole has split.");
  await click("#chat-send");
  await page.waitForFunction(
    () =>
      document.getElementById("decision-issue").textContent === "Damaged item",
  );
  await click("#chat-inbox");
  await page.waitForSelector("#queue-view.reading");
  assert.match(await text("#case-meta"), /Attempt 2/);
  assert.equal(await page.isVisible("#approve-draft"), false);
  console.log(
    "Interactive decisions, trace, approvals, evaluation, impact, policy and source passed.",
  );
  for (const w of [1440, 1280, 768, 390, 375]) {
    await page.setViewportSize({ width: w, height: w < 400 ? 812 : 910 });
    for (const name of [
      "live",
      "playground",
      "architecture",
      "trace",
      "evaluation",
      "failures",
      "policy",
      "impact",
      "reliability",
      "pilot",
      "project",
      "inbox",
      "workflow",
      "checks",
      "calculator",
    ]) {
      await enter(name);
      await page.evaluate(() => document.fonts.ready);
      const size = await page.evaluate(() => [
        document.body.scrollWidth,
        document.documentElement.scrollWidth,
        innerWidth,
      ]);
      assert.ok(Math.max(size[0], size[1]) <= size[2], name + " " + size);
      if (name === "live" && w < 800) {
        await click("#st-mobile");
        await page.keyboard.press("Escape");
        assert.equal(await page.isVisible("#st-directory"), false);
      }
    }
    console.log(w + " px · 15 views passed.");
  }
  assert.deepEqual(problems, []);
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 930 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(8000);
    await verify(page, process.argv[2]);
  } finally {
    await browser.close();
  }
}

if (require.main === module)
  run().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = verify;
