// Broken on purpose: the rate is rounded instead of truncated, and p95 is read
// at the 0-based index floor(0.95 * count), one too far when count is a multiple of 20.
package main

import (
	"bufio"
	"cmp"
	"fmt"
	"os"
	"slices"
	"strconv"
	"strings"
)

type service struct {
	errors    int
	latencies []int
}

type row struct {
	name                     string
	count, errors, rate, p95 int
}

func isLevel(s string) bool {
	return s == "DEBUG" || s == "INFO" || s == "WARN" || s == "ERROR"
}

// parseLatency accepts digits only; strconv.Atoi alone would also take "+5".
func parseLatency(s string) (int, bool) {
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return 0, false
		}
	}
	n, err := strconv.Atoi(s)
	return n, err == nil
}

func main() {
	services := map[string]*service{}
	valid, invalid := 0, 0

	in := bufio.NewScanner(os.Stdin)
	for in.Scan() {
		fields := strings.Fields(in.Text())
		if len(fields) == 0 {
			continue
		}
		if len(fields) < 4 || !isLevel(fields[1]) {
			invalid++
			continue
		}
		latency, ok := parseLatency(fields[3])
		if !ok {
			invalid++
			continue
		}
		valid++
		svc := services[fields[2]]
		if svc == nil {
			svc = &service{}
			services[fields[2]] = svc
		}
		svc.latencies = append(svc.latencies, latency)
		if fields[1] == "ERROR" {
			svc.errors++
		}
	}
	if err := in.Err(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}

	rows := make([]row, 0, len(services))
	for name, svc := range services {
		slices.Sort(svc.latencies)
		count := len(svc.latencies)
		rate := (svc.errors*20000 + count) / (2 * count) // BUG: rounds half up
		index := min(95*count/100, count-1)              // BUG: should be ceil(0.95 * count) - 1
		rows = append(rows, row{name, count, svc.errors, rate, svc.latencies[index]})
	}
	slices.SortFunc(rows, func(a, b row) int {
		return cmp.Or(cmp.Compare(b.rate, a.rate), strings.Compare(a.name, b.name))
	})

	out := bufio.NewWriter(os.Stdout)
	defer out.Flush()
	for _, r := range rows {
		fmt.Fprintf(out, "%s %d %d %d.%02d %d\n", r.name, r.count, r.errors, r.rate/100, r.rate%100, r.p95)
	}
	fmt.Fprintf(out, "valid=%d invalid=%d\n", valid, invalid)
}
