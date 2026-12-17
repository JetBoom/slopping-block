// View preferences, remembered per browser in localStorage.
import type { KindFilter, SortMode, StatusFilter } from './tree';

const KEY = 'aal:prefs:v1';

interface Prefs {
	status: StatusFilter;
	kind: KindFilter;
	sort: SortMode;
	/** Minimum card width in px. */
	cardSize: number;
	recursive: boolean;
	spin: boolean;
	autoAdvance: boolean;
	sidebar: boolean;
	/** Hide versions that have a newer version in the same folder. */
	latestOnly: boolean;
}

const defaults: Prefs = {
	status: 'all',
	kind: 'all',
	sort: 'name',
	cardSize: 220,
	recursive: true,
	spin: true,
	autoAdvance: true,
	sidebar: true,
	latestOnly: false
};

function loadPrefs(): Prefs {
	try {
		return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
	} catch {
		return { ...defaults };
	}
}

export const prefs: Prefs = $state(typeof localStorage === 'undefined' ? { ...defaults } : loadPrefs());

$effect.root(() => {
	$effect(() => {
		const snapshot = JSON.stringify(prefs);
		try {
			localStorage.setItem(KEY, snapshot);
		} catch {
			/* private mode */
		}
	});
});
