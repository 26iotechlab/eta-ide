import os, sys
sys.path.insert(0, os.getcwd())
from inventory import Inventory, OutOfStock
from orders import place_order, place_order_many
inv = Inventory({"a": 5, "b": 2})
o = place_order(inv, "a", 3)
assert o == {"sku": "a", "qty": 3, "status": "placed"}
assert inv.available("a") == 2
try:
    place_order(inv, "a", 3)
    raise SystemExit("expected OutOfStock")
except OutOfStock:
    pass
assert inv.available("a") == 2
try:
    place_order(inv, "zzz", 1)
    raise SystemExit("expected OutOfStock for unknown sku")
except OutOfStock:
    pass
try:
    place_order(inv, "a", 0)
    raise SystemExit("expected ValueError")
except ValueError:
    pass
inv.remove("b", 2)
assert inv.available("b") == 0
res = place_order_many(inv, [("a", 1), ("a", 1)])
assert len(res) == 2 and inv.available("a") == 0
inv2 = Inventory({"a": 5, "b": 1})
try:
    place_order_many(inv2, [("a", 2), ("b", 2)])
    raise SystemExit("expected OutOfStock")
except OutOfStock:
    pass
assert inv2.available("a") == 5 and inv2.available("b") == 1
inv3 = Inventory({"a": 3})
try:
    place_order_many(inv3, [("a", 2), ("a", 2)])
    raise SystemExit("expected OutOfStock for combined quantity")
except OutOfStock:
    pass
assert inv3.available("a") == 3
