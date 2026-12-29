import { fold } from "./intent.mjs";

function unpack(buffer) {
  const length = new DataView(buffer).getUint32(0, true);
  const json = new TextDecoder().decode(new Uint8Array(buffer, 4, length));
  const { layers, features, words, vocabulary, nouns } = JSON.parse(json);
  let offset = 4 + length;
  const weights = {};
  for (const [name, [shape, scale]] of Object.entries(layers)) {
    const count = shape.reduce((n, size) => n * size, 1);
    const raw = new Int8Array(buffer, offset, count);
    const values = Float32Array.from(raw, (value) => scale * value);
    offset += count;
    weights[name] =
      shape.length === 1
        ? values
        : Array.from({ length: shape[0] }, (_, i) =>
            values.subarray(i * shape[1], (i + 1) * shape[1]),
          );
  }
  if (offset !== buffer.byteLength) throw new Error("Invalid model file");
  return { weights, features, words, vocabulary, nouns };
}

function dot(x, y) {
  let total = 0;
  for (let i = 0; i < x.length; i++) total += x[i] * y[i];
  return total;
}

function multiply(rows, vector, bias, output) {
  for (let i = 0; i < rows.length; i++)
    output[i] = bias[i] + dot(rows[i], vector);
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function step(state, input, hidden) {
  const n = state.length;
  for (let i = 0; i < n; i++) {
    const reset = sigmoid(input[i] + hidden[i]);
    const keep = sigmoid(input[n + i] + hidden[n + i]);
    const update = Math.tanh(input[n * 2 + i] + reset * hidden[n * 2 + i]);
    state[i] = keep * state[i] + (1 - keep) * update;
  }
}

function next(scores) {
  let best = 1;
  let runner = 0;
  for (let i = 2; i < scores.length; i++) {
    if (scores[i] > scores[best]) {
      runner = best;
      best = i;
    } else if (scores[i] > scores[runner]) runner = i;
  }
  return { token: best, margin: scores[best] - scores[runner] };
}

function itemReader(w, vocabulary) {
  const index = new Map(vocabulary.map((word, i) => [word, i]));
  const embeddings = w["embedding.weight"];
  const width = embeddings[0].length;
  const size = w["context.weight"].length;
  return (message) => {
    const safe = message.replace(/\S*(?:@|:\/\/|<|>|\d)\S*/gu, " ");
    const products = [];
    for (const clause of safe
      .toLowerCase()
      .split(/[.!?\n,;:¿¡]|(?:\s+but\s+|\s+pero\s+)/u)) {
      const tokens = clause.match(/\p{L}+(?:[-'’]\p{L}+)*/gu) || [];
      const ids = tokens.map((word) => index.get(fold(word)) ?? 1);
      const x = new Float32Array(width * 7);
      const h = new Float32Array(size);
      let span = [];
      for (let i = 0; i <= tokens.length; i++) {
        if (i < tokens.length) {
          for (let j = -3; j <= 3; j++)
            x.set(embeddings[ids[i + j] ?? 0], width * (j + 3));
          multiply(w["context.weight"], x, w["context.bias"], h);
          for (let j = 0; j < size; j++) h[j] = Math.tanh(h[j]);
          const score = dot(w["score.weight"][0], h) + w["score.bias"][0];
          if (score > 3.5) {
            span.push(tokens[i]);
            continue;
          }
        }
        if (span.length > 0 && span.length <= 5) products.push(span.join(" "));
        span = [];
      }
    }
    return products;
  };
}

export function decoder(buffer) {
  const { weights: w, features, words, vocabulary, nouns } = unpack(buffer);
  const embeddings = w["words.weight"];
  const facts = w["facts.weight"];
  const units = w["gru.weight_hh_l0"][0].length;
  const generate = (tags) => {
    const ids = tags.map((tag) => features.indexOf(tag));
    if (ids.includes(-1)) throw new Error("Unsupported generation context");
    const x = new Float32Array(embeddings[0].length + facts.length);
    const h = new Float32Array(units);
    const input = new Float32Array(3 * units);
    const hidden = new Float32Array(3 * units);
    const scores = new Float32Array(words.length);
    for (let i = 0; i < facts.length; i++) {
      for (const id of ids) x[embeddings[0].length + i] += facts[i][id];
    }
    let token = 0;
    const tokens = [];
    let margin = Infinity;
    while (tokens.length < 52) {
      x.set(embeddings[token]);
      multiply(w["gru.weight_ih_l0"], x, w["gru.bias_ih_l0"], input);
      multiply(w["gru.weight_hh_l0"], h, w["gru.bias_hh_l0"], hidden);
      step(h, input, hidden);
      multiply(w["vocab.weight"], h, w["vocab.bias"], scores);
      const result = next(scores);
      token = result.token;
      margin = Math.min(result.margin, margin);
      if (token === 1) return { text: tokens.join(" "), margin };
      tokens.push(words[token]);
    }
    return null;
  };
  generate.items = itemReader(w, vocabulary);
  generate.items.nouns = new Set(nouns);
  return generate;
}
