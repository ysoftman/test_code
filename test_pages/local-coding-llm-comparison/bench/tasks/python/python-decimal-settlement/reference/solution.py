"""Shared-expense settlement with exact Decimal arithmetic."""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

CENT = Decimal("0.01")


def _check_amount(amount: Decimal) -> None:
    if amount <= 0 or amount % CENT != 0:
        raise ValueError(f"amount must be a positive multiple of 0.01, got {amount}")


def _check_names(names: tuple[str, ...]) -> None:
    if not names:
        raise ValueError("at least one name is required")
    if len(set(names)) != len(names):
        raise ValueError(f"duplicate names in {names}")


@dataclass(frozen=True)
class Expense:
    payer: str
    amount: Decimal
    participants: tuple[str, ...]

    def __post_init__(self) -> None:
        # A frozen dataclass blocks normal assignment, even inside __post_init__.
        object.__setattr__(self, "participants", tuple(self.participants))
        _check_amount(self.amount)
        _check_names(self.participants)


@dataclass(frozen=True, order=True)
class Transfer:
    debtor: str
    creditor: str
    amount: Decimal


def split(amount: Decimal, names: Iterable[str]) -> dict[str, Decimal]:
    """Split `amount` in whole cents; leftover cents go to the first names in order."""
    ordered = tuple(sorted(names))
    _check_amount(amount)
    _check_names(ordered)
    # Work in integer cents so that nothing is ever rounded.
    base, extra = divmod(int(amount / CENT), len(ordered))
    return {name: (base + (index < extra)) * CENT for index, name in enumerate(ordered)}


def balances(expenses: Iterable[Expense]) -> dict[str, Decimal]:
    """Net balance per person: positive means the person is owed money."""
    net: dict[str, Decimal] = {}
    zero = Decimal("0.00")
    for expense in expenses:
        net[expense.payer] = net.get(expense.payer, zero) + expense.amount
        for name, share in split(expense.amount, expense.participants).items():
            net[name] = net.get(name, zero) - share
    return {name: value.quantize(CENT) for name, value in net.items()}


def settle(expenses: Iterable[Expense]) -> list[Transfer]:
    """Pair the largest debtor with the largest creditor until everyone is even."""
    net = balances(expenses)
    transfers: list[Transfer] = []
    while any(net.values()):
        debtor = min(net, key=lambda name: (net[name], name))
        creditor = min(net, key=lambda name: (-net[name], name))
        amount = min(-net[debtor], net[creditor])
        transfers.append(Transfer(debtor, creditor, amount))
        net[debtor] += amount
        net[creditor] -= amount
    return transfers
