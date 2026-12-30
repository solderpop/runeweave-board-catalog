/**
 * What the tables show, flattened from the catalog at build time so the page
 * carries a few fields per entry rather than whole board files.
 */
import type { Maintenance } from 'runeweave-board-catalog/client';

import { freshnessRank, hexAddress, type Column } from './table';

export interface BoardRow {
	id: string;
	name: string;
	vendor: string;
	chip: string;
	platform: 'mcu' | 'fpga';
	fqbn: string;
	status: string;
	owner: string | null;
	state: Maintenance['state'];
	lastVerified: string;
}

export interface ModuleRow {
	id: string;
	name: string;
	part: string;
	role: string;
	interface: string;
	bus: string;
	address: string | null;
	alternates: string[];
	detection: string;
	status: string;
	unverified: string[];
	state: Maintenance['state'];
	lastVerified: string;
}

const freshness = <T extends { state: string }>(): Column<T> => ({
	key: 'checked',
	label: 'Checked',
	text: (r) => r.state,
	sort: (r) => freshnessRank(r.state),
	filter: 'select'
});

export const BOARD_COLUMNS: Column<BoardRow>[] = [
	{ key: 'id', label: 'ID', text: (r) => r.id, filter: 'text', mono: true },
	{ key: 'name', label: 'Board', text: (r) => r.name, filter: 'text' },
	{ key: 'platform', label: 'Kind', text: (r) => r.platform, filter: 'select' },
	{ key: 'chip', label: 'Chip', text: (r) => r.chip, filter: 'select' },
	{ key: 'fqbn', label: 'FQBN', text: (r) => r.fqbn, sort: (r) => r.fqbn || null, filter: 'text', mono: true },
	{ key: 'status', label: 'Status', text: (r) => r.status, filter: 'select' },
	{ key: 'maintainer', label: 'Maintainer', text: (r) => r.owner ?? 'orphaned', filter: 'select' },
	freshness<BoardRow>()
];

export const MODULE_COLUMNS: Column<ModuleRow>[] = [
	{ key: 'id', label: 'ID', text: (r) => r.id, filter: 'text', mono: true },
	{ key: 'name', label: 'Module', text: (r) => r.name, filter: 'text' },
	{ key: 'part', label: 'Part', text: (r) => r.part, sort: (r) => r.part || null, filter: 'text', mono: true },
	{ key: 'role', label: 'Role', text: (r) => r.role, filter: 'select' },
	{ key: 'bus', label: 'Bus', text: (r) => r.bus, filter: 'select' },
	{
		key: 'address',
		label: 'I²C address',
		text: (r) => (r.address ? [r.address, ...r.alternates].join(' ') : r.interface === 'i2c' ? 'unknown' : ''),
		sort: (r) => hexAddress(r.address),
		filter: 'text',
		mono: true
	},
	{ key: 'detection', label: 'Detection', text: (r) => r.detection, filter: 'select' },
	{ key: 'status', label: 'Status', text: (r) => r.status, filter: 'select' },
	freshness<ModuleRow>()
];
