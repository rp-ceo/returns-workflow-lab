"""Response templates. The classifier never writes customer-facing replies."""


def request_reference(language):
    if language == "es":
        return (
            "Por favor, envíanos el número de pedido para que podamos revisar "
            "tu solicitud."
        )
    return "Please share your order reference so we can check your request."


def tracking_update(order, language):
    reference = order["order_id"]
    tracking = order["tracking_reference"]
    if language == "es":
        status = "en tránsito" if order["status"] == "in_transit" else "entregado"
        return (
            f"El pedido {reference} figura como {status}. "
            f"Tu número de seguimiento es {tracking}."
        )
    status = order["status"].replace("_", " ")
    return f"Order {reference} is marked as {status}. Your tracking reference is {tracking}."


def return_instructions(reference, language):
    if language == "es":
        return (
            f"El pedido {reference} sigue dentro del plazo de devolución. "
            "¿Puedes confirmar qué artículo quieres devolver y en qué estado está? "
            "Con esos datos te indicaremos cómo enviarlo."
        )
    return (
        f"Order {reference} is within the return window. "
        "Could you confirm which item you're returning and what condition it's in? "
        "We can then send you the next steps."
    )
