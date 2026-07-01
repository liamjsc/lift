import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// The OAuth 2.1 token endpoint (`/api/auth/mcp/token`) receives a cross-origin,
			// server-to-server POST with `application/x-www-form-urlencoded` (and no Origin header)
			// from Claude's connector — SvelteKit's default form-CSRF guard 403s exactly that
			// ("Cross-site POST form submissions are forbidden"). Disabling it here is safe: the app's
			// own mutations are all `application/json` + session/bearer (which this guard never
			// covered), and Better Auth applies its own origin checks to its cookie flows.
			csrf: { trustedOrigins: ['*'] },

			// Deployed on Vercel (Hobby). See https://svelte.dev/docs/kit/adapter-vercel
			adapter: adapter()
		})
	]
});
