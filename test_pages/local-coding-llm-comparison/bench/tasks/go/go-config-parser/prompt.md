# Config parser with precise errors

Write `solution.go` for Go 1.27 using only the standard library. Use
`package solution`.

## API

```go
var (
    ErrSyntax       = errors.New("syntax error")
    ErrDuplicateKey = errors.New("duplicate key")
    ErrNotFound     = errors.New("not found")
)

type ParseError struct {
    Line int   // 1-based line number
    Err  error // ErrSyntax or ErrDuplicateKey, possibly wrapped
}

func (e *ParseError) Error() string // "line <Line>: <Err.Error()>", e.g. "line 3: syntax error"
func (e *ParseError) Unwrap() error // returns Err

type Config map[string]map[string]string // section -> key -> value

func Parse(r io.Reader) (Config, error)
func (c Config) Int(section, key string) (int, error)
```

## Format

Input lines end with `\n`, and every line counts for line numbers. Each line is
trimmed of surrounding whitespace (including a trailing `\r`) and is then one
of:

- empty, or a comment starting with `#` or `;`: ignored.
- a section header `[name]`: a line starting with `[` must end with `]`. The
  name between the brackets is trimmed and must not be empty. Later keys belong
  to that section. A repeated header continues the same section.
- `key = value`, split at the first `=`. Key and value are trimmed, and
  whitespace inside them is kept. The key must not be empty. The value may be
  empty and may contain `=`, `#` or `;`.

A line that fits none of these forms, including one with an empty key or a
malformed header, is a syntax error. A key that already exists in its section
is a duplicate-key error. Keys before the first header belong to the section
`""`. Section names and keys are case-sensitive. A line may be up to 1 MiB
long, and the last line may lack its `\n`.

## Errors

- `Parse` stops at the first invalid line and returns a nil `Config` and a
  `*ParseError` with that line's number. `errors.Is` must match `ErrSyntax` or
  `ErrDuplicateKey` respectively, and not the other one.
- If `r` fails with an error other than `io.EOF`, `Parse` returns a nil
  `Config` and an error that wraps it, so `errors.Is` matches the reader's
  error. That error is not a `*ParseError`.
- `Int` converts the value with `strconv.Atoi`. If the section or key is
  missing, its error wraps `ErrNotFound`. If the value is not an integer, its
  error wraps the `*strconv.NumError`, so `errors.As` finds it. In both cases
  the message contains `section.key`, for example `server.port`.
