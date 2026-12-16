// Package solution parses a small INI-like configuration format and reports
// errors that callers can tell apart with errors.Is and errors.As.
package solution

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// Sentinel errors. Match them with errors.Is.
var (
	ErrSyntax       = errors.New("syntax error")
	ErrDuplicateKey = errors.New("duplicate key")
	ErrNotFound     = errors.New("not found")
)

// ParseError reports the line on which parsing stopped.
type ParseError struct {
	Line int   // 1-based line number
	Err  error // ErrSyntax or ErrDuplicateKey, possibly wrapped
}

func (e *ParseError) Error() string { return fmt.Sprintf("line %d: %v", e.Line, e.Err) }

// Unwrap lets errors.Is and errors.As see the cause.
func (e *ParseError) Unwrap() error { return e.Err }

// Config maps a section name to its keys and values.
type Config map[string]map[string]string

// Parse reads the whole of r. It stops at the first invalid line with a
// *ParseError, and wraps any error r reports.
func Parse(r io.Reader) (Config, error) {
	cfg := Config{}
	section := ""
	// A bufio.Scanner would give up on lines over 64 KiB.
	br := bufio.NewReader(r)
	for line := 1; ; line++ {
		text, readErr := br.ReadString('\n')
		if readErr != nil && readErr != io.EOF {
			return nil, fmt.Errorf("read config: %w", readErr)
		}
		if err := cfg.add(&section, strings.TrimSpace(text)); err != nil {
			return nil, &ParseError{Line: line, Err: err}
		}
		if readErr == io.EOF {
			return cfg, nil
		}
	}
}

// add applies one trimmed line to the config.
func (c Config) add(section *string, line string) error {
	switch {
	case line == "" || line[0] == '#' || line[0] == ';':
		return nil
	case line[0] == '[':
		name, closed := strings.CutSuffix(line[1:], "]")
		name = strings.TrimSpace(name)
		if !closed || name == "" {
			return ErrSyntax
		}
		*section = name
		return nil
	}
	key, value, found := strings.Cut(line, "=")
	key, value = strings.TrimSpace(key), strings.TrimSpace(value)
	if !found || key == "" {
		return ErrSyntax
	}
	if _, dup := c[*section][key]; dup {
		return fmt.Errorf("%w %q", ErrDuplicateKey, key)
	}
	if c[*section] == nil {
		c[*section] = map[string]string{}
	}
	c[*section][key] = value
	return nil
}

// Int returns the value of section.key as an integer.
func (c Config) Int(section, key string) (int, error) {
	text, ok := c[section][key]
	if !ok {
		return 0, fmt.Errorf("%s.%s: %w", section, key, ErrNotFound)
	}
	n, err := strconv.Atoi(text)
	if err != nil {
		return 0, fmt.Errorf("%s.%s: %w", section, key, err)
	}
	return n, nil
}
