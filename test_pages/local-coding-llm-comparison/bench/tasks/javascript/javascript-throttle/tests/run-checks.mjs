// Grades solution.mjs for run.sh: import check, lint count, then every check
// of tests/solution.test.mjs in its own node process.
//
// Usage: node tests/run-checks.mjs <total checks> <export>[,<export>...]
//
// Check names in the test file start with a two-digit id ("01 ", "02 ", ...).
// One process per check keeps a check that never returns, even a synchronous
// infinite loop, from taking the other checks down with it. The checks run in
// parallel, so the whole run stays short when all of them hang.
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

// node:test limit for one check. Catches promises that never settle.
const TEST_TIMEOUT_MS = 10_000;
// Hard limit for one child process. Catches synchronous infinite loops.
const KILL_AFTER_MS = 15_000;
// Output kept per stream, so a solution that prints in a loop stays harmless.
const MAX_OUTPUT_CHARS = 1024 * 1024;

const SOLUTION = "solution.mjs";
const TEST_FILE = path.join("tests", "solution.test.mjs");

const total = Number(process.argv[2]);
const exportNames = (process.argv[3] ?? "").split(",").filter(Boolean);

function run(command, args) {
	return new Promise((resolve) => {
		const result = { code: null, timedOut: false, stdout: "", stderr: "" };
		const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
		for (const name of ["stdout", "stderr"]) {
			child[name].on("data", (chunk) => {
				if (result[name].length < MAX_OUTPUT_CHARS) result[name] += chunk;
			});
		}
		const timer = setTimeout(() => {
			result.timedOut = true;
			child.kill("SIGKILL");
		}, KILL_AFTER_MS);
		const finish = (code) => {
			clearTimeout(timer);
			result.code = typeof code === "number" ? code : null;
			resolve(result);
		};
		// "error" covers a command that cannot be started at all.
		child.on("error", finish);
		child.on("close", finish);
	});
}

function excerpt(text, maxLines = 25) {
	return text
		.split("\n")
		.filter((line) => line.trim() !== "")
		.slice(0, maxLines)
		.map((line) => `    ${line.slice(0, 300)}`)
		.join("\n");
}

function importSolution() {
	const url = pathToFileURL(path.resolve(SOLUTION)).href;
	const probe = `
    const solution = await import(${JSON.stringify(url)});
    const missing = ${JSON.stringify(exportNames)}.filter(
      (name) => typeof solution[name] !== "function",
    );
    if (missing.length > 0) {
      console.error("missing function export: " + missing.join(", "));
      process.exit(1);
    }
    process.exit(0);
  `;
	return run(process.execPath, ["--input-type=module", "--eval", probe]);
}

// Errors plus warnings from the summary of biome's JSON report.
async function lintCount() {
	for (const biome of ["biome", "/opt/homebrew/bin/biome"]) {
		const { stdout } = await run(biome, [
			"lint",
			"--reporter=json",
			"--max-diagnostics=none",
			SOLUTION,
		]);
		try {
			const { errors, warnings } = JSON.parse(stdout).summary;
			if (Number.isInteger(errors + warnings)) return String(errors + warnings);
		} catch {
			// not installed under this name or no JSON report: try the next one
		}
	}
	return "NA";
}

async function runCheck(id) {
	const { code, timedOut, stdout, stderr } = await run(process.execPath, [
		"--test-reporter=tap",
		"--test-force-exit",
		`--test-timeout=${TEST_TIMEOUT_MS}`,
		`--test-name-pattern=^${id} `,
		TEST_FILE,
	]);
	const lines = stdout.split("\n");
	const at = lines.findIndex((line) =>
		new RegExp(`^(not ok|ok) \\d+ - ${id} `).test(line),
	);
	const name = at < 0 ? id : lines[at].replace(/^(not )?ok \d+ - /, "");
	const passed = at >= 0 && lines[at].startsWith("ok ") && code === 0;
	let detail = "";
	if (!passed) {
		if (timedOut) detail = `    killed after ${KILL_AFTER_MS} ms`;
		else if (at >= 0) detail = excerpt(lines.slice(at + 1).join("\n"), 16);
		else detail = excerpt(`exit code ${code}\n${stderr}\n${stdout}`, 16);
	}
	return { name, passed, detail };
}

const build = await importSolution();
if (build.code !== 0) {
	console.log(
		build.timedOut
			? `importing ${SOLUTION} did not finish within ${KILL_AFTER_MS} ms`
			: `importing ${SOLUTION} failed:`,
	);
	console.log(excerpt(`${build.stderr}\n${build.stdout}`));
	console.log("LINT warnings=NA");
	console.log(`RESULT build=fail passed=0 total=${total}`);
	process.exitCode = 1;
} else {
	const ids = Array.from({ length: total }, (_, i) =>
		String(i + 1).padStart(2, "0"),
	);
	const [lint, checks] = await Promise.all([
		lintCount(),
		Promise.all(ids.map(runCheck)),
	]);
	for (const check of checks) {
		console.log(`CHECK ${check.name} ${check.passed ? "pass" : "fail"}`);
		if (check.detail) console.log(check.detail);
	}
	const passed = checks.filter((check) => check.passed).length;
	console.log(`LINT warnings=${lint}`);
	console.log(`RESULT build=ok passed=${passed} total=${total}`);
	process.exitCode = passed === total ? 0 : 1;
}
