/** Flatten catalog entries into table rows. Server-only: it pulls in the schema (and zod). */
import { maintenanceOf, type CatalogBoard, type CatalogModule } from 'runeweave-board-catalog';

import type { BoardRow, ModuleRow } from '#lib/rows.ts';

export const boardRow = (b: CatalogBoard): BoardRow => {
	const m = b.maintenance ?? maintenanceOf(b);
	return {
		id: b.id,
		name: b.name,
		vendor: b.vendor,
		chip: b.chip,
		platform: b.platform,
		fqbn: b.fqbn ?? '',
		status: b.status,
		owner: m.owner,
		state: m.state,
		lastVerified: m.lastVerified
	};
};

export const moduleRow = (mod: CatalogModule): ModuleRow => {
	const m = mod.maintenance ?? maintenanceOf(mod);
	return {
		id: mod.id,
		name: mod.name,
		part: mod.part ?? '',
		role: mod.role,
		interface: mod.interface,
		bus: mod.i2c ? `${mod.interface} · ${mod.i2c.bus}` : mod.interface,
		address: mod.i2c?.address ?? null,
		alternates: mod.i2c?.alternates ?? [],
		detection: mod.detection,
		status: mod.status,
		unverified: mod.unverified ?? [],
		state: m.state,
		lastVerified: m.lastVerified
	};
};
