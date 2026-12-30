/// <reference types="vitest/config" />
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Runes everywhere except in libraries.
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			// Every page is prerendered at build time from the catalog files, so the
			// output is plain files. bin/build-static.js copies site/build into public/
			// next to the API documents, and they are served as plain static files.
			adapter: adapter({ pages: 'build', assets: 'build', strict: true }),
			prerender: {
				// The page links to the JSON documents, which bin/build-static.js writes
				// after this build. Any other broken link still fails it.
				handleHttpError: ({ path, message }) => {
					if (/^\/(v1\/|health)/.test(path)) {
						return;
					}
					throw new Error(message);
				}
			}
		})
	],
	test: {
		include: ['src/**/*.test.ts'],
		environment: 'node'
	}
});
