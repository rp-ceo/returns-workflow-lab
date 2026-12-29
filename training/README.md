# In-browser draft model

The fast path is a small, task-specific neural generator for a fictional returns desk. It has a limited vocabulary and intentionally repeats familiar wording. It cannot carry on a general conversation or learn from visits.

## From a message to a reply

1. [Intent matching](../pages/ai/intent.mjs) and [store checks](../pages/ai/check.mjs) use rules, labelled examples and fictional orders exported by [catalog.py](../pages/catalog.py). They choose the route and the owner.
2. A token classifier reads a seven-word window to identify product names. [The planner](../pages/ai/compose.mjs) filters candidate names and chooses the facts the draft should cover. A message about a disputed charge takes priority over a standard return.
3. A single-layer GRU reads the case features and the preceding word at every step. [The decoder](../pages/ai/decoder.mjs) picks the highest-scoring next word until it reaches the end marker. It withholds incomplete or ambiguous output. The margin between scores is a decoding check, not a calibrated probability.
4. Code fills product, time and tracking fields from the message or the matched store record. [Wording checks](../pages/ai/reply.mjs) screen for unsupported promises, personal data requests and unverified numbers. A draft never issues a refund, creates a label or changes the order.

The training data is synthetic. [Item examples](items.py) use context phrases, product names and masked words. [Draft examples](examples.py) pair English and Spanish wording with structured case features. Many feature combinations have only one reference sentence. The decoder can reproduce that wording closely. This is a constrained drafting experiment. It does not establish that the system understands arbitrary messages.

## Size and constraints

The shipped file is 168,475 bytes. Its header describes 157,111 quantised parameters across the item tagger and writer, a 642-token vocabulary and 59 feature names. The GRU consumes 40 word dimensions and 64 projected case dimensions with a 96-dimensional hidden state. The draft generator supplies 290 synthetic examples. [Shape checks](../tests/test_second_turn.py) read the actual export. These counts describe the current artefact. They do not measure linguistic coverage.

## Rebuild the weights

The site includes the [quantized weights](../pages/ai/returns.bin). Visitors need no Python environment. Training is optional. From the repository root, in a separate Python 3.12 environment, run

```bash
python -m pip install torch==2.8.0 numpy
python training/train.py
npm test
```

Training uses a fixed seed and CPU operations. The exported file contains a short JSON header with vocabulary, tensor shapes and scales, followed by signed 8-bit weights. Numerical results may differ across hardware. Recheck the generated drafts before publishing new weights.

## What the checks cover

The browser and Python routes are compared on the example tickets and eight evaluation groups. A second check runs the compact model on those inputs and rejects missing drafts and unsafe wording. Both the checks and the examples reflect this store's policy. Neither is a real customer benchmark.

The site can also use an already available browser language model or an explicitly selected larger local model. The reply label identifies which one wrote the text. Saved Qwen predictions are used only for the separate routing comparison in Verification.
