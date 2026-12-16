# deepEqual

Implement `solution.mjs`, an ES module for Node.js 26 with one named export:

```js
export function deepEqual(a, b) // returns true or false
```

Write the comparison yourself and do not import anything (no `node:util`, no `node:assert`). `deepEqual(a, b)` and `deepEqual(b, a)` always agree.

## Rules

1. If `Object.is(a, b)`, the values are equal. So `NaN` equals `NaN`, and `0` does not equal `-0`.
2. Otherwise, if either value is not an object (primitives, `null`, functions), they are not equal.
3. Two objects with different prototypes (`Object.getPrototypeOf`) are not equal. So an array differs from a plain object, a class instance from a plain object with the same fields, and `Object.create(null)` from `{}`. Two objects without a prototype can still be equal.
4. `Date`: equal only if `getTime()` gives the same number; two invalid dates are equal.
5. `RegExp`: equal only if `source` and `flags` match; `lastIndex` is ignored.
6. `Map`: equal only if the sizes match and every key of `a` is also a key of `b` (as decided by `b.has(key)`, so object keys match by identity only) with deeply equal values, in any insertion order.
7. `Set`: equal only if the sizes match and the members can be paired one-to-one so that each pair is deeply equal, in any insertion order. `new Set([{ x: 1 }, { x: 1 }])` does not equal `new Set([{ x: 1 }, { x: 2 }])`.
8. Arrays must have the same `length`.
9. For every object, including arrays and the types of rules 4–7, both objects must also have the same set of own enumerable property keys, string keys and symbol keys alike, with deeply equal values. Key order and non-enumerable properties are ignored, and `{ a: undefined }` does not equal `{}`.

## Cycles and shared references

The inputs may contain circular references, also through `Map` values and `Set` members. `deepEqual` must still terminate: when it arrives at a pair of objects that is already being compared further up, it treats that pair as equal and continues. After `a.self = a` and `b.self = b`, `deepEqual(a, b)` is `true`.

Only structure counts, not aliasing. With `s = { v: 1 }`, the object `{ p: s, q: s }` equals `{ p: { v: 1 }, q: { v: 1 } }` and does not equal `{ p: { v: 1 }, q: { v: 2 } }`.
