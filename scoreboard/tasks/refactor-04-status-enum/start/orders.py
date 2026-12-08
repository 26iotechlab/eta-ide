def next_status(status):
    if status == "pending":
        return "paid"
    if status == "paid":
        return "shipped"
    if status == "shipped":
        return "shipped"
    raise ValueError("unknown status: " + status)


def can_cancel(status):
    return status == "pending" or status == "paid"


def label(status):
    if status == "pending":
        return "Waiting for payment"
    if status == "paid":
        return "Paid"
    if status == "shipped":
        return "On its way"
    raise ValueError("unknown status: " + status)
