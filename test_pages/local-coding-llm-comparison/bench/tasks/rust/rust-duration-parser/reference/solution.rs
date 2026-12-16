//! `Span`: a duration in milliseconds that parses from and prints as text
//! such as `1h30m`, with a typed parse error.

use std::error::Error;
use std::fmt;
use std::num::ParseIntError;
use std::str::FromStr;

/// Unit suffixes and their length in milliseconds, largest first.
const UNITS: [(&str, u64); 5] = [
    ("d", 86_400_000),
    ("h", 3_600_000),
    ("m", 60_000),
    ("s", 1_000),
    ("ms", 1),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Span {
    millis: u64,
}

impl Span {
    pub fn from_millis(ms: u64) -> Self {
        Span { millis: ms }
    }

    pub fn as_millis(&self) -> u64 {
        self.millis
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum ParseSpanError {
    Empty,
    MissingNumber(usize),
    InvalidNumber(ParseIntError),
    MissingUnit,
    UnknownUnit(String),
    OutOfOrder(String),
    Overflow,
}

impl fmt::Display for ParseSpanError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Empty => write!(f, "empty duration"),
            Self::MissingNumber(pos) => write!(f, "expected a digit at byte {pos}"),
            Self::InvalidNumber(e) => write!(f, "invalid number: {e}"),
            Self::MissingUnit => write!(f, "number without a unit"),
            Self::UnknownUnit(unit) => write!(f, "unknown unit `{unit}`"),
            Self::OutOfOrder(unit) => write!(f, "unit `{unit}` is repeated or out of order"),
            Self::Overflow => write!(f, "duration does not fit in u64 milliseconds"),
        }
    }
}

impl Error for ParseSpanError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::InvalidNumber(e) => Some(e),
            _ => None,
        }
    }
}

impl From<ParseIntError> for ParseSpanError {
    fn from(e: ParseIntError) -> Self {
        Self::InvalidNumber(e)
    }
}

/// Splits `s` after its leading run of characters matching `pred`.
fn split_run(s: &str, pred: fn(&char) -> bool) -> (&str, &str) {
    let len = s.find(|c: char| !pred(&c)).unwrap_or(s.len());
    s.split_at(len)
}

impl FromStr for Span {
    type Err = ParseSpanError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        if s.is_empty() {
            return Err(ParseSpanError::Empty);
        }
        let mut rest = s;
        let mut total = 0u64;
        let mut allowed_from = 0; // index of the largest unit still allowed
        while !rest.is_empty() {
            let (digits, tail) = split_run(rest, char::is_ascii_digit);
            if digits.is_empty() {
                return Err(ParseSpanError::MissingNumber(s.len() - rest.len()));
            }
            let value: u64 = digits.parse()?;
            let (unit, tail) = split_run(tail, char::is_ascii_alphabetic);
            if unit.is_empty() {
                return Err(ParseSpanError::MissingUnit);
            }
            let rank = UNITS
                .iter()
                .position(|(name, _)| *name == unit)
                .ok_or_else(|| ParseSpanError::UnknownUnit(unit.to_string()))?;
            if rank < allowed_from {
                return Err(ParseSpanError::OutOfOrder(unit.to_string()));
            }
            allowed_from = rank + 1;
            total = value
                .checked_mul(UNITS[rank].1)
                .and_then(|ms| total.checked_add(ms))
                .ok_or(ParseSpanError::Overflow)?;
            rest = tail;
        }
        Ok(Span { millis: total })
    }
}

impl fmt::Display for Span {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.millis == 0 {
            return f.write_str("0s");
        }
        let mut rest = self.millis;
        for (name, size) in UNITS {
            if rest >= size {
                write!(f, "{}{name}", rest / size)?;
                rest %= size;
            }
        }
        Ok(())
    }
}
