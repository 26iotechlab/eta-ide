import os, sys
sys.path.insert(0, os.getcwd())
from lru import LRUCache
c = LRUCache(2)
c.put("a", 1); c.put("b", 2)
assert c.get("a") == 1
c.put("c", 3)
assert c.get("b") is None and c.get("a") == 1 and c.get("c") == 3
d = LRUCache(2)
d.put("a", 1); d.put("b", 2); d.put("a", 10)
d.put("c", 3)
assert d.get("b") is None and d.get("a") == 10
assert d.get("zzz", "none") == "none"
e = LRUCache(1)
e.put("x", 1); e.put("y", 2)
assert e.get("x") is None and e.get("y") == 2
