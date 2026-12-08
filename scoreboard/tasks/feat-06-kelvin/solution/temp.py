UNITS = ("C", "F", "K")


def convert(value, from_unit, to_unit):
    if from_unit not in UNITS or to_unit not in UNITS:
        raise ValueError("unknown unit")
    if from_unit == "C":
        celsius = value
    elif from_unit == "F":
        celsius = (value - 32) * 5 / 9
    else:
        celsius = value - 273.15
    if to_unit == "C":
        return celsius
    if to_unit == "F":
        return celsius * 9 / 5 + 32
    return celsius + 273.15
