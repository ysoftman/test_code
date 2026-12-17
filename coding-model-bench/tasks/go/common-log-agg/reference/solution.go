// Reference solution for common-log-agg.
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
		rank := (95*count + 99) / 100 // ceil(0.95 * count) without floats
		rows = append(rows, row{name, count, svc.errors, svc.errors * 10000 / count, svc.latencies[rank-1]})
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
