//! Zero-copy tokenizer: every token borrows from the input string.

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Token<'a> {
    Ident(&'a str),
    Number(&'a str),
    Str(&'a str),
    Symbol(char),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LexError {
    /// Byte offset of the opening quote.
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

    fn rest(&self) -> &'a str {
        &self.input[self.pos..]
    }

    /// Advances while `pred` holds and returns the consumed slice.
    fn take_while(&mut self, pred: impl Fn(char) -> bool) -> &'a str {
        let rest = self.rest();
        let len = rest.find(|c: char| !pred(c)).unwrap_or(rest.len());
        self.pos += len;
        &rest[..len]
    }

    fn skip_trivia(&mut self) {
        loop {
            self.take_while(char::is_whitespace);
            if !self.rest().starts_with('#') {
                return;
            }
            self.take_while(|c| c != '\n');
        }
    }

    fn number(&mut self) -> &'a str {
        let start = self.pos;
        self.take_while(|c| c.is_ascii_digit());
        // the dot is part of the number only when a digit follows it
        let mut after = self.rest().chars();
        if after.next() == Some('.') && after.next().is_some_and(|c| c.is_ascii_digit()) {
            self.pos += 1;
            self.take_while(|c| c.is_ascii_digit());
        }
        &self.input[start..self.pos]
    }

    fn string(&mut self) -> Result<&'a str, LexError> {
        let open = self.pos;
        let body = &self.input[open + 1..];
        let mut chars = body.char_indices();
        while let Some((i, c)) = chars.next() {
            match c {
                '\\' => {
                    chars.next();
                }
                '"' => {
                    self.pos = open + i + 2;
                    return Ok(&body[..i]);
                }
                _ => {}
            }
        }
        Err(LexError::UnterminatedString(open))
    }
}

impl<'a> Iterator for Tokenizer<'a> {
    type Item = Result<Token<'a>, LexError>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.done {
            return None;
        }
        self.skip_trivia();
        let Some(c) = self.rest().chars().next() else {
            self.done = true;
            return None;
        };
        let token = if c == '_' || c.is_alphabetic() {
            Token::Ident(self.take_while(|c| c == '_' || c.is_alphanumeric()))
        } else if c.is_ascii_digit() {
            Token::Number(self.number())
        } else if c == '"' {
            match self.string() {
                Ok(s) => Token::Str(s),
                Err(e) => {
                    self.done = true;
                    return Some(Err(e));
                }
            }
        } else {
            self.pos += c.len_utf8();
            Token::Symbol(c)
        };
        Some(Ok(token))
    }
}
