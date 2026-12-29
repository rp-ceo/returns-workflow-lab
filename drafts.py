import re

from signals import fold


def request_reference(language, message=""):
    lost = re.search(
        (
            r"\b(?:lost|deleted|can't find|cannot find|no longer have|perdi\w*|no (?:tengo|"
            r"encuentro)|borre)\b"
        ),
        fold(message),
    )
    if language == "es":
        if lost:
            return (
                "Si no encuentras el número, dime qué compraste y la fecha aproximada de "
                "compra. El equipo podrá buscar el pedido y verificar tus datos."
            )
        return "¿Me pasas el número del pedido? Aparece en el correo de confirmación de compra."
    if lost:
        return (
            "If you can't find the order number, what did you buy and roughly when? Our "
            "team can look up the order and verify your details."
        )
    return "Could you send the order number from your confirmation email?"


def tracking_update(order, language, message=""):
    reference = order["order_id"]
    tracking = order["tracking_reference"]
    transit = order["status"] == "in_transit"
    wants_link = re.search(r"\b(?:link|url|enlace)\b", fold(message))
    if language == "es":
        text = f"El pedido {reference} figura como {'en tránsito' if transit else 'entregado'}. "
        if transit:
            text += "Aún no hay una fecha de entrega confirmada. "
        if wants_link:
            text += "No tengo un enlace directo. "
        return text + f"Tu número de seguimiento es {tracking}."
    text = f"Order {reference} is marked as {order['status'].replace('_',' ')}. "
    if transit:
        text += "There's no confirmed delivery date yet. "
    if wants_link:
        text += "I don't have a direct link. "
    return text + f"Your tracking reference is {tracking}."


def return_details(message):
    text = fold(message)
    item = re.search(
        (
            r"\b(?:shoes?|jeans|shirt|jacket|trousers|sweater|coat|shorts|belt|scarf|socks?|"
            r"jumper|boots?|skirt|dress|bag|chaqueta|zapatos?|vaqueros|camisa|pantalon\w*|"
            r"abrigo|bufanda|cinturon|falda|botas|vestido|bolso|jersey)\b"
        ),
        text,
    )
    condition = re.search(
        (
            r"\b(?:sealed|unused|unworn|unopened|never wore|original packaging|"
            r"still packaged|sin usar|sin estrenar|precintad\w*|embalaje original)\b"
        ),
        text,
    )
    return bool(item), bool(condition)


def return_instructions(reference, language, message=""):
    item, condition = return_details(message)
    if language == "es":
        intro = f"El pedido {reference} sigue dentro del plazo de devolución. "
        if item and condition:
            return intro + (
                "Gracias por confirmar el artículo y su estado. Revisaremos los datos antes de "
                "enviarte las instrucciones."
            )
        if item:
            return (
                intro
                + "¿En qué estado está el artículo? Con ese dato podremos indicarte cómo enviarlo."
            )
        if condition:
            return intro + "¿Qué artículo quieres devolver?"
        return intro + "¿Qué artículo quieres devolver y en qué estado está?"
    intro = f"Order {reference} is within the return window. "
    if item and condition:
        return intro + (
            "Thanks for confirming the item and its condition. We'll check those details "
            "before sending return instructions."
        )
    if item:
        return (
            intro
            + "What condition is the item in? With that detail we can explain how to send it back."
        )
    if condition:
        return intro + "Which item would you like to return?"
    return intro + "Which item would you like to return, and what condition is it in?"
