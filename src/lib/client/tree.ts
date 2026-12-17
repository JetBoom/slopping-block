import type { AssetKind, FileEntry, Status } from '#lib/types.ts';
import { parseVersion } from '#lib/types.ts';

export interface Counts {
	total: number;
	unreviewed: number;
	keep: number;
	revise: number;
	bad: number;
}

export interface TreeNode {
	name: string;
	path: string;
	depth: number;
	children: TreeNode[];
	/** Files directly in this folder. */
	own: number;
	/** Counts including all subfolders. */
	counts: Counts;
}

export const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export const emptyCounts = (): Counts => ({ total: 0, unreviewed: 0, keep: 0, revise: 0, bad: 0 });

export function addToCounts(c: Counts, status: Status | null) {
	c.total++;
	if (status) c[status]++;
	else c.unreviewed++;
}

export function buildTree(rootName: string, dirs: Iterable<string>, files: Iterable<FileEntry>): TreeNode {
	const root: TreeNode = { name: rootName, path: '', depth: 0, children: [], own: 0, counts: emptyCounts() };
	const nodes = new Map<string, TreeNode>([['', root]]);

	const ensure = (p: string): TreeNode => {
		let n = nodes.get(p);
		if (n) return n;
		const i = p.lastIndexOf('/');
		const parent = ensure(i < 0 ? '' : p.slice(0, i));
		n = {
			name: i < 0 ? p : p.slice(i + 1),
			path: p,
			depth: parent.depth + 1,
			children: [],
			own: 0,
			counts: emptyCounts()
		};
		parent.children.push(n);
		nodes.set(p, n);
		return n;
	};

	for (const d of dirs) if (d) ensure(d);
	for (const f of files) {
		const n = ensure(f.dir);
		n.own++;
		// Add to this folder and every ancestor.
		let p: string | null = f.dir;
		while (p !== null) {
			addToCounts(nodes.get(p)!.counts, f.status);
			if (p === '') p = null;
			else {
				const i = p.lastIndexOf('/');
				p = i < 0 ? '' : p.slice(0, i);
			}
		}
	}

	const sort = (n: TreeNode) => {
		n.children.sort((a, b) => collator.compare(a.name, b.name));
		n.children.forEach(sort);
	};
	sort(root);
	return root;
}

export type StatusFilter = 'all' | 'unreviewed' | Status;
export type KindFilter = 'all' | AssetKind;
export type SortMode = 'name' | 'newest' | 'oldest';

export function inFolder(f: FileEntry, dir: string, recursive: boolean) {
	if (!recursive) return f.dir === dir;
	return dir === '' || f.dir === dir || f.dir.startsWith(dir + '/');
}

export function matchesStatus(f: FileEntry, s: StatusFilter) {
	if (s === 'all') return true;
	if (s === 'unreviewed') return f.status === null;
	return f.status === s;
}

export function sortFiles(list: FileEntry[], mode: SortMode) {
	if (mode === 'newest') return list.sort((a, b) => b.mtime - a.mtime);
	if (mode === 'oldest') return list.sort((a, b) => a.mtime - b.mtime);
	// By folder, then name with versions in order: crate, crate_v2, crate_v10.
	const key = new Map(list.map((f) => [f, parseVersion(f.name)]));
	return list.sort((a, b) => {
		const va = key.get(a)!;
		const vb = key.get(b)!;
		return (
			collator.compare(a.dir, b.dir) ||
			collator.compare(va.base, vb.base) ||
			va.version - vb.version ||
			collator.compare(a.name, b.name)
		);
	});
}

export function formatBytes(n: number) {
	if (n < 1024) return `${n} B`;
	if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
	if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
	return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function timeAgo(ms: number) {
	const s = Math.round((Date.now() - ms) / 1000);
	if (s < 45) return 'just now';
	const m = Math.round(s / 60);
	if (m < 60) return `${m}m ago`;
	const h = Math.round(m / 60);
	if (h < 24) return `${h}h ago`;
	const d = Math.round(h / 24);
	if (d < 30) return `${d}d ago`;
	return new Date(ms).toLocaleDateString();
}
