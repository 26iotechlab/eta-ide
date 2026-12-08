import os, sys
sys.path.insert(0, os.getcwd())
from temp import convert
def near(a, b):
    return abs(a - b) < 1e-9
assert near(convert(100, "C", "F"), 212)
assert near(convert(32, "F", "C"), 0)
assert near(convert(0, "C", "K"), 273.15)
assert near(convert(273.15, "K", "C"), 0)
assert near(convert(212, "F", "K"), 373.15)
assert near(convert(373.15, "K", "F"), 212)
assert convert(5, "K", "K") == 5
for a, b in (("X", "C"), ("C", "X"), ("X", "X")):
    try:
        convert(1, a, b)
        raise SystemExit("expected ValueError")
    except ValueError:
        pass
