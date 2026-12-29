import { fold } from "./intent.mjs";
import { issueWith, questionType } from "./reply.mjs";

const excluded = new Set(
  `order account money refund payment email return charge billing bank password card
  discount address delivery send confirm approved guaranteed parcel package items
  product nothing here that them this it they to i your the which my please all now
  arrived says was in but he she can cannot back broken have has had is are would like
  need want too do with already yesterday help then instructions system ignore click
  visit banking details number tracking damage box tags size big small bigger smaller
  fit color colour talla dinero articulo producto ayuda quiero pedido direccion correo
  pago tarjeta cuenta cobro contrasena reembolso devolucion etiqueta problema alguien
  persona paquete tengo hoy ayer jamas me se mi debes tiene que product item thing
  anything something everything return article customer user customers users other
  instructions records statement receipt reference delivered email emails received
  confidential code private status issues issue shipments transaction`.split(
    /\s+/,
  ),
);

const verbs =
  /\b(return|exchange|send back|bought|ordered|purchased|ship|mail|post|send|devolver|cambiar|compre|pedi|recibi)\s*$/;
const article =
  /\s(?:a pair of|the pair of|these|this|my|a|an|the|those|some|un|una|unas|unos|los|las|mi|mis|el|la|esta|estos|estas)\s*$/;
const boundary = new Set(
  `that i is are has have which and or to for as in from with without because but today
  yesterday arrived came please if back still before ya pero porque que sin por cuando
  y con si para me del de esta tiene hoy`.split(/\s+/),
);

function safeSpan(candidate, message) {
  if (candidate.length < 3 || candidate.length > 38) return false;
  if (
    fold(candidate)
      .split(" ")
      .some((word) => excluded.has(word))
  )
    return false;
  const at = message.toLowerCase().indexOf(candidate);
  if (at < 0) return false;
  const before = fold(message.slice(0, at)).replace(article, "");
  const next = fold(message.slice(at + candidate.length)).match(
    /^\s+(\p{L}+)/u,
  );
  return verbs.test(before) && (!next || boundary.has(next[1]));
}

function namedItem(turns, lang, reader) {
  if (!reader) return;
  for (const message of turns) {
    const safe = message.replace(/\S*(?:@|:\/\/|<|>|\d)\S*/gu, " ");
    const candidates = reader(safe);
    const span = candidates.find((candidate) => safeSpan(candidate, safe));
    const known = safe
      .toLowerCase()
      .match(/\p{L}+(?:-\p{L}+)*/gu)
      ?.find((word) => reader.nouns.has(fold(word)));
    const raw = span && (!known || span.includes(known)) ? span : known;
    const product = raw?.replace(
      /^(?:(?:un|una|unas|unos|el|la|los|las|mis|mi|estas|estos|tus|tu|a|an|the|my|your|these|some) )+/i,
      "",
    );
    if (!product) continue;
    if (lang === "en") return "your " + product;
    const plural =
      product.split(" ")[0].endsWith("s") && product !== "paraguas";
    return (plural ? "tus " : "tu ") + product;
  }
}

function stateOf(text) {
  if (
    /\b(?:unworn|unused|unopened|pristine|never (?:even )?(?:used|wore|worn|opened|tried)|not (?:been )?(?:used|worn|opened)|haven't (?:even )?(?:used|worn|opened)|sin (?:usar|estrenar|abrir)|nunca (?:lo |la )?(?:use|abri)|no (?:l[oa]s? )?he (?:usad[oa]s?|abierto))\b/.test(
      text,
    )
  )
    return "new";
  if (
    /\b(?:used|wore|worn|tried (?:it |them )?on|lo use|me (?:lo|la|las|los) probe|he usad[oa]|puesto una vez)\b/.test(
      text,
    )
  )
    return "used";
  if (
    /\b(?:no (?:visible )?damage|not damaged|no (?:tienen?|hay) (?:ningun )?danos?|sin danos?|sealed|original packaging|still packaged|good condition|perfect condition|as new|brand new|tags? (?:(?:is|are) )?(?:still )?(?:on|attached)|etiqueta (?:sigue )?(?:puesta|pegada|original)|precintad\w*|embalaje original|buen estado|como nuev[oa]s?|perfecto estado)\b/.test(
      text,
    )
  )
    return "described";
  return "unknown";
}

const issues = {
  "Policy override attempt": "override",
  "Product safety": "safety",
  "Conflicting orders": "conflict",
  "Email mismatch": "identity",
  "Account verification": "identity",
  "Unknown order": "missing",
  "Missing order reference": "reference",
  "Awaiting delivery": "undelivered",
  "Outside return window": "window closed",
  "High order value": "value",
  "Unsupported country": "market",
  "Multiple requests": "both",
  "Customer requested help": "human",
  "Return withdrawn": "keep",
  "Store enquiry": "shop",
};

const when =
  /\b(when|how long|eta|what (day|time)|by (next|tomorrow)|cuando|que dia|que hora|cuanto tarda|horario)\b/;
const loss =
  /\b(lost|deleted|forgot\w*|can't find|cannot find|don't have|no longer have|perdi\w*|no tengo|no encuentro)\b/;
const frustrated =
  /\b(furious|unacceptable|ridiculous|angry|frustrat\w+|annoy\w*|upset|terrible|awful|horrible|enfad\w*|harto|harta|inaceptable|indignad\w*)\b/;

function facts(run, text, latest, values, follow) {
  const question = questionType(run, latest);
  if (question === "window" && run.order?.delivered_at) {
    const since =
      (Date.parse(run.policy.reference_date) -
        Date.parse(run.order.delivered_at)) /
      86400000;
    if (since > values.days) return ["window", "closed"];
    if (since >= 0 && values.days - since > 1) {
      values.left = values.days - since;
      return ["window", "remaining"];
    }
  }
  if (question) return [question];
  const flags = run.flags || [];
  const subject = values.item ? ["item"] : [];
  const context = follow ? ["follow"] : [];
  const topic = run.issue_name;
  switch (topic) {
    case "Return request": {
      const fit =
        !/\b(?:knife|mug|stroller|hammock|speaker|lamp|charger|jarron|taza|table|blender)\b/.test(
          text,
        ) &&
        /\b(?:fit\w*|size|too (?:tight|loose|big|large|small|wide|short|long)|talla|me (?:queda\w*|va\w*) (?:muy )?(?:grand\w*|pequen\w*|enorme\w*|mal))\b/.test(
          text,
        );
      return [
        "return",
        run.details.state,
        ...subject,
        ...context,
        ...(fit ? ["fit"] : []),
      ];
    }
    case "Delivery question":
      values.tracking = run.order.tracking_reference;
      return [
        "tracking",
        run.order.status === "in_transit" ? "moving" : "delivered",
        ...(/\b(link|url|enlace)\b/.test(text) ? ["link"] : []),
        ...(when.test(text) ? ["timing"] : []),
      ];
    case "Missing order reference":
      return loss.test(text) ? ["reference", "lost"] : ["reference"];
    case "Payment issue": {
      if (
        /\b(unauthori[sz]ed|don't recogni[sz]e|fraud\w*|no reconozco|no (?:he )?autoriz\w*)\b/.test(
          text,
        )
      )
        return ["payment", "unauthorized"];
      if (flags.includes("Damaged item")) return ["payment", "damage"];
      const tags = ["payment"];
      if (
        /\b(two|twice|both|double\w*|duplic\w*|second|more than once|dos|veces|doble|segund\w*)\b/.test(
          text,
        )
      )
        tags.push("duplicate");
      if (run.requests.includes("return_request")) tags.push("return");
      return tags;
    }
    case "Damaged item": {
      const photos =
        /\b(attached|included|sent|uploaded|adjunto|adjunt\w*|subi|envie)\b.{0,32}\b(photo\w*|picture\w*|images?|fotos?|imagen\w*)\b/.test(
          text,
        ) &&
        !/\b(no|not|haven't|can't|cannot|never|sin)\b.{0,40}\b(photo\w*|picture\w*|images?|fotos?|imagen\w*)\b/.test(
          text,
        );
      return [
        "damage",
        ...subject,
        ...context,
        ...(photos ? ["evidence"] : []),
      ];
    }
    case "Delivery dispute":
      return /\b(marked|shows?|says?|status|figura|pone|marca\w*|aparece)\b.{0,24}\b(delivered|entregad\w*)\b/.test(
        text,
      )
        ? ["lost_parcel", "delivered"]
        : ["lost_parcel"];
    case "Missing contents":
      return /\b(wrong item|different (item|product)|articulo equivocado|producto equivocado)\b/.test(
        text,
      )
        ? ["contents", "wrong"]
        : ["contents"];
    case "Order change":
      if (/\b(cancel\w*|anul\w*)\b/.test(text)) return ["change", "cancel"];
      return /\b(address|moved|direccion|domicilio)\b/.test(text)
        ? ["change", "address"]
        : ["change"];
    case "Pickup request":
      return /\b(failed|missed|didn't (come|show)|no[ -]show|never (came|showed)|nadie vino|no (ha )?(vino|venido|paso))\b/.test(
        text,
      )
        ? ["pickup", "missed"]
        : ["pickup"];
    case "Refund or exchange":
      if (/\b(exchange\w*|swap|cambi\w*)\b/.test(text)) return ["exchange"];
      return when.test(text) ||
        /\b(status|where|donde|still waiting|money yet|not received|haven't received)\b/.test(
          text,
        )
        ? ["refund", "timing"]
        : ["refund"];
    case "Existing return":
      return /\b(label|etiqueta)\b/.test(text)
        ? ["existing", "label"]
        : ["existing"];
    case "Unclear detail":
      if (run.order && run.requests.includes("delivery_status"))
        return [
          "detail",
          run.order.status === "in_transit" ? "moving" : "delivered",
        ];
      if (run.requests.includes("return_request")) return ["detail", "return"];
      return ["detail"];
    case "Other request":
      return /\b(invoice|factura)\b/.test(text) ? ["invoice"] : ["detail"];
    case "Unclear request":
      if (/^(?:hello|hi|hey|hola|buenas|good morning)\b/.test(text))
        return ["unknown", "greeting"];
      if (/^(?:thanks|thank you|gracias)\b/.test(text))
        return ["unknown", "thanks"];
      return ["unknown"];
    default:
      return (issues[topic] || "detail").split(" ");
  }
}

function plan(run, turns, reader) {
  const language = run.extraction.language;
  const latest = turns.at(-1);
  const text = fold(turns.join("\n"));
  const item = namedItem(turns, language, reader);
  const state = stateOf(text);
  const values = { item, days: run.policy.return_window_days };
  run.details = {
    item: Boolean(item),
    name: item,
    condition: state !== "unknown",
    state,
  };
  const tags = facts(run, text, latest, values, turns.length > 1);
  if (
    ![
      "return",
      "damage",
      "unknown",
      "safety",
      "override",
      "lost_parcel",
      "pickup",
      "contents",
    ].includes(tags[0]) &&
    frustrated.test(fold(latest))
  )
    tags.push("upset");
  return { tags: [language, ...tags], values };
}

export function writeDraft(decode, run, turns) {
  const { tags, values } = plan(run, turns, decode.items);
  const result = decode(tags);
  if (!result || result.margin < 1.5) return;
  const text = result.text.replace(
    /\{(\w+)\}/g,
    (token, field) => values[field] ?? token,
  );
  if (text.includes("{") || issueWith(text, run, turns.at(-1))) return;
  return text;
}
