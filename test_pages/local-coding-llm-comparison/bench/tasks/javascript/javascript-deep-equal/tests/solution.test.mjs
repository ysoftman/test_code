// Checks for deepEqual. Every test() is one check and its name starts with the
// two-digit id that tests/run-checks.mjs selects it by.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deepEqual } from "../solution.mjs";

// Both argument orders are asserted: the result must not depend on the order.
function same(a, b, label) {
	assert.equal(deepEqual(a, b), true, `${label}: expected true`);
	assert.equal(deepEqual(b, a), true, `${label} (swapped): expected true`);
}

function different(a, b, label) {
	assert.equal(deepEqual(a, b), false, `${label}: expected false`);
	assert.equal(deepEqual(b, a), false, `${label} (swapped): expected false`);
}

test("01 compares primitives and functions with Object.is", () => {
	const fn = () => 1;
	const sym = Symbol("s");
	same(1, 1, "1 and 1");
	same("a", "a", "equal strings");
	same(true, true, "true and true");
	same(null, null, "null and null");
	same(undefined, undefined, "undefined and undefined");
	same(10n, 10n, "equal bigints");
	same(Number.NaN, Number.NaN, "NaN and NaN");
	same(fn, fn, "the same function");
	same(sym, sym, "the same symbol");
	different(0, -0, "0 and -0");
	different(1, "1", "1 and '1'");
	different(0, false, "0 and false");
	different(null, undefined, "null and undefined");
	different(null, {}, "null and {}");
	different(undefined, {}, "undefined and {}");
	different(1, [1], "1 and [1]");
	different(
		() => 1,
		() => 1,
		"two functions with the same source",
	);
	different(Symbol("s"), Symbol("s"), "two symbols with the same description");
});

test("02 compares nested plain objects and arrays", () => {
	same({}, {}, "empty objects");
	same([], [], "empty arrays");
	same(
		{ a: 1, b: { c: [1, 2, { d: "x" }], e: null } },
		{ b: { e: null, c: [1, 2, { d: "x" }] }, a: 1 },
		"same content, different key order",
	);
	same(
		[[1], [2, [3, { k: [4] }]]],
		[[1], [2, [3, { k: [4] }]]],
		"nested arrays",
	);
	different({ a: { b: { c: 1 } } }, { a: { b: { c: 2 } } }, "nested value");
	different({ a: 1 }, { a: 1, b: 2 }, "extra key");
	different({ a: undefined }, {}, "{ a: undefined } and {}");
	different({ a: undefined }, { b: undefined }, "different keys, same count");
	different([1, 2, 3], [1, 2, 4], "array element");
	different([1, 2], [1, 2, 3], "array length");
	different({ a: [1, 2] }, { a: [2, 1] }, "array order");
	different([{ a: 1 }, { a: 2 }], [{ a: 1 }, { a: 3 }], "object inside array");
});

test("03 treats objects with different prototypes as different", () => {
	class Point {
		constructor(x, y) {
			this.x = x;
			this.y = y;
		}
	}
	class Vector {
		constructor(x, y) {
			this.x = x;
			this.y = y;
		}
	}
	const bare = (props) => Object.assign(Object.create(null), props);

	same(new Point(1, 2), new Point(1, 2), "two instances of one class");
	different(new Point(1, 2), new Point(1, 3), "instances with other fields");
	different(new Point(1, 2), { x: 1, y: 2 }, "instance and plain object");
	different(new Point(1, 2), new Vector(1, 2), "instances of two classes");
	different([], {}, "[] and {}");
	different([1, 2], { 0: 1, 1: 2 }, "array and object with index keys");
	different(Object.create(null), {}, "Object.create(null) and {}");
	different(bare({ a: 1 }), { a: 1 }, "null prototype and plain object");
	same(bare({ a: 1, b: [2] }), bare({ a: 1, b: [2] }), "two null prototypes");
	different(bare({ a: 1 }), bare({ a: 2 }), "null prototypes, other value");
});

test("04 compares Date by time and RegExp by source and flags", () => {
	same(new Date(0), new Date(0), "same time");
	same(new Date(Number.NaN), new Date(Number.NaN), "two invalid dates");
	different(new Date(0), new Date(1), "different time");
	different(new Date(0), new Date(Number.NaN), "valid and invalid date");
	different(new Date(5), 5, "date and its timestamp");
	different(new Date(0), {}, "date and plain object");
	different({ at: new Date(5) }, { at: new Date(6) }, "nested dates");

	const used = /a+/g;
	used.lastIndex = 3;
	same(/a+/gi, /a+/gi, "same pattern");
	same(used, /a+/g, "lastIndex is ignored");
	different(/a+/g, /a+/i, "flags");
	different(/a+/, /b+/, "source");
	different({ re: /a/ }, { re: /b/ }, "nested patterns");
});

test("05 compares Map entries by key identity and deep value", () => {
	const key = { id: 1 };
	same(
		new Map([
			[1, { a: [1] }],
			["k", 2],
		]),
		new Map([
			["k", 2],
			[1, { a: [1] }],
		]),
		"same entries, different order",
	);
	same(new Map([[key, "v"]]), new Map([[key, "v"]]), "shared object key");
	different(new Map([["a", { n: 1 }]]), new Map([["a", { n: 2 }]]), "value");
	different(new Map([["a", 1]]), new Map(), "size");
	different(new Map([["a", 1]]), new Map([["b", 1]]), "key");
	different(
		new Map([["a", undefined]]),
		new Map([["b", undefined]]),
		"missing key with undefined value",
	);
	different(
		new Map([[{ id: 1 }, "v"]]),
		new Map([[{ id: 1 }, "v"]]),
		"distinct object keys with equal content",
	);
	different(new Map(), new Set(), "empty Map and empty Set");
	different(new Map(), {}, "empty Map and {}");
	different({ m: new Map([["x", 1]]) }, { m: new Map([["x", 2]]) }, "nested");
});

test("06 pairs Set members one-to-one", () => {
	same(new Set([1, 2, 3]), new Set([3, 2, 1]), "primitive members");
	same(
		new Set([{ a: 1 }, { b: 2 }]),
		new Set([{ b: 2 }, { a: 1 }]),
		"object members in another order",
	);
	same(new Set([[1, 2], [3]]), new Set([[3], [1, 2]]), "array members");
	different(new Set([1, 2]), new Set([1, 3]), "primitive member");
	different(new Set([1, 2]), new Set([1, 2, 3]), "size");
	different(new Set([{ a: 1 }]), new Set([{ a: 2 }]), "object member");
	different(
		new Set([{ x: 1 }, { x: 1 }]),
		new Set([{ x: 1 }, { x: 2 }]),
		"two members matching the same partner",
	);
	different(new Set([1]), [1], "Set and array");
	different({ s: new Set([1]) }, { s: new Set([2]) }, "nested");
});

test("07 compares symbol keys and ignores non-enumerable properties", () => {
	const id = Symbol("id");
	const other = Symbol("id");
	same({ [id]: 1, a: 1 }, { a: 1, [id]: 1 }, "same symbol key");
	different({ [id]: 1 }, { [id]: 2 }, "symbol key value");
	different({ [id]: 1 }, {}, "missing symbol key");
	different({ [id]: 1 }, { [other]: 1 }, "different symbols");

	const hidden = (value) =>
		Object.defineProperty({ a: 1 }, "hidden", { value, enumerable: false });
	same(hidden(1), hidden(2), "non-enumerable values differ");
	same(hidden(1), { a: 1 }, "non-enumerable property on one side only");
});

test("08 terminates on circular objects and arrays", () => {
	const node = (name) => {
		const object = { name };
		object.self = object;
		return object;
	};
	same(node("n"), node("n"), "self reference");
	different(node("n"), node("other"), "self reference, other payload");
	const one = node("n");
	same(one, one, "the same circular object");
	different(
		node("n"),
		{ name: "n", self: { name: "n", self: null } },
		"circular and finite",
	);

	const pair = (firstId, secondId) => {
		const first = { id: firstId };
		const second = { id: secondId };
		first.peer = second;
		second.peer = first;
		return first;
	};
	same(pair(1, 2), pair(1, 2), "mutual references");
	different(pair(1, 2), pair(1, 3), "mutual references, other payload");

	const loop = (head) => {
		const array = [head];
		array.push(array);
		return array;
	};
	same(loop(1), loop(1), "array containing itself");
	different(loop(1), loop(2), "array containing itself, other payload");
});

test("09 terminates on cycles through Map values and Set members", () => {
	const mapLoop = (n) => {
		const map = new Map([["n", n]]);
		map.set("self", map);
		return map;
	};
	same(mapLoop(1), mapLoop(1), "Map holding itself");
	different(mapLoop(1), mapLoop(2), "Map holding itself, other payload");

	const setLoop = (...members) => {
		const set = new Set(members);
		set.add(set);
		return set;
	};
	same(setLoop(), setLoop(), "Set holding itself");
	same(setLoop(1, "x"), setLoop("x", 1), "Set holding itself and primitives");
	different(setLoop(1), setLoop(2), "Set holding itself, other payload");

	const owner = (tag) => {
		const object = { members: new Set(), index: new Map(), tag };
		object.members.add(object);
		object.index.set("owner", object);
		return object;
	};
	same(owner("t"), owner("t"), "object inside its own Set and Map");
	different(owner("t"), owner("u"), "object inside its own Set, other payload");
});

test("10 compares structure, not aliasing", () => {
	const s = { v: 1 };
	same({ p: s, q: s }, { p: { v: 1 }, q: { v: 1 } }, "shared and separate");
	same([s, s, s], [{ v: 1 }, { v: 1 }, { v: 1 }], "shared three times");
	different({ p: s, q: s }, { p: { v: 1 }, q: { v: 2 } }, "second use differs");
	different([s, s], [{ v: 1 }, { v: 2 }], "second element differs");

	const deep = { inner: { list: [1, 2] } };
	different(
		{ a: deep, b: { again: deep } },
		{
			a: { inner: { list: [1, 2] } },
			b: { again: { inner: { list: [1, 3] } } },
		},
		"shared subtree, later copy differs",
	);

	const node = (name) => {
		const object = { name };
		object.self = object;
		return object;
	};
	const n = node("n");
	same([n, n], [node("n"), node("n")], "circular object used twice");
	different(
		[n, n],
		[node("n"), node("other")],
		"circular object, later differs",
	);
});
