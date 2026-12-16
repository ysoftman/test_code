# Log aggregation

Write a complete JavaScript program for Node.js 26 (one file, `solution.mjs`, an ES module: use `import`, not `require`) that uses only Node's built-in modules. It is run as `node solution.mjs`.

Read log lines from standard input until EOF, print per-service statistics to standard output and exit with status 0.

## Input

ASCII text without tabs: at most 100,000 lines of at most 200 characters, ending in `\n` (the last one may lack it). Split each line into fields on runs of spaces, ignoring leading and trailing spaces. A line with no fields is skipped and never counted.

A line is **valid** when all of these hold:

- It has at least 4 fields: `timestamp level service latency`, then optional message words. Timestamp and message are never inspected.
- `level` is exactly `DEBUG`, `INFO`, `WARN` or `ERROR`.
- `latency` consists only of the digits `0`-`9`, so `+5`, `-5`, `1.5`, `1e3` and `12ms` are rejected. Leading zeros are allowed (`007` is 7) and the value fits in a signed 32-bit integer.

Any other line with at least one field is **invalid**: it is counted and otherwise ignored.

## Statistics

Service names are case-sensitive. For each service with a valid line, over its valid lines:

- `count`: number of lines.
- `errors`: number of lines with level `ERROR`.
- `rate`: the integer `floor(errors * 10000 / count)`, the error percentage in hundredths, truncated, never rounded.
- `p95`: sort the latencies ascending as numbers and take the one at 1-based position `ceil(0.95 * count)` (count 1 → 1, 20 → 19, 21 → 20, 100 → 95).

## Output

One line per service, fields separated by single spaces:

```text
<service> <count> <errors> <rate> <p95>
```

`<rate>` is `rate / 100`, a dot, then `rate % 100` as exactly two digits: 2 errors in 3 lines give `66.66`, 1 in 20 gives `5.00`, 3 in 3 give `100.00`. `<p95>` is a decimal integer without leading zeros.

Order the lines by the integer `rate`, highest first; equal rates by name ascending in byte order (`API` before `api`).

Then print one final line, even when no line was valid:

```text
valid=<number of valid lines> invalid=<number of invalid lines>
```

## Example

Input:

```text
2026-12-01T10:00:00Z INFO auth 120 login ok
2026-12-01T10:00:01Z ERROR auth 950 upstream timeout
2026-12-01T10:00:02Z WARN db 40
bad line
2026-12-01T10:00:03Z INFO auth 80 token refreshed
```

Output:

```text
auth 3 1 33.33 950
db 1 0 0.00 40
valid=4 invalid=1
```
