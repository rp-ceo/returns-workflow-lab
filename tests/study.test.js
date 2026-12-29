const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync("web/pilot.js", "utf8"), ctx);
const inputs = {
  volume: 1200,
  share: 50,
  manual: 6,
  assisted: 2,
  rework: 5,
  repeat: 10,
  hourly: 24,
  overhead: 140,
};
let evaluate, check, prompts, trace, policy, measure, table, data;

before(async () => {
  const python =
    process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
  data = JSON.parse(execFileSync(python, ["-B", "pages/catalog.py"]));
  const { checker } = await import("../pages/ai/check.mjs");
  check = checker(data);
  ({ evaluate, prompts, trace } = await import("../pages/case/decision.mjs"));
  ({ comparePolicy: policy } = await import("../pages/case/policy.mjs"));
  ({ measure, matrix: table } = await import("../pages/case/lab.mjs"));
});
test("Each second turn is independent", () => {
  for (const lang of ["en", "es"]) {
    for (const i of [2, 3, 4, 1, 3, 0]) {
      const result = evaluate(check, data, lang, i ? prompts[lang][i] : "");
      const owner = { 2: "Claims", 3: "Payments" }[i] || "Customer support";
      assert.equal(result.run.owner, owner);
      assert.equal(result.run.extraction.language, lang);
      assert.equal(
        result.run.route,
        i === 2 || i === 3 ? "human_review" : "return_instructions_draft",
      );
      assert.equal(result.version, i ? 2 : 1);
      assert.equal(result.turns.length, result.version);
    }
  }
});
test("Trace distinguishes a stop from a policy check", () => {
  const payment = evaluate(check, data, "en", "Actually, I was charged twice.");
  const nodes = trace(payment.run, payment);
  assert.equal(nodes.length, 9);
  assert.equal(nodes[4][3], "Skipped");
  assert.equal(nodes[5][3], "Skipped");
  assert.equal(nodes[8][3], "Skipped");
  assert.equal(nodes[3][3], "Flagged");
  assert.match(JSON.stringify(nodes[3]), /charged twice/i);
  assert.equal(trace(payment.start)[5][3], "Passed");
});
test("A courtesy reply keeps the previous version", () => {
  for (const text of [
    "Thanks so much!",
    "¡Muchas gracias!",
    "Perfect, thanks.",
  ]) {
    const state = evaluate(check, data, "en", text);
    assert.equal(state.version, 1);
    assert.equal(state.ack, true);
  }
  assert.equal(
    evaluate(check, data, "en", "Thanks, but it was damaged.").version,
    2,
  );
});
test("Uncertain denials keep the case out of draft approval", () => {
  for (const text of [
    "I am not saying they are not damaged.",
    "I can't confirm it isn't broken.",
    "No puedo decir que no esté rota.",
    "I'm not sure if I was charged twice.",
  ]) {
    assert.equal(evaluate(check, data, "en", text).run.route, "human_review");
  }
});

test("A denial applies to its own clause", () => {
  const plain = [
    "It's not damaged, just too big.",
    "No damage, just the wrong size.",
    "No están dañadas, he elegido mal la talla.",
  ];
  for (const s of plain)
    assert.equal(
      evaluate(check, data, "en", s).run.route,
      "return_instructions_draft",
    );
  for (const s of [
    "No damage but one strap snapped.",
    "No tiene daños, pero la cremallera no cierra.",
  ]) {
    assert.equal(evaluate(check, data, "en", s).run.owner, "Claims");
  }
});
test("Policy thresholds are inclusive and isolated", () => {
  const baseline = JSON.stringify(data.policy);
  const run = (fields) => policy(data, { ...data.policy, ...fields });
  assert.equal(run({}).changed, 0);
  assert.equal(run({ manual_review_above_eur: 299 }).toDraft, 1);
  assert.equal(run({ manual_review_above_eur: 298 }).toDraft, 0);
  assert.equal(run({ manual_review_above_eur: 300 }).value, 299);
  assert.equal(run({ manual_review_above_eur: 79 }).changed, 0);
  assert.equal(run({ return_window_days: 7 }).toReview, 0);
  assert.equal(run({ return_window_days: 6 }).toReview, 1);
  assert.equal(run({ supported_countries: [] }).toReview, 2);
  assert.equal(run({ supported_countries: ["PT"] }).toDraft, 1);
  assert.equal(run({ supported_countries: ["PT"] }).value, 79 + 59 + 89);
  assert.equal(JSON.stringify(data.policy), baseline);
});
test("Capacity accounts for rework and operating cost", () => {
  const x = ctx.capacity(inputs);
  for (const [key, value] of Object.entries({
    used: 600,
    gross: 40,
    extra: 30,
    correction: 5,
    hours: 35,
    value: 840,
    net: 700,
    needed: 100,
  })) {
    assert.equal(x[key], value);
  }
  assert.equal(x.cost, 140 / 600);
});
test("No volume and negative contributions do not produce phantom savings", () => {
  const run = (x) => ctx.capacity({ ...inputs, ...x });
  assert.equal(run({ volume: 0 }).net, -140);
  assert.equal(run({ share: 0 }).cost, null);
  assert.equal(run({ rework: 60 }).hours, -20);
  assert.equal(run({ hourly: 0 }).needed, null);
  assert.equal(run({ overhead: 0 }).needed, 0);
  assert.equal(run({ manual: 2 }).needed, null);
  assert.equal(run({ assisted: 6, rework: 0 }).net, -140);
  assert.equal(run({ volume: 200 }).net, 0);
});
test("Confusion and workload use the right denominators", () => {
  const holds = "human_review",
    draft = "return_instructions_draft";
  function row(route, actual) {
    return { target: { route }, methods: { rules: { route: actual } } };
  }
  const rows = [
    row(holds, holds),
    row(draft, draft),
    row(draft, holds),
    row(draft, "tracking_update_draft"),
  ];
  const score = measure(rows, "rules");
  assert.deepEqual(score.extra, [1, 3]);
  assert.deepEqual(score.missed, [0, 1]);
  assert.deepEqual(score.draft, [1, 3]);
  assert.deepEqual(score.workload, [2, 4]);
  assert.deepEqual(score.team, [0, 0]);
  assert.equal(
    table(rows, "rules")
      .grid.flat()
      .reduce((a, b) => a + b),
    rows.length,
  );
});
