// Throttle built on fixed windows: every invocation of fn that is not the
// leading one happens when a window ends, and it opens the next window.

export function throttle(fn, wait, options = {}) {
	const { leading = true, trailing = true } = options ?? {};
	let timer; // defined while a window is open
	let pending; // { self, args } of the latest call that was not forwarded
	let result;

	const invoke = ({ self, args }) => {
		result = fn.apply(self, args);
	};

	const openWindow = () => {
		timer = setTimeout(closeWindow, wait);
	};

	const closeWindow = () => {
		timer = undefined;
		if (!pending) return;
		const call = pending;
		pending = undefined;
		openWindow();
		invoke(call);
	};

	function throttled(...args) {
		const call = { self: this, args };
		if (timer === undefined) {
			openWindow();
			if (leading) invoke(call);
			else pending = call;
		} else if (trailing) {
			pending = call;
		}
		return result;
	}

	throttled.cancel = () => {
		clearTimeout(timer);
		timer = undefined;
		pending = undefined;
	};

	throttled.flush = () => {
		if (pending) {
			clearTimeout(timer);
			closeWindow();
		}
		return result;
	};

	return throttled;
}
