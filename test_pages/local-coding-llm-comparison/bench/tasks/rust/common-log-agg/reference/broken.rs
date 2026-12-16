// Broken on purpose: the rate is rounded instead of truncated, and p95 is read
// at the 0-based index floor(0.95 * count), one too far when count is a multiple of 20.
use std::collections::HashMap;
use std::io::{self, Read, Write};

#[derive(Default)]
struct Service {
    errors: usize,
    latencies: Vec<u32>,
}

fn is_level(s: &str) -> bool {
    matches!(s, "DEBUG" | "INFO" | "WARN" | "ERROR")
}

/// Digits only: `str::parse` alone would also accept a leading `+`.
fn parse_latency(s: &str) -> Option<u32> {
    if s.bytes().all(|b| b.is_ascii_digit()) {
        s.parse().ok()
    } else {
        None
    }
}

fn main() -> io::Result<()> {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;

    let mut services: HashMap<&str, Service> = HashMap::new();
    let (mut valid, mut invalid) = (0usize, 0usize);
    for line in input.lines() {
        let fields: Vec<&str> = line.split(' ').filter(|f| !f.is_empty()).collect();
        if fields.is_empty() {
            continue;
        }
        let latency = match fields[..] {
            [_, level, _, latency, ..] if is_level(level) => parse_latency(latency),
            _ => None,
        };
        let Some(latency) = latency else {
            invalid += 1;
            continue;
        };
        valid += 1;
        let service = services.entry(fields[2]).or_default();
        service.latencies.push(latency);
        if fields[1] == "ERROR" {
            service.errors += 1;
        }
    }

    // (rate, name, count, errors, p95)
    let mut rows: Vec<(usize, &str, usize, usize, u32)> = Vec::with_capacity(services.len());
    for (name, service) in &mut services {
        service.latencies.sort_unstable();
        let count = service.latencies.len();
        let rate = (service.errors * 20000 + count) / (2 * count); // BUG: rounds half up
        let index = (95 * count / 100).min(count - 1); // BUG: should be ceil(0.95 * count) - 1
        rows.push((rate, name, count, service.errors, service.latencies[index]));
    }
    rows.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(b.1)));

    let mut out = String::new();
    for (rate, name, count, errors, p95) in rows {
        out.push_str(&format!(
            "{name} {count} {errors} {}.{:02} {p95}\n",
            rate / 100,
            rate % 100
        ));
    }
    out.push_str(&format!("valid={valid} invalid={invalid}\n"));
    io::stdout().write_all(out.as_bytes())
}
