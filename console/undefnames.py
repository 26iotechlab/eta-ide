# Plain "name is never defined" check (no model): a name a Python file uses that no scope, import or builtin defines.
# Usage: python undef.py FILE...   -> prints "file:line name" per hit. Also importable: undefined_names(src) -> [(line, name)].
import ast, builtins, symtable, sys

MODULE_DUNDERS = {"__name__", "__file__", "__doc__", "__spec__", "__loader__", "__package__", "__builtins__", "__path__", "__dict__", "__annotations__", "__class__", "__qualname__", "__module__"}
BUILTINS = set(dir(builtins)) | MODULE_DUNDERS


def undefined_names(src):
    try:
        tree = ast.parse(src)
        top = symtable.symtable(src, "<file>", "exec")
    except (SyntaxError, ValueError):
        return []
    if any(isinstance(n, ast.ImportFrom) and any(a.name == "*" for a in n.names) for n in ast.walk(tree)):
        return []  # star import: cannot know
    module_bound = set()
    for s in top.get_symbols():
        if s.is_assigned() or s.is_imported() or s.is_namespace() or s.is_parameter():
            module_bound.add(s.get_name())
    # names declared "global x" and assigned anywhere also count as module names
    for n in ast.walk(tree):
        if isinstance(n, ast.Global):
            for fn in ast.walk(tree):
                if isinstance(fn, (ast.Assign, ast.AugAssign, ast.AnnAssign)):
                    for t in (fn.targets if isinstance(fn, ast.Assign) else [fn.target]):
                        if isinstance(t, ast.Name) and t.id in n.names:
                            module_bound.add(t.id)
    missing = set()

    def visit(tab):
        for s in tab.get_symbols():
            name = s.get_name()
            if not s.is_referenced() or name in BUILTINS:
                continue
            if tab.get_type() == "module":
                if not (s.is_assigned() or s.is_imported() or s.is_namespace()):
                    missing.add(name)
            elif s.is_global() and not s.is_declared_global() and name not in module_bound:
                missing.add(name)
            elif s.is_declared_global() and name not in module_bound:
                missing.add(name)
        for ch in tab.get_children():
            visit(ch)
    visit(top)
    out = []
    for n in ast.walk(tree):
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and n.id in missing:
            out.append((n.lineno, n.id))
    return sorted(set(out))


if __name__ == "__main__":
    for f in sys.argv[1:]:
        try:
            src = open(f, encoding="utf-8").read()
        except Exception:
            continue
        for line, name in undefined_names(src):
            print("%s:%d %s" % (f, line, name))
