# Borrowing tokenizer

Write `solution.rs`, a Rust library module (edition 2024, built with plain `rustc`, standard library only, no `unsafe`). It is loaded with `mod solution;`, so the items below must be `pub` and no `main` is needed.

```rust
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Token<'a> {
    Ident(&'a str),
    Number(&'a str),
    Str(&'a str),
    Symbol(char),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LexError {
    UnterminatedString(usize),
}

pub struct Tokenizer<'a> { /* private fields */ }

impl<'a> Tokenizer<'a> {
    pub fn new(input: &'a str) -> Self;
}

impl<'a> Iterator for Tokenizer<'a> {
    type Item = Result<Token<'a>, LexError>;
}
```

Every `&'a str` in a token must be a sub-slice of `input` (no copying, no allocation), so tokens stay usable after the tokenizer is dropped.

At each step, skip whitespace (`char::is_whitespace`) and comments (from `#` up to the next `\n` or the end of input), then produce one token:

- **Ident**: `_` or a `char::is_alphabetic` character, followed by any number of `_` or `char::is_alphanumeric` characters. Non-ASCII letters count: `naïve_1` is one identifier.
- **Number**: one or more ASCII digits, optionally followed by `.` and one or more ASCII digits. The dot belongs to the number only when a digit follows it: `1.5` is `Number("1.5")`, `7.` is `Number("7")` then `Symbol('.')`, and `1.2.3` is `Number("1.2")`, `Symbol('.')`, `Number("3")`.
- **Str**: starts at `"` and runs to the closing `"`. Inside, a backslash escapes the next character, whatever it is, so `\"` does not close the string while the quote in `\\"` does. The token holds the raw text between the quotes with escapes left untouched: the input `"a\"b"` gives the four characters `a\"b`, and `""` gives `Str("")`. Newlines and `#` inside a string are ordinary text.
- **Symbol**: any other single character, including non-ASCII ones such as `→`.

If the input ends before a string is closed, yield `Err(LexError::UnterminatedString(pos))`, where `pos` is the byte offset of the opening quote in `input`.

After the end of input, and after an error has been yielded, `next()` returns `None` on every later call.
