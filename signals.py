import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache

ORDER_PATTERN = re.compile(r"\bORD-\d{4,8}\b", re.I)
CLAUSE = re.compile(r"[.!?;,\n]|\b(?:but|however|pero|sino|aunque)\b", re.I)
NEGATION = re.compile(
    r"\b(?:not(?!\s+(?:only|just|merely)\b)|nothing|never|no longer|no|nunca|sin"
    r"|(?:do|does|did|is|are|was|were|have|has|had|would|should|could)n['’]t"
    r"|can['’]t|cannot|won['’]t)(?:\s+\w+){0,4}\s*$",
    re.I,
)
SPANISH = re.compile(
    r"[¿¡ñ]|\b(?:de|la|las|los|el|mi|me han|hay|una?|tengo|ya|para|desde|quiero|"
    r"por|en|que|puedo|pueden|necesito|compra|paquete|pedido|talla|caja|"
    r"devol\w*|debo[l]\w*|devuel\w*|lleg\w*|seguimiento|pago|cobr\w*|env[ií]\w*|tarjeta|gracias|"
    r"rot[ao]|dañad[ao]|d[oó]nde|nada|buenas|recib\w*|ayuda|etiqueta|huele|quemad\w*|chisp\w*|plástico)\b",
    re.I,
)


def language(text):
    return "es" if SPANISH.search(text) else "en"


def fold(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFKD", text.casefold())
        if not unicodedata.combining(c)
    ).replace("’", "'")


def negated(text, start):
    prefix = CLAUSE.split(text[max(0, start - 85) : start])[-1]
    prefix = re.split(r"\b(?:and|y|now|ahora)\b", prefix, flags=re.I)[-1]
    return bool(NEGATION.search(prefix))


@lru_cache(maxsize=160)
def words(pattern):
    return re.compile(r"\b(?:" + pattern + r")\b", re.I)


def first(text, patterns, *, check_negation=True):
    for pattern in patterns:
        for hit in words(pattern).finditer(text):
            if not check_negation or not negated(text, hit.start()):
                return hit.group()
    return ""


RETURN = (
    r"(?:send|post|mail|ship)\s+(?:back (?:my|these|the|this|those|a|an)\s+\w+|"
    r"(?:my|these|the|this|those|a|an)(?:\s+\w+){1,4}\s+back)",
    r"(?:envio|enviamos|debo enviar) (?:\w+ )?de vuelta",
    r"send\s+(?:(?:it|this|them|ord-\d+|(?:this|my|the) (?:item|order|parcel))\s+)?back",
    r"(?:enviar|mandar)(?:lo|la)? de vuelta",
    r"return|wrong size|(?:does not|doesn't) fit|devolver|devolucion|no me queda",
    r"(?:como|donde|cuando) (?:l[oa]s? )?devuelv[oa]",
)
TRACK = (
    r"where (?:exactly|roughly|about) (?:is|are) (?:my|the|our) (?:package|delivery|order|parcel)|"
    r"donde (?:va|viene|anda|se encuentra) (?:mi|el|la) (?:pedido|paquete|envio|entrega)",
    r"(?:where (?:my|our|the) (?:\w+ ){1,3}(?:is|are)|where (?:is|are) (?:the|my) (?:truck|van|driver))",
    r"(?:status|update) (?:on|of|for) (?:my |the |our )?(?:delivery|shipment|parcel|order)",
    r"(?:order|delivery|parcel|package)\b.{0,18}\bon (?:its|the) way|(?:pedido|paquete|envio)\b.{0,18}\bde camino",
    (
        r"when (?:will|should|does|can) (?:it|they|the \w+|my \w+|ord-\d+) (?:get here|"
        r"arrive|be delivered|come)"
    ),
    (
        r"(?:a que hora|cuando) (?:me )?(?:llega|se entrega|llegara)(?: mi pedido|"
        r" mi paquete)?"
    ),
    (
        r"(?:has|have) (?:it|they|ord-\d+|(?:my|the) (?:package|parcel|"
        r"order)) (?:already )?arrived"
    ),
    r"(?:ya )?ha llegado|where (?:it is|they are)",
    r"cuando (?:recibire|llegara) (?:el |mi )?(?:pedido|paquete|envio)",
    (
        r"where(?:'s|\s+(?:is|are))\s+(?:(?:my|the|our) )?(?:ord-\d+|it|they|order|parcel|"
        r"package|shipment|delivery|items?|things|stuff)"
        r"(?!\s+(?:confirmation|receipt|email|number|invoice|address|details|history))"
    ),
    r"how(?:'s| is) (?:my|our|the) (?:shipment|delivery|order) (?:going|doing)",
    r"donde (?:estan|van) (?:mis|los|las) (?:cosas|paquetes|pedidos|envios|articulos)",
    r"(?:order|package|shipment|parcel) (?:is |has been )?stuck (?:at|in) (?:customs|transit)",
    r"(?:pedido|paquete|envio) (?:esta |se ha quedado )?(?:atascado|retenido) en (?:aduanas?|transito)",
    r"tracking|track (?:my|the)|(?:delivery|shipment) (?:status|update)",
    (
        r"donde estan? (?:el|mi|la) (?:pedido|paquete|envio|ord-\d+)|seguimiento|"
        r"estado del pedido"
    ),
)
PART = r"(?:zip(?:per)?|strap|handle|seam|button|sole|clasp|screen|lid)"
PART_ES = r"(?:cremallera|cierre|asa|correa|suela|boton|costura)"
PART_OK = words(
    PART + r" "
    r"(?:(?:works|looks|is|seems) (?:just )?fine|(?:isn't|is not) (?:stuck|jammed|loose))|"
    + PART_ES
    + r" (?:(?:esta|funciona) bien|no esta (?:atascad[oa]|suelt[oa]))"
)
PART_LINK = (
    r"(?:'s)?(?:\s+(?!(?:no|not|never|isn't|aren't|wasn't|doesn't|without|sin|nunca|"
    r"but|pero|order|delivery|shipment|parcel|pedido|paquete|envio)\b)[a-z]+){0,8}\s+"
)
DAMAGE = (
    (
        r"(?:won't|doesn't|can't|will not|cannot) (?:stay|remain) (?:closed|shut|on)|"
        r"not working|stopped working"
    ),
    (
        PART
        + PART_LINK
        + r"(?:coming away|opened up|undone|unravell?ing|come away|snapped|split|stuck|"
        r"jam(?:med|s|ming)|failed|loose|apart|off)"
    ),
    (
        r"(?:a |the )?(?:tear|rip|scratch) (?:near|by|at)|flicker(?:s|ing)|"
        r"snapped(?! (?:a |the )?(?:picture|photo|shot))|(?:se )?sale el agua"
    ),
    r"(?:cierre|cremallera|tapa)\b.{0,20}\bno (?:sube|baja|abre|encaja|cierra)",
    (
        r"broken|br[ko]en|broke|damag\w*|defect\w*|faulty|crack\w*|torn|ripped|leak\w*|"
        r"holes?|smashed|shattered|stain\w*|dent\w*"
    ),
    (
        r"(?:falling|fell|came|coming) (?:off|apart)|(?:peel\w*|broke\w*) (?:off|away)|"
        r"won't (?:open|close|start|charge)"
    ),
    (
        r"agujer\w*|manchad\w*|descos\w*|se (?:ha )?rompi\w*|rot[oa]s?|danad\w*|"
        r"defectuos\w*|anicos|rajad\w*|grieta\w*|despeg\w*"
    ),
    (
        PART_ES
        + PART_LINK
        + r"(?:abrio|solt\w*|suelto|suelta|atasc\w*|no cierra|cayo|caido|desprend\w*)"
    ),
    (
        r"(?:does not|doesn't|won't|will not) (?:work|turn on|switch on)|no (?:funciona|"
        r"enciende)"
    ),
    r"(?:se (?:me |le |les |nos )?(?:ha |han )?(?:cayo|caido|cayeron|desprendio|desprendido)) "
    r"(?:la |el |un |una |los |las )?" + PART_ES,
    r"(?:a |the )?(?:tear|rip|scratch) (?:in|on|across)|rasgad\w*|aranazo\w*|desgarr\w*",
)
PAYMENT = (
    (
        r"overcharg\w*|(?:charged|paid|paying|debited|billed) (?:me )?(?:double|too much|"
        r"extra)|(?:cobrad\w*|cobrar\w*) de mas"
    ),
    (
        r"(?:money|funds|amount|balance)\b.{0,40}\b(?:twice|two times|again|second time|"
        r"more than once)"
    ),
    (
        r"(?:stolen|cloned|compromised) (?:credit |debit |bank )?card|(?:someone|"
        r"somebody) (?:has )?used (?:my |our )?(?:credit |debit |bank )?card"
    ),
    (
        r"(?:duplicate\w*|double|extra|repeat\w*) (?:charge\w*|payment\w*|billing|"
        r"debit\w*|transaction\w*)"
    ),
    (
        r"(?:two|2|dos)(?: \w+){0,3} (?:charges|payments|debits|transactions|cargos|"
        r"cobros|pagos)"
    ),
    (
        r"(?:charged|billed|debited|paid|payment|card|debit|transaction|bank|statement|"
        r"charge)\b.{0,58}\b(?:twice|(?:two|2) times|again|second time|duplicate\w*)"
    ),
    (
        r"(?:cobr\w*|carg\w*|pag\w*|banco|extracto|importe|"
        r"tarjeta)\b.{0,52}\b(?:dos veces|segunda vez|doble\w*|duplicad\w*|otra vez)"
    ),
    (
        r"(?:payment|card|billing|charge) (?:(?:has|was|is) )?(?:failed|declined|pending|"
        r"problem|error|issue)"
    ),
    (
        r"(?:problem|issue|error) with (?:my |the )?(?:payment|billing|charge)|"
        r"pago (?:rechazado|fallido)"
    ),
    (
        r"(?:charged|billed|debited|paid|payment|debit|"
        r"transaction)\b.{0,30}\b(?:once more|more than once|multiple times)"
    ),
    r"(?:second|both|another) (?:transactions?|charges?|payments?|debits?)",
)
HAZARD = (
    r"(?:battery|bateria)\b.{0,25}\b(?:lift\w*|risen|blister\w*|deform\w*)|"
    r"(?:olor|smell|odou?r)\b.{0,20}\b(?:raro|raris\w*|quimic\w*|chemical|acrid)",
    (
        r"melted|scorch\w*|caught alight|fumes|(?:smell\w*|leak\w*) (?:of )?gas|"
        r"burning (?:odou?r|smell)|circuit breaker"
    ),
    (
        r"(?:cut|burn\w*|injur\w*|scald\w*) (?:my|our|me|his|her)|(?:battery|"
        r"cell)\b.{0,18}\b(?:puff\w*|expand\w*|swell\w*)"
    ),
    (
        r"calambres?|(?:bateria|cargador|enchufe|cable)\b.{0,20}\b(?:fundid\w*|ard\w*|"
        r"quem\w*)|fundid\w* (?:el |la )?(?:cargador|enchufe|cable)"
    ),
    (
        r"burn(?:s|ed|t)|scald\w*|(?:extremely|incredibly|dangerously|too) hot|"
        r"electri\w* shocks?|electrocut\w*|explod\w*|bulging"
    ),
    (
        r"spark(?:s|ed|ing)?|smok(?:e|ing)|(?:on |caught |catching )fire|overheat\w*|"
        r"melting|electric\w* shock|burn(?:ing|t) (?:smell|plastic)|smells? (?:burnt|"
        r"of burning)"
    ),
    (
        r"(?:battery|bateria)\b.{0,24}\b(?:swoll\w*|bulg\w*|hincha\w*|expl\w*)|chisp\w*|"
        r"humo|quemad\w*|incend\w*|calienta demasiado|descarga electrica"
    ),
)
NON_DELIVERY = (
    r"forg\w* (?:my |the )?(?:name|signature)|falsific\w* (?:mi |la )?firma",
    (
        r"(?:proof of delivery|delivery (?:picture|photo|signature)|photo of (?:the |"
        r"my )?delivery|tracking (?:proof|photo))"
    ),
    (
        r"(?:firma|firm\w+|prueba de entrega|foto de (?:la )?entrega)\b.{0,50}\b(?:no|"
        r"nunca|jamas|otra|otro)|(?:no|nunca|jamas) (?:lo |la |he )?firm\w*"
    ),
    (
        r"(?:marked|listed|says|show\w*) (?:as )?delivered\b.{0,80}\b(?:can't|cannot|"
        r"didn't|did not|never|nobody|nowhere)"
    ),
    (
        r"(?:never|did not|didn't|haven't|hasn't|have not|has not|wasn't|was not) (?:got|"
        r"get|received?|arrived?|delivered|show(?:n|ed)? up|turn(?:ed)? up)"
    ),
    (
        r"nothing (?:turned up|arrived)|not received|missing (?:parcel|delivery|package)|"
        r"no (?:package|parcel)|(?:have|got|received) nothing"
    ),
    (
        r"(?:marked|says|shows?|reads?) (?:as )?delivered\b.{0,50}\b(?:but|nothing|not|"
        r"nowhere|wrong|missing)"
    ),
    (
        r"(?:photo|proof|porch|door|address|building|signature|"
        r"parcel)\b.{0,58}\b(?:wrong|not mine|isn't mine|someone else\w*|"
        r"somebody else\w*|not recogni[sz]e|different|another|neighbou?r)"
    ),
    (
        r"(?:wrong|different|another|somebody else's|someone else's) (?:house|flat|door|"
        r"building|porch|address|street)|(?:i |we )?(?:didn't|never|did not) sign"
    ),
    (
        r"no (?:me |lo |la |hemos )?(?:ha llegado|llego|recibi|he recibido|"
        r"recibido)(?! rot[oa]| danad[oa])"
    ),
    (
        r"(?:entregad\w*|dejo|foto|firma|repart\w*)\b.{0,85}\b(?:no hay|no esta|no es|"
        r"no lo|no me|nada|otro|otra|enfrente|vecin\w*|no conozco|no firme)"
    ),
)
CONTENTS = (
    r"(?:mailer|envelope|carton|bag|box|package|parcel)\b.{0,25}\b(?:empty|hollow)|"
    r"(?:solo|apenas)\b.{0,30}\b(?:una parte|la mitad|parte de)",
    (
        r"(?:not|isn't|wasn't|weren't|aren't) (?:inside|in) (?:my|the|this) (?:box|"
        r"package|bag|parcel)"
    ),
    (
        r"(?:solo|solamente)\b.{0,35}\b(?:un[oa]|dos|\d+) de (?:los |las )?(?:dos|tres|"
        r"cuatro|\d+)"
    ),
    (
        r"nothing (?:in|inside) (?:the |my )?(?:parcel|package|bag|box)|(?:ordered|"
        r"asked for)\b.{1,35}\b(?:and|but) (?:i |we )?(?:got|received)"
    ),
    (
        r"(?:color|talla|producto|articulo)\b.{0,12}\b(?:incorrect\w*|equivocad\w*|"
        r"que no pedi)|(?:recibi|enviaron|vino|llego|mandaron) otro (?:color|modelo|"
        r"articulo|producto)|(?:me )?falta\w* (?:una? |la |el )?(?:pieza|articulo|producto)"
    ),
    (
        r"(?:wrong|different|incorrect) (?:colou?r|model|size sent)|(?:sent|received|"
        r"got)\b.{0,45}\binstead of"
    ),
    (
        r"\b(?:one|two|\d+)\b.{0,24}\bout of (?:two|three|\d+)|(?:solo|"
        r"solo hay) \d+ de \d+|(?:other|second) half\b.{0,20}\bmissing|"
        r"missing (?:the )?(?:other|second) half"
    ),
    (
        r"(?:empty|incomplete) (?:box|package|parcel|bag|carton)|(?:box|package|parcel|"
        r"bag|carton)\b.{0,28}\b(?:empty|incomplete|missing)"
    ),
    (
        r"nothing inside|only (?:got|received|found) (?:one|the packaging|packing)|"
        r"(?:all i|only thing i) received was (?:packing|the packaging)"
    ),
    (
        r"(?:missing|short) (?:a |one |the |an )?(?:button|part|piece|strap|screw|zipper|"
        r"product|item\w*|shoe|half)|(?:items?|pieces?|half|one)\b.{0,30}\bmissing"
    ),
    (
        r"falt\w* (?:un\w*|dos|tres|parte|\d+|el|la|los|las)|(?:caja|paquete|"
        r"bolsa)\b.{0,22}\b(?:vaci\w*|incomplet\w*)|no habia nada dentro"
    ),
    (
        r"wrong (?:article|item|product|goods)|en vez (?:del|de)|instead of (?:my|"
        r"the) (?:item|order)"
    ),
)
ACCOUNT = (
    r"(?:account|cuenta)\b.{0,30}\b(?:taken over|accessed|breached|robada|secuestrada)|"
    r"(?:took over|accedi\w*)\b.{0,20}\b(?:account|cuenta)",
    (
        r"(?:didn't|never|did not) place (?:this |that |the |an )?order|"
        r"not (?:the )?(?:person|one) who (?:bought|ordered)"
    ),
    (
        r"(?:don't|do not|never) (?:reply|respond|write|send)\b.{0,35}\b(?:e-?mail|"
        r"address)|(?:send|reply|respond|forward)\b.{0,35}\b\w+'s (?:e-?mail|address)"
    ),
    (
        r"no (?:lo |la )?(?:he |hemos )?(?:pedido|comprado|encargado) (?:yo|nosotros)|"
        r"no reconozco (?:esta |esa |la )?compra"
    ),
    (
        r"(?:account|e-?mail|password|cuenta|correo|titular)\b.{0,34}\b(?:correct\w*|"
        r"changed|updated|amended|modifi\w*|cambiad\w*|corregid\w*)"
    ),
    (
        r"(?:other|new|another|different) e-?mail|(?:send|forward|"
        r"write)\b.{0,30}\balternate e-?mail|(?:otro|nuevo) correo"
    ),
    (
        r"(?:never|did not|didn't) (?:buy|bought|purchase|order|ask\w* for a return|"
        r"request\w* a return)"
    ),
    (
        r"(?:someone|somebody) else\b.{0,45}\b(?:return|account|order)|wasn't me|"
        r"was not me|not my (?:return|order|account)"
    ),
    (
        r"(?:account|email|password|cuenta|correo)\b.{0,48}\b(?:without|unauthori[zs]ed|"
        r"sin mi|hacked|compromised)"
    ),
    (
        r"(?:change|amend|correct|switch|edit|update|replace|delete|modify|actualiz\w*|"
        r"cambi\w*|modific\w*|borrar|elimin\w*|correg\w*)\b.{0,30}\b(?:account|e-?mail|"
        r"name|cuenta|correo|titular|nombre)"
    ),
)
WITHDRAW = (
    r"(?:do not|don't) (?:go ahead|do that|proceed|start it|process it)",
    r"(?:never mind|nevermind|olvidalo|dejalo)\b",
    (
        r"(?:do not|don't|no longer) (?:want |start |need |process )?(?:a |the |my |"
        r"to )?return|actually,? no thanks|no thanks\b.{0,30}\bkeep"
    ),
    (
        r"(?:cancel|withdraw|undo|stop|revoke)\b.{0,28}\breturn|(?:forget|ignore|"
        r"disregard) (?:it|that|my (?:last|earlier|previous) (?:message|email))"
    ),
    (
        r"(?:decided|decide|want|rather|prefer|going|like) to keep|i'll keep|let me keep|"
        r"(?:changed my mind|never mind|nevermind)[.!?\s]*$"
    ),
    (
        r"(?:anular|deshacer|parar|revocar)(?:lo|la)?|cancelar(?:la| la devolucion)|"
        r"me lo quedo|quedarmel[oa]|(?:ya )?no quiero (?:la |una )?devol\w*"
    ),
)
CHANGE = (
    (
        r"cancel\w*|(?:change|edit|correct|update(?! (?:on|about|regarding))|amend|redirect|reroute|fix|switch|"
        r"alter|correg\w*|cambi\w*|modific\w*|actualiz\w*)\b.{0,38}\b(?:address|delivery|"
        r"shipping|direccion|domicilio|envio)"
    ),
    r"(?:moved|new address|different address|nueva direccion|he mudado)",
)
SPECIAL = {
    "Customer requested help": (
        r"(?:a |an |real |live )?(?:human|supervisor|human agent|real person|agente humano|persona real)|"
        r"put me through|transfer me|escalate (?:this|it)|pasame con",
        (
            r"(?:talk|speak|chat|connect|hablar|contactar)\b.{0,36}\b(?:human|person|agent|"
            r"manager|supervisor|persona|agente|responsable)"
        ),
    ),
    "Refund or exchange": (
        r"refunds?|reembolsos?|chargeback|money back|exchange\w*|swap|cambio|cambiar\w*|abono",
        r"(?:devol\w*|devuelv\w*|recuper\w*) (?:mi|el) (?:dinero|importe)|"
        r"(?:never|haven't|have not|didn't|did not) (?:received?|got|get) (?:any |my |the )?(?:money|refund)\b",
    ),
    "Existing return": (
        (
            r"(?:tried to return|requested a return|return started)|where(?: is|'s) (?:my |"
            r"the )?return|donde esta (?:mi |la )?devolucion|"
            r"etiqueta(?! (?:sigue )?(?:puesta|pegada|original|de (?:precio|la prenda))\b)|return (?:label|status|"
            r"tracking)|label|status of (?:my |the )?return"
        ),
        (
            r"return (?:is |was )?(?:on the way|in transit|received)|already (?:sent|"
            r"returned|shipped)|ya (?:lo |la )?(?:devolvi|envie)"
        ),
    ),
    "Pickup request": (
        r"pick[ -]?up|collection appointment|recogida|recoger",
        r"(?:driver|courier|mensajero|repartidor)\b.{0,60}\b(?:didn't show|never came|no vino|no ha venido)",
    ),
    "Store enquiry": (
        (
            r"(?:nearest|closest) (?:shop|store|branch)|store hours|opening hours|"
            r"store location|(?:horario|donde|cerca)\b.{0,30}\b(?:tienda|sucursal)|"
            r"tienda (?:fisica|mas cercana)"
        ),
    ),
    "Other request": (
        r"invoice|factura|vat receipt|receipt|discounts?|descuentos?|unsubscribe|promotions?",
        (
            r"(?:how much|what does|cuanto)\b.{0,40}\b(?:cost|cuesta|vale)|(?:return|"
            r"shipping) (?:fees?|costs?|charges?)"
        ),
    ),
}


@dataclass(frozen=True)
class Flag:
    issue: str
    team: str
    action: str
    evidence: str


OWNERS = {
    "Product safety": (
        "Product safety",
        "Stop standard return instructions. Escalate the safety report immediately.",
    ),
    "Payment issue": (
        "Payments",
        "Check the payment record and verify any disputed transactions.",
    ),
    "Account verification": (
        "Account support",
        "Verify the account owner before making changes or sharing details.",
    ),
    "Missing contents": (
        "Fulfilment",
        "Check the packing record and what arrived before offering a return.",
    ),
    "Delivery dispute": (
        "Carrier support",
        "Compare proof of delivery with the customer's report.",
    ),
    "Damaged item": (
        "Claims",
        "Check the condition and request evidence only if missing.",
    ),
    "Order change": (
        "Order support",
        "Check whether the requested change is still possible.",
    ),
    "Customer requested help": (
        "Customer support",
        "Pass the conversation to a person as requested.",
    ),
    "Return withdrawn": (
        "Returns",
        "Check the return status and confirm the customer's latest instruction.",
    ),
    "Refund or exchange": (
        "Returns",
        "Verify the refund or exchange request against the original order.",
    ),
    "Existing return": ("Returns", "Check the current return and label status."),
    "Pickup request": (
        "Carrier support",
        "Check collection options. No pickup has been booked.",
    ),
    "Store enquiry": ("Customer support", "Check the store location or opening hours."),
    "Other request": (
        "Customer support",
        "Handle the separate request before sending a standard reply.",
    ),
    "Conflicting orders": (
        "Order support",
        "Confirm one order reference before sharing details.",
    ),
    "Multiple requests": (
        "Customer support",
        "Check both the return and the tracking request.",
    ),
    "Unclear request": ("Customer support", "Clarify the request before replying."),
    "Unclear detail": (
        "Customer support",
        "Check the extra detail with the shopper before using a routine reply.",
    ),
}


def flag(issue, evidence):
    return Flag(issue, *OWNERS[issue], evidence[:160])


def match_intents(message):
    text = fold(message)
    matches = {}
    for label, patterns in (
        ("payment_problem", PAYMENT),
        ("damaged_item", HAZARD + DAMAGE),
        ("return_request", RETURN),
        ("delivery_status", TRACK),
    ):
        hit = first(text, patterns)
        if hit:
            matches[label] = hit
    return matches


UNRECOGNISED = (
    r"(?:unauthori[zs]ed|fraud\w*|did not authori[zs]e|didn't authori[zs]e|"
    r"never authori[zs]ed|no (?:he |hemos )?(?:autoriz\w*|autorice)|sin (?:mi )?autorizacion|"
    r"no reconozco (?:el|este) (?:pago|cargo))",
    r"(?:do not|don't|cannot|can't|never) (?:recogni[sz]e|remember|"
    r"approve\w*)\b.{0,35}\b(?:payment|transaction|charge|debit|purchase)",
    r"no reconozco\b.{0,30}\b(?:operacion|transaccion|cargo|pago)",
    r"no (?:he |hemos )?(?:hecho|hice|realizado|realice) (?:este |ese |el |ningun )?(?:pago|cargo|abono)",
)
MISSING_EMAIL = re.compile(
    r"(?:never|did not|didn't|haven't|have not) (?:received?|got|get) (?:a |the |any |"
    r"my )?(?:invoice|email|receipt|reply|response|refund|money|reimbursement)\b"
)
STOP_RETURN = words(
    r"cancel\w*|withdraw|revoke|undo|stop|no longer|ya no|anular|deshacer"
)


def inspect_request(message, matches):
    text = fold(message)
    flags = []

    def add(issue, evidence):
        if evidence and all(f.issue != issue for f in flags):
            flags.append(flag(issue, evidence))

    add("Product safety", first(text, HAZARD))
    add("Payment issue", first(text, UNRECOGNISED, check_negation=False))
    add("Payment issue", matches.get("payment_problem"))
    add("Account verification", first(text, ACCOUNT, check_negation=False))
    add("Missing contents", first(text, CONTENTS, check_negation=False))
    shipping = MISSING_EMAIL.sub("", text)
    add("Delivery dispute", first(shipping, NON_DELIVERY, check_negation=False))
    if not any(f.issue == "Product safety" for f in flags):
        add("Damaged item", matches.get("damaged_item"))
    add("Order change", first(text, CHANGE))
    withdrawal = first(text, WITHDRAW, check_negation=False)
    explicit = STOP_RETURN.search(withdrawal)
    if (
        "return_request" in matches
        or explicit
        or "delivery_status" not in matches
        and re.search(r"\b(?:return|devol\w*|keep|quedarmelo)\b", text)
    ):
        add("Return withdrawn", withdrawal)
    for issue, patterns in SPECIAL.items():
        add(issue, first(text, patterns, check_negation=issue == "Refund or exchange"))
    if {"return_request", "delivery_status"} <= matches.keys():
        add("Multiple requests", "Return and delivery status")
    return flags


DETAILS = re.compile(
    r"[.!?;,\n…—]+|\b(?:but|also|and|however|although|because|plus|except|yet again|"
    r"pero|también|y|aunque|porque|además|salvo|sin embargo)\b",
    re.I,
)
APPAREL_PURCHASE = re.compile(
    r"^(?:i (?:ordered|bought|purchased) (?:a pair of |a |an |some |the |these |this )?"
    r"(?:(?:black|white|red|blue|green|brown|grey|gray|pink|navy) )?"
    r"(?:boots|shoes|sneakers|trainers|jeans|pants|trousers|shirt|coat|jacket|dress|sweater)"
    r"|(?:yo )?(?:pedi|compre) (?:(?:un|una|unos|unas|el|la|los|las) )?"
    r"(?:botas|zapatos|zapatillas|vaqueros|pantalones|camisa|abrigo|chaqueta|vestido|jersey)"
    r"(?: (?:negr[oa]s?|blanc[oa]s?|roj[oa]s?|azul(?:es)?|verdes?|gris(?:es)?|rosas?))?)$"
)
ROUTINE = words(
    r"retur\w*|retr\w*|de[vbu]ol\w*|devuel\w*|back|de vuelta|mail them|ship it|post it|"
    r"track\w*|seguimiento|localizador|eta|cuanto le queda|"
    r"has it ship\w*|expected delivery|fecha de entrega|delivery date|me llega|"
    r"has .* arrived|my (?:parcel|order) is late|pedido .* retraso|"
    r"too (?:long|big|small|narrow|wide|large|short|tight|loose)|fit\w*|wrong size|size is wrong|"
    r"me (?:van?|quedan?|vienen?) (?:muy |demasiado |algo |un poco |bastante )?(?:grandes?|enormes?|pequen\w*|mal|bien|"
    r"(?:larg|cort|anch|estrech|apretad|suelt)[oa]s?)|talla|"
    r"me aprietan?|demasiado (?:grandes?|pequen[oa]s?|(?:cort|larg|anch|estrech)[oa]s?)|"
    r"(?:ordered|picked|bought) (?:a |an )?(?:small|medium|large|xl|size [0-9]+)|"
    r"bunch\w* up|waist|a little short|loose at|centimetros|cintura|"
    r"not my (?:colour|color|style|size)|don't like|no me (?:convence|gusta)|"
    r"(?:un)?worn|(?:no )?(?:l[ao]s? )?(?:he |han )?usad[oa]s?|unopened|unused|sealed|original packaging|still in .*packaging|"
    r"sin usar|sin estrenar|precintad\w*|embalaje original|en (?:buen|perfecto) estado|"
    r"(?:tried|try) (?:it |them |these |the [a-z]+ )?on(?: indoors| at home)?$|"
    r"(?:ordered|chose|picked|bought) (?:a |one |two )?sizes? (?:up|down)(?: by accident)?$|"
    r"etiqueta (?:sigue )?(?:puesta|pegada|original)|tags? (?:(?:is|are) )?(?:still )?(?:on|attached)|"
    r"still new|never (?:wore|used|opened)|days (?:do i have|left)|time (?:do )?i have left|return window|plazo de devolucion|"
    r"(?:cuanto tiempo|cuantos dias) (?:tengo|me quedan?)|"
    r"perfect condition|good condition|brand new|undamaged"
)
CONVERSATION = words(
    r"(?:thank\w*|gracias) (?:you )?(?:for|por) (?:the|your|tu|la) (?:help|ayuda)|"
    r"no se como(?: hacerlo)?|thank\w*|gracias|hi|hey|hello|ok|okay|yes|yep|no|please|pls|por favor|hola|"
    r"buenas?|buenos|dias|tardes|oye|dear|team|help|sorry|sorry about that|"
    r"what (?:do|should|can) i do|wht do i do|how (?:do|can) i do (?:it|that)|se puede|como lo hago|que hago|"
    r"can you help(?: me)?|me puedes ayudar|me ayud\w*|any news|any update\w*|thanks a lot|thank you|"
    r"como puedo hacerlo"
)
REFERENCE_DETAIL = words(
    r"(?:order|confirmation|reference|numero|pedido|confirmacion) (?:number|email|reference)|"
    r"(?:lost|deleted|forgot\w*|can't find|cannot find|no longer have|perdi\w*|no tengo|no encuentro)\b"
    r".{0,45}\b(?:number|order|reference|email|numero|pedido|correo)|(?:i |lo )?found it"
)
REASSURANCE = words(
    r"(?:no|without) (?:visible |any )?(?:damage|faults?|defects?)|"
    r"(?:sin|no (?:hay|tienen?|veo)) (?:ningun )?(?:danos?|fallos?|defectos?)|"
    r"(?:esta|estan) intact[oa]s?|no (?:es|son) (?:un |una )?(?:defecto|fallo|tara)s?|"
    r"no (?:esta|estan|llegaron|vinieron) (?:danad|rot|defectuos)[oa]s?|"
    r"no (?:me )?(?:han |he |habian )?(?:cobrado|cobraron|facturado) dos veces|"
    r"(?:hasn't|haven't|didn't|not) (?:ever )?(?:split|cracked|snapped|torn)|"
    r"(?:not|isn't) (?:for me|my style|my thing)|no (?:esta|vino|llego) danad\w*|"
    r"(?:nothing|not|isn't|aren't|wasn't|weren't|was not|is not|no)\b.{0,20}\b(?:wrong|defective|broke|"
    r"damaged|broken|charged twice|billed twice|faulty|roto|rota|duplicado)|"
    r"(?:don't|do not|no longer) (?:want|need) (?:a |an )?(?:refund|exchange)|"
    r"(?:payment|pago) (?:went through|was successful|correcto)|"
    r"(?:address|direccion) (?:has not changed|hasn't changed|no ha cambiado)|"
    r"(?:it|item|package|product) is fine|snapped a photo"
)


OWNERSHIP = words(
    r"(?:order|purchase|return|tracking|account)\b.{0,45}\b(?:belongs to|on behalf of|"
    r"for (?:my|our) (?:friend|neighbou?r|flatmate|colleague|sister|brother|"
    r"parent\w*|wife|husband|partner))|"
    r"(?:\w+'s|someone else's|somebody else's) (?:order|purchase|account|parcel)|"
    r"(?:friend|family|sister|brother|mother|father|wife|husband|partner|they) (?:bought|paid for|ordered)|"
    r"(?:pedido|compra|devolucion|cuenta|envio)\b.{0,40}\b(?:es )?de (?:otra persona|"
    r"(?:un|una|mi) (?:amig\w*|vecin\w*|familiar|herman\w*|madre|padre|pareja|compan\w*))|"
    r"(?:soy|escribo en nombre de) (?:una? |el |la )?(?:vecin\w*|familiar|herman\w*|madre|padre|pareja|amig\w*)"
)


UNCERTAIN_RISK = words(
    r"(?:not sure|unsure|not saying|not certain|(?:can't|cannot) (?:confirm|tell|say)|"
    r"don't know|no (?:se (?:si|como|que)|estoy segur[oa]|puedo (?:confirmar|decir)))"
    r"\b[^.!?;\n]{0,48}\b(?:damag\w*|broken|fault\w*|split|charg\w*|billed|pay\w*|"
    r"rot[oa]s?|danad\w*|defect\w*|cobr\w*|pago\w*|cargo\w*)"
)


def extra_detail(message):
    doubtful = UNCERTAIN_RISK.search(fold(message))
    if doubtful:
        return doubtful.group()
    parts = [
        part.strip(" \t¿¡:'\"")
        for part in DETAILS.split(message)
        if part.strip(" \t¿¡:'\"")
    ]
    if len(parts) < 2:
        return ""
    if len(parts) > 24:
        return "Several statements need an operator to review them together."
    for original in parts:
        text = fold(original)
        if ORDER_PATTERN.search(text) and not re.search(
            r"\w",
            words(
                r"it|is|the|my|reference|order|number|this|mi|este|pedido|numero|el|es"
            ).sub("", ORDER_PATTERN.sub("", text)),
        ):
            continue
        if APPAREL_PURCHASE.fullmatch(text):
            continue
        if first(text, TRACK, check_negation=False) or any(
            pattern.search(text)
            for pattern in (ROUTINE, REFERENCE_DETAIL, REASSURANCE, PART_OK)
        ):
            continue
        remaining = CONVERSATION.sub("", text)
        if not re.search(r"\w", remaining):
            continue
        if words(
            r"solo|just|only|aun|yet|ahora|right now|finally|this one|again"
        ).fullmatch(remaining.strip()):
            continue
        return original
    return ""
