// Reference solution for common-log-agg.
import { readFileSync } from "node:fs";

const LEVELS = new Set(["DEBUG", "INFO", "WARN", "ERROR"]);
const DIGITS = /^[0-9]+$/; // Number() alone would also accept "+5", "1e3" and "0x1F"

const services = new Map();
let valid = 0;
let invalid = 0;

for (const line of readFileSync(0, "utf8").split("\n")) {
	const fields = line.split(" ").filter((field) => field !== "");
	if (fields.length === 0) continue;
	const [, level, name, latency] = fields;
	if (fields.length < 4 || !LEVELS.has(level) || !DIGITS.test(latency)) {
		invalid += 1;
		continue;
	}
	valid += 1;
	let service = services.get(name);
	if (!service) {
		service = { errors: 0, latencies: [] };
		services.set(name, service);
	}
	service.latencies.push(Number(latency));
	if (level === "ERROR") service.errors += 1;
}

const rows = [];
for (const [name, { errors, latencies }] of services) {
	latencies.sort((a, b) => a - b); // the default sort compares as strings
	const count = latencies.length;
	const rate = Math.floor((errors * 10000) / count);
	const rank = Math.ceil((95 * count) / 100);
	rows.push({ name, count, errors, rate, p95: latencies[rank - 1] });
}
// plain < on strings compares code units, which is byte order for ASCII
rows.sort(
	(a, b) => b.rate - a.rate || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
);

const out = rows.map(({ name, count, errors, rate, p95 }) => {
	const cents = String(rate % 100).padStart(2, "0");
	return `${name} ${count} ${errors} ${Math.floor(rate / 100)}.${cents} ${p95}`;
});
out.push(`valid=${valid} invalid=${invalid}`);
process.stdout.write(`${out.join("\n")}\n`);
