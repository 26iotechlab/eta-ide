def render(items):
    if not items:
        return "(nothing to do)"
    return "\n".join("%d. %s" % (i["id"], i["text"]) for i in items)
