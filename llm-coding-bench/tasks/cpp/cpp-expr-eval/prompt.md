# Expression evaluator returning a value or an error position

Write `solution.cpp` in C++20 using only the standard library. Do not define `main`.

Define exactly these types and this function at global scope:

```cpp
enum class ErrorKind { Syntax, UnknownName, DivisionByZero };

struct EvalError {
    ErrorKind kind;
    std::size_t pos;  // 0-based character index into the input
};

using Result = std::variant<double, EvalError>;
using Lookup = std::function<std::optional<double>(std::string_view)>;

Result evaluate(std::string_view expr, const Lookup& lookup);
```

`evaluate` computes an arithmetic expression over `double` and returns the value, or the first error it finds. It must not throw.

Grammar (spaces and tabs may appear between tokens and are ignored):

```text
expr   := term  (('+' | '-') term)*
term   := unary (('*' | '/') unary)*
unary  := '-' unary | power
power  := atom ('^' unary)?
atom   := number | name | '(' expr ')'
number := digit+ ('.' digit+)?
name   := (letter | '_') (letter | digit | '_')*
```

So `+ - * /` associate to the left, `^` is `std::pow` and associates to the right, and unary minus binds less tightly than `^`: `-2^2` is `-4`, `2^-2` is `0.25` and `2^3^2` is `512`. The whole input must be one `expr`.

A `name` is a variable. Call `lookup` with exactly the characters of the name; it returns the value, or `std::nullopt` when the variable does not exist. `lookup` is never empty.

Errors:

- `UnknownName`: `lookup` returned `std::nullopt`. `pos` is the index of the first character of the name.
- `DivisionByZero`: the right operand of `/` evaluated to zero. `pos` is the index of that `/`.
- `Syntax`: the input does not match the grammar. `pos` is the index of the first character that cannot continue a valid expression, for example the `$` in `2 $ 3`, the `4` in `3 4`, the `*` in `1+*2` or the second `)` in `(1+2))`. If the input ends where more is required, as in `1 +`, `(1+2`, an empty string or only blanks, `pos` is `expr.size()`.

`expr` is not null-terminated and may be a slice of a larger buffer: never read at or beyond `expr.data() + expr.size()`. Expressions can be several thousand characters long, with parentheses nested a few hundred levels deep.
