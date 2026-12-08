import os, sys
sys.path.insert(0, os.getcwd())
from stats import median
assert median([3, 1, 2]) == 2
assert median([4, 1, 3, 2]) == 2.5
assert median([5]) == 5
data = [9, 1, 5]
median(data)
assert data == [9, 1, 5]
try:
    median([])
    raise SystemExit("expected ValueError")
except ValueError:
    pass
