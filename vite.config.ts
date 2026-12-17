import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const HUB_KEY = Symbol.for('asset-approval-line.hub');

/**
 * Dev only: serve the /ws WebSocket from Vite's own HTTP server, the way
 * server.js does in production. The hub itself is created by SvelteKit's init
 * hook; load a module through SSR once so that happens even before the first
 * page request.
 */
function assetHubSocket(): Plugin {
	return {
		name: 'asset-hub-socket',
		apply: 'serve',
		configureServer(server) {
			server.httpServer?.on('upgrade', async (req, socket, head) => {
				const { pathname } = new URL(req.url ?? '/', 'http://localhost');
				if (pathname !== '/ws') return; // leave Vite's HMR socket alone
				const g = globalThis as unknown as Record<symbol, { handleUpgrade: Function } | undefined>;
				if (!g[HUB_KEY]) {
					const mod = await server.ssrLoadModule('/src/lib/server/hub.ts');
					mod.getHub();
				}
				g[HUB_KEY]!.handleUpgrade(req, socket, head);
			});
		}
	};
}

export default defineConfig(({ mode }) => {
	// Let `pnpm dev` pick ASSETS_ROOT up from .env; default to the bundled samples.
	const env = loadEnv(mode, process.cwd(), '');
	process.env.ASSETS_ROOT ??= env.ASSETS_ROOT || 'samples';
	if (env.WATCH_POLLING) process.env.WATCH_POLLING ??= env.WATCH_POLLING;

	return {
		plugins: [
			tailwindcss(),
			sveltekit({
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},
				adapter: adapter()
			}),
			assetHubSocket()
		],
		server: {
			host: true,
			// The reviewed folders are watched by the app, not by Vite. (Rooted, so
			// src/lib/assets is still watched.)
			watch: {
				ignored: ['samples', 'assets', process.env.ASSETS_ROOT ?? ''].filter(Boolean).map(
					(d) => `${path.resolve(d).replace(/\\/g, '/')}/**`
				)
			}
		}
	};
});
