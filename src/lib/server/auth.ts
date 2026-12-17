// Users, passwords and sign-in tokens. Stored as one JSON file in a hidden
// folder inside the assets root (`.slopping-block/users.json`), so accounts
// travel with the data. The file watcher and file API never expose dot-folders.
//
// Sessions are stateless: a signed token (JWT, HS256) in an httpOnly cookie,
// or an `Authorization: Bearer` header for agents. Each user has a token
// version; bumping it (password change, "sign out everywhere", deletion)
// invalidates every token issued before.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isAccess, type Access, type Grants, type PublicUser } from '../permissions.ts';

const AUTH_KEY = Symbol.for('slopping-block.auth');
export const SESSION_COOKIE = 'sb_session';
const SESSION_DAYS = Number(process.env.SESSION_DAYS) || 30;
const API_TOKEN_DAYS = 365;

export interface UserRecord extends PublicUser {
	passwordHash: string;
	tokenVersion: number;
	/** Still using the stock "admin" password: the UI nags until it's changed. */
	defaultPassword?: boolean;
}

interface UsersFile {
	version: 1;
	users: UserRecord[];
}

export class AuthError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

// ── passwords ────────────────────────────────────────────────────────────

const SCRYPT = { N: 16384, r: 8, p: 1, len: 32 };

export function hashPassword(password: string): string {
	const salt = crypto.randomBytes(16);
	const hash = crypto.scryptSync(password, salt, SCRYPT.len, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
	return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password: string, stored: string): boolean {
	const [kind, N, r, p, salt, hash] = stored.split('$');
	if (kind !== 'scrypt' || !hash) return false;
	const expected = Buffer.from(hash, 'base64');
	const got = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, {
		N: Number(N),
		r: Number(r),
		p: Number(p)
	});
	return crypto.timingSafeEqual(expected, got);
}

// A hash to compare against when the user doesn't exist, so a wrong username
// takes as long as a wrong password.
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));

// ── tokens (JWT, HS256) ──────────────────────────────────────────────────

interface TokenPayload {
	sub: string;
	ver: number;
	kind: 'session' | 'api';
	iat: number;
	exp: number;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function signToken(payload: TokenPayload, secret: Buffer) {
	const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
	const body = b64url(JSON.stringify(payload));
	const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest();
	return `${head}.${body}.${b64url(sig)}`;
}

function verifyToken(token: string, secret: Buffer): TokenPayload | null {
	const parts = token.split('.');
	if (parts.length !== 3) return null;
	const [head, body, sig] = parts;
	const expected = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest();
	const got = Buffer.from(sig, 'base64url');
	if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;
	try {
		const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
		if (typeof p.sub !== 'string' || typeof p.exp !== 'number' || p.exp * 1000 < Date.now()) return null;
		return p;
	} catch {
		return null;
	}
}

// ── the store ────────────────────────────────────────────────────────────

export type AuthEvent = { userId: string; kind: 'updated' | 'revoked' };

export class Auth {
	readonly dir: string;
	private file: string;
	private users: UserRecord[] = [];
	private secret: Buffer;
	private listeners = new Set<(e: AuthEvent) => void>();
	/** Basic-auth results, so agents don't pay for scrypt on every request. */
	private basicCache = new Map<string, { id: string; until: number }>();
	/** mtime of users.json when we last read or wrote it. */
	private loadedMtime = 0;
	private checkedAt = 0;

	constructor(dataDir: string) {
		this.dir = path.resolve(dataDir);
		this.file = path.join(this.dir, 'users.json');
		fs.mkdirSync(this.dir, { recursive: true });
		this.secret = this.loadSecret();
		this.load();
		this.bootstrapAdmin();
	}

	private loadSecret(): Buffer {
		if (process.env.AUTH_SECRET) return Buffer.from(process.env.AUTH_SECRET, 'utf8');
		const f = path.join(this.dir, 'secret.key');
		try {
			const s = fs.readFileSync(f, 'utf8').trim();
			if (s.length >= 32) return Buffer.from(s, 'hex');
		} catch {
			/* first run */
		}
		const s = crypto.randomBytes(32);
		fs.writeFileSync(f, s.toString('hex') + '\n', { mode: 0o600 });
		return s;
	}

	private load() {
		try {
			const data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as UsersFile;
			this.users = (data.users ?? []).map(normalizeUser);
			this.loadedMtime = fs.statSync(this.file).mtimeMs;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
				throw new Error(`Could not read ${this.file}: ${(e as Error).message}`);
			}
			this.users = [];
		}
	}

	private save() {
		const data: UsersFile = { version: 1, users: this.users };
		const tmp = `${this.file}.${process.pid}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
		fs.renameSync(tmp, this.file);
		this.loadedMtime = fs.statSync(this.file).mtimeMs;
	}

	/** Pick up edits made to users.json by hand (or by another server process). */
	private fresh() {
		const now = Date.now();
		if (now - this.checkedAt < 2000) return;
		this.checkedAt = now;
		try {
			const m = fs.statSync(this.file).mtimeMs;
			if (m !== this.loadedMtime) {
				const before = new Map(this.users.map((u) => [u.id, JSON.stringify(u)]));
				this.load();
				this.basicCache.clear();
				for (const u of this.users) if (before.get(u.id) !== JSON.stringify(u)) this.emit({ userId: u.id, kind: 'updated' });
				for (const id of before.keys()) if (!this.get(id)) this.emit({ userId: id, kind: 'revoked' });
			}
		} catch {
			/* file missing: keep what we have */
		}
	}

	/** First run: create the admin. ADMIN_RESET=1 forces the admin password back to ADMIN_PASSWORD. */
	private bootstrapAdmin() {
		const username = (process.env.ADMIN_USERNAME || 'admin').trim();
		const password = process.env.ADMIN_PASSWORD || 'admin';
		const reset = /^(1|true|yes)$/i.test(process.env.ADMIN_RESET ?? '');
		const existing = this.findByName(username);
		if (!this.users.length) {
			const u = this.create({ username, password, admin: true, editAll: false, viewAll: false, folders: {} });
			if (password === 'admin') {
				this.get(u.id)!.defaultPassword = true;
				this.save();
			}
			console.log(
				`[auth] created admin user "${username}"${process.env.ADMIN_PASSWORD ? ' (password from ADMIN_PASSWORD)' : ' with password "admin" — change it'}`
			);
		} else if (reset) {
			if (existing) {
				this.update(existing.id, { password, admin: true });
			} else {
				this.create({ username, password, admin: true, editAll: false, viewAll: false, folders: {} });
			}
			console.log(`[auth] ADMIN_RESET: "${username}" is an admin with the password from ADMIN_PASSWORD`);
		}
	}

	on(fn: (e: AuthEvent) => void) {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}
	private emit(e: AuthEvent) {
		for (const fn of this.listeners) fn(e);
	}

	// ── lookups ──

	list(): PublicUser[] {
		this.fresh();
		return this.users.map(toPublic);
	}
	get(id: string) {
		return this.users.find((u) => u.id === id) ?? null;
	}
	findByName(username: string) {
		const n = username.trim().toLowerCase();
		return this.users.find((u) => u.username.toLowerCase() === n) ?? null;
	}

	// ── sign-in ──

	checkPassword(username: string, password: string): UserRecord | null {
		this.fresh();
		const u = this.findByName(username ?? '');
		const ok = verifyPassword(String(password ?? ''), u?.passwordHash ?? DUMMY_HASH);
		return ok && u ? u : null;
	}

	issue(user: UserRecord, kind: 'session' | 'api') {
		const now = Math.floor(Date.now() / 1000);
		const days = kind === 'api' ? API_TOKEN_DAYS : SESSION_DAYS;
		const exp = now + days * 86400;
		return { token: signToken({ sub: user.id, ver: user.tokenVersion, kind, iat: now, exp }, this.secret), exp };
	}

	get sessionMaxAge() {
		return SESSION_DAYS * 86400;
	}

	/** Resolve a token to a current user, or null if it's invalid, expired or revoked. */
	userFromToken(token: string | null | undefined): UserRecord | null {
		if (!token) return null;
		const p = verifyToken(token, this.secret);
		if (!p) return null;
		const u = this.get(p.sub);
		return u && u.tokenVersion === p.ver ? u : null;
	}

	/** Authenticate a request: session cookie, `Bearer <token>` or `Basic user:pass`. */
	authenticate(authorization: string | null, cookieToken: string | null | undefined): UserRecord | null {
		this.fresh();
		if (authorization) {
			const [scheme, value] = authorization.split(' ', 2);
			if (/^bearer$/i.test(scheme)) return this.userFromToken(value?.trim());
			if (/^basic$/i.test(scheme) && value) {
				const cached = this.basicCache.get(value);
				if (cached && cached.until > Date.now()) return this.get(cached.id);
				const raw = Buffer.from(value, 'base64').toString('utf8');
				const i = raw.indexOf(':');
				if (i < 0) return null;
				const u = this.checkPassword(raw.slice(0, i), raw.slice(i + 1));
				if (u) this.basicCache.set(value, { id: u.id, until: Date.now() + 60_000 });
				return u;
			}
			return null;
		}
		return this.userFromToken(cookieToken);
	}

	// ── changes ──

	create(input: { username: string; password: string } & Grants): PublicUser {
		const username = validUsername(input.username);
		if (this.findByName(username)) throw new AuthError(409, `There's already a user called "${username}"`);
		const now = new Date().toISOString();
		const u: UserRecord = {
			id: crypto.randomUUID(),
			username,
			passwordHash: hashPassword(validPassword(input.password)),
			tokenVersion: 1,
			createdAt: now,
			updatedAt: now,
			...cleanGrants(input)
		};
		this.users.push(u);
		this.save();
		return toPublic(u);
	}

	update(
		id: string,
		patch: Partial<Grants> & { username?: string; password?: string },
		opts: { actingAs?: string } = {}
	): PublicUser {
		const u = this.get(id);
		if (!u) throw new AuthError(404, 'No such user');
		const next = { ...u };
		if (patch.username !== undefined) {
			const name = validUsername(patch.username);
			const clash = this.findByName(name);
			if (clash && clash.id !== id) throw new AuthError(409, `There's already a user called "${name}"`);
			next.username = name;
		}
		const grants = cleanGrants({ ...u, ...patch });
		Object.assign(next, grants);
		if (u.admin && !next.admin && this.adminCount() === 1) {
			throw new AuthError(400, "You can't remove the last admin");
		}
		if (opts.actingAs === id && u.admin && !next.admin) {
			throw new AuthError(400, "You can't remove your own admin rights");
		}
		let revoked = false;
		if (patch.password !== undefined && patch.password !== '') {
			next.passwordHash = hashPassword(validPassword(patch.password));
			next.tokenVersion = u.tokenVersion + 1;
			next.defaultPassword = patch.password === 'admin' ? u.defaultPassword : undefined;
			revoked = true;
		}
		next.updatedAt = new Date().toISOString();
		this.users = this.users.map((x) => (x.id === id ? next : x));
		this.clearBasicCache(id);
		this.save();
		this.emit({ userId: id, kind: revoked ? 'revoked' : 'updated' });
		return toPublic(next);
	}

	/** Sign the user out everywhere (sessions and API tokens). */
	revokeTokens(id: string) {
		const u = this.get(id);
		if (!u) throw new AuthError(404, 'No such user');
		u.tokenVersion++;
		u.updatedAt = new Date().toISOString();
		this.clearBasicCache(id);
		this.save();
		this.emit({ userId: id, kind: 'revoked' });
	}

	delete(id: string, actingAs?: string) {
		const u = this.get(id);
		if (!u) throw new AuthError(404, 'No such user');
		if (id === actingAs) throw new AuthError(400, "You can't delete yourself");
		if (u.admin && this.adminCount() === 1) throw new AuthError(400, "You can't delete the last admin");
		this.users = this.users.filter((x) => x.id !== id);
		this.clearBasicCache(id);
		this.save();
		this.emit({ userId: id, kind: 'revoked' });
	}

	private adminCount() {
		return this.users.filter((u) => u.admin).length;
	}
	private clearBasicCache(id: string) {
		for (const [k, v] of this.basicCache) if (v.id === id) this.basicCache.delete(k);
	}
}

function validUsername(v: unknown) {
	const s = String(v ?? '').trim();
	if (!/^[\w.@-]{1,40}$/.test(s)) {
		throw new AuthError(400, 'Usernames are 1-40 letters, numbers, or . _ - @');
	}
	return s;
}
function validPassword(v: unknown) {
	const s = String(v ?? '');
	if (s.length < 4) throw new AuthError(400, 'Passwords need at least 4 characters');
	if (s.length > 200) throw new AuthError(400, 'Password is too long');
	return s;
}

function cleanGrants(g: Partial<Grants>): Grants {
	const folders: Record<string, Access> = {};
	for (const [k, v] of Object.entries(g.folders ?? {})) {
		const dir = k.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
		if (dir.split('/').some((s) => s === '..' || s.startsWith('.'))) continue;
		if (isAccess(v)) folders[dir] = v;
	}
	return { admin: !!g.admin, editAll: !!g.editAll, viewAll: !!g.viewAll, folders };
}

function normalizeUser(u: Partial<UserRecord>): UserRecord {
	return {
		id: String(u.id),
		username: String(u.username),
		passwordHash: String(u.passwordHash),
		tokenVersion: Number(u.tokenVersion) || 1,
		...(u.defaultPassword ? { defaultPassword: true } : {}),
		createdAt: u.createdAt ?? new Date().toISOString(),
		updatedAt: u.updatedAt ?? new Date().toISOString(),
		...cleanGrants(u)
	};
}

export function toPublic(u: UserRecord): PublicUser {
	return {
		id: u.id,
		username: u.username,
		admin: u.admin,
		editAll: u.editAll,
		viewAll: u.viewAll,
		folders: { ...u.folders },
		createdAt: u.createdAt,
		updatedAt: u.updatedAt
	};
}

export function dataDir() {
	return process.env.DATA_DIR || path.join(process.env.ASSETS_ROOT || 'assets', '.slopping-block');
}

export function getAuth(): Auth {
	const g = globalThis as unknown as Record<symbol, Auth | undefined>;
	return (g[AUTH_KEY] ??= new Auth(dataDir()));
}

/** Read one cookie from a raw Cookie header (for the WebSocket upgrade). */
export function readCookie(header: string | undefined, name: string) {
	if (!header) return null;
	for (const part of header.split(';')) {
		const i = part.indexOf('=');
		if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
	}
	return null;
}
