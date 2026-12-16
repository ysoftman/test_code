// Checks for rust-duration-parser. Every `fn check_*` is one check; run.sh
// runs each in its own process, so a panic or a hang costs only that check.
#[path = "../solution.rs"]
mod solution;

use solution::ParseSpanError::{
    Empty, InvalidNumber, MissingNumber, MissingUnit, OutOfOrder, Overflow, UnknownUnit,
};
use solution::{ParseSpanError, Span};
use std::error::Error;
use std::num::ParseIntError;

fn ms(s: &str) -> u64 {
    match s.parse::<Span>() {
        Ok(span) => span.as_millis(),
        Err(e) => panic!("{s:?} should parse, got {e:?}"),
    }
}

fn err(s: &str) -> ParseSpanError {
    match s.parse::<Span>() {
        Ok(span) => panic!("{s:?} should be rejected, got {span:?}"),
        Err(e) => e,
    }
}

fn unknown(unit: &str) -> ParseSpanError {
    UnknownUnit(unit.to_string())
}

fn out_of_order(unit: &str) -> ParseSpanError {
    OutOfOrder(unit.to_string())
}

#[test]
fn check_single_units() {
    assert_eq!(ms("5ms"), 5);
    assert_eq!(ms("5s"), 5_000);
    assert_eq!(ms("5m"), 300_000);
    assert_eq!(ms("5h"), 18_000_000);
    assert_eq!(ms("5d"), 432_000_000);
    assert_eq!(ms("0s"), 0);
    assert_eq!(ms("007s"), 7_000);
    assert_eq!(ms("1000000s"), 1_000_000_000);
}

#[test]
fn check_compound() {
    assert_eq!(ms("1h30m"), 5_400_000);
    assert_eq!(ms("1d2h3m4s5ms"), 93_784_005);
    assert_eq!(ms("1d5ms"), 86_400_005);
    assert_eq!(ms("0h0m"), 0);
    assert_eq!("90m".parse::<Span>(), "1h30m".parse::<Span>());
    assert_eq!("1s500ms".parse::<Span>(), Ok(Span::from_millis(1_500)));
    assert_eq!(Span::from_millis(42).as_millis(), 42);
}

#[test]
fn check_m_versus_ms() {
    assert_eq!(ms("250ms"), 250);
    assert_eq!(ms("2m500ms"), 120_500);
    assert_eq!(ms("1m30s"), 90_000);
    assert_eq!(ms("1m5ms"), 60_005);
    assert_eq!(ms("3s20ms"), 3_020);
    assert_eq!(ms("1h1m1ms"), 3_660_001);
}

#[test]
fn check_display() {
    let shown = |millis: u64| Span::from_millis(millis).to_string();
    assert_eq!(shown(0), "0s");
    assert_eq!(shown(999), "999ms");
    assert_eq!(shown(1_500), "1s500ms");
    assert_eq!(shown(5_400_000), "1h30m");
    assert_eq!(shown(3_600_001), "1h1ms");
    assert_eq!(shown(172_800_000), "2d");
    assert_eq!(shown(93_784_005), "1d2h3m4s5ms");
    assert_eq!(format!("<{}>", Span::from_millis(60_000)), "<1m>");
    assert_eq!(ms("100000s"), 100_000_000);
    assert_eq!("100000s".parse::<Span>().unwrap().to_string(), "1d3h46m40s");
    assert_eq!("0h0m".parse::<Span>().unwrap().to_string(), "0s");
}

#[test]
fn check_round_trip_and_ordering() {
    assert_eq!(
        Span::from_millis(u64::MAX).to_string(),
        "213503982334d14h25m51s615ms"
    );
    for millis in [
        0,
        1,
        999,
        1_000,
        59_999,
        60_000,
        3_599_999,
        86_400_000,
        123_456_789,
        u64::MAX,
    ] {
        let span = Span::from_millis(millis);
        assert_eq!(span.to_string().parse::<Span>(), Ok(span), "{span}");
    }

    let mut spans: Vec<Span> = ["1h", "59m", "3601s", "1d", "0s"]
        .iter()
        .map(|s| s.parse().unwrap())
        .collect();
    spans.sort();
    let sorted: Vec<String> = spans.iter().map(Span::to_string).collect();
    assert_eq!(sorted, ["0s", "59m", "1h", "1h1s", "1d"]);
    assert!(Span::from_millis(1) < Span::from_millis(2));
}

#[test]
fn check_empty_and_missing_number() {
    assert_eq!(err(""), Empty);
    assert_eq!(err("h"), MissingNumber(0));
    assert_eq!(err("-5s"), MissingNumber(0));
    assert_eq!(err("+5s"), MissingNumber(0));
    assert_eq!(err(" 1s"), MissingNumber(0));
    assert_eq!(err("1s "), MissingNumber(2));
    assert_eq!(err("1h m"), MissingNumber(2));
    assert_eq!(err("1h30m+5s"), MissingNumber(5));
    assert_eq!(err("12ms→3s"), MissingNumber(4));
}

#[test]
fn check_missing_and_unknown_unit() {
    assert_eq!(err("15"), MissingUnit);
    assert_eq!(err("1h30"), MissingUnit);
    assert_eq!(err("5 s"), MissingUnit);
    assert_eq!(err("1.5s"), MissingUnit);
    assert_eq!(err("1é"), MissingUnit);
    assert_eq!(err("5x"), unknown("x"));
    assert_eq!(err("5H"), unknown("H"));
    assert_eq!(err("3min"), unknown("min"));
    assert_eq!(err("5sm"), unknown("sm"));
    assert_eq!(err("2hours"), unknown("hours"));
    assert_eq!(err("1h5sec"), unknown("sec"));
}

#[test]
fn check_out_of_order() {
    assert_eq!(err("1m1h"), out_of_order("h"));
    assert_eq!(err("1h2h"), out_of_order("h"));
    assert_eq!(err("1ms1s"), out_of_order("s"));
    assert_eq!(err("1ms1ms"), out_of_order("ms"));
    assert_eq!(err("1d1h1m1s1ms1d"), out_of_order("d"));
    // the leftmost problem is the one reported
    assert_eq!(err("5s5m5x"), out_of_order("m"));
    assert_eq!(err("5s5x5m"), unknown("x"));
}

#[test]
fn check_overflow_and_huge_numbers() {
    assert_eq!(ms("18446744073709551615ms"), u64::MAX);
    assert_eq!(ms("213503982334d14h25m51s615ms"), u64::MAX);
    assert_eq!(err("213503982334d14h25m51s616ms"), Overflow);
    assert_eq!(err("213503982335d"), Overflow);
    assert_eq!(err("18446744073709551615d"), Overflow);
    assert_eq!(err("1d18446744073709551615ms"), Overflow);

    let int_error = "18446744073709551616".parse::<u64>().unwrap_err();
    assert_eq!(
        err("18446744073709551616ms"),
        InvalidNumber(int_error.clone())
    );
    assert_eq!(err("1h99999999999999999999999s"), InvalidNumber(int_error));
}

fn total_millis(inputs: &[&str]) -> Result<u64, Box<dyn Error>> {
    let mut total = 0;
    for input in inputs {
        total += input.parse::<Span>()?.as_millis();
    }
    Ok(total)
}

fn plain_number(s: &str) -> Result<u64, ParseSpanError> {
    Ok(s.parse::<u64>()?)
}

#[test]
fn check_error_traits() {
    // std::error::Error + 'static: `?` into Box<dyn Error>
    assert_eq!(total_millis(&["1s", "1m"]).unwrap(), 61_000);
    let boxed = total_millis(&["1s", "1q", "x"]).unwrap_err();
    assert_eq!(boxed.downcast_ref::<ParseSpanError>(), Some(&unknown("q")));

    // From<ParseIntError>
    assert_eq!(plain_number("12"), Ok(12));
    assert!(matches!(plain_number("x"), Err(InvalidNumber(_))));

    // source() exposes the integer error and nothing else
    let invalid = err("99999999999999999999s");
    assert!(invalid.source().is_some_and(|e| e.is::<ParseIntError>()));
    assert!(!invalid.to_string().is_empty());
    for e in [
        Empty,
        MissingNumber(3),
        MissingUnit,
        unknown("x"),
        out_of_order("h"),
        Overflow,
    ] {
        assert!(e.source().is_none(), "{e:?}");
        assert!(!e.to_string().is_empty(), "{e:?}");
        assert!(!e.to_string().contains('\n'), "{e:?}");
    }
    assert!(unknown("weeks").to_string().contains("weeks"));
    assert!(out_of_order("ms").to_string().contains("ms"));
    assert!(MissingNumber(42).to_string().contains("42"));
}
