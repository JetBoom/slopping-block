// Who can see and change what. Shared by the server (enforcement) and the
// browser (hiding controls), so both always agree.
//
// Global grants apply to every folder. Folder grants apply to a folder and
// everything below it, until a deeper folder has its own grant for that user.
// A user's access to a folder is the higher of the two. No grant anywhere up
// the tree means no access.

export const ACCESS = ['none', 'view', 'edit'] as const;
export type Access = (typeof ACCESS)[number];
const LEVEL: Record<Access, number> = { none: 0, view: 1, edit: 2 };

export interface Grants {
	admin: boolean;
	editAll: boolean;
	viewAll: boolean;
	/** Folder path ('' = root) → access for that subtree. */
	folders: Record<string, Access>;
}

/** The user as the browser sees it (no password hash). */
export interface PublicUser extends Grants {
	id: string;
	username: string;
	createdAt: string;
	updatedAt: string;
}

export const isAccess = (v: unknown): v is Access => typeof v === 'string' && (ACCESS as readonly string[]).includes(v);

const parentOf = (dir: string) => {
	const i = dir.lastIndexOf('/');
	return i < 0 ? '' : dir.slice(0, i);
};

/** The grant that decides access to `dir`, and the folder it was set on (null = none set). */
export function nearestGrant(g: Grants, dir: string): { access: Access; from: string } | null {
	let cur = dir;
	for (;;) {
		const a = g.folders[cur];
		if (a) return { access: a, from: cur };
		if (cur === '') return null;
		cur = parentOf(cur);
	}
}

export function folderAccess(g: Grants | null | undefined, dir: string): Access {
	if (!g) return 'none';
	if (g.admin || g.editAll) return 'edit';
	const base = g.viewAll ? 1 : 0;
	const near = nearestGrant(g, dir);
	const lvl = Math.max(base, near ? LEVEL[near.access] : 0);
	return ACCESS[lvl];
}

export const canView = (g: Grants | null | undefined, dir: string) => folderAccess(g, dir) !== 'none';
export const canEdit = (g: Grants | null | undefined, dir: string) => folderAccess(g, dir) === 'edit';

/**
 * Should `dir` appear in the folder tree? Yes if the user can view it, or if
 * something below it is shared with them (so they can navigate down to it).
 */
export function dirVisible(g: Grants | null | undefined, dir: string): boolean {
	if (!g) return false;
	if (dir === '' || canView(g, dir)) return true;
	const prefix = dir + '/';
	return Object.entries(g.folders).some(([k, a]) => a !== 'none' && k.startsWith(prefix));
}

/** Does the user have access to anything at all? */
export function hasAnyAccess(g: Grants | null | undefined) {
	if (!g) return false;
	return g.admin || g.editAll || g.viewAll || Object.values(g.folders).some((a) => a !== 'none');
}

export function dirOf(path: string) {
	return parentOf(path);
}
