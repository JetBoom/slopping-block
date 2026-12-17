// Permission checks for route handlers.
import { error } from '@sveltejs/kit';
import { canEdit, canView, dirOf } from '../permissions.ts';
import type { UserRecord } from './auth.ts';

export function requireUser(user: UserRecord | null): UserRecord {
	if (!user) error(401, 'Sign in required');
	return user;
}

export function requireAdmin(user: UserRecord | null): UserRecord {
	const u = requireUser(user);
	if (!u.admin) error(403, 'Admins only');
	return u;
}

/**
 * Normalize a client-supplied path ("/a//b\\c.png" → "a/b/c.png"), refusing
 * "..", "." and hidden segments. Permission checks must run on this form, or
 * "allowed/../secret/x" would be judged by "allowed".
 */
export function cleanPath(p: unknown): string {
	const parts = String(p ?? '')
		.replace(/\\/g, '/')
		.split('/')
		.filter(Boolean);
	if (!parts.length || parts.some((s) => s.startsWith('.'))) error(404, 'Not found');
	return parts.join('/');
}

/** Returns the cleaned path. 404 (not 403) so people can't probe for names they can't see. */
export function requireView(user: UserRecord | null, filePath: unknown): string {
	const u = requireUser(user);
	const p = cleanPath(filePath);
	if (!canView(u, dirOf(p))) error(404, 'Not found');
	return p;
}

export function requireEdit(user: UserRecord | null, filePath: unknown): string {
	const u = requireUser(user);
	const p = cleanPath(filePath);
	const dir = dirOf(p);
	if (!canView(u, dir)) error(404, 'Not found');
	if (!canEdit(u, dir)) error(403, 'You can view this folder but not change anything in it');
	return p;
}
