def build_report(raw):
    lines = raw.strip().splitlines()
    rows = []
    for line in lines:
        name, qty, price = line.split(",")
        rows.append((name.strip(), int(qty), float(price)))
    total = 0.0
    count = 0
    for name, qty, price in rows:
        total += qty * price
        count += qty
    out = []
    for name, qty, price in rows:
        out.append("%-10s %3d x %7.2f = %8.2f" % (name, qty, price, qty * price))
    out.append("-" * 36)
    out.append("items: %d  total: %.2f" % (count, total))
    return "\n".join(out)
