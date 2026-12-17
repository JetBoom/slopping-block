// Production entry: SvelteKit's adapter-node handler plus the WebSocket endpoint
// on the same port. `node server.js` after `pnpm build`.
import http from 'node:http';

// adapter-node assumes https unless told otherwise, which would mark the
// session cookie Secure (browsers then drop it over plain http) and give
// agents https:// links. This server speaks plain http, so read the protocol
// and host from a proxy's X-Forwarded-* headers (Coolify/Traefik set them)
// and say "http" when there is no proxy. ORIGIN, if set, still wins.
// (Set before importing the handler: it reads these at import time.)
process.env.PROTOCOL_HEADER ??= 'x-forwarded-proto';
process.env.HOST_HEADER ??= 'x-forwarded-host';
const { handler } = await import('./build/handler.js');

const HUB_KEY = Symbol.for('asset-approval-line.hub');
const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3000);

const server = http.createServer((req, res) => {
	if (!req.headers['x-forwarded-proto']) req.headers['x-forwarded-proto'] = 'http';
	handler(req, res, () => {
		res.statusCode = 404;
		res.end('Not found');
	});
});

server.on('upgrade', (req, socket, head) => {
	// handler.js ran SvelteKit's init hook on import, which created the hub.
	const hub = globalThis[HUB_KEY];
	const { pathname } = new URL(req.url ?? '/', 'http://localhost');
	if (pathname === '/ws' && hub) hub.handleUpgrade(req, socket, head);
	else socket.destroy();
});

server.listen(port, host, () => {
	console.log(`The Slopping Block is listening on http://${host}:${port}`);
});

let closing = false;
function shutdown(signal) {
	if (closing) return;
	closing = true;
	console.log(`${signal} received, shutting down`);
	globalThis[HUB_KEY]?.close().catch(() => {});
	server.close(() => process.exit(0));
	server.closeAllConnections?.();
	setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
