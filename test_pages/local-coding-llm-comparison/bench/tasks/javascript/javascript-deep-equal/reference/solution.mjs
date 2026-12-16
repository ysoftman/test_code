// Structural equality for JavaScript values that tolerates circular references.

export function deepEqual(a, b) {
	return equal(a, b, new Map());
}

// `active` maps an object of the left side to the right-side objects it is
// being compared with further up the call stack.
function equal(a, b, active) {
	if (Object.is(a, b)) return true;
	if (!isObject(a) || !isObject(b)) return false;
	if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;

	let partners = active.get(a);
	if (partners?.has(b)) return true;
	if (!partners) {
		partners = new Set();
		active.set(a, partners);
	}
	partners.add(b);
	try {
		return equalContents(a, b, active) && equalProperties(a, b, active);
	} finally {
		partners.delete(b);
	}
}

function isObject(value) {
	return typeof value === "object" && value !== null;
}

function equalContents(a, b, active) {
	if (a instanceof Date) return Object.is(a.getTime(), b.getTime());
	if (a instanceof RegExp) return a.source === b.source && a.flags === b.flags;
	if (a instanceof Map) {
		if (a.size !== b.size) return false;
		for (const [key, value] of a) {
			if (!b.has(key) || !equal(value, b.get(key), active)) return false;
		}
		return true;
	}
	if (a instanceof Set) return equalSets(a, b, active);
	if (Array.isArray(a)) return a.length === b.length;
	return true;
}

// Deep equality is an equivalence relation, so greedy pairing is enough.
function equalSets(a, b, active) {
	if (a.size !== b.size) return false;
	const unmatched = new Set(b);
	for (const member of a) {
		if (unmatched.delete(member)) continue;
		let partner;
		let found = false;
		for (const candidate of unmatched) {
			if (equal(member, candidate, active)) {
				partner = candidate;
				found = true;
				break;
			}
		}
		if (!found) return false;
		unmatched.delete(partner);
	}
	return true;
}

function enumerableKeys(object) {
	return Reflect.ownKeys(object).filter((key) => isEnumerable(object, key));
}

function isEnumerable(object, key) {
	return Object.prototype.propertyIsEnumerable.call(object, key);
}

function equalProperties(a, b, active) {
	const keys = enumerableKeys(a);
	if (keys.length !== enumerableKeys(b).length) return false;
	return keys.every(
		(key) => isEnumerable(b, key) && equal(a[key], b[key], active),
	);
}
