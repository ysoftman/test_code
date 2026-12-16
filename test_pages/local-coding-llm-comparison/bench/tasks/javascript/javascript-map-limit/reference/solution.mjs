// Concurrency-limited asynchronous map with fail-fast and AbortSignal support.

export function mapLimit(items, limit, mapper, options = {}) {
	const signal = options?.signal;
	return new Promise((resolve, reject) => {
		if (!Number.isInteger(limit) || limit < 1) {
			reject(new RangeError(`limit must be a positive integer, got ${limit}`));
			return;
		}
		if (signal?.aborted) {
			reject(signal.reason);
			return;
		}

		const list = Array.from(items);
		const results = new Array(list.length);
		let next = 0;
		let inFlight = 0;
		let settled = false;

		const onAbort = () => finish(reject, signal.reason);
		const finish = (settle, value) => {
			if (settled) return;
			settled = true;
			signal?.removeEventListener("abort", onAbort);
			settle(value);
		};
		signal?.addEventListener("abort", onAbort, { once: true });

		const pump = () => {
			while (!settled && inFlight < limit && next < list.length) {
				const index = next++;
				inFlight++;
				// The async wrapper turns a synchronous throw into a rejection.
				(async () => mapper(list[index], index))().then(
					(value) => {
						inFlight--;
						results[index] = value;
						pump();
					},
					(error) => {
						inFlight--;
						finish(reject, error);
					},
				);
			}
			if (inFlight === 0 && next >= list.length) finish(resolve, results);
		};
		pump();
	});
}
