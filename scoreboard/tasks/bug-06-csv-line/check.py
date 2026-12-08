import os, sys
sys.path.insert(0, os.getcwd())
from csvline import parse_line
assert parse_line("a, b ,c") == ["a", "b", "c"]
assert parse_line('"a,b",c') == ["a,b", "c"]
assert parse_line('"say ""hi""",x') == ['say "hi"', "x"]
assert parse_line("") == [""]
assert parse_line("x,,y") == ["x", "", "y"]
