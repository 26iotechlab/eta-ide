from enum import Enum


class Status(str, Enum):
    PENDING = "pending"
    PAID = "paid"
    SHIPPED = "shipped"


_NEXT = {Status.PENDING: Status.PAID, Status.PAID: Status.SHIPPED, Status.SHIPPED: Status.SHIPPED}
_LABELS = {
    Status.PENDING: "Waiting for payment",
    Status.PAID: "Paid",
    Status.SHIPPED: "On its way",
}


def _coerce(status):
    try:
        return Status(status)
    except ValueError:
        raise ValueError("unknown status: %s" % (status,))


def next_status(status):
    return _NEXT[_coerce(status)]


def can_cancel(status):
    return _coerce(status) in (Status.PENDING, Status.PAID)


def label(status):
    return _LABELS[_coerce(status)]
