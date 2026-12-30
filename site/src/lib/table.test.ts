import { describe, expect, it } from 'vitest';

import {
	distinctValues,
	emptyState,
	filterRows,
	freshnessRank,
	hexAddress,
	nextSort,
	readState,
	sortRows,
	writeState,
	type Column
} from './table';

interface Row {
	id: string;
	role: string;
	address: string | null;
	state: string;
}

const rows: Row[] = [
	{ id: 'airpress', role: 'sensor', address: '0x76', state: 'fresh' },
	{ id: 'oled', role: 'display', address: null, state: 'overdue' },
	{ id: 'luxboard', role: 'sensor', address: '0x10', state: 'stale' },
	{ id: 'motionsense', role: 'sensor', address: '0x18', state: 'fresh' },
	{ id: 'tempsense', role: 'sensor', address: '0x44', state: 'orphaned' }
];

const columns: Column<Row>[] = [
	{ key: 'id', label: 'ID', text: (r) => r.id, filter: 'text' },
	{ key: 'role', label: 'Role', text: (r) => r.role, filter: 'select' },
	{ key: 'address', label: 'Address', text: (r) => r.address ?? 'unknown', sort: (r) => hexAddress(r.address), filter: 'text' },
	{ key: 'state', label: 'Checked', text: (r) => r.state, sort: (r) => freshnessRank(r.state), filter: 'select' }
];

const ids = (list: Row[]) => list.map((r) => r.id);

describe('sortRows', () => {
	it('sorts I²C addresses as numbers, with unknown last in both directions', () => {
		expect(ids(sortRows(rows, columns, 'address', 'asc'))).toEqual(['luxboard', 'motionsense', 'tempsense', 'airpress', 'oled']);
		expect(ids(sortRows(rows, columns, 'address', 'desc'))).toEqual(['airpress', 'tempsense', 'motionsense', 'luxboard', 'oled']);
	});

	it('orders freshness from fresh to orphaned, keeping ties in their original order', () => {
		expect(ids(sortRows(rows, columns, 'state', 'asc'))).toEqual(['airpress', 'motionsense', 'luxboard', 'oled', 'tempsense']);
	});

	it('leaves the order alone without a sort column', () => {
		expect(ids(sortRows(rows, columns, null, 'asc'))).toEqual(ids(rows));
	});
});

describe('filterRows', () => {
	it('matches text filters anywhere, ignoring case, and select filters exactly', () => {
		expect(ids(filterRows(rows, columns, { id: 'SENSE' }))).toEqual(['motionsense', 'tempsense']);
		expect(ids(filterRows(rows, columns, { role: 'display' }))).toEqual(['oled']);
		expect(ids(filterRows(rows, columns, { role: 'sensor', address: '0x1' }))).toEqual(['luxboard', 'motionsense']);
	});

	it('ignores empty filters', () => {
		expect(filterRows(rows, columns, { id: '', role: '' })).toHaveLength(rows.length);
	});
});

it('offers each distinct value once, sorted', () => {
	expect(distinctValues(rows, columns[1]!)).toEqual(['display', 'sensor']);
});

it('cycles a header through ascending, descending and unsorted', () => {
	let state = emptyState();
	state = { ...state, ...nextSort(state, 'id') };
	expect(state).toMatchObject({ sort: 'id', dir: 'asc' });
	state = { ...state, ...nextSort(state, 'id') };
	expect(state).toMatchObject({ sort: 'id', dir: 'desc' });
	state = { ...state, ...nextSort(state, 'id') };
	expect(state.sort).toBeNull();
});

it('round-trips a table state through the query string under its prefix', () => {
	const params = new URLSearchParams('b.status=official&other=kept');
	writeState(params, 'm', { sort: 'address', dir: 'desc', filters: { role: 'sensor', id: '' } });
	expect(params.toString()).toBe('b.status=official&other=kept&m.sort=address&m.dir=desc&m.role=sensor');
	expect(readState(params, 'm', columns)).toEqual({ sort: 'address', dir: 'desc', filters: { role: 'sensor' } });
	// Unknown columns from a stale link are dropped.
	expect(readState(new URLSearchParams('m.sort=nope&m.nope=x'), 'm', columns)).toEqual(emptyState());
});
