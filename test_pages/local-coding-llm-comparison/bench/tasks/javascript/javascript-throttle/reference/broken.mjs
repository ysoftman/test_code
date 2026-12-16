// Plausible but wrong: the trailing timer restarts on every call (debounce
// behaviour), cancel() keeps the old timestamp and flush() opens no window.

export function throttle(fn, wait, options = {}) {
	const { leading = true, trailing = true } = options;
	let lastTime = 0;
	let timer = null;
	let lastArgs = null;
	let lastThis = null;
	let result;

	const later = () => {
		lastTime = Date.now();
		timer = null;
		result = fn.apply(lastThis, lastArgs);
		lastArgs = lastThis = null;
	};

	function throttled(...args) {
		const now = Date.now();
		if (leading && timer === null && now - lastTime >= wait) {
			lastTime = now;
			result = fn.apply(this, args);
			return result;
		}
		if (trailing) {
			lastArgs = args;
			lastThis = this;
			clearTimeout(timer);
			timer = setTimeout(later, wait);
		}
		return result;
	}

	throttled.cancel = () => {
		clearTimeout(timer);
		timer = null;
		lastArgs = lastThis = null;
	};

	throttled.flush = () => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
			result = fn.apply(lastThis, lastArgs);
			lastArgs = lastThis = null;
		}
		return result;
	};

	return throttled;
}
