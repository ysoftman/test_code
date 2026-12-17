// Plausible but wrong: runs the items in fixed batches of `limit` and only
// looks at the signal between batches.

export async function mapLimit(items, limit, mapper, options = {}) {
	if (!Number.isInteger(limit) || limit < 1) {
		throw new RangeError("limit must be a positive integer");
	}
	const { signal } = options;
	const list = [...items];
	const results = [];
	for (let start = 0; start < list.length; start += limit) {
		signal?.throwIfAborted();
		const batch = list.slice(start, start + limit);
		const values = await Promise.all(
			batch.map((item, offset) => mapper(item, start + offset)),
		);
		results.push(...values);
	}
	signal?.throwIfAborted();
	return results;
}
