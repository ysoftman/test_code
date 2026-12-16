// Plausible but wrong: no prototype check, string keys only, Map lookups
// without has(), Set members matched without pairing, and a visited set that
// answers "equal" for every object seen before.

export function deepEqual(a, b, seen = new WeakSet()) {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object") return false;
	if (a === null || b === null) return false;
	if (seen.has(a)) return true;
	seen.add(a);

	if (Array.isArray(a) !== Array.isArray(b)) return false;
	if (a instanceof Date && b instanceof Date) {
		return a.getTime() === b.getTime();
	}
	if (a instanceof RegExp && b instanceof RegExp) {
		return a.toString() === b.toString();
	}
	if (a instanceof Map && b instanceof Map) {
		if (a.size !== b.size) return false;
		for (const [key, value] of a) {
			if (!deepEqual(value, b.get(key), seen)) return false;
		}
		return true;
	}
	if (a instanceof Set && b instanceof Set) {
		if (a.size !== b.size) return false;
		for (const member of a) {
			if (![...b].some((other) => deepEqual(member, other, seen))) return false;
		}
		return true;
	}

	const keysA = Object.keys(a);
	const keysB = Object.keys(b);
	if (keysA.length !== keysB.length) return false;
	return keysA.every(
		(key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key], seen),
	);
}
