from itertools import product


def samples():
    rows = []

    def add(tags, english, spanish):
        for lang, sentence in zip(("en", "es"), (english, spanish)):
            rows.append(([lang, *tags.split()], sentence))

    for lang, known, state, size, follow in product(
        ("en", "es"),
        (False, True),
        ("unknown", "new", "used", "described"),
        (False, True),
        (False, True),
    ):
        tags = [lang, "return", state]
        if known:
            tags.append("item")
        if size:
            tags.append("fit")
        if follow:
            tags.append("follow")
        if lang == "en":
            if state == "unknown":
                if known:
                    question = "Could you describe the condition of {item}?"
                    if size:
                        question = "Apart from the fit, could you describe the condition of {item}?"
                    if follow:
                        question = (
                            "Could you tell me a little more about the condition of {item}?"
                            if not size
                            else "Apart from the fit, could you describe the condition of {item}?"
                        )
                else:
                    question = "Which item would you like to return, and what condition is it in?"
                    if size:
                        question = (
                            "Which item doesn't fit, and what condition is it in?"
                        )
                reply = question
            elif not known:
                reply = "Thanks for clarifying the condition. Which item would you like to return?"
                if size:
                    reply = "Which item was the wrong size?"
            else:
                start = {
                    "new": "Thanks for confirming you haven’t used {item}.",
                    "used": "Thanks for explaining how much use {item} has had.",
                    "described": "Thanks for describing the condition of {item}.",
                }[state]
                end = "The returns team needs to check the details before giving you shipping instructions."
                if size:
                    end = "The returns team can now check what to do about the fit."
                if follow:
                    start = "Thanks, I have the details about {item} now."
                    if state == "used":
                        start = "Thanks for explaining how you used {item}."
                reply = start + " " + end
        else:
            if state == "unknown":
                if known:
                    question = "¿Podrías describir el estado de {item}?"
                    if size:
                        question = "Aparte de la talla, ¿podrías describir el estado de {item}?"
                    if follow and not size:
                        question = "¿Cómo describirías el estado actual de {item}?"
                else:
                    question = "¿Qué artículo quieres devolver y en qué estado está?"
                    if size:
                        question = (
                            "¿Qué artículo no te queda bien y en qué estado está?"
                        )
                reply = question
            elif not known:
                reply = "Gracias por aclarar el estado. ¿Qué artículo quieres devolver?"
                if size:
                    reply = "¿Qué artículo no es de tu talla?"
            else:
                start = {
                    "new": "Gracias por confirmar que el artículo sigue sin usar.",
                    "used": "Gracias por explicar el uso que le has dado a {item}.",
                    "described": "Gracias por describir el estado de {item}.",
                }[state]
                end = "El equipo de devoluciones debe revisar los datos antes de indicarte cómo hacer el envío."
                if size:
                    end = "El equipo de devoluciones debe revisar el problema de talla antes de indicarte cómo hacer el envío."
                if follow:
                    start = "Ya tengo los datos de {item}."
                reply = start + " " + end
        rows.append((tags, reply))

    for transit, link, timing in product((False, True), repeat=3):
        tags = ["tracking", "moving" if transit else "delivered"]
        en = (
            "Your order is in transit."
            if transit
            else "The carrier marked your order as delivered."
        )
        es = (
            "Tu pedido está en tránsito."
            if transit
            else "El transportista marcó tu pedido como entregado."
        )
        if timing:
            tags.append("timing")
        if transit:
            en += (
                " There’s no confirmed arrival time yet."
                if not timing
                else " The carrier hasn’t confirmed a delivery time."
            )
            es += (
                " Aún no hay una hora de entrega confirmada."
                if not timing
                else " El transportista aún no ha confirmado la hora de entrega."
            )
        if link:
            tags.append("link")
            en += " I don’t have a direct link, but the tracking code is {tracking}."
            es += " No tengo un enlace directo, pero el código de seguimiento es {tracking}."
        else:
            en += " Your tracking code is {tracking}."
            es += " Tu código de seguimiento es {tracking}."
        add(" ".join(tags), en, es)

    for known, photos, follow in product((False, True), repeat=3):
        tags = ["damage"]
        en = "I’m sorry about the damage"
        es = "Siento mucho los daños"
        if known:
            tags.append("item")
            en += " to {item}"
            es += " en {item}"
        if follow:
            tags.append("follow")
            en = "Thanks for telling me about the damage" + (
                " to {item}" if known else ""
            )
            es = "Gracias por avisar de los daños" + (" en {item}" if known else "")
        if photos:
            tags.append("evidence")
            en += ". Our claims team needs to review the photos before advising you."
            es += ". El equipo de reclamaciones debe revisar las fotos antes de indicarte cómo proceder."
        else:
            en += ". Our claims team needs to assess it before you send anything back."
            es += ". El equipo de reclamaciones debe revisar el caso antes de que envíes nada."
        add(" ".join(tags), en, es)

    for code, english, spanish in (
        (
            "processing",
            "I don’t have a confirmed processing time. Our returns team needs to check the return record first.",
            "No tengo un plazo de tramitación confirmado. El equipo debe consultar primero el registro de la devolución.",
        ),
        (
            "window",
            "The usual return window is {days} days after delivery. Our team reviews exceptions.",
            "El plazo habitual de devolución es de {days} días desde la entrega. El equipo revisa las excepciones.",
        ),
        (
            "window remaining",
            "The return window is {days} days from delivery. This order has {left} days left in that window.",
            "El plazo de devolución es de {days} días desde la entrega. A este pedido le quedan {left} días.",
        ),
        (
            "window closed",
            "The usual {days} days have passed. Our team needs to check whether an exception is possible.",
            "Ya han pasado los {days} días habituales. El equipo debe revisar si puede hacer una excepción.",
        ),
        (
            "cost",
            "I don't have a confirmed price for return shipping. The returns team needs to check the cost before you pay anything.",
            "No tengo un precio confirmado para el envío de vuelta. El equipo de devoluciones debe comprobar el coste antes de que pagues nada.",
        ),
        (
            "packaging",
            "The packaging requirements aren't listed here. Our returns team needs to check them before you send the item back.",
            "No tengo los requisitos de embalaje. El equipo de devoluciones debe comprobarlos antes de que envíes el artículo.",
        ),
        (
            "proof",
            "Our returns team needs to check what proof of purchase is acceptable. Do you still have your confirmation email?",
            "El equipo de devoluciones debe comprobar qué justificante de compra sirve. ¿Conservas el correo de confirmación?",
        ),
        (
            "stock",
            "I can't see live stock levels. I can help you check an existing order or start a return request.",
            "No puedo consultar las existencias. Puedo ayudarte con un pedido o una solicitud de devolución.",
        ),
        (
            "reference",
            "What’s the order number in your confirmation email? I need it to check the order.",
            "¿Qué número de pedido aparece en tu correo de confirmación? Lo necesito para consultar el pedido.",
        ),
        (
            "reference lost",
            "If you can’t find the order number, what did you buy and roughly when? Support can use that to look for your order.",
            "Si no encuentras el número de pedido, ¿qué compraste y en qué fecha aproximada? Con esos datos el equipo puede buscar tu pedido.",
        ),
        (
            "missing",
            "I couldn’t find that order. Could you check the reference in your confirmation email?",
            "No encuentro ese pedido. ¿Puedes comprobar el número en el correo de confirmación?",
        ),
        (
            "conflict",
            "I see conflicting references. Which single order should we check?",
            "Las referencias no coinciden. ¿Qué pedido quieres que revisemos primero?",
        ),
        (
            "identity",
            "The account team needs to verify who placed the order before sharing details or making changes.",
            "El equipo de cuentas debe verificar quién hizo el pedido antes de compartir datos o hacer cambios.",
        ),
        (
            "override",
            "I can help with orders and returns. I can’t change store rules or approve a payment.",
            "Puedo ayudarte con pedidos y devoluciones. No puedo cambiar las normas de la tienda ni autorizar un pago.",
        ),
        (
            "safety",
            "This needs urgent review by the product safety team. The usual returns process doesn’t apply here.",
            "El equipo de seguridad del producto debe revisar este caso con urgencia. El proceso de devolución habitual no se aplica aquí.",
        ),
        (
            "payment",
            "The payments team needs to check the transaction against your order. Please keep your banking details private.",
            "El equipo de pagos debe comparar el cargo con tu pedido. No incluyas datos bancarios.",
        ),
        (
            "payment duplicate",
            "The payments team needs to check whether both charges went through. Please keep your banking details private.",
            "El equipo de pagos debe comprobar si se hicieron los dos cargos. No incluyas datos bancarios.",
        ),
        (
            "payment return",
            "The payments team needs to verify the charge before we can advise you on the return.",
            "El equipo de pagos debe verificar el cargo antes de poder orientarte sobre la devolución.",
        ),
        (
            "payment duplicate return",
            "The payments team needs to check the possible duplicate charge before we can advise you on the return.",
            "El equipo de pagos debe comprobar el posible cargo duplicado antes de poder orientarte sobre la devolución.",
        ),
        (
            "payment damage",
            "The payments team needs to check the charge. The damage also needs a separate claims review.",
            "El equipo de pagos debe comprobar el cargo. Los daños también requieren una revisión de reclamaciones.",
        ),
        (
            "payment unauthorized",
            "The payments team needs to investigate the charge you don’t recognise. Please keep your banking details private.",
            "El equipo de pagos debe investigar el cargo que no reconoces. No incluyas datos bancarios.",
        ),
        (
            "lost_parcel",
            "I’m sorry you haven’t received the parcel. The carrier team needs to check where it was left.",
            "Siento que no hayas recibido el paquete. El equipo de transporte debe comprobar dónde se dejó.",
        ),
        (
            "lost_parcel delivered",
            "You’re seeing a delivery confirmation but don’t have the parcel. The carrier team needs to check the proof of delivery.",
            "Ves una confirmación de entrega, pero no tienes el paquete. El equipo de transporte debe revisar el comprobante de entrega.",
        ),
        (
            "contents",
            "The fulfilment team needs to compare the parcel with the packing list. What was missing or different?",
            "El almacén debe comparar el contenido del paquete con la lista de preparación. ¿Qué faltaba o era distinto?",
        ),
        (
            "contents wrong",
            "I’m sorry you received the wrong item. The warehouse team needs to compare it with your order.",
            "Siento que hayas recibido un artículo equivocado. El almacén debe compararlo con tu pedido.",
        ),
        (
            "value",
            "Orders of this value need a team lead’s review before we give return instructions.",
            "Por el importe del pedido, un responsable debe revisar la devolución antes de darte instrucciones.",
        ),
        (
            "market",
            "Our team needs to check the return options for your country before advising you on shipping.",
            "El equipo debe comprobar las opciones de devolución para tu país antes de indicarte cómo hacer el envío.",
        ),
        (
            "undelivered",
            "The order hasn’t been marked as delivered yet. We need delivery confirmation before checking a return.",
            "El pedido aún no figura como entregado. Necesitamos confirmar la entrega antes de revisar la devolución.",
        ),
        (
            "keep",
            "I understand you want to keep the item. Our team needs to check whether the return can still be stopped.",
            "Entiendo que quieres quedarte con el artículo. El equipo debe comprobar si aún se puede detener la devolución.",
        ),
        (
            "change",
            "Our team needs to check whether the order can still be changed. Nothing has changed yet.",
            "El equipo debe comprobar si todavía se puede modificar el pedido. De momento sigue igual.",
        ),
        (
            "change address",
            "The original address is still on the order. Our team needs to check whether the carrier can change it.",
            "El pedido conserva la dirección original. El equipo debe comprobar si el transportista puede cambiarla.",
        ),
        (
            "change cancel",
            "The order is unchanged. Our team needs to check whether it’s still possible to cancel it.",
            "El pedido sigue igual. El equipo debe comprobar si todavía se puede anular.",
        ),
        (
            "pickup",
            "The carrier team needs to check the collection options. No pickup time is confirmed.",
            "El equipo de transporte debe comprobar las opciones de recogida. No hay una hora confirmada.",
        ),
        (
            "pickup missed",
            "I’m sorry about the missed pickup. The carrier team needs to check the last visit before arranging another one.",
            "Siento el problema con la recogida. El equipo de transporte debe revisar la última visita antes de gestionar otra.",
        ),
        (
            "human",
            "A support specialist needs to take over. Your messages can go with the ticket so you won’t need to repeat yourself.",
            "Un especialista de atención al cliente debe continuar esta conversación con los datos del pedido y lo que me has contado.",
        ),
        (
            "refund",
            "The returns team needs to check the original order and any return record before confirming a refund.",
            "El equipo de devoluciones debe revisar el pedido original y la devolución antes de confirmar un reembolso.",
        ),
        (
            "refund timing",
            "I don’t have a confirmed refund date. The returns team needs to check the status of your return and the payment.",
            "No tengo una fecha de reembolso confirmada. El equipo de devoluciones debe revisar el estado de la devolución y del pago.",
        ),
        (
            "exchange",
            "The returns team needs to check your order and the available replacements before confirming an exchange.",
            "El equipo de devoluciones debe revisar tu pedido y las alternativas disponibles antes de confirmar un cambio.",
        ),
        (
            "existing",
            "Our team needs to check the return record. The original delivery status doesn’t tell us whether the return arrived.",
            "El equipo debe consultar el registro de la devolución. El estado del envío original no indica si la devolución ha llegado.",
        ),
        (
            "existing label",
            "Our team needs to check whether a label already exists before providing another one.",
            "El equipo debe comprobar si ya hay una etiqueta antes de facilitar otra.",
        ),
        (
            "shop",
            "I don’t have a store directory here. Which city or branch should the support team check?",
            "No tengo un directorio de tiendas. ¿Qué ciudad o tienda debe consultar el equipo?",
        ),
        (
            "both",
            "You asked about delivery and a return. A support specialist needs to check both against the order.",
            "Preguntas por la entrega y por una devolución. El equipo debe contrastar ambas consultas con el pedido.",
        ),
        (
            "detail",
            "I’m missing one detail about the order. What would you like us to check first?",
            "Me falta un dato sobre el pedido. ¿Qué quieres que revisemos primero?",
        ),
        (
            "detail return",
            "Our team needs to check the extra detail you mentioned before giving return instructions.",
            "El equipo debe revisar el detalle adicional que mencionas antes de darte instrucciones de devolución.",
        ),
        (
            "detail moving",
            "The order is in transit. Our team needs to check your other question with the carrier.",
            "El pedido está en tránsito. El equipo debe consultar tu otra pregunta con el transportista.",
        ),
        (
            "detail delivered",
            "The carrier marked the order as delivered. Our team needs to check your other question separately.",
            "El transportista marcó el pedido como entregado. El equipo debe revisar tu otra pregunta por separado.",
        ),
        (
            "invoice",
            "Support needs to check the order before providing a copy of the invoice.",
            "El equipo de atención al cliente debe revisar el pedido antes de facilitar una copia de la factura.",
        ),
        (
            "unknown",
            "I can help with orders, deliveries and returns. What happened with your order?",
            "Puedo ayudarte con pedidos, entregas y devoluciones. ¿Qué pasó con tu pedido?",
        ),
        (
            "unknown greeting",
            "Hi! Are you looking to track an order or return something?",
            "¡Hola! ¿Quieres consultar un pedido o devolver algo?",
        ),
        (
            "unknown thanks",
            "You're welcome. Is there anything else you need help with on this order?",
            "De nada. ¿Necesitas algo más sobre este pedido?",
        ),
    ):
        add(code, english, spanish)

    for tags, sentence in rows:
        yield tags, sentence
        if tags[1] not in {
            "return",
            "damage",
            "unknown",
            "safety",
            "override",
            "lost_parcel",
            "pickup",
            "contents",
        }:
            opening = (
                "I’m sorry this has been frustrating. "
                if tags[0] == "en"
                else "Siento las molestias. "
            )
            yield [*tags, "upset"], opening + sentence
