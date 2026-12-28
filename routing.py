import re
from intent import concern, predict as predict_intent
from dataclasses import asdict

from signals import (
    OWNERS,
    ORDER_PATTERN,
    CLAUSE,
    flag,
    fold,
    inspect_request,
    language,
    match_intents,
    words,
    extra_detail,
    OWNERSHIP,
)


PRIORITY = {name: i for i, name in enumerate(OWNERS)}


def rule_extract(ticket):
    message = ticket["message"]
    matches = match_intents(message)
    category = "other"
    if len(matches) == 1:
        category = next(iter(matches))
    for issue in ("payment_problem", "damaged_item"):
        if issue in matches:
            category = issue
            break
    evidence = matches.get(category, "")
    if evidence:
        start = fold(message).find(evidence)
        evidence = message[start : start + len(evidence)]
    elif matches:
        evidence = message[:600]
    order = ORDER_PATTERN.search(message)
    return dict(
        category=category,
        order_id=order.group().upper() if order else None,
        language=language(message),
        confidence=float(category != "other"),
        evidence=evidence,
    )


SUPPORT = {
    "return_request": r"back|retu\w*|retr\w*|de[vbu]ol\w*|devuel\w*|vuelta",
    "damaged_item": (
        r"broken|damag\w*|crack\w*|dent|broke|loose|apart|undo\w*|fray\w*|pieces|off|"
        r"split|stuck|defect\w*|mancha|descos\w*|desprend\w*|suelta|partida|tara|pierde|"
        r"cierra|pedazos|no funciona"
    ),
    "payment_problem": (
        r"twice|double|duplic\w*|two|dos|again|more than once|second|unrecogni\w*|"
        r"repetid\w*|veces|declin\w*|failed"
    ),
    "delivery_status": (
        r"eta|where\w*|when|day|arriv\w*|shipp?\w*|track\w*|warehouse|delivery|courier|"
        r"when|expect|parcel|cuando|lleg\w+|envi\w+|entrega|recibir|localiza\w*|salido|"
        r"paquete|pedido|repart\w*"
    ),
}
BLOCK_NEGATED = words(r"not|never|no|nunca|nothing|\w+n't|sin")
REVIEW_CATEGORIES = {"payment_problem": "Payment issue", "damaged_item": "Damaged item"}


def match_examples(message, predict):
    parts = [part.strip() for part in CLAUSE.split(message) if part.strip()]
    parts = [part for part in parts if not BLOCK_NEGATED.search(fold(part))]
    if not parts or len(parts) > 12:
        return []
    matches = {}
    phrases = [" ".join(parts), *parts]
    for part in parts:
        tokens = part.split()
        if len(tokens) > 4:
            for i, token in enumerate(tokens):
                if words(SUPPORT["return_request"]).fullmatch(fold(token)):
                    phrases.append(" ".join(tokens[max(0, i - 1) : i + 3]))
    for phrase in dict.fromkeys(phrases):
        if len(phrase.split()) < 2:
            continue
        match = predict(phrase)
        if not match:
            continue
        label = match["category"]
        if label in SUPPORT and not words(SUPPORT[label]).search(fold(phrase)):
            continue
        if match["similarity"] > matches.get(label, {}).get("similarity", 0):
            matches[label] = dict(match, phrase=phrase[:240])
    return list(matches.values())


def classify(ticket, decision, predict, result):
    message = ticket["message"]
    category = result["category"]
    if category in REVIEW_CATEGORIES or (category == "other" and result["evidence"]):
        return result
    matches = match_intents(message)
    if inspect_request(message, matches):
        return result
    candidates = match_examples(message, predict)
    risk = next(
        (item for item in candidates if item["category"] in REVIEW_CATEGORIES), None
    )
    if not risk and (category != "other" or len(candidates) != 1):
        return result
    match = risk or candidates[0]
    decision.result["classifier"] = "Nearest neighbour (TF-IDF)"
    decision.result["match"] = match
    result.update(
        category=match["category"],
        language=match["language"],
        evidence=text_excerpt(message, match["phrase"]),
    )
    return result


def text_excerpt(message, phrase):
    return phrase if phrase in message else message[:600]


CONTEXT = {
    "Delivery dispute": words(
        (
            r"photo|picture|proof|door|delivered|no|not|never|isn't|didn't|can't|nobody|"
            r"firma\w*|foto|portal|puerta|nadie|ningun\w*|entregado"
        )
    ),
    "Account verification": words(
        (
            r"e-?mail|correo|account|cuenta|purchase|order|compra|pedido|ask\w*|inici\w*|"
            r"return|devolucion"
        )
    ),
    "Missing contents": words(
        (
            r"missing|left out|half|other|different|only|wrong|lost|forgot\w*|otro|falta\w*|"
            r"equivoc\w*|mitad|todos|distint\w*|incomplet\w*"
        )
    ),
    "Return withdrawn": words(
        r"no longer|take .* back|won't|don't go ahead|keep|conserv\w*|quedar\w*|ya no|opinion"
    ),
    "Payment issue": words(
        (
            r"pay\w*|bill\w*|bank|charg\w*|card|statement|deb\w*|transaction\w*|cobro\w*|"
            r"pago\w*|banco|tarjeta|cuenta|carg\w*|extracto|importe|operacion|movimient\w*"
        )
    ),
}


def learned_concerns(message):
    parts = re.split(
        r"[.!?;,\n]|\b(?:but|however|because|although|and|pero|porque|aunque|sino|y)\b",
        message,
        flags=re.I,
    )
    if len(parts) > 24:
        return [], True
    found = {}
    for part in dict.fromkeys(s.strip() for s in parts):
        if len(part.split()) < 2:
            continue
        match = concern(part)
        if not match:
            continue
        label = match["category"]
        if (
            label == "Account verification"
            and words(r"return|devolucion").search(fold(part))
            and not words(
                r"no|never|didn't|not|nunca|account|cuenta|correo|email"
            ).search(fold(part))
        ):
            continue
        if label in CONTEXT and not CONTEXT[label].search(fold(part)):
            continue
        if label in (
            "Product safety",
            "Damaged item",
            "Payment issue",
        ) and BLOCK_NEGATED.search(fold(part)):
            continue
        if match["similarity"] > found.get(label, {}).get("similarity", 0):
            found[label] = dict(match, phrase=part[:160])
    return list(found.values()), False


def assess(ticket, extraction, external, *, rules_only):
    text = ticket["message"]
    matches = match_intents(text)
    flags = inspect_request(text, matches)
    category = extraction["category"]
    proposals = []

    def add(issue, evidence):
        if all(item.issue != issue for item in flags):
            flags.append(flag(issue, evidence))
            return True
        return False

    if not rules_only:
        concerns, too_long = learned_concerns(text)
        for item in concerns:
            if add(item["category"], item["phrase"]):
                proposals.append(item)
        if too_long:
            add(
                "Unclear request",
                "The conversation contains too many separate statements to check automatically.",
            )
    if category in REVIEW_CATEGORIES and not (
        category == "damaged_item" and any(f.issue == "Product safety" for f in flags)
    ):
        add(REVIEW_CATEGORIES[category], extraction["evidence"])
    if (
        external
        and category not in REVIEW_CATEGORIES
        and matches
        and category not in matches
    ):
        add(
            "Unclear request", "The proposed intent conflicts with an explicit request."
        )
    if external and category in SUPPORT and category not in matches:
        evidence = fold(extraction["evidence"])
        if not words(SUPPORT[category]).search(evidence) or BLOCK_NEGATED.search(
            evidence
        ):
            add("Unclear request", "The excerpt does not support this action.")
    if external and language(text) != extraction["language"]:
        add("Unclear request", "Check the response language before drafting.")
    requested = [
        k
        for k in ("return_request", "delivery_status")
        if k in matches or k == category
    ]
    if not requested and flags and not rules_only:
        possible = match_examples(text, predict_intent)
        requested = [
            item["category"]
            for item in possible
            if item["category"] in ("return_request", "delivery_status")
        ]
    refs, conflict = references(ticket)
    detail = extra_detail(text) if not flags and not conflict else ""
    ownership = OWNERSHIP.search(fold(text))
    if conflict and (flags or category == "other"):
        add("Conflicting orders", "Check the order references in this conversation.")
    if flags:
        flags.sort(key=lambda f: PRIORITY.get(f.issue, 100))
    return {
        "requests": requested,
        "flags": [asdict(f) for f in flags],
        "concern_matches": proposals,
        "unresolved_detail": detail,
        "ownership_question": ownership.group() if ownership else "",
        "reference_conflict": conflict,
        "references": sorted(refs),
    }


def references(ticket):
    text = ticket["message"]
    refs = {match.group().upper() for match in ORDER_PATTERN.finditer(text)}
    if ticket.get("order_id"):
        refs.add(ticket["order_id"])
    remainder = ORDER_PATTERN.sub("", fold(text))
    extra = bool(
        re.search(
            (
                r"\b(?:ord[\s#:-]*|order(?: number)?[ :#-]*|pedido[ :#-]*|reference[ :#-]*)\d+\b|"
                r"#\d{4,8}\b"
            ),
            remainder,
        )
    )
    lost = bool(
        re.search(
            (
                r"\b(?:lost|forgot\w*|can't find|cannot find|not sure|perdi\w*|no (?:tengo|"
                r"encuentro|recuerdo))\b.{0,48}\b(?:reference|number|order|pedido|numero)\b"
            ),
            remainder,
        )
    )
    unclear = bool(refs) and (
        lost
        and not ORDER_PATTERN.search(text)
        or extra
        or re.search(r"\b\d{4,8}\b", remainder)
    )
    return refs, bool(unclear or len(refs) > 1 or extra)
