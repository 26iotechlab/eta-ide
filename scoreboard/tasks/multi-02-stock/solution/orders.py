from inventory import Inventory, OutOfStock


def place_order(inventory, sku, qty):
    if qty <= 0:
        raise ValueError("qty must be positive")
    inventory.remove(sku, qty)
    return {"sku": sku, "qty": qty, "status": "placed"}


def place_order_many(inventory, items):
    needed = {}
    for sku, qty in items:
        if qty <= 0:
            raise ValueError("qty must be positive")
        needed[sku] = needed.get(sku, 0) + qty
    for sku, qty in needed.items():
        if inventory.available(sku) < qty:
            raise OutOfStock("not enough " + str(sku))
    return [place_order(inventory, sku, qty) for sku, qty in items]
