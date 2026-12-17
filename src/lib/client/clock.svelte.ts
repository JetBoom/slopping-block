// A coarse reactive clock so "expires in 12m" and claim expiry stay current.
class Clock {
	value = $state(Date.now());
	constructor() {
		if (typeof window !== 'undefined') setInterval(() => (this.value = Date.now()), 15_000);
	}
}
export const now = new Clock();
