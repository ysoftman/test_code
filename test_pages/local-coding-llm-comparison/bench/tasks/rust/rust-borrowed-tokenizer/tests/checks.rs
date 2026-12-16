// Checks for rust-borrowed-tokenizer. Every `fn check_*` is one check; run.sh
// runs each in its own process, so a panic or a hang costs only that check.
#[path = "../solution.rs"]
mod solution;

use solution::Token::{Ident, Number, Str, Symbol};
use solution::{LexError, Token, Tokenizer};

/// Reads at most 1000 items, so a tokenizer that never ends fails fast.
fn lex(input: &str) -> Vec<Result<Token<'_>, LexError>> {
    Tokenizer::new(input).take(1000).collect()
}

fn tokens(input: &str) -> Vec<Token<'_>> {
    lex(input)
        .into_iter()
        .map(|item| item.unwrap_or_else(|e| panic!("{input:?}: unexpected {e:?}")))
        .collect()
}

#[test]
fn check_idents_and_symbols() {
    assert_eq!(
        tokens("foo = bar_2;"),
        [Ident("foo"), Symbol('='), Ident("bar_2"), Symbol(';')]
    );
    assert_eq!(tokens("_x1+y"), [Ident("_x1"), Symbol('+'), Ident("y")]);
    assert_eq!(
        tokens("a==b"),
        [Ident("a"), Symbol('='), Symbol('='), Ident("b")]
    );
}

#[test]
fn check_numbers() {
    assert_eq!(
        tokens("42 1.5 007"),
        [Number("42"), Number("1.5"), Number("007")]
    );
    assert_eq!(tokens("x1 1x"), [Ident("x1"), Number("1"), Ident("x")]);
    assert_eq!(
        tokens("f(3.25,10)"),
        [
            Ident("f"),
            Symbol('('),
            Number("3.25"),
            Symbol(','),
            Number("10"),
            Symbol(')')
        ]
    );
}

#[test]
fn check_number_dot_needs_a_digit() {
    assert_eq!(tokens("7."), [Number("7"), Symbol('.')]);
    assert_eq!(tokens("1.x"), [Number("1"), Symbol('.'), Ident("x")]);
    assert_eq!(tokens("1.2.3"), [Number("1.2"), Symbol('.'), Number("3")]);
    assert_eq!(tokens(".5"), [Symbol('.'), Number("5")]);
    assert_eq!(
        tokens("3..4"),
        [Number("3"), Symbol('.'), Symbol('.'), Number("4")]
    );
}

#[test]
fn check_non_ascii_text() {
    assert_eq!(
        tokens("naïve_1 → 日本語+x"),
        [
            Ident("naïve_1"),
            Symbol('→'),
            Ident("日本語"),
            Symbol('+'),
            Ident("x")
        ]
    );
    assert_eq!(tokens("é1"), [Ident("é1")]);
    assert_eq!(tokens("1é"), [Number("1"), Ident("é")]);
    // U+00A0 and U+3000 are whitespace for char::is_whitespace
    assert_eq!(tokens("\u{a0}a\u{3000}b"), [Ident("a"), Ident("b")]);
}

#[test]
fn check_strings_and_escapes() {
    assert_eq!(
        tokens(r#"say "hi there" now"#),
        [Ident("say"), Str("hi there"), Ident("now")]
    );
    assert_eq!(tokens(r#""" """#), [Str(""), Str("")]);
    assert_eq!(tokens(r#""a\"b""#), [Str(r#"a\"b"#)]);
    // an escaped backslash does not escape the closing quote
    assert_eq!(tokens(r#""x\\" y"#), [Str(r"x\\"), Ident("y")]);
    // the escaped character may be longer than one byte
    assert_eq!(tokens(r#""a\→b"c"#), [Str(r"a\→b"), Ident("c")]);
    assert_eq!(tokens("\"two\nlines # kept\""), [Str("two\nlines # kept")]);
}

#[test]
fn check_unterminated_string() {
    let mut t = Tokenizer::new("é = \"abc");
    assert_eq!(t.next(), Some(Ok(Ident("é"))));
    assert_eq!(t.next(), Some(Ok(Symbol('='))));
    // byte offset: é takes two bytes
    assert_eq!(t.next(), Some(Err(LexError::UnterminatedString(5))));

    assert_eq!(
        Tokenizer::new("\"").next(),
        Some(Err(LexError::UnterminatedString(0)))
    );
    // the only quote left is escaped
    assert_eq!(
        Tokenizer::new(r#""abc\""#).next(),
        Some(Err(LexError::UnterminatedString(0)))
    );
    assert_eq!(
        Tokenizer::new("x \"abc\\").nth(1),
        Some(Err(LexError::UnterminatedString(2)))
    );
}

#[test]
fn check_none_forever_after_end_or_error() {
    let mut t = Tokenizer::new("a b ");
    assert_eq!(t.next(), Some(Ok(Ident("a"))));
    assert_eq!(t.next(), Some(Ok(Ident("b"))));
    for _ in 0..3 {
        assert_eq!(t.next(), None);
    }

    let mut t = Tokenizer::new("ok \"open and more");
    assert_eq!(t.next(), Some(Ok(Ident("ok"))));
    assert_eq!(t.next(), Some(Err(LexError::UnterminatedString(3))));
    for _ in 0..3 {
        assert_eq!(t.next(), None);
    }

    assert_eq!(
        lex("a \"b"),
        [Ok(Ident("a")), Err(LexError::UnterminatedString(2))]
    );
}

#[test]
fn check_comments() {
    assert_eq!(tokens("a # comment \"x\n b#end"), [Ident("a"), Ident("b")]);
    assert_eq!(tokens("#\n#\nx"), [Ident("x")]);
    assert_eq!(tokens("\"#not\" 1 # 2"), [Str("#not"), Number("1")]);
    assert!(tokens("# only a comment").is_empty());
    assert!(tokens("  # one\n\t# two\n").is_empty());
}

#[test]
fn check_empty_and_blank_input() {
    assert_eq!(Tokenizer::new("").next(), None);
    assert_eq!(Tokenizer::new(" \t\r\n ").next(), None);
    assert!(tokens("\n\n").is_empty());
}

/// The tokenizer is dropped when this returns: the slices must borrow from
/// `input`, not from the tokenizer.
fn idents(input: &str) -> Vec<&str> {
    Tokenizer::new(input)
        .take(1000)
        .filter_map(|item| match item {
            Ok(Ident(s)) => Some(s),
            _ => None,
        })
        .collect()
}

#[test]
fn check_tokens_are_slices_of_the_input() {
    let owned = String::from("alpha 12.5 \"str\" béta");
    assert_eq!(idents(&owned), ["alpha", "béta"]);

    // (offset into the input, length) of every token's text
    let base = owned.as_ptr() as usize;
    let spans: Vec<(usize, usize)> = tokens(&owned)
        .into_iter()
        .map(|token| match token {
            Ident(s) | Number(s) | Str(s) => ((s.as_ptr() as usize).wrapping_sub(base), s.len()),
            Symbol(c) => panic!("unexpected symbol {c:?}"),
        })
        .collect();
    assert_eq!(spans, [(0, 5), (6, 4), (12, 3), (17, 5)]);
}
