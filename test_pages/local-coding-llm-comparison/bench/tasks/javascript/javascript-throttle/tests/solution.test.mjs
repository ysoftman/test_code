// Checks for throttle. Every test() is one check and its name starts with the
// two-digit id that tests/run-checks.mjs selects it by.
//
// Time is fake: setTimeout, setInterval and Date come from node:test mock
// timers, so nothing here waits for real time.
import assert from "node:assert/strict";
import { test } from "node:test";
import { throttle } from "../solution.mjs";

// A realistic epoch value, so "last call at 0" sentinels behave as in production.
const START = Date.UTC(2026, 0, 1);
const WAIT = 100;

// Installs the fake clock and returns a recording target function.
// fn returns "r:<first argument>".
function setup(t) {
	t.mock.timers.enable({
		apis: ["setTimeout", "setInterval", "Date"],
		now: START,
	});
	const calls = [];
	function fn(...args) {
		calls.push({ self: this, args, at: Date.now() - START });
		return `r:${args[0]}`;
	}
	return {
		calls,
		fn,
		firstArgs: () => calls.map((call) => call.args[0]),
		// One millisecond per step: timers fire at their exact time and timers
		// created inside a callback are honoured.
		advance(ms) {
			for (let i = 0; i < ms; i++) t.mock.timers.tick(1);
		},
	};
}

test("01 leading call runs synchronously and returns the result", (t) => {
	const { calls, fn } = setup(t);
	const throttled = throttle(fn, WAIT);
	assert.equal(typeof throttled, "function");
	assert.equal(calls.length, 0, "creating the wrapper must not call fn");
	const result = throttled("a", "b", "c");
	assert.equal(calls.length, 1);
	assert.deepEqual(calls[0].args, ["a", "b", "c"]);
	assert.equal(result, "r:a");
});

test("02 calls in a window lead to one trailing call with the latest arguments", (t) => {
	const { calls, fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	throttled(1);
	advance(10);
	assert.equal(throttled(2, "x"), "r:1", "returns the previous result");
	advance(10);
	assert.equal(throttled(3, "y"), "r:1", "returns the previous result");
	assert.deepEqual(firstArgs(), [1]);
	advance(79);
	assert.deepEqual(firstArgs(), [1], "nothing may happen before 100 ms");
	advance(1);
	assert.deepEqual(firstArgs(), [1, 3]);
	assert.deepEqual(calls[1].args, [3, "y"]);
});

test("03 later calls do not extend the window", (t) => {
	const { calls, fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	throttled("a");
	advance(60);
	throttled("b");
	advance(30);
	throttled("c");
	advance(9);
	assert.deepEqual(firstArgs(), ["a"]);
	advance(1);
	assert.deepEqual(firstArgs(), ["a", "c"]);
	assert.equal(calls[1].at, 100);
});

test("04 a single call invokes fn once and the wrapper becomes idle again", (t) => {
	const { fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	throttled("a");
	advance(1000);
	assert.deepEqual(
		firstArgs(),
		["a"],
		"no trailing call without a second call",
	);
	assert.equal(
		throttled("b"),
		"r:b",
		"idle again: the call is forwarded at once",
	);
	assert.deepEqual(firstArgs(), ["a", "b"]);
	advance(1000);
	assert.deepEqual(firstArgs(), ["a", "b"]);
});

test("05 a trailing call opens a new window", (t) => {
	const { fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	throttled("a");
	advance(50);
	throttled("b");
	advance(50); // 100: trailing call, the new window lasts until 200
	assert.deepEqual(firstArgs(), ["a", "b"]);
	advance(20);
	assert.equal(throttled("c"), "r:b", "120 is inside the new window");
	assert.deepEqual(firstArgs(), ["a", "b"]);
	advance(79);
	assert.deepEqual(firstArgs(), ["a", "b"], "nothing may happen before 200 ms");
	advance(1);
	assert.deepEqual(firstArgs(), ["a", "b", "c"]);
	advance(105); // 305: the window opened at 200 ended at 300 with nothing pending
	assert.equal(throttled("d"), "r:d", "idle again after an empty window");
	assert.deepEqual(firstArgs(), ["a", "b", "c", "d"]);
});

test("06 leading: false defers the first call to the end of the window", (t) => {
	const { calls, fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT, { leading: false });
	assert.equal(throttled("a"), undefined);
	advance(30);
	assert.equal(throttled("b"), undefined);
	advance(69);
	assert.equal(calls.length, 0, "nothing may happen before 100 ms");
	advance(1);
	assert.deepEqual(firstArgs(), ["b"]);
	advance(10);
	assert.equal(throttled("c"), "r:b", "returns the previous result");
	assert.deepEqual(firstArgs(), ["b"]);
	advance(1000);
	assert.deepEqual(firstArgs(), ["b", "c"]);
});

test("07 trailing: false drops the calls made during a window", (t) => {
	const { fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT, { trailing: false });
	assert.equal(throttled("a"), "r:a");
	advance(50);
	assert.equal(throttled("b"), "r:a");
	advance(60);
	assert.deepEqual(firstArgs(), ["a"], "the dropped call must not run later");
	assert.equal(throttled("c"), "r:c", "110 is after the window");
	advance(1000);
	assert.deepEqual(firstArgs(), ["a", "c"]);
});

test("08 cancel discards the pending call and makes the wrapper idle", (t) => {
	const { fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	throttled("a");
	advance(30);
	throttled("b");
	throttled.cancel();
	advance(1000);
	assert.deepEqual(firstArgs(), ["a"], "the cancelled call must not run");

	throttled("c");
	advance(30);
	throttled("d");
	throttled.cancel();
	assert.equal(throttled("e"), "r:e", "idle after cancel: forwarded at once");
	advance(1000);
	assert.deepEqual(firstArgs(), ["a", "c", "e"]);
});

test("09 flush runs the pending call now and opens a new window", (t) => {
	const { fn, firstArgs, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	assert.equal(throttled("a"), "r:a");
	advance(40);
	throttled("b");
	assert.equal(throttled.flush(), "r:b");
	assert.deepEqual(firstArgs(), ["a", "b"]);
	advance(70); // 110: past the end of the old window, inside the one opened at 40
	assert.deepEqual(
		firstArgs(),
		["a", "b"],
		"the old timer must have no effect",
	);
	assert.equal(
		throttled("c"),
		"r:b",
		"110 is inside the window opened by flush",
	);
	assert.deepEqual(firstArgs(), ["a", "b"]);
	advance(29);
	assert.deepEqual(firstArgs(), ["a", "b"], "nothing may happen before 140 ms");
	advance(1);
	assert.deepEqual(firstArgs(), ["a", "b", "c"]);
	advance(1000);
	assert.equal(
		throttled.flush(),
		"r:c",
		"nothing pending: returns the last result",
	);
	assert.deepEqual(firstArgs(), ["a", "b", "c"]);
});

test("10 forwards the this value of the leading and of the latest call", (t) => {
	const { calls, fn, advance } = setup(t);
	const throttled = throttle(fn, WAIT);
	const first = { name: "first" };
	const second = { name: "second" };
	const third = { name: "third" };
	throttled.call(first, 1);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].self, first);
	advance(10);
	throttled.call(second, 2);
	advance(10);
	throttled.call(third, 3);
	advance(80);
	assert.equal(calls.length, 2);
	assert.equal(calls[1].self, third);
});
