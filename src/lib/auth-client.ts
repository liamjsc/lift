import { createAuthClient } from 'better-auth/svelte';
import { deviceAuthorizationClient } from 'better-auth/client/plugins';

// Browser auth client. Same-origin, so no baseURL needed.
export const authClient = createAuthClient({
	plugins: [deviceAuthorizationClient()]
});
