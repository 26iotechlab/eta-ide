import os, sys
sys.path.insert(0, os.getcwd())
import os, tempfile
from cli import run
d = tempfile.mkdtemp()
p = os.path.join(d, "todo.json")
assert run([], p) == "usage: add TEXT | list | done ID"
assert run(["list"], p) == "(nothing to do)"
assert run(["add", "milk"], p) == "added"
assert run(["add", "fresh", "eggs"], p) == "added"
assert run(["list"], p) == "1. [ ] milk\n2. [ ] fresh eggs"
assert run(["done", "2"], p) == "done: fresh eggs"
assert run(["list"], p) == "1. [ ] milk\n2. [x] fresh eggs"
assert run(["done", "7"], p) == "no such item: 7"
assert run(["done", "abc"], p) == "no such item: abc"
assert run(["done"], p) == "no such item: "
assert run(["bogus"], p) == "unknown command: bogus"
