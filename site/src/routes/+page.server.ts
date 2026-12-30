import path from 'node:path';

import { buildFromDirectory } from 'runeweave-board-catalog';

import { boardRow, moduleRow } from '#lib/server/rows.ts';

import type { PageServerLoad } from './$types';

// The build runs in site/, so the catalog's files are one level up. The same
// variables as bin/build-static.js point it elsewhere.
const boardsDir = process.env['RUNEWEAVE_BOARDS_DIR'] ?? path.resolve('..', 'boards');
const modulesDir = process.env['RUNEWEAVE_MODULES_DIR'] ?? path.join(path.dirname(boardsDir), 'modules');

export const load: PageServerLoad = async () => {
	const { catalog, issues } = await buildFromDirectory(boardsDir, modulesDir);
	if (!catalog) {
		// Fail the build rather than publish a page for a broken catalog.
		throw new Error(
			`The catalog is invalid:\n${issues.map((i) => `  ${i.file}: ${i.path} ${i.message}`).join('\n')}`
		);
	}
	return {
		boards: catalog.boards.map(boardRow),
		modules: catalog.modules.map(moduleRow),
		revision: catalog.revision,
		generatedAt: catalog.generatedAt
	};
};
