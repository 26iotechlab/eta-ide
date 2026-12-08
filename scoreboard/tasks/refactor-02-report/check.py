import os, sys
sys.path.insert(0, os.getcwd())
import ast
import report
raw = "apple, 3, 0.5\npear,10,1.25\n kiwi ,1,19.99\n"
expected = "\n".join([
    "%-10s %3d x %7.2f = %8.2f" % ("apple", 3, 0.5, 1.5),
    "%-10s %3d x %7.2f = %8.2f" % ("pear", 10, 1.25, 12.5),
    "%-10s %3d x %7.2f = %8.2f" % ("kiwi", 1, 19.99, 19.99),
    "-" * 36,
    "items: 14  total: 33.99",
])
assert report.build_report(raw) == expected
rows = report.parse_rows(raw)
assert rows == [("apple", 3, 0.5), ("pear", 10, 1.25), ("kiwi", 1, 19.99)], rows
count, total = report.compute_totals(rows)
assert count == 14 and abs(total - 33.99) < 1e-9
assert report.format_report(rows, count, total) == expected
tree = ast.parse(open("report.py").read())
fn = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "build_report"][0]
called = {c.func.id for c in ast.walk(fn) if isinstance(c, ast.Call) and isinstance(c.func, ast.Name)}
assert {"parse_rows", "compute_totals", "format_report"} <= called, called
