"""Plausible but wrong: rounds shares half-even, checks the scale, ignores tie-break names."""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

CENT = Decimal("0.01")


def _check_amount(amount: Decimal) -> None:
    # Bug: looks at the number of digits written, so Decimal("1.500") is rejected.
    if amount <= 0 or len(str(amount).partition(".")[2]) > 2:
        raise ValueError("amount must be positive with at most two decimal places")


def _check_names(names: tuple[str, ...]) -> None:
    if not names or len(set(names)) != len(names):
        raise ValueError("names must be unique and not empty")


@dataclass(frozen=True)
class Expense:
    payer: str
    amount: Decimal
    participants: tuple[str, ...]

    def __post_init__(self) -> None:
        object.__setattr__(self, "participants", tuple(self.participants))
        _check_amount(self.amount)
        _check_names(self.participants)


@dataclass(frozen=True, order=True)
class Transfer:
    debtor: str
    creditor: str
    amount: Decimal


def split(amount: Decimal, names: Iterable[str]) -> dict[str, Decimal]:
    ordered = tuple(sorted(names))
    _check_amount(amount)
    _check_names(ordered)
    # Bug: quantize rounds half-even instead of down, and the whole difference
    # lands on the first name instead of one cent per person.
    share = (amount / len(ordered)).quantize(CENT)
    shares = dict.fromkeys(ordered, share)
    shares[ordered[0]] += amount - share * len(ordered)
    return shares


def balances(expenses: Iterable[Expense]) -> dict[str, Decimal]:
    net: dict[str, Decimal] = {}
    zero = Decimal("0.00")
    for expense in expenses:
        net[expense.payer] = net.get(expense.payer, zero) + expense.amount
        for name, share in split(expense.amount, expense.participants).items():
            net[name] = net.get(name, zero) - share
    return {name: value.quantize(CENT) for name, value in net.items()}


def settle(expenses: Iterable[Expense]) -> list[Transfer]:
    net = balances(expenses)
    transfers: list[Transfer] = []
    while any(net.values()):
        # Bug: ties are broken by insertion order, not by name.
        debtor = min(net, key=lambda name: net[name])
        creditor = max(net, key=lambda name: net[name])
        amount = min(-net[debtor], net[creditor])
        transfers.append(Transfer(debtor, creditor, amount))
        net[debtor] += amount
        net[creditor] -= amount
    return transfers
