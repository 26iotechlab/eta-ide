def render(items):
    if not items:
        return "(nothing to do)"
    return "\n".join(
        "%d. [%s] %s" % (i["id"], "x" if i.get("done") else " ", i["text"]) for i in items
    )
