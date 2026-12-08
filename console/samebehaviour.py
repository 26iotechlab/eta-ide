# SAME1 (2026-12-08 real run, task 06): a refactor changed the results of calculate_shipping in 328 of 1538 cases and nothing noticed.
# This script calls the public top-level functions of one Python file with many generated arguments, on the OLD code and on the NEW code,
# so plain code can compare the results. Two modes:
#   plan <old_file> <calls_out.json>          make the list of calls from the OLD source (argument kinds guessed from how each parameter is used)
#   run  <project_dir> <rel_file> <calls.json> call each function in that copy of the project; print one JSON list of normalized results
# Only plain JSON values are passed (numbers, strings, booleans, None). An exception counts as its type name only.
import ast, contextlib, importlib.util, io, json, os, random, re, sys

PER_FUNC = 300


def literals(tree):
    nums, strs = set(), set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant):
            v = n.value
            if isinstance(v, bool) or v is None:
                continue
            if isinstance(v, (int, float)) and abs(v) < 1e9:
                nums.add(v)
            elif isinstance(v, str) and 0 < len(v) <= 30 and "\n" not in v:
                strs.add(v)
    return nums, strs


def param_kinds(func):
    # "num", "str", "bool" or "any", from annotations, defaults and how the parameter is used in the body
    names = [p.arg for p in func.args.args]
    kinds = {p: set() for p in names}
    for p in func.args.args:
        ann = getattr(p.annotation, "id", None)
        if ann in ("int", "float"): kinds[p.arg].add("num")
        elif ann == "str": kinds[p.arg].add("str")
        elif ann == "bool": kinds[p.arg].add("bool")
    defs = func.args.defaults
    for p, d in zip(names[len(names) - len(defs):], defs):
        if isinstance(d, ast.Constant):
            if isinstance(d.value, bool): kinds[p].add("bool")
            elif isinstance(d.value, (int, float)): kinds[p].add("num")
            elif isinstance(d.value, str): kinds[p].add("str")
    for n in ast.walk(func):
        if isinstance(n, ast.Compare):
            sides = [n.left] + list(n.comparators)
            for s in sides:
                if isinstance(s, ast.Name) and s.id in kinds:
                    for o in sides:
                        if isinstance(o, ast.Constant) and isinstance(o.value, str): kinds[s.id].add("str")
                        elif isinstance(o, ast.Constant) and isinstance(o.value, (int, float)) and not isinstance(o.value, bool): kinds[s.id].add("num")
                        elif isinstance(o, (ast.Dict, ast.Set, ast.List, ast.Tuple)) and any(isinstance(e, ast.Constant) and isinstance(e.value, str) for e in getattr(o, "elts", None) or getattr(o, "keys", [])): kinds[s.id].add("str")
                        elif isinstance(o, ast.Name) and o.id.isupper(): kinds[s.id].add("str")
        elif isinstance(n, ast.BinOp):
            for s in (n.left, n.right):
                if isinstance(s, ast.Name) and s.id in kinds: kinds[s.id].add("num")
        elif isinstance(n, (ast.If, ast.IfExp, ast.While)) and isinstance(n.test, ast.Name) and n.test.id in kinds:
            kinds[n.test.id].add("bool")
        elif isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Not) and isinstance(n.operand, ast.Name) and n.operand.id in kinds:
            kinds[n.operand.id].add("bool")
        elif isinstance(n, ast.BoolOp):
            for s in n.values:
                if isinstance(s, ast.Name) and s.id in kinds: kinds[s.id].add("bool")
        elif isinstance(n, ast.Subscript) and isinstance(n.slice, ast.Name) and n.slice.id in kinds:
            kinds[n.slice.id].add("str")
    out = []
    for p in names:
        k = kinds[p]
        out.append(next(iter(k)) if len(k) == 1 else "any")
    return names, out


def plan(old_file, out_file):
    src = open(old_file, encoding="utf-8").read()
    tree = ast.parse(src)
    nums, strs = literals(tree)
    ns = {0, 1, 2, -1, 0.5}
    for x in nums:
        ns.update([x, x + 1, x - 1] if isinstance(x, int) else [x, round(x * 0.5, 6), round(x + 0.1, 6), round(x * 2, 6)])
    ns = sorted(ns, key=lambda v: (abs(v), v))[:40]
    ss = sorted(strs)[:24] + ["", "xyz"]
    calls = []
    for f in tree.body:
        if not isinstance(f, ast.FunctionDef) or f.name.startswith("_") or f.name == "main":
            continue
        a = f.args
        if a.vararg or a.kwarg or a.posonlyargs or a.kwonlyargs:
            continue
        names, kinds = param_kinds(f)
        if not names or len(names) > 6 or names[0] in ("self", "cls"):
            continue
        rnd = random.Random("eta-same-" + f.name)
        seen = set()
        def pick(k):
            if k == "num": return rnd.choice(ns)
            if k == "str": return rnd.choice(ss)
            if k == "bool": return rnd.choice([True, False])
            r = rnd.random()
            return rnd.choice(ns) if r < 0.4 else rnd.choice(ss) if r < 0.75 else rnd.choice([True, False]) if r < 0.95 else None
        for _ in range(PER_FUNC * 4):
            if len(seen) >= PER_FUNC:
                break
            args = [pick(k) for k in kinds]
            key = json.dumps(args)
            if key in seen:
                continue
            seen.add(key)
            calls.append([f.name, args])
    json.dump(calls, open(out_file, "w", encoding="utf-8"))
    print(len(calls))


def norm(v, depth=0):
    if depth > 6: return "..."
    if isinstance(v, bool) or v is None: return v
    if isinstance(v, float): return float("%.9g" % v)
    if isinstance(v, int): return v
    if isinstance(v, str): return v
    if isinstance(v, (list, tuple)): return [type(v).__name__] + [norm(x, depth + 1) for x in v]
    if isinstance(v, dict): return ["dict"] + sorted([[repr(norm(k, depth + 1)), norm(x, depth + 1)] for k, x in v.items()], key=lambda p: p[0])
    if isinstance(v, (set, frozenset)): return ["set"] + sorted(repr(norm(x, depth + 1)) for x in v)
    return re.sub(r" at 0x[0-9a-fA-F]+", "", repr(v))[:300]


def run(project_dir, rel_file, calls_file):
    calls = json.load(open(calls_file, encoding="utf-8"))
    os.chdir(project_dir)
    path = os.path.join(project_dir, rel_file)
    sys.path.insert(0, os.path.dirname(path))
    sys.path.insert(0, project_dir)
    sys.argv = [path]
    try:
        spec = importlib.util.spec_from_file_location("eta_same_mod", path)
        mod = importlib.util.module_from_spec(spec)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            spec.loader.exec_module(mod)
    except BaseException as e:
        print(json.dumps({"import_error": type(e).__name__}))
        return
    res = []
    for name, args in calls:
        fn = getattr(mod, name, None)
        if not callable(fn):
            res.append(["missing"])
            continue
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(io.StringIO()):
                v = fn(*args)
            res.append(["ok", norm(v), buf.getvalue().strip()[:300]])
        except BaseException as e:
            res.append(["exc", type(e).__name__, buf.getvalue().strip()[:300]])
    print(json.dumps({"results": res}))


if __name__ == "__main__":
    if sys.argv[1] == "plan":
        plan(sys.argv[2], sys.argv[3])
    else:
        run(sys.argv[2], sys.argv[3], sys.argv[4])
