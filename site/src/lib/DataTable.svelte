<script lang="ts" generics="T extends { id: string }">
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { Button } from '@solderpop/ui/button';
	import { EmptyState } from '@solderpop/ui';
	import { Input } from '@solderpop/ui/input';
	import * as Select from '@solderpop/ui/select';
	import * as Table from '@solderpop/ui/table';

	import {
		distinctValues,
		emptyState,
		filterRows,
		nextSort,
		readState,
		sortRows,
		writeState,
		type Column,
		type TableState
	} from './table';

	let {
		prefix,
		label,
		noun,
		rows,
		columns,
		cell
	}: {
		/** Query-string prefix for this table's state, e.g. "b" for ?b.status=official. */
		prefix: string;
		/** Accessible name of the table. */
		label: string;
		/** What a row is, plural: "boards", "modules". */
		noun: string;
		rows: T[];
		columns: Column<T>[];
		/** Renders a cell; without it the column's text is shown. */
		cell?: Snippet<[T, Column<T>]>;
	} = $props();

	// The prerendered page shows every row unsorted. Once the page runs, the
	// state comes from the address bar, and every change goes back into it.
	let table: TableState = $state(emptyState());
	let ready = $state(false);

	const visible = $derived(sortRows(filterRows(rows, columns, table.filters), columns, table.sort, table.dir));
	const options = $derived(
		Object.fromEntries(columns.filter((c) => c.filter === 'select').map((c) => [c.key, distinctValues(rows, c)]))
	);
	const filtered = $derived(Object.values(table.filters).some((v) => v !== ''));

	onMount(() => {
		table = readState(new URLSearchParams(window.location.search), prefix, columns);
		ready = true;
	});

	$effect(() => {
		if (!ready) {
			return;
		}
		const url = new URL(window.location.href);
		writeState(url.searchParams, prefix, table);
		if (url.href !== window.location.href) {
			replaceState(url, {});
		}
	});

	/** Cell padding that lines the first and last columns up with the card's edges. */
	const edge = 'px-3 first:pl-(--card-spacing) last:pr-(--card-spacing)';

	/**
	 * Long values wrap instead of widening the table (the kit's cells keep text
	 * on one line). Words wrap between words; code such as an FQBN has no
	 * spaces, so monospace columns may break anywhere.
	 */
	const wrap = 'whitespace-normal [overflow-wrap:break-word]';
	const wrapCode = 'whitespace-normal [overflow-wrap:anywhere]';

	/** The select filters' "no filter" item: a select item's value cannot be empty. */
	const ALL = '__all__';

	const setFilter = (key: string, value: string) => {
		table = { ...table, filters: { ...table.filters, [key]: value } };
	};

	const sortBy = (key: string) => {
		table = { ...table, ...nextSort(table, key) };
	};

	const ariaSort = (key: string) =>
		table.sort !== key ? 'none' : table.dir === 'asc' ? 'ascending' : 'descending';

</script>

<div class="flex flex-col gap-3">
	<div class="flex min-h-8 items-center justify-between gap-3 px-(--card-spacing) text-sm text-muted-foreground">
		<p aria-live="polite">
			{#if filtered}
				<span class="font-semibold text-foreground">{visible.length}</span> of {rows.length} {noun}
			{:else}
				{rows.length} {noun}
			{/if}
		</p>
		{#if filtered || table.sort}
			<Button variant="ghost" size="sm" onclick={() => (table = emptyState())}>Clear filters and sorting</Button>
		{/if}
	</div>

	<div class="overflow-x-auto border-t">
		<Table.Root aria-label={label}>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					{#each columns as column (column.key)}
						<Table.Head aria-sort={ariaSort(column.key)} class={[edge, 'whitespace-normal']}>
							<button
								type="button"
								class="-mx-1 inline-flex items-center gap-1 rounded px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
								onclick={() => sortBy(column.key)}
							>
								{column.label}
								<span aria-hidden="true" class="w-3 text-molten-ink dark:text-molten">
									{table.sort === column.key ? (table.dir === 'asc' ? '↑' : '↓') : ''}
								</span>
							</button>
						</Table.Head>
					{/each}
				</Table.Row>
				<Table.Row class="hover:bg-transparent">
					{#each columns as column (column.key)}
						<Table.Head class={[edge, 'pb-2 align-top']}>
							{#if column.filter === 'text'}
								<Input
									type="search"
									class="h-8 min-w-16 text-xs font-normal"
									placeholder="Filter"
									aria-label={`Filter ${noun} by ${column.label}`}
									value={table.filters[column.key] ?? ''}
									oninput={(e) => setFilter(column.key, e.currentTarget.value)}
								/>
							{:else if column.filter === 'select'}
								<Select.Root
									type="single"
									value={table.filters[column.key] || ALL}
									onValueChange={(value) => setFilter(column.key, value === ALL ? '' : value)}
								>
									<Select.Trigger
										size="sm"
										class="w-full min-w-16 text-xs font-normal"
										aria-label={`Filter ${noun} by ${column.label}`}
									>
										<span class="min-w-0 truncate">{table.filters[column.key] || 'All'}</span>
									</Select.Trigger>
									<Select.Content>
										<Select.Item value={ALL} label="All" />
										{#each options[column.key] ?? [] as option (option)}
											<Select.Item value={option} label={option} />
										{/each}
									</Select.Content>
								</Select.Root>
							{/if}
						</Table.Head>
					{/each}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each visible as row (row.id)}
					<Table.Row>
						{#each columns as column (column.key)}
							<Table.Cell class={[edge, column.mono ? [wrapCode, 'font-mono text-xs'] : wrap]}>
								{#if cell}
									{@render cell(row, column)}
								{:else}
									{column.text(row)}
								{/if}
							</Table.Cell>
						{/each}
					</Table.Row>
				{:else}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell colspan={columns.length} class="p-4">
							<EmptyState
								title={`No ${noun} match these filters`}
								description="Loosen a filter, or clear them all to see every entry again."
							>
								{#snippet action()}
									<Button variant="outline" onclick={() => (table = emptyState())}>Clear filters</Button>
								{/snippet}
							</EmptyState>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</div>
