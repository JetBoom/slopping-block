import type { ServerInit } from '@sveltejs/kit/hooks';
import { getHub } from '#lib/server/hub.ts';

// Start scanning and watching the assets folder as soon as the server boots.
export const init: ServerInit = () => {
	getHub();
};
