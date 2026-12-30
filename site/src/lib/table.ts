/**
 * Sorting and filtering for the catalog's tables. Pure functions, so the rules
 * are unit-tested without a browser; DataTable.svelte only holds the state.
 */

export type SortValue = string | number | null;
export type FilterKind = 'text' | 'select' | 'none';
export type Direction = 'asc' | 'desc';

export interface Column<T> {
	readonly key: string;
	readonly label: string;
	/** The cell as text: what a text filter searches and a select filter offers. */
	text(row: T): string;
	/** What the column sorts by, when the text would sort wrongly. null sorts last. */
	sort?(row: T): SortValue;
	readonly filter: FilterKind;
	/** Shown in a monospace font: ids, FQBNs, addresses. */
	readonly mono?: boolean;
}

export interface TableState {
	sort: string | null;
	dir: Direction;
	/** Column key to filter value. An empty string means no filter. */
	filters: Record<string, string>;
}

export const emptyState = (): TableState => ({ sort: null, dir: 'asc', filters: {} });

/** Rows that pass every filter: text filters match anywhere, ignoring case; select filters match exactly. */
export const filterRows = <T>(rows: readonly T[], columns: readonly Column<T>[], filters: Record<string, string>): T[] => {
	const active = columns.filter((c) => c.filter !== 'none' && (filters[c.key] ?? '') !== '');
	if (active.length === 0) {
		return [...rows];
	}
	return rows.filter((row) =>
		active.every((c) => {
			const wanted = filters[c.key]!;
			const value = c.text(row);
			return c.filter === 'select' ? value === wanted : value.toLowerCase().includes(wanted.trim().toLowerCase());
		})
	);
};

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const compare = (a: SortValue, b: SortValue): number => {
	if (typeof a === 'number' && typeof b === 'number') {
		return a - b;
	}
	return collator.compare(String(a), String(b));
};

/**
 * Rows sorted by one column. Stable, and missing values (null) go last in
 * either direction, so "unknown" never crowds the top of a list.
 */
export const sortRows = <T>(rows: readonly T[], columns: readonly Column<T>[], key: string | null, dir: Direction): T[] => {
	const column = columns.find((c) => c.key === key);
	if (!column) {
		return [...rows];
	}
	const valueOf = column.sort ?? column.text;
	const sign = dir === 'asc' ? 1 : -1;
	return rows
		.map((row, index) => ({ row, index, value: valueOf(row) }))
		.sort((a, b) => {
			if (a.value === null || b.value === null) {
				return a.value === b.value ? a.index - b.index : a.value === null ? 1 : -1;
			}
			return sign * compare(a.value, b.value) || a.index - b.index;
		})
		.map((entry) => entry.row);
};

/** The values a select filter offers, in sorted order. */
export const distinctValues = <T>(rows: readonly T[], column: Column<T>): string[] =>
	[...new Set(rows.map((row) => column.text(row)).filter((v) => v !== ''))].sort(collator.compare);

/** Clicking a header: sort by it ascending, then descending, then not at all. */
export const nextSort = (state: TableState, key: string): Pick<TableState, 'sort' | 'dir'> => {
	if (state.sort !== key) {
		return { sort: key, dir: 'asc' };
	}
	return state.dir === 'asc' ? { sort: key, dir: 'desc' } : { sort: null, dir: 'asc' };
};

/** An I²C address such as "0x6A" as a number, so 0x10 sorts before 0x6A. */
export const hexAddress = (address: string | null | undefined): number | null => {
	if (!address) {
		return null;
	}
	const value = Number.parseInt(address, 16);
	return Number.isNaN(value) ? null : value;
};

/** Maintenance states from best to worst. */
export const FRESHNESS = ['fresh', 'stale', 'overdue', 'orphaned'] as const;
export const freshnessRank = (state: string): number => {
	const rank = FRESHNESS.indexOf(state as (typeof FRESHNESS)[number]);
	return rank === -1 ? FRESHNESS.length : rank;
};

// ------------------------------------------------------------- the address bar

/**
 * A table's state in the query string, under its own prefix, so a filtered
 * view can be shared: `?b.status=official&m.sort=address&m.dir=desc`.
 */
export const writeState = (params: URLSearchParams, prefix: string, state: TableState): void => {
	for (const key of [...params.keys()]) {
		if (key.startsWith(`${prefix}.`)) {
			params.delete(key);
		}
	}
	if (state.sort) {
		params.set(`${prefix}.sort`, state.sort);
		if (state.dir === 'desc') {
			params.set(`${prefix}.dir`, 'desc');
		}
	}
	for (const [key, value] of Object.entries(state.filters)) {
		if (value !== '') {
			params.set(`${prefix}.${key}`, value);
		}
	}
};

/** The state written by writeState, keeping only columns the table has. */
export const readState = <T>(params: URLSearchParams, prefix: string, columns: readonly Column<T>[]): TableState => {
	const state = emptyState();
	const sort = params.get(`${prefix}.sort`);
	if (sort && columns.some((c) => c.key === sort)) {
		state.sort = sort;
		state.dir = params.get(`${prefix}.dir`) === 'desc' ? 'desc' : 'asc';
	}
	for (const column of columns) {
		const value = params.get(`${prefix}.${column.key}`);
		if (column.filter !== 'none' && value) {
			state.filters[column.key] = value;
		}
	}
	return state;
};
