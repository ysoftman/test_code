// Package solution parses a small INI-like configuration format.
//
// This version is wrong on purpose: it never looks at the scanner's error, so
// a failing reader and a line over 64 KiB both end the input silently, and Int
// formats its cause with %v, which hides it from errors.Is and errors.As.
package solution

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// Sentinel errors.
var (
	ErrSyntax       = errors.New("syntax error")
	ErrDuplicateKey = errors.New("duplicate key")
	ErrNotFound     = errors.New("not found")
)

// ParseError reports the line on which parsing stopped.
type ParseError struct {
	Line int
	Err  error
}

func (e *ParseError) Error() string { return fmt.Sprintf("line %d: %v", e.Line, e.Err) }

// Unwrap returns the cause.
func (e *ParseError) Unwrap() error { return e.Err }

// Config maps a section name to its keys and values.
type Config map[string]map[string]string

// Parse reads r line by line.
func Parse(r io.Reader) (Config, error) {
	cfg := Config{}
	section := ""
	scanner := bufio.NewScanner(r)
	for line := 1; scanner.Scan(); line++ {
		text := strings.TrimSpace(scanner.Text())
		if text == "" || text[0] == '#' || text[0] == ';' {
			continue
		}
		if text[0] == '[' {
			name, closed := strings.CutSuffix(text[1:], "]")
			name = strings.TrimSpace(name)
			if !closed || name == "" {
				return nil, &ParseError{Line: line, Err: ErrSyntax}
			}
			section = name
			continue
		}
		key, value, found := strings.Cut(text, "=")
		key, value = strings.TrimSpace(key), strings.TrimSpace(value)
		if !found || key == "" {
			return nil, &ParseError{Line: line, Err: ErrSyntax}
		}
		if _, dup := cfg[section][key]; dup {
			return nil, &ParseError{Line: line, Err: ErrDuplicateKey}
		}
		if cfg[section] == nil {
			cfg[section] = map[string]string{}
		}
		cfg[section][key] = value
	}
	return cfg, nil
}

// Int returns the value of section.key as an integer.
func (c Config) Int(section, key string) (int, error) {
	text, ok := c[section][key]
	if !ok {
		return 0, fmt.Errorf("%s.%s: %v", section, key, ErrNotFound)
	}
	n, err := strconv.Atoi(text)
	if err != nil {
		return 0, fmt.Errorf("%s.%s: %v", section, key, err)
	}
	return n, nil
}
