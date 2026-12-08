import csv


def parse_line(line):
    row = next(csv.reader([line]), [])
    if not row:
        return [""]
    return [field.strip() for field in row]
