package solution

import (
	"errors"
	"fmt"
	"io"
	"maps"
	"strconv"
	"strings"
	"testing"
	"testing/iotest"
)

type tkEntry struct{ section, key, value string }

// tkFlatten ignores sections without keys, so an implementation is free to
// create them or not.
func tkFlatten(cfg Config) map[string]string {
	flat := map[string]string{}
	for section, keys := range cfg {
		for key, value := range keys {
			flat[section+"\x00"+key] = value
		}
	}
	return flat
}

func tkParseOK(t *testing.T, input string, want ...tkEntry) {
	t.Helper()
	cfg, err := Parse(strings.NewReader(input))
	if err != nil {
		t.Errorf("Parse(%q) returned an error: %v", input, err)
		return
	}
	wantFlat := map[string]string{}
	for _, e := range want {
		wantFlat[e.section+"\x00"+e.key] = e.value
	}
	if got := tkFlatten(cfg); !maps.Equal(got, wantFlat) {
		t.Errorf("Parse(%q)\n got: %q\nwant: %q", input, got, wantFlat)
	}
}

// tkParseErr expects a *ParseError on wantLine that matches want and does not
// match other.
func tkParseErr(t *testing.T, input string, wantLine int, want, other error) {
	t.Helper()
	cfg, err := Parse(strings.NewReader(input))
	if err == nil {
		t.Errorf("Parse(%q) returned no error, want one on line %d", input, wantLine)
		return
	}
	if cfg != nil {
		t.Errorf("Parse(%q) returned a non-nil Config together with an error", input)
	}
	var pe *ParseError
	if !errors.As(err, &pe) {
		t.Errorf("Parse(%q): error %q (%T) is not a *ParseError", input, err, err)
		return
	}
	if pe.Line != wantLine {
		t.Errorf("Parse(%q): Line = %d, want %d", input, pe.Line, wantLine)
	}
	if !errors.Is(err, want) {
		t.Errorf("Parse(%q): errors.Is(err, %q) is false", input, want)
	}
	if errors.Is(err, other) {
		t.Errorf("Parse(%q): errors.Is(err, %q) is true, want false", input, other)
	}
}

func TestParseBasic(t *testing.T) {
	input := "# main settings\r\n" +
		"[server]\r\n" +
		"host = example.com\r\n" +
		"  port=8080  \r\n" +
		"\r\n" +
		"; database part\r\n" +
		"\t[ database ]\t\r\n" +
		"name\t=\torders\n" +
		"   # indented comment\n" +
		"\n" +
		"user = app\n"
	tkParseOK(t, input,
		tkEntry{"server", "host", "example.com"},
		tkEntry{"server", "port", "8080"},
		tkEntry{"database", "name", "orders"},
		tkEntry{"database", "user", "app"},
	)
}

func TestParseValueEdgeCases(t *testing.T) {
	input := "[app]\n" +
		"url = https://example.com/?a=1&b=2\n" +
		"note = keep # this ; too\n" +
		"empty =\n" +
		"spaced key = spaced  value\n" +
		"Name = upper\n" +
		"name = lower\n" +
		"last = no newline"
	tkParseOK(t, input,
		tkEntry{"app", "url", "https://example.com/?a=1&b=2"},
		tkEntry{"app", "note", "keep # this ; too"},
		tkEntry{"app", "empty", ""},
		tkEntry{"app", "spaced key", "spaced  value"},
		tkEntry{"app", "Name", "upper"},
		tkEntry{"app", "name", "lower"},
		tkEntry{"app", "last", "no newline"},
	)
}

func TestParseGlobalAndReopenedSections(t *testing.T) {
	input := "debug = true\n" +
		"[a]\n" +
		"x = 1\n" +
		"[b]\n" +
		"x = 2\n" +
		"[a]\n" +
		"y = 3\n"
	tkParseOK(t, input,
		tkEntry{"", "debug", "true"},
		tkEntry{"a", "x", "1"},
		tkEntry{"b", "x", "2"},
		tkEntry{"a", "y", "3"},
	)
	tkParseOK(t, "")
	tkParseOK(t, "\n# only a comment\n\n   \n; and another\n")
}

func TestSyntaxErrorLineNumber(t *testing.T) {
	// Blank and comment lines count, and the first bad line is the one reported.
	input := "# comment\n" +
		"\n" +
		"[server]\n" +
		"host = example.com\n" +
		"; another comment\n" +
		"port 8080\n" +
		"= also bad\n"
	tkParseErr(t, input, 6, ErrSyntax, ErrDuplicateKey)
	tkParseErr(t, "just some words\n", 1, ErrSyntax, ErrDuplicateKey)
	tkParseErr(t, "a = 1\r\n\r\nb = 2\r\noops\r\n", 4, ErrSyntax, ErrDuplicateKey)
}

func TestSyntaxErrorVariants(t *testing.T) {
	cases := []struct {
		input string
		line  int
	}{
		{"[s]\n= value\n", 2},
		{"[s]\nok = 1\n   =\n", 3},
		{"a = 1\n[unterminated\nb = 2\n", 2},
		{"[]\n", 1},
		{"a = 1\n\n[   ]\n", 3},
		{"a = 1\nlast line has no newline", 2},
	}
	for _, c := range cases {
		tkParseErr(t, c.input, c.line, ErrSyntax, ErrDuplicateKey)
	}
}

func TestDuplicateKey(t *testing.T) {
	tkParseErr(t, "[s]\nk = 1\nk = 2\n", 3, ErrDuplicateKey, ErrSyntax)
	tkParseErr(t, "k = 1\n\nk = 1\n", 3, ErrDuplicateKey, ErrSyntax)

	// The same key in another section is fine, but a section that is opened
	// again still remembers its keys.
	reopened := "[a]\n" +
		"x = 1\n" +
		"y = 2\n" +
		"[b]\n" +
		"x = 3\n" +
		"[a]\n" +
		"z = 9\n" +
		"x = 4\n"
	tkParseErr(t, reopened, 8, ErrDuplicateKey, ErrSyntax)
	tkParseOK(t, "[a]\nx = 1\n[b]\nx = 1\n",
		tkEntry{"a", "x", "1"},
		tkEntry{"b", "x", "1"},
	)
}

func TestParseErrorMethods(t *testing.T) {
	plain := &ParseError{Line: 7, Err: ErrSyntax}
	if got, want := plain.Error(), "line 7: "+ErrSyntax.Error(); got != want {
		t.Errorf("Error() = %q, want %q", got, want)
	}
	if plain.Unwrap() != ErrSyntax {
		t.Errorf("Unwrap() = %v, want ErrSyntax", plain.Unwrap())
	}

	cause := fmt.Errorf("key %q: %w", "port", ErrDuplicateKey)
	var err error = &ParseError{Line: 120, Err: cause}
	if got, want := err.Error(), "line 120: "+cause.Error(); got != want {
		t.Errorf("Error() = %q, want %q", got, want)
	}
	if !errors.Is(err, ErrDuplicateKey) {
		t.Error("errors.Is does not find ErrDuplicateKey behind a ParseError")
	}
	if errors.Is(err, ErrSyntax) || errors.Is(err, ErrNotFound) {
		t.Error("a duplicate-key ParseError also matches another sentinel error")
	}
}

func TestReadError(t *testing.T) {
	errRead := errors.New("disk on fire")
	readers := map[string]io.Reader{
		"fails at once":      iotest.ErrReader(errRead),
		"fails after 2 rows": io.MultiReader(strings.NewReader("[a]\nx = 1\n"), iotest.ErrReader(errRead)),
	}
	for name, r := range readers {
		cfg, err := Parse(r)
		if err == nil {
			t.Errorf("%s: Parse returned no error although the reader failed", name)
			continue
		}
		if !errors.Is(err, errRead) {
			t.Errorf("%s: error %q does not wrap the reader's error", name, err)
		}
		var pe *ParseError
		if errors.As(err, &pe) {
			t.Errorf("%s: a read error was reported as a *ParseError (line %d)", name, pe.Line)
		}
		if cfg != nil {
			t.Errorf("%s: Parse returned a non-nil Config together with an error", name)
		}
	}
}

func TestLongLine(t *testing.T) {
	long := strings.Repeat("x", 300_000)
	input := "[big]\nblob = " + long + "\nafter = 1\n"
	cfg, err := Parse(strings.NewReader(input))
	if err != nil {
		t.Fatalf("Parse returned an error for a %d-byte line: %v", len(long)+7, err)
	}
	if got := cfg["big"]["blob"]; got != long {
		t.Errorf("len(big.blob) = %d, want %d", len(got), len(long))
	}
	if got := cfg["big"]["after"]; got != "1" {
		t.Errorf("big.after = %q, want %q (the key after the long line)", got, "1")
	}
}

func TestIntAccessor(t *testing.T) {
	cfg := Config{
		"server": {"port": "8080", "offset": "-5", "name": "eighty"},
	}
	for key, want := range map[string]int{"port": 8080, "offset": -5} {
		if got, err := cfg.Int("server", key); err != nil || got != want {
			t.Errorf("Int(server, %s) = (%d, %v), want (%d, nil)", key, got, err, want)
		}
	}

	for _, miss := range []struct{ section, key string }{{"server", "missing"}, {"nosuch", "port"}} {
		_, err := cfg.Int(miss.section, miss.key)
		if !errors.Is(err, ErrNotFound) {
			t.Errorf("Int(%s, %s): err = %v, want one that wraps ErrNotFound", miss.section, miss.key, err)
			continue
		}
		if want := miss.section + "." + miss.key; !strings.Contains(err.Error(), want) {
			t.Errorf("Int(%s, %s): message %q does not contain %q", miss.section, miss.key, err, want)
		}
	}

	_, err := cfg.Int("server", "name")
	var numErr *strconv.NumError
	switch {
	case err == nil:
		t.Error("Int(server, name) returned no error for a value that is not an integer")
	case !errors.As(err, &numErr):
		t.Errorf("Int(server, name): error %q does not wrap a *strconv.NumError", err)
	case errors.Is(err, ErrNotFound):
		t.Errorf("Int(server, name): error %q matches ErrNotFound although the key exists", err)
	case !strings.Contains(err.Error(), "server.name"):
		t.Errorf("Int(server, name): message %q does not contain %q", err, "server.name")
	}
}
