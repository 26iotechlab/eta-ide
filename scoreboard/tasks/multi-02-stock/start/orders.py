from inventory import Inventory


def place_order(inventory, sku, qty):
    if qty <= 0:
        raise ValueError("qty must be positive")
    return {"sku": sku, "qty": qty, "status": "placed"}
