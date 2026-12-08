import storage
import render


def run(argv, path):
    if not argv:
        return "usage: add TEXT | list"
    cmd = argv[0]
    if cmd == "add":
        storage.add_item(path, " ".join(argv[1:]))
        return "added"
    if cmd == "list":
        return render.render(storage.load(path))
    return "unknown command: " + cmd
