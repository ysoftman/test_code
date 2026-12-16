# Shared-expense settlement with Decimal

Write `solution.py` for Python 3.15 using only the standard library. All money is `decimal.Decimal`; never use `float`. Every `Decimal` in a returned dict or `Transfer` must have exactly two decimal places (`Decimal("5.00")`, `Decimal("0.00")`), whatever the scale of the inputs.

```python
@dataclass(frozen=True)
class Expense:
    payer: str
    amount: Decimal
    participants: tuple[str, ...]

@dataclass(frozen=True, order=True)
class Transfer:
    debtor: str
    creditor: str
    amount: Decimal

def split(amount: Decimal, names: Iterable[str]) -> dict[str, Decimal]
def balances(expenses: Iterable[Expense]) -> dict[str, Decimal]
def settle(expenses: Iterable[Expense]) -> list[Transfer]
```

Both classes are frozen dataclasses with exactly these fields in this order: assigning to a field raises `dataclasses.FrozenInstanceError`, and instances are hashable. `Transfer` objects compare and sort by `(debtor, creditor, amount)`. `Expense` accepts any iterable of names as `participants` and always stores it as a tuple in the given order.

A valid amount is a positive multiple of `0.01` (`Decimal("1.500")` and `Decimal("9")` are valid, `Decimal("1.005")` is not). A valid collection of names is non-empty and has no duplicates. `split` and the `Expense` constructor raise `ValueError` for an invalid amount or invalid names.

`split(amount, names)` divides `amount` in whole cents. Everyone gets `amount / len(names)` rounded down to the cent, then the leftover cents are handed out one each in ascending name order (plain `str` comparison, so `"Zed"` comes before `"amy"`). The shares always add up to exactly `amount`.

`balances(expenses)` returns the net balance of every person who appears as a payer or a participant. For each expense the payer gains `amount` and every participant loses their `split` share; the payer does not have to be a participant. A positive balance means the person is owed money. A person whose balance is zero is still included, with `Decimal("0.00")`. No expenses gives `{}`.

`settle(expenses)` turns the balances into payments. Repeat until every balance is zero: pick the person with the most negative balance (the debtor) and the person with the most positive balance (the creditor), breaking ties by ascending name; the debtor pays the creditor the smaller of the two absolute balances; record a `Transfer` and update both balances. Return the transfers in the order they were made, or `[]` if nobody owes anything.
