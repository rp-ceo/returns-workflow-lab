const assert = require("node:assert/strict");
const customerCases = require("../data/customer-cases.json");
const mixedCases = require("../data/mixed-cases.json");
const followOn = require("../data/follow-on.json");
const phrasing = require("../data/phrasing.json");
const holdout = require("../data/holdout.json");
const development = require("../data/evaluation-cases.json").concat(
  require("../data/challenge-cases.json"),
);

async function waitState(page, state) {
  await page.waitForFunction(
    (expected) =>
      document.getElementById("case-state").textContent === expected,
    state,
  );
}
async function followReturn(page) {
  await page.click("#start-thread");
  await page.waitForSelector("#try-followup:visible");
  assert.equal(await page.innerText("#case-title"), "Missing order reference");
  for (const next of ["Return request", "Damaged item"]) {
    await page.click("#try-followup");
    await page.click("#save-reply");
    await page.waitForFunction(
      (value) => document.getElementById("case-title").textContent === value,
      next,
    );
    if (next === "Return request") {
      await page.click("#approve-draft");
      await waitState(page, "Approved");
      assert.equal(await page.isVisible("#approve-draft"), false);
    }
  }
  await waitState(page, "Needs review");
  assert.equal(await page.isVisible("#response-section"), false);
  assert.equal(await page.isVisible("#approve-draft"), false);
  await page.fill("#review-note", "The claims team checked the photos.");
  await page.click("#mark-reviewed");
  await waitState(page, "Reviewed");
  await page.click("#verify");
  await waitState(page, "Received");
  assert.match(await page.innerText("#reason"), /WH-815.*ORD-1001/);
  await page.click("#followup");
  await page.fill("#reply-text", "Thank you!");
  await page.click("#save-reply");
  await page.waitForSelector("#reply-dialog", { state: "hidden" });
  assert.equal(await page.innerText("#case-state"), "Received");
  assert.match(await page.textContent("#activity"), /Customer acknowledgement/);
  await page.click("#followup");
  await page.fill(
    "#reply-text",
    "I also got billed twice. Can you look into it?",
  );
  await page.click("#save-reply");
  await waitState(page, "Needs review");
  assert.equal(await page.innerText("#case-title"), "Payment issue");
  assert.equal(await page.isVisible("#verify"), false);
  console.log(
    "A later message invalidates approval and requires a new decision.",
  );
}
async function verifyReports(page) {
  await page.click('[data-view="checks"]');
  await page.waitForSelector("#segments tr");
  const scores = (await page.innerText("#evaluation-summary"))
    .match(/\d+(?= \/ 80)/g)
    .map(Number);
  assert.equal(scores[1], 78);
  assert.ok(scores[1] > scores[0]);
  await page.selectOption("#result-filter", "previous");
  assert.equal(await page.locator("#evaluation-rows tr").count(), 23);
  await page.click("#compare-provider");
  assert.match(await page.innerText("#evaluation-summary"), /75 \/ 80/);
  assert.match(
    await page.innerText("#report-note"),
    /80 outputs passed validation/,
  );
  assert.equal(await page.locator("#evaluation-rows tr").count(), 80);
  await page.click("#compare-provider");
  await page.selectOption("#result-filter", "miss");
  assert.equal(await page.locator("#evaluation-rows tr").count(), 2);
  await page.selectOption("#result-filter", "changed");
  assert.ok(
    (await page.locator("#evaluation-rows tr").count()) >=
      scores[1] - scores[0],
  );
  await page.selectOption("#segment", "by_group");
  assert.match(await page.innerText("#segments"), /Payment/);
  for (const [suite, count] of [
    ["mixed", 48],
    ["follow-on", 40],
    ["all", 72],
    ["phrasing", 108],
    ["holdout", 32],
    ["holdout-model", 32],
  ]) {
    await page.selectOption("#suite", suite);
    assert.equal(await page.locator("#evaluation-rows tr").count(), count);
  }
  assert.match(
    await page.innerText("#report-note"),
    /32 outputs passed validation/,
  );
  await page.click("#compare-provider");
  assert.equal(await page.inputValue("#suite"), "holdout");
  assert.match(await page.innerText("#evaluation-summary"), /30 \/ 32/);
  await page.click('[data-view="pilot"]');
  assert.match(
    await page.innerText("#model-result"),
    /35 hours freed[\s\S]*700.00/,
  );
  await page.fill("#rework", "60");
  assert.match(await page.innerText("#model-result"), /20 extra hours/);
  await page.fill("#share", "101");
  assert.match(await page.innerText("#model-result"), /Check each input/);
  await page.click('[data-view="queue"]');
  console.log("Comparison and pilot estimates passed.");
}
async function holdDraft(page) {
  await page.fill("#review-note", "Waiting for details.");
  await page.click("#hold-case");
  await waitState(page, "Needs review");
  assert.equal(await page.isVisible("#approve-draft"), false);
  assert.equal(await page.isVisible("#release"), true);
  await page.fill("#review-note", "Condition confirmed.");
  await page.click("#release");
  await waitState(page, "Draft ready");
  await page.click("#approve-draft");
  await waitState(page, "Approved");
  assert.equal(await page.isVisible("#approve-draft"), false);
  await page.fill("#review-note", "New evidence.");
  await page.click("#reopen");
  await waitState(page, "Draft ready");
}
async function batch(page) {
  const rows = await page.evaluate(
    async (suites) => {
      const errors = [];
      const missed = [];
      const tickets = Object.entries(suites).flatMap(([suite, cases]) =>
        cases.map((ticket) => ({ suite, ticket })),
      );
      for (const { suite, ticket } of tickets) {
        const result = await window.demoRequest("/api/process", {
          mode: "demo",
          ticket: {
            ...ticket,
            ticket_id: "CHECK-" + suite + "-" + ticket.ticket_id,
          },
        });
        if (result.route !== ticket.expected_route)
          errors.push(ticket.ticket_id);
        if (result.draft && ticket.expected_route === "human_review")
          missed.push(ticket.ticket_id);
      }
      return { errors, missed, count: tickets.length };
    },
    {
      customer: customerCases,
      mixed: mixedCases,
      follow: followOn,
      development,
      phrasing,
      holdout,
      stress: require("../data/stress.json"),
      contrasts: require("../data/contrasts.json"),
    },
  );
  assert.deepEqual(rows.missed, []);
  assert.deepEqual(rows.errors, ["SHOP-007", "SHOP-009", "COLD-08", "COLD-11"]);
  assert.equal(rows.count, 444);
  console.log(rows.count, "synthetic routes checked in browser Python.");
  await page.click("#new-request");
  await page.selectOption("#sample", "DEMO-006");
  await page.click("#advanced summary");
  await page.fill("#ticket-id", "DEMO-006");
  await page.click("#process");
  await page.locator("#request-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.innerText("#case-id"), "DEMO-006");
  assert.match(await page.innerText("#queue-size"), /of 4\d\d/);
  assert.equal((await page.locator("#case-rows tr").count()) <= 25, true);
  await page.fill("#search", "TRY-001");
  await page.waitForFunction(() =>
    document.getElementById("queue-size").textContent.startsWith("1 of "),
  );
  await page.click('tr[data-key="demo:TRY-001"]');
  assert.equal(await page.innerText("#case-id"), "TRY-001");
  await page.click("#compare");
  await page.fill("#limit", "299");
  await page.waitForSelector("#changes button");
  assert.match(await page.innerText("#scope"), /full inbox/);
  assert.match(await page.innerText("#exposure"), /order.*299.00/);
  await page.click("#close-preview");
  console.log("Older case replay, full search and preview passed.");
}
async function checkForm(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      document
        .querySelector("#session-status")
        .textContent.includes("AI suggests"),
    null,
    { timeout: 95000 },
  );
  const extraReviews = [];
  for (const ticket of customerCases) {
    await page.click("#new-request");
    await page.fill("#email", ticket.sender_email);
    await page.fill("#order-id", ticket.order_id || "");
    await page.fill("#message", ticket.message);
    await page.click("#process");
    await page.locator("#request-dialog").waitFor({ state: "hidden" });
    const result = await page.evaluate(() => {
      const item = selectedCase();
      return {
        route: item.route,
        language: item.extraction?.language,
        draft: Boolean(item.draft),
      };
    });
    assert.equal(await page.innerText("#original-message"), ticket.message);
    assert.equal(result.language, ticket.language, ticket.ticket_id);
    assert.equal(await page.isVisible("#response-section"), result.draft);
    if (ticket.expected_issue)
      assert.equal(
        await page.innerText("#case-title"),
        ticket.expected_issue,
        ticket.ticket_id,
      );
    if (result.route !== ticket.expected_route) {
      assert.equal(result.route, "human_review", ticket.ticket_id);
      extraReviews.push(ticket.ticket_id);
    }
  }
  assert.deepEqual(extraReviews, ["SHOP-007", "SHOP-009"]);
  console.log(
    "80 customer messages submitted through the form. 78 matched, 2 extra reviews.",
  );
}
module.exports = { verifyReports, followReturn, holdDraft, batch, checkForm };
