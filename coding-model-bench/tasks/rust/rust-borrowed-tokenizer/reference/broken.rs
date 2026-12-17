//! Wrong on purpose: compiles, but a number swallows a trailing dot and a
//! string ends at any quote whose previous character is not a backslash.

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

pub struct Tokenizer<'a> {
    input: &'a str,
    pos: usize,
    done: bool,
}

impl<'a> Tokenizer<'a> {
    pub fn new(input: &'a str) -> Self {
        Tokenizer {
            input,
            pos: 0,
            done: false,
        }
    }

    fn take_while(&mut self, pred: impl Fn(char) -> bool) -> &'a str {
        let rest = &self.input[self.pos..];
        let len = rest.find(|c: char| !pred(c)).unwrap_or(rest.len());
        self.pos += len;
        &rest[..len]
    }
}

impl<'a> Iterator for Tokenizer<'a> {
    type Item = Result<Token<'a>, LexError>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.done {
            return None;
        }
        loop {
            self.take_while(char::is_whitespace);
            if !self.input[self.pos..].starts_with('#') {
                break;
            }
            self.take_while(|c| c != '\n');
        }
        let rest = &self.input[self.pos..];
        let c = rest.chars().next()?;
        if c == '_' || c.is_alphabetic() {
            return Some(Ok(Token::Ident(
                self.take_while(|c| c == '_' || c.is_alphanumeric()),
            )));
        }
        if c.is_ascii_digit() {
            // bug: "7." and "1.2.3" become one number
            return Some(Ok(Token::Number(
                self.take_while(|c| c.is_ascii_digit() || c == '.'),
            )));
        }
        if c == '"' {
            let body = &rest[1..];
            let mut prev = '"';
            for (i, ch) in body.char_indices() {
                // bug: `\\"` is treated as an escaped quote
                if ch == '"' && prev != '\\' {
                    self.pos += i + 2;
                    return Some(Ok(Token::Str(&body[..i])));
                }
                prev = ch;
            }
            self.done = true;
            return Some(Err(LexError::UnterminatedString(self.pos)));
        }
        self.pos += c.len_utf8();
        Some(Ok(Token::Symbol(c)))
    }
}
