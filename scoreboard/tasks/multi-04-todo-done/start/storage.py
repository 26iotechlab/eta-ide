import json
import os


def load(path):
    if not os.path.exists(path):
        return []
    with open(path) as f:
        return json.load(f)


def save(path, items):
    with open(path, "w") as f:
        json.dump(items, f)


def add_item(path, text):
    items = load(path)
    items.append({"id": len(items) + 1, "text": text, "done": False})
    save(path, items)
