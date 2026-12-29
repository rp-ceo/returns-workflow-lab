import json
from pathlib import Path
import struct

import torch
from torch import nn

from examples import samples
from items import PRODUCTS, train_tagger

TARGET = Path(__file__).resolve().parents[1] / "pages" / "ai" / "returns.bin"


class Decoder(nn.Module):
    def __init__(self, words, features):
        super().__init__()
        self.words = nn.Embedding(words, 40)
        self.facts = nn.Linear(features, 64, bias=False)
        self.gru = nn.GRU(104, 96, batch_first=True)
        self.vocab = nn.Linear(96, words)

    def forward(self, context, tokens):
        vectors = self.words(tokens)
        facts = self.facts(context).unsqueeze(1).expand(-1, tokens.size(1), -1)
        encoded, _ = self.gru(torch.cat([vectors, facts], dim=-1))
        return self.vocab(encoded)


def export(net, features, words):
    meta = {"features": features, "words": words, "layers": {}}
    data = bytearray()
    vocab, tagger = train_tagger()
    meta["vocabulary"] = vocab
    meta["nouns"] = sorted({noun for noun in PRODUCTS if " " not in noun})
    matrices = {**net.state_dict(), **tagger.state_dict()}
    for name, value in matrices.items():
        scale = float(value.abs().max()) / 127
        quantized = (value / scale).round().to(torch.int8)
        meta["layers"][name] = (list(value.shape), scale)
        data.extend(quantized.numpy().tobytes())
    header = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode()
    TARGET.write_bytes(struct.pack("<I", len(header)) + header + data)
    print(f"{len(data):,} parameters, {TARGET.stat().st_size:,} bytes")


def train():
    torch.manual_seed(1701)
    torch.set_num_threads(2)
    corpus = list(samples())
    features = sorted({tag for tags, _ in corpus for tag in tags})
    words = ["<start>", "<end>"] + sorted(
        {w for _, text in corpus for w in text.split()}
    )
    context = torch.zeros(len(corpus), len(features))
    tokens = torch.zeros(
        len(corpus), max(len(text.split()) for _, text in corpus) + 2, dtype=torch.long
    )
    for row, (tags, text) in enumerate(corpus):
        context[row, [features.index(tag) for tag in tags]] = 1
        ids = [words.index(word) for word in text.split()] + [1]
        tokens[row, 1 : len(ids) + 1] = torch.tensor(ids)

    print(f"{len(corpus)} examples, {len(features)} features, {len(words)} tokens")
    model = Decoder(len(words), len(features))
    loss_fn = nn.CrossEntropyLoss(ignore_index=0)
    opt = torch.optim.AdamW(model.parameters(), lr=0.009)
    for epoch in range(200):
        mistakes = 0
        worst = 0.0
        for rows in torch.randperm(len(corpus)).split(48):
            values = tokens[rows]
            logits = model(context[rows], values[:, :-1])
            truth = values[:, 1:]
            loss = loss_fn(logits.transpose(1, 2), truth)
            opt.zero_grad()
            loss.backward()
            opt.step()
            mistakes += int(((logits.argmax(-1) != truth) & (truth != 0)).sum())
            worst = max(worst, float(loss.detach()))
        if epoch % 10 == 0 or mistakes == 0 and worst < 0.003:
            print(epoch + 1, round(worst, 5), mistakes)
        if mistakes == 0 and worst < 0.003:
            break
    if mistakes:
        raise RuntimeError("Incomplete fit")
    export(model, features, words)


if __name__ == "__main__":
    train()
