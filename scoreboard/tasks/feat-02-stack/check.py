import os, sys
sys.path.insert(0, os.getcwd())
from stack import Stack
s = Stack()
assert s.is_empty() and len(s) == 0
s.push(1); s.push(2)
assert s.peek() == 2 and len(s) == 2 and not s.is_empty()
assert s.pop() == 2 and s.pop() == 1
for fn in (s.pop, s.peek):
    try:
        fn()
        raise SystemExit("expected IndexError")
    except IndexError as e:
        assert str(e) == "stack is empty", str(e)
