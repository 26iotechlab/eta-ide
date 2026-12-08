import storage
import render


def run(argv, path):
    if not argv:
        return "usage: add TEXT | list | done ID"
    cmd = argv[0]
    if cmd == "add":
        storage.add_item(path, " ".join(argv[1:]))
        return "added"
    if cmd == "list":
        return render.render(storage.load(path))
    if cmd == "done":
        raw = argv[1] if len(argv) > 1 else ""
        try:
            item_id = int(raw)
        except ValueError:
            return "no such item: " + raw
        item = storage.mark_done(path, item_id)
        if item is None:
            return "no such item: " + raw
        return "done: " + item["text"]
    return "unknown command: " + cmd
