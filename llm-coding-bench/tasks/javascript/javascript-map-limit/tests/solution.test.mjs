// Checks for mapLimit. Every test() is one check and its name starts with the
// two-digit id that tests/run-checks.mjs selects it by.
//
// No check depends on real time: mapper calls stay pending until the test
// settles them, and settle() only waits for the solution to react.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mapLimit } from "../solution.mjs";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

// Lets promise reactions and zero-delay timers of the solution run.
async function settle() {
	await tick();
	await tick();
}

// A mapper whose calls stay pending until the test settles them by index.
function manualMapper() {
	const gates = new Map();
	const gate = (index) => {
		assert.ok(gates.has(index), `mapper was not called for index ${index}`);
		return gates.get(index);
	};
	const m = {
		calls: [], // [item, index] in call order
		inFlight: 0,
		maxInFlight: 0,
		mapper(item, index) {
			m.calls.push([item, index]);
			m.inFlight += 1;
			m.maxInFlight = Math.max(m.maxInFlight, m.inFlight);
			const created = Promise.withResolvers();
			gates.set(index, created);
			const leave = () => {
				m.inFlight -= 1;
				gates.delete(index);
			};
			created.promise.then(leave, leave);
			return created.promise;
		},
		started: () => m.calls.map(([, index]) => index),
		pending: () => [...gates.keys()],
		async resolve(index, value) {
			gate(index).resolve(value);
			await settle();
		},
		async reject(index, error) {
			gate(index).reject(error);
			await settle();
		},
		// Fulfils pending calls one at a time, newest first, until none is left.
		async drain(valueFor) {
			for (let i = 0; i < 1000 && m.pending().length > 0; i++) {
				const index = Math.max(...m.pending());
				await m.resolve(index, valueFor(index));
			}
		},
	};
	return m;
}

// Records how a promise settles without awaiting it.
function track(promise) {
	const outcome = { status: "pending" };
	promise.then(
		(value) => Object.assign(outcome, { status: "fulfilled", value }),
		(reason) => Object.assign(outcome, { status: "rejected", reason }),
	);
	return outcome;
}

test("01 fulfils with the results in input order", async () => {
	const m = manualMapper();
	const outcome = track(mapLimit(["a", "b", "c", "d", "e"], 2, m.mapper));
	await settle();
	await m.drain((index) => `value ${index}`);
	assert.deepEqual(outcome, {
		status: "fulfilled",
		value: ["value 0", "value 1", "value 2", "value 3", "value 4"],
	});
	assert.deepEqual(
		m.calls.map(([item, index]) => [item, index]),
		[
			["a", 0],
			["b", 1],
			["c", 2],
			["d", 3],
			["e", 4],
		],
	);
});

test("02 never has more than limit calls in flight", async () => {
	const m = manualMapper();
	const items = [10, 11, 12, 13, 14, 15, 16, 17];
	const outcome = track(mapLimit(items, 3, m.mapper));
	await settle();
	assert.deepEqual(m.started(), [0, 1, 2]);
	await m.drain((index) => index * 2);
	assert.equal(m.maxInFlight, 3);
	assert.deepEqual(m.started(), [0, 1, 2, 3, 4, 5, 6, 7]);
	assert.deepEqual(outcome, {
		status: "fulfilled",
		value: [0, 2, 4, 6, 8, 10, 12, 14],
	});
});

test("03 starts the next item as soon as one call settles", async () => {
	const m = manualMapper();
	const outcome = track(mapLimit(["a", "b", "c", "d", "e"], 2, m.mapper));
	await settle();
	assert.deepEqual(m.started(), [0, 1]);
	await m.resolve(1, "B");
	assert.deepEqual(m.started(), [0, 1, 2], "item 2 must not wait for item 0");
	await m.resolve(2, "C");
	assert.deepEqual(m.started(), [0, 1, 2, 3]);
	await m.resolve(3, "D");
	assert.deepEqual(m.started(), [0, 1, 2, 3, 4]);
	assert.equal(outcome.status, "pending");
	await m.resolve(4, "E");
	await m.resolve(0, "A");
	assert.equal(m.maxInFlight, 2);
	assert.deepEqual(outcome, {
		status: "fulfilled",
		value: ["A", "B", "C", "D", "E"],
	});
});

test("04 handles an empty array and a limit above the item count", async () => {
	const empty = manualMapper();
	const emptyOutcome = track(mapLimit([], 3, empty.mapper));
	await settle();
	assert.deepEqual(emptyOutcome, { status: "fulfilled", value: [] });
	assert.equal(empty.calls.length, 0);

	const m = manualMapper();
	const outcome = track(mapLimit(["x", "y"], 10, m.mapper));
	await settle();
	assert.deepEqual(m.calls, [
		["x", 0],
		["y", 1],
	]);
	await m.drain((index) => index + 1);
	assert.deepEqual(outcome, { status: "fulfilled", value: [1, 2] });
	assert.equal(m.calls.length, 2);
});

test("05 rejects with RangeError for an invalid limit", async () => {
	for (const limit of [0, -1, 1.5, Number.NaN]) {
		const m = manualMapper();
		let promise;
		assert.doesNotThrow(() => {
			promise = mapLimit([1, 2, 3], limit, m.mapper);
		}, `limit ${limit}: the error must reject the promise, not be thrown`);
		const outcome = track(promise);
		await settle();
		assert.equal(outcome.status, "rejected", `limit ${limit}`);
		assert.ok(outcome.reason instanceof RangeError, `limit ${limit}`);
		assert.equal(m.calls.length, 0, `limit ${limit}: mapper was called`);
	}
});

test("06 accepts a mapper that returns or throws synchronously", async () => {
	const outcome = track(mapLimit([1, 2, 3, 4], 2, (n) => n * 10));
	await settle();
	assert.deepEqual(outcome, { status: "fulfilled", value: [10, 20, 30, 40] });

	const boom = new Error("thrown synchronously");
	let promise;
	assert.doesNotThrow(() => {
		promise = mapLimit([1, 2, 3], 2, (n) => {
			if (n === 2) throw boom;
			return n;
		});
	}, "a throwing mapper must reject the promise");
	const failed = track(promise);
	await settle();
	assert.equal(failed.status, "rejected");
	assert.equal(failed.reason, boom);
});

test("07 rejects on the first failure and starts nothing more", async () => {
	const m = manualMapper();
	const boom = new Error("item 2 failed");
	const outcome = track(mapLimit([0, 1, 2, 3, 4, 5], 3, m.mapper));
	await settle();
	assert.deepEqual(m.started(), [0, 1, 2]);
	await m.reject(2, boom);
	assert.equal(outcome.status, "rejected", "must not wait for calls in flight");
	assert.equal(outcome.reason, boom);
	await m.resolve(0, "late");
	await m.resolve(1, "late");
	assert.deepEqual(m.started(), [0, 1, 2], "no call may start after a failure");
	assert.equal(outcome.reason, boom);
});

test("08 ignores rejections that arrive after the first failure", async (t) => {
	const unhandled = [];
	const onUnhandled = (reason) => unhandled.push(reason);
	process.on("unhandledRejection", onUnhandled);
	t.after(() => process.off("unhandledRejection", onUnhandled));

	const m = manualMapper();
	const first = new Error("first failure");
	const outcome = track(mapLimit(["a", "b", "c"], 3, m.mapper));
	await settle();
	await m.reject(1, first);
	await m.reject(0, new Error("later failure of item 0"));
	await m.reject(2, new Error("later failure of item 2"));
	await settle();
	assert.equal(outcome.status, "rejected");
	assert.equal(outcome.reason, first);
	assert.deepEqual(unhandled, [], "unhandled promise rejection");
});

test("09 rejects with signal.reason when already aborted", async () => {
	const reason = new Error("custom reason");
	const m = manualMapper();
	const outcome = track(
		mapLimit([1, 2, 3], 2, m.mapper, { signal: AbortSignal.abort(reason) }),
	);
	await settle();
	assert.equal(outcome.status, "rejected");
	assert.equal(outcome.reason, reason);
	assert.equal(m.calls.length, 0, "mapper was called");

	const signal = AbortSignal.abort();
	const other = manualMapper();
	const defaultOutcome = track(
		mapLimit([1, 2, 3], 2, other.mapper, { signal }),
	);
	await settle();
	assert.equal(defaultOutcome.status, "rejected");
	assert.equal(defaultOutcome.reason, signal.reason);
	assert.equal(other.calls.length, 0, "mapper was called");
});

test("10 rejects at once when aborted and starts nothing more", async () => {
	const controller = new AbortController();
	const reason = new Error("stop now");
	const m = manualMapper();
	const outcome = track(
		mapLimit([0, 1, 2, 3, 4], 2, m.mapper, { signal: controller.signal }),
	);
	await settle();
	assert.deepEqual(m.started(), [0, 1]);
	controller.abort(reason);
	await settle();
	assert.equal(outcome.status, "rejected", "must not wait for calls in flight");
	assert.equal(outcome.reason, reason);
	await m.resolve(0, "late");
	await m.resolve(1, "late");
	assert.deepEqual(m.started(), [0, 1], "no call may start after an abort");
	assert.equal(outcome.reason, reason);
});
