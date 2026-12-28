"""Nearest-neighbour classifier over short, labelled support messages."""

from collections import Counter
from functools import lru_cache
import json
from math import log, sqrt
from pathlib import Path
import re
import unicodedata


def features(text):
    text = unicodedata.normalize("NFKD", text.casefold())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"\bord-\d+\b", "", text)
    words = re.findall("[a-z]+", text)
    grams = set()
    for word in words:
        token = f" {word} "
        for width in (3, 4):
            grams.update(token[i : i + width] for i in range(len(token) - width + 1))
    return grams


def vector(grams, weights):
    values = {g: weights.get(g, 2.5) for g in grams}
    length = sqrt(sum(x * x for x in values.values())) or 1
    return {g: x / length for g, x in values.items()}


@lru_cache(maxsize=2)
def index(dataset="intents"):
    data = json.loads(
        (Path(__file__).parent / "data" / (dataset + ".json")).read_text(
            encoding="utf-8"
        )
    )
    examples = [
        (label, language, text, features(text))
        for label, languages in data.items()
        for language, texts in languages.items()
        for text in texts
    ]
    counts = Counter(g for *_, grams in examples for g in grams)
    weights = {g: log((len(examples) + 1) / (n + 1)) + 1 for g, n in counts.items()}
    return weights, [
        (label, lang, text, vector(grams, weights))
        for label, lang, text, grams in examples
    ]


def nearest(text, dataset, minimum, separation):
    weights, examples = index(dataset)
    query = vector(features(text), weights)
    ranked = sorted(
        (
            (sum(x * query.get(g, 0) for g, x in sample.items()), label, lang, example)
            for label, lang, example, sample in examples
        ),
        reverse=True,
    )
    score, label, lang, example = ranked[0]
    runner_up = next(s for s, c, *_ in ranked if c != label)
    if label == "other" or score < minimum or score - runner_up < separation:
        return None
    return {
        "category": label,
        "language": lang,
        "example": example,
        "similarity": round(score, 3),
        "margin": round(score - runner_up, 3),
    }


def predict(text):
    return nearest(text, "intents", 0.40, 0.09)


def concern(text):
    return nearest(text, "concerns", 0.48, 0.10)
