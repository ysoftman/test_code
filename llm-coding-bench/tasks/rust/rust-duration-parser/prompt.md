# Duration parsing with a typed error

Write `solution.rs`, a Rust library module (edition 2024, built with plain `rustc`, standard library only). It is loaded with `mod solution;`, so the items below must be `pub`; no `main` is needed.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Span { millis: u64 }

impl Span {
    pub fn from_millis(ms: u64) -> Self;
    pub fn as_millis(&self) -> u64;
}

#[derive(Debug, Clone, PartialEq)]
pub enum ParseSpanError {
    Empty,
    MissingNumber(usize),
    InvalidNumber(std::num::ParseIntError),
    MissingUnit,
    UnknownUnit(String),
    OutOfOrder(String),
    Overflow,
}
```

Also implement:

- `std::str::FromStr for Span` with `Err = ParseSpanError`.
- `std::fmt::Display for Span`: units from largest to smallest, zero parts omitted, zero itself as `0s`. 5,400,000 ms prints `1h30m`; 3,600,001 ms prints `1h1ms`.
- `std::fmt::Display for ParseSpanError`: a non-empty one-line message that includes the unit for `UnknownUnit`/`OutOfOrder` and the offset for `MissingNumber`.
- `std::error::Error for ParseSpanError`: `source()` returns the inner error for `InvalidNumber`, `None` otherwise.
- `From<std::num::ParseIntError> for ParseSpanError`, giving `InvalidNumber`.

Input is one or more segments `<number><unit>` and nothing else (no spaces, signs or fractions). Units are `d` (86,400,000 ms), `h` (3,600,000), `m` (60,000), `s` (1,000) and `ms` (1). They must appear from largest to smallest, each at most once. `90m` and `1h30m` are the same `Span`; `2m500ms` is 120,500 ms.

Parse left to right and return the first error found. For each segment, in this order:

1. If it does not start with an ASCII digit: `MissingNumber(pos)`, `pos` being the byte offset where the segment starts (`"1h m"` gives 2).
2. Take the longest run of ASCII digits and parse it as `u64`; on failure `InvalidNumber(e)` with the `ParseIntError`.
3. Take the longest run of ASCII letters after it as the unit. If the run is empty (end of input or any other character): `MissingUnit`.
4. If it is not one of the five units: `UnknownUnit(run)`; `"3min"` gives `"min"`, `"5H"` gives `"H"`.
5. If the unit is not smaller than the previous segment's unit: `OutOfOrder(unit)`; `"1m1h"` and `"1h2h"` give `"h"`.
6. If the running total in milliseconds no longer fits in `u64`: `Overflow`.

The empty string gives `Empty`.
