const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const records = require("./records.cjs");

async function verify(page, url) {
  const submissions = [];
  const errors = [];
  page.on("request", (request) => {
    if (
      request.method() !== "GET" ||
      (url.startsWith("file:") && /^https?:/.test(request.url()))
    )
      submissions.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (r) =>
    console.error(r.url(), r.failure().errorText),
  );
  page.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  const response = await page.goto(new URL("#inbox", url).href, {
    waitUntil: "domcontentloaded",
  });
  if (response) assert.equal(response.status(), 200);
  else assert.ok(url.startsWith("file:"));
  await page.waitForFunction(
    () =>
      document
        .querySelector("#session-status")
        ?.textContent.includes("AI suggests"),
    null,
    { timeout: 95000 },
  );
  assert.match(await page.innerText("#session-status"), /AI suggests/);
  const count = await page.locator("#case-rows tr").count();
  assert.ok(count > 0);
  console.log("Public inbox ready:", count, "examples");
  assert.match(await page.innerText("#intent-evidence"), /Text classifier/);
  await records.verifyReports(page);
  await records.holdDraft(page);
  await page.click("#compare");
  await page.fill("#limit", "299");
  await page.locator("#changes .change").first().waitFor();
  console.log(await page.innerText("#impact"));
  await page.click("#close-preview");
  for (const [text, status] of [
    ["Quiero devolver el pedido ORD-1001.", "Draft ready"],
    ["Please return ORD-1001. The zipper is broken.", "Needs review"],
  ]) {
    await page.click("#new-request");
    await page.selectOption("#sample", "DEMO-001");
    await page.fill("#message", text);
    await page.click("#process");
    await page.locator("#request-dialog").waitFor({ state: "hidden" });
    assert.equal(await page.innerText("#original-message"), text);
    assert.equal(await page.innerText("#case-state"), status);
    if (status === "Draft ready") {
      await page.click("#approve-draft");
      await page.getByText("Approved", { exact: true }).first().waitFor();
    } else {
      await page.fill("#review-note", "Check the photos before replying.");
      await page.click("#mark-reviewed");
      await page.waitForFunction(
        () => document.querySelector("#case-state").textContent === "Reviewed",
      );
    }
    console.log(status, await page.innerText("#case-title"));
  }
  assert.equal(await page.locator("#case-rows tr").count(), count + 2);
  await require("./examples.cjs")(page);
  await page.click('[data-status="all"]');
  await page.fill("#search", "TRY-001");
  await page.click('tr[data-key="demo:TRY-001"]');
  await page.click("#rewrite");
  await page.click('[data-text*="hole in the lining"]');
  await page.click("#process");
  await page.locator("#request-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.innerText("#case-title"), "Damaged item");
  console.log("Same order, different message: damage review");
  await records.followReturn(page);
  await records.batch(page);
  await records.checkForm(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click("[data-view=queue]");
  await page.locator("#case-rows tr").first().click();
  await page.click("#back");
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#case-rows tr");
  assert.equal(await page.locator("#case-rows tr").count(), count);
  assert.deepEqual(submissions, []);
  assert.deepEqual(errors, []);
  console.log("Mobile navigation and reset passed. No form data posted.");
}
async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    if (process.argv[2].startsWith("file:"))
      await page.context().setOffline(true);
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
