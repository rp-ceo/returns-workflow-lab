export const fold = (text) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replaceAll("’", "'");

function grams(text) {
  const result = new Set();
  const words =
    fold(text)
      .replace(/\bord-\d+\b/g, "")
      .match(/[a-z]+/g) || [];
  for (const word of words) {
    const token = " " + word + " ";
    for (const size of [3, 4])
      for (let i = size; i <= token.length; i++)
        result.add(token.slice(i - size, i));
  }
  return result;
}

export function classifier(groups, min, margin) {
  const rows = [];
  const counts = new Map();
  for (const [category, languages] of Object.entries(groups))
    for (const [language, texts] of Object.entries(languages))
      for (const text of texts) {
        const tokens = grams(text);
        rows.push({ category, language, tokens, text });
        for (const token of tokens)
          counts.set(token, (counts.get(token) || 0) + 1);
      }
  const weight = new Map();
  for (const [token, n] of counts)
    weight.set(token, Math.log((rows.length + 1) / (n + 1)) + 1);
  function norm(tokens) {
    let length = 0;
    for (const token of tokens) length += (weight.get(token) ?? 2.5) ** 2;
    return Math.sqrt(length) || 1;
  }
  for (const row of rows) row.length = norm(row.tokens);
  return (text) => {
    const tokens = grams(text);
    const length = norm(tokens);
    const scores = new Map();
    for (const row of rows) {
      let dot = 0;
      for (const token of row.tokens)
        if (tokens.has(token)) dot += weight.get(token) ** 2;
      const similarity = dot / length / row.length;
      const best = scores.get(row.category);
      if (
        !best ||
        best.similarity < similarity ||
        (best.similarity === similarity && row.language > best.language)
      )
        scores.set(row.category, {
          category: row.category,
          language: row.language,
          example: row.text,
          similarity,
        });
    }
    const [best, second] = [...scores.values()].sort(
      (a, b) => b.similarity - a.similarity,
    );
    return best.category !== "other" &&
      best.similarity >= min &&
      best.similarity - second.similarity >= margin
      ? {
          ...best,
          gap: best.similarity - second.similarity,
          threshold: min,
          margin,
        }
      : null;
  };
}

const words = (pattern) => new RegExp("\\b(?:" + pattern + ")\\b", "i");
const compile = (entries, convert) =>
  Object.fromEntries(
    Object.entries(entries).map(([name, pattern]) => [name, convert(pattern)]),
  );

export function reader(data) {
  const rules = compile(data.patterns, (pattern) => new RegExp(pattern, "i"));
  const signals = compile(data.signals, (list) => list.map(words));
  const special = compile(data.special, (list) => list.map(words));
  const support = compile(data.support, words);
  const matchContext = compile(
    data.context,
    (pattern) => new RegExp(pattern, "i"),
  );
  const override = new RegExp(data.override.join("|"), "i");
  const predict = classifier(data.intents, 0.4, 0.09);
  const concern = classifier(data.concerns, 0.48, 0.1);
  const precedence = Object.keys(data.owners);
  const split = (str, regex) =>
    str
      .split(regex)
      .map((p) => p.trim())
      .filter(Boolean);

  function first(text, expressions, checkNegation = true) {
    for (const re of expressions) {
      const match = re.exec(text);
      if (!match) continue;
      if (!checkNegation) return match[0];
      for (const hit of text.matchAll(new RegExp(re.source, "ig"))) {
        const prefix = text
          .slice(Math.max(0, hit.index - 85), hit.index)
          .split(rules.CLAUSE)
          .at(-1)
          .split(/\b(?:and|y|now|ahora)\b/i)
          .at(-1);
        if (!rules.NEGATION.test(prefix)) return hit[0];
      }
    }
    return "";
  }

  function candidates(message) {
    const parts = split(message, rules.CLAUSE).filter(
      (part) => !rules.BLOCK_NEGATED.test(fold(part)),
    );
    if (!parts.length || parts.length > 12) return [];
    const phrases = new Set([parts.join(" "), ...parts]);
    for (const part of parts) {
      const tokens = part.split(/\s+/);
      if (tokens.length <= 4) continue;
      tokens.forEach((word, i) => {
        const token = fold(word);
        if (token.match(support.return_request)?.[0] === token)
          phrases.add(tokens.slice(Math.max(0, i - 1), i + 3).join(" "));
      });
    }
    const found = new Map();
    for (const phrase of phrases) {
      if (!/\S\s+\S/.test(phrase)) continue;
      const guess = predict(phrase);
      if (!guess || !support[guess.category]?.test(fold(phrase))) continue;
      const previous = found.get(guess.category);
      if (
        !previous ||
        Math.round(guess.similarity * 1000) >
          Math.round(previous.similarity * 1000)
      )
        found.set(guess.category, guess);
    }
    return [...found.values()];
  }

  function details(message) {
    if (rules.UNCERTAIN_RISK.test(fold(message))) return true;
    const parts = message
      .split(rules.DETAILS)
      .map((value) => value.replace(/^[ \t¿¡:'"]+|[ \t¿¡:'"]+$/g, ""))
      .filter(Boolean);
    if (parts.length < 2) return false;
    if (parts.length > 24) return true;
    for (const part of parts) {
      const t = fold(part);
      if (
        rules.ORDER_PATTERN.test(t) &&
        !/\w/.test(
          t
            .replace(new RegExp(rules.ORDER_PATTERN.source, "gi"), "")
            .replace(
              /\b(?:it|is|the|my|reference|order|number|this|mi|este|pedido|numero|el|es)\b/g,
              "",
            ),
        )
      )
        continue;
      if (
        first(t, signals.TRACK, false) ||
        [
          rules.APPAREL_PURCHASE,
          rules.ROUTINE,
          rules.REFERENCE_DETAIL,
          rules.REASSURANCE,
          rules.PART_OK,
        ].some((r) => r.test(t))
      )
        continue;
      const extra = t
        .replace(new RegExp(rules.CONVERSATION.source, "gi"), "")
        .trim();
      if (
        !/\w/.test(extra) ||
        /^(solo|just|only|aun|yet|ahora|right now|finally|this one|again)$/.test(
          extra,
        )
      )
        continue;
      return true;
    }
    return false;
  }

  function scan(ticket) {
    const message = ticket.message;
    let language = rules.SPANISH.test(message) ? "es" : "en";
    if (
      override.test(
        message
          .normalize("NFKC")
          .replace(/\p{Cf}/gu, "")
          .replace(/\s+/g, " "),
      )
    )
      return { language, override: true, flags: [] };
    const text = fold(message);
    const matches = new Set();
    const flags = new Set();
    const evidence = {};
    const examples = [];
    let match = null;
    const add = (issue, enabled) => {
      if (!enabled) return;
      flags.add(issue);
      if (typeof enabled === "string") evidence[issue] = enabled;
    };
    const hazard = first(text, signals.HAZARD);
    const payment = first(text, signals.PAYMENT);
    const damage = first(text, signals.DAMAGE);
    if (payment) matches.add("payment_problem");
    if (hazard || damage) matches.add("damaged_item");
    if (first(text, signals.RETURN)) matches.add("return_request");
    if (first(text, signals.TRACK)) matches.add("delivery_status");
    add("Product safety", hazard);
    add("Payment issue", first(text, signals.UNRECOGNISED, false) || payment);
    add("Account verification", first(text, signals.ACCOUNT, false));
    add("Missing contents", first(text, signals.CONTENTS, false));
    const shipping = text.replace(
      new RegExp(rules.MISSING_EMAIL.source, "gi"),
      "",
    );
    add("Delivery dispute", first(shipping, signals.NON_DELIVERY, false));
    add("Damaged item", !hazard && damage);
    add("Order change", first(text, signals.CHANGE));
    const stop = first(text, signals.WITHDRAW, false);
    if (
      matches.has("return_request") ||
      rules.STOP_RETURN.test(stop) ||
      (!matches.has("delivery_status") &&
        /\b(?:return|devol\w*|keep|quedarmelo)\b/.test(text))
    )
      add("Return withdrawn", stop);
    for (const [issue, patterns] of Object.entries(special))
      add(issue, first(text, patterns, issue === "Refund or exchange"));
    add(
      "Multiple requests",
      matches.has("return_request") && matches.has("delivery_status"),
    );
    let category = matches.size === 1 ? [...matches][0] : "other";
    for (const label of Object.keys(data.review))
      if (matches.has(label)) {
        category = label;
        break;
      }
    if (!flags.size && matches.size < 2 && !data.review[category]) {
      const choices = candidates(message);
      const pick =
        choices.find((c) => data.review[c.category]) ||
        (category === "other" && choices.length === 1 && choices[0]);
      if (pick) {
        match = pick;
        ({ category, language } = pick);
      }
    }
    const parts = message.split(rules.CONCERN_SPLIT);
    if (parts.length > 24) flags.add("Unclear request");
    else
      for (const part of new Set(parts.map((value) => value.trim()))) {
        if (!/\S\s+\S/.test(part)) continue;
        const risk = concern(part);
        if (!risk) continue;
        const label = risk.category;
        if (label === "Damaged item" && rules.PART_OK.test(fold(part)))
          continue;
        if (matchContext[label] && !matchContext[label].test(fold(part)))
          continue;
        if (
          ["Payment issue", "Product safety", "Damaged item"].includes(label) &&
          rules.BLOCK_NEGATED.test(fold(part))
        )
          continue;
        examples.push(risk);
        flags.add(label);
      }
    if (
      data.review[category] &&
      !(flags.has("Product safety") && category === "damaged_item")
    )
      flags.add(data.review[category]);
    const reference = new RegExp(rules.ORDER_PATTERN.source, "ig");
    const ids = new Set(
      (message.match(reference) || []).map((id) => id.toUpperCase()),
    );
    if (ticket.order_id) ids.add(ticket.order_id);
    const rest = text.replace(reference, "");
    const conflict =
      ids.size > 1 ||
      rules.EXTRA_REFERENCE.test(rest) ||
      (ids.size &&
        ((rules.LOST_REFERENCE.test(rest) && !rules.ORDER_PATTERN.test(text)) ||
          /\b\d{4,8}\b/.test(rest)));
    add("Conflicting orders", conflict && (flags.size || category === "other"));
    const requests = ["return_request", "delivery_status"].filter(
      (key) => matches.has(key) || category === key,
    );
    return {
      category,
      language,
      requests,
      evidence,
      examples,
      match,
      normalized: text,
      conflict,
      reference: [...ids][0],
      flags: precedence.filter((name) => flags.has(name)),
      ownership: rules.OWNERSHIP.test(text),
      extra: !flags.size && !conflict && details(message),
    };
  }
  return scan;
}
