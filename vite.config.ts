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

			// SvelteKit's form-CSRF guard runs before hooks and can't exempt a path, and claude.ai
			// refreshes tokens with a form POST to /api/auth/mcp/token that carries no Origin. So the
			// guard is off here and hooks.server.ts enforces a stricter one (`crossSiteRefusal`)
			// with that endpoint exempt.
			csrf: { trustedOrigins: ['*'] },

			// Deployed on Vercel (Hobby). See https://svelte.dev/docs/kit/adapter-vercel
			adapter: adapter()
		})
	]
});
