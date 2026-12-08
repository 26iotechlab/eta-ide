def parse_rows(raw):
    rows = []
    for line in raw.strip().splitlines():
        name, qty, price = line.split(",")
        rows.append((name.strip(), int(qty), float(price)))
    return rows


def compute_totals(rows):
    total = 0.0
    count = 0
    for name, qty, price in rows:
        total += qty * price
        count += qty
    return count, total


def format_report(rows, count, total):
    out = []
    for name, qty, price in rows:
        out.append("%-10s %3d x %7.2f = %8.2f" % (name, qty, price, qty * price))
    out.append("-" * 36)
    out.append("items: %d  total: %.2f" % (count, total))
    return "\n".join(out)


def build_report(raw):
    rows = parse_rows(raw)
    count, total = compute_totals(rows)
    return format_report(rows, count, total)
