import os, sys
sys.path.insert(0, os.getcwd())
import re
import orders
from orders import Status, next_status, can_cancel, label
assert Status.PENDING == "pending" and Status.PAID == "paid" and Status.SHIPPED == "shipped"
assert next_status("pending") == "paid" and next_status(Status.PAID) is Status.SHIPPED
assert next_status("shipped") == "shipped"
assert isinstance(next_status("pending"), Status)
assert can_cancel("pending") and can_cancel(Status.PAID) and not can_cancel("shipped")
assert label("pending") == "Waiting for payment" and label(Status.PAID) == "Paid" and label("shipped") == "On its way"
for fn in (next_status, can_cancel, label):
    try:
        fn("lost")
        raise SystemExit("expected ValueError")
    except ValueError:
        pass
src = open("orders.py").read()
for word in ("pending", "paid", "shipped"):
    n = len(re.findall(r"[\"']" + word + r"[\"']", src))
    assert n <= 1, word + " appears " + str(n) + " times"
