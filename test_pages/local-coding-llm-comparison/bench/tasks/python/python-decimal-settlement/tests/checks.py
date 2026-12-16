"""Checks for python-decimal-settlement.

Every `check_*` function is one independent check. It receives the imported
solution module and fails by raising.
"""

import dataclasses
from decimal import Decimal as D


def money(value, text: str, what: str, *, scale: bool = False) -> None:
    """`value` must be a Decimal equal to `text`; with scale=True also two decimal places."""
    assert isinstance(value, D), f"{what}: expected Decimal, got {type(value).__name__}"
    assert value == D(text), f"{what}: expected {text}, got {value}"
    if scale:
        places = -value.as_tuple().exponent
        assert places == 2, f"{what}: {value!r} has {places} decimal places, expected 2"


def money_map(
    actual, expected: dict[str, str], what: str, *, scale: bool = False
) -> None:
    assert isinstance(actual, dict), (
        f"{what}: expected dict, got {type(actual).__name__}"
    )
    assert set(actual) == set(expected), f"{what}: names {sorted(actual)}"
    for name, text in expected.items():
        money(actual[name], text, f"{what}[{name!r}]", scale=scale)


def transfers(
    actual, expected: list[tuple[str, str, str]], what: str, *, scale: bool = False
) -> None:
    assert isinstance(actual, list), (
        f"{what}: expected list, got {type(actual).__name__}"
    )
    shown = [(t.debtor, t.creditor, str(t.amount)) for t in actual]
    assert len(actual) == len(expected), f"{what}: got {shown}"
    for transfer, (debtor, creditor, text) in zip(actual, expected, strict=True):
        assert (transfer.debtor, transfer.creditor) == (debtor, creditor), (
            f"{what}: got {shown}"
        )
        money(transfer.amount, text, f"{what} {debtor}->{creditor}", scale=scale)


def expect_value_error(action, what: str) -> None:
    try:
        action()
    except ValueError:
        return
    raise AssertionError(f"no ValueError for {what}")


def check_split_even_shares(sol):
    shares = sol.split(D("30.00"), ["bob", "alice", "carol"])
    money_map(
        shares, {"alice": "10.00", "bob": "10.00", "carol": "10.00"}, "30.00 by 3"
    )
    shares = sol.split(D("0.08"), ("x", "y"))
    money_map(shares, {"x": "0.04", "y": "0.04"}, "0.08 by 2")
    shares = sol.split(D("19.99"), ["solo"])
    money_map(shares, {"solo": "19.99"}, "19.99 by 1")


def check_split_leftover_cents_go_in_name_order(sol):
    shares = sol.split(D("10.00"), ["carol", "alice", "bob"])
    money_map(shares, {"alice": "3.34", "bob": "3.33", "carol": "3.33"}, "10.00 by 3")
    shares = sol.split(D("0.05"), ["z", "x", "y"])
    money_map(shares, {"x": "0.02", "y": "0.02", "z": "0.01"}, "0.05 by 3")
    shares = sol.split(D("0.01"), ["b", "c", "a"])
    money_map(shares, {"a": "0.01", "b": "0.00", "c": "0.00"}, "0.01 by 3")
    names = ["g", "f", "e", "d", "c", "b", "a"]
    shares = sol.split(D("100.00"), names)
    expected = dict.fromkeys("abcd", "14.29") | dict.fromkeys("efg", "14.28")
    money_map(shares, expected, "100.00 by 7")
    # Plain str comparison: uppercase letters sort before lowercase ones.
    shares = sol.split(D("0.01"), ["amy", "Zed"])
    money_map(shares, {"Zed": "0.01", "amy": "0.00"}, "0.01 by amy and Zed")


def check_split_is_exact_for_large_amounts(sol):
    # 17 digits before the point: a float cannot hold these cents.
    amount = D("12345678901234567.89")
    names = [f"p{i}" for i in range(7)]
    base, extra = divmod(1234567890123456789, 7)
    expected = {
        name: str(D(base + (index < extra)).scaleb(-2))
        for index, name in enumerate(names)
    }
    shares = sol.split(amount, names)
    money_map(shares, expected, "large amount by 7")
    total = sum(shares.values(), D(0))
    assert total == amount, f"shares add up to {total}, not {amount}"

    shares = sol.split(D("90071992547409.93"), ["a", "b"])
    money_map(
        shares, {"a": "45035996273704.97", "b": "45035996273704.96"}, "2**53 cents by 2"
    )


def check_split_validation(sol):
    names = ["a", "b"]
    expect_value_error(lambda: sol.split(D("0.00"), names), "amount 0.00")
    expect_value_error(lambda: sol.split(D("-5.00"), names), "amount -5.00")
    expect_value_error(lambda: sol.split(D("1.005"), names), "amount 1.005")
    expect_value_error(lambda: sol.split(D("0.001"), names), "amount 0.001")
    expect_value_error(lambda: sol.split(D("10.00"), []), "no names")
    expect_value_error(
        lambda: sol.split(D("10.00"), ["a", "b", "a"]), "duplicate names"
    )


def check_dataclasses_are_frozen_ordered_and_validated(sol):
    expense = sol.Expense("ann", D("12.50"), ["bob", "ann"])
    assert dataclasses.is_dataclass(expense), "Expense is not a dataclass"
    names = [field.name for field in dataclasses.fields(expense)]
    assert names == ["payer", "amount", "participants"], f"Expense fields: {names}"
    assert type(expense.participants) is tuple, (
        f"participants stored as {type(expense.participants).__name__}"
    )
    assert expense.participants == ("bob", "ann"), (
        f"participants: {expense.participants!r}"
    )
    lazy = sol.Expense(
        payer="ann", amount=D("12.50"), participants=(n for n in ["bob", "ann"])
    )
    assert lazy == expense, "equal expenses do not compare equal"
    assert hash(lazy) == hash(expense), "equal expenses hash differently"
    try:
        expense.amount = D("1.00")
    except dataclasses.FrozenInstanceError:
        pass
    else:
        raise AssertionError("Expense is not frozen")

    expect_value_error(lambda: sol.Expense("ann", D(0), ("ann",)), "Expense amount 0")
    expect_value_error(
        lambda: sol.Expense("ann", D("-1.00"), ("ann",)), "Expense amount -1.00"
    )
    expect_value_error(
        lambda: sol.Expense("ann", D("2.345"), ("ann",)), "Expense amount 2.345"
    )
    expect_value_error(
        lambda: sol.Expense("ann", D("5.00"), ()), "Expense without participants"
    )
    expect_value_error(
        lambda: sol.Expense("ann", D("5.00"), ["bob", "bob"]), "Expense with duplicates"
    )

    transfer = sol.Transfer("bob", "ann", D("2.00"))
    assert dataclasses.is_dataclass(transfer), "Transfer is not a dataclass"
    names = [field.name for field in dataclasses.fields(transfer)]
    assert names == ["debtor", "creditor", "amount"], f"Transfer fields: {names}"
    try:
        transfer.amount = D("3.00")
    except dataclasses.FrozenInstanceError:
        pass
    else:
        raise AssertionError("Transfer is not frozen")
    assert transfer == sol.Transfer("bob", "ann", D("2.00")), "equal transfers differ"
    assert len({transfer, sol.Transfer("bob", "ann", D("2.00"))}) == 1, (
        "Transfer hash is unstable"
    )
    unsorted = [
        sol.Transfer("bob", "ann", D("1.00")),
        sol.Transfer("ann", "zoe", D("9.00")),
        sol.Transfer("ann", "cat", D("5.00")),
        sol.Transfer("ann", "cat", D("2.50")),
    ]
    ordered = [(t.debtor, t.creditor, str(t.amount)) for t in sorted(unsorted)]
    assert ordered == [
        ("ann", "cat", "2.50"),
        ("ann", "cat", "5.00"),
        ("ann", "zoe", "9.00"),
        ("bob", "ann", "1.00"),
    ], f"sorted transfers: {ordered}"
    assert unsorted[3] < unsorted[2] < unsorted[1] < unsorted[0], (
        "Transfer does not support <"
    )


def check_balances_net_per_person(sol):
    expenses = [
        sol.Expense("alice", D("30.00"), ("alice", "bob", "carol")),
        # The payer is not a participant here.
        sol.Expense("bob", D(12), ("alice", "carol")),
        # Paid only for themselves: the balance stays at zero but dave is listed.
        sol.Expense("dave", D("5.00"), ("dave",)),
    ]
    result = sol.balances(iter(expenses))
    money_map(
        result,
        {"alice": "14.00", "bob": "2.00", "carol": "-16.00", "dave": "0.00"},
        "balances",
    )

    uneven = [sol.Expense("carol", D("10.00"), ("carol", "alice", "bob"))]
    money_map(
        sol.balances(uneven),
        {"alice": "-3.34", "bob": "-3.33", "carol": "6.67"},
        "balances with a leftover cent",
    )
    assert sol.balances([]) == {}, "no expenses should give {}"


def check_settle_pays_creditors(sol):
    expenses = [
        sol.Expense("alice", D("30.00"), ("alice", "bob", "carol")),
        sol.Expense("bob", D("12.00"), ("alice", "carol")),
        sol.Expense("dave", D("5.00"), ("dave",)),
    ]
    result = sol.settle(expenses)
    assert all(isinstance(t, sol.Transfer) for t in result), (
        "settle must return Transfer objects"
    )
    transfers(result, [("carol", "alice", "14.00"), ("carol", "bob", "2.00")], "settle")

    uneven = [sol.Expense("carol", D(10), ("carol", "alice", "bob"))]
    transfers(
        sol.settle(uneven),
        [("alice", "carol", "3.34"), ("bob", "carol", "3.33")],
        "settle with a leftover cent",
    )


def check_settle_order_and_tie_breaks(sol):
    # Balances: p +6, q +4, x -7, y -3.
    expenses = [
        sol.Expense("q", D("1.00"), ("x",)),
        sol.Expense("p", D("6.00"), ("x",)),
        sol.Expense("q", D("3.00"), ("y",)),
    ]
    transfers(
        sol.settle(expenses),
        [("x", "p", "6.00"), ("y", "q", "3.00"), ("x", "q", "1.00")],
        "largest balances first",
    )

    # Balances: zed +5, amy +5, bob -5, abe -5. Equal amounts go by ascending name.
    tied = [
        sol.Expense("zed", D("5.00"), ("bob",)),
        sol.Expense("amy", D("5.00"), ("abe",)),
    ]
    transfers(
        sol.settle(tied),
        [("abe", "amy", "5.00"), ("bob", "zed", "5.00")],
        "ties by ascending name",
    )


def check_settle_nothing_owed(sol):
    assert sol.settle([]) == [], "no expenses should give []"
    own = [sol.Expense("ann", D("8.00"), ("ann",))]
    assert sol.settle(own) == [], "paying only for yourself should give []"
    mutual = [
        sol.Expense("ann", D("4.00"), ("bob",)),
        sol.Expense("bob", D("4.00"), ("ann",)),
    ]
    assert sol.settle(mutual) == [], "expenses that cancel out should give []"


def check_amounts_have_two_decimal_places(sol):
    # Inputs come in several scales; every amount handed back has exactly two places.
    scale = {"scale": True}
    money_map(
        sol.split(D("30.00"), ["a", "b", "c"]),
        dict.fromkeys("abc", "10.00"),
        "30.00",
        **scale,
    )
    money_map(
        sol.split(D(9), ["a", "b"]), {"a": "4.50", "b": "4.50"}, "9 by 2", **scale
    )
    money_map(
        sol.split(D("1.500"), ["a", "b"]),
        {"a": "0.75", "b": "0.75"},
        "1.500 by 2",
        **scale,
    )
    money_map(
        sol.split(D("2E+1"), "abcd"),
        dict.fromkeys("abcd", "5.00"),
        "2E+1 by 4",
        **scale,
    )
    money_map(
        sol.split(D("0.01"), ["a", "b", "c"]),
        {"a": "0.01", "b": "0.00", "c": "0.00"},
        "0.01 by 3",
        **scale,
    )

    expenses = [
        sol.Expense("erin", D(7), ("frank",)),
        sol.Expense("gus", D("2.500"), ("erin",)),
        sol.Expense("hal", D(4), ("hal",)),
    ]
    money_map(
        sol.balances(expenses),
        {"erin": "4.50", "frank": "-7.00", "gus": "2.50", "hal": "0.00"},
        "balances from mixed scales",
        **scale,
    )

    owed = [
        sol.Expense("ann", D("1.500"), ("bob",)),
        sol.Expense("bob", D(10), ("ann",)),
    ]
    transfers(
        sol.settle(owed), [("ann", "bob", "8.50")], "settle from mixed scales", **scale
    )


CHECKS = {name: obj for name, obj in globals().items() if name.startswith("check_")}
