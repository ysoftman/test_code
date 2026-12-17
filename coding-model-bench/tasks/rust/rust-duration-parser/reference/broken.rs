//! Wrong on purpose: compiles, but accepts units in any order, saturates
//! instead of reporting overflow, and prints zero as an empty string.

use std::error::Error;
use std::fmt;
use std::num::ParseIntError;
use std::str::FromStr;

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
        write!(f, "invalid duration: {self:?}")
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

impl FromStr for Span {
    type Err = ParseSpanError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        if s.is_empty() {
            return Err(ParseSpanError::Empty);
        }
        let mut rest = s;
        let mut total = 0u64;
        while !rest.is_empty() {
            let len = rest
                .find(|c: char| !c.is_ascii_digit())
                .unwrap_or(rest.len());
            if len == 0 {
                return Err(ParseSpanError::MissingNumber(s.len() - rest.len()));
            }
            let value: u64 = rest[..len].parse()?;
            rest = &rest[len..];
            let len = rest
                .find(|c: char| !c.is_ascii_alphabetic())
                .unwrap_or(rest.len());
            if len == 0 {
                return Err(ParseSpanError::MissingUnit);
            }
            let unit = &rest[..len];
            rest = &rest[len..];
            let Some((_, size)) = UNITS.iter().find(|(name, _)| *name == unit) else {
                return Err(ParseSpanError::UnknownUnit(unit.to_string()));
            };
            // bug: no order check, and overflow is silently clamped
            total = total.saturating_add(value.saturating_mul(*size));
        }
        Ok(Span { millis: total })
    }
}

impl fmt::Display for Span {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // bug: zero prints nothing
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
