<script lang="ts">
	import { ConnectorRune, SectionLabel } from '@solderpop/ui';
	import { Badge, badgeVariants } from '@solderpop/ui/badge';
	import * as Card from '@solderpop/ui/card';
	import * as Tooltip from '@solderpop/ui/tooltip';

	import DataTable from '#lib/DataTable.svelte';
	import { BOARD_COLUMNS, MODULE_COLUMNS, type BoardRow, type ModuleRow } from '#lib/rows.ts';
	import type { Column } from '#lib/table.ts';

	let { data } = $props();

	const REPOSITORY = 'https://github.com/solderpop/runeweave-board-catalog';

	// Badge colours from the brand guide: each kind of board has its colour
	// (Nordic Blue mainboards, Arctic Sage sensors, Fjord Slate displays and
	// power), and freshness reads like a traffic light.
	const tone: Record<string, string> = {
		mcu: 'bg-nordic/15 text-nordic-ink dark:text-nordic border-nordic/40',
		fpga: 'bg-lavender/15 text-lavender-ink dark:text-lavender border-lavender/40',
		sensor: 'bg-sage/15 text-sage-ink dark:text-sage border-sage/40',
		display: 'bg-fjord/15 text-fjord-ink dark:text-[#a3b1c0] border-fjord/40',
		power: 'bg-fjord/15 text-fjord-ink dark:text-[#a3b1c0] border-fjord/40',
		actuator: 'bg-signal/15 text-signal-ink dark:text-signal border-signal/40',
		fresh: 'bg-signal/15 text-signal-ink dark:text-signal border-signal/40',
		stale: 'bg-molten/15 text-molten-ink dark:text-molten border-molten/40',
		overdue: 'bg-coral/15 text-coral-ink dark:text-coral border-coral/40',
		orphaned: 'bg-coral/15 text-coral-ink dark:text-coral border-coral/40',
		official: 'bg-molten/15 text-molten-ink dark:text-molten border-molten/40'
	};
	const neutral = 'bg-muted text-muted-foreground border-border';
	const pillClass = (value: string) => ['font-bold', tone[value] ?? neutral];

	const built = $derived(new Date(data.generatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }));
</script>

<svelte:head>
	<title>Runeweave board catalog · SolderPop</title>
	<meta
		name="description"
		content="Every board and ClickClack module Runeweave builds for: chips, FQBNs, I²C addresses, maintainers. Sort and filter, or read it as JSON."
	/>
</svelte:head>

{#snippet pill(value: string)}
	<Badge variant="outline" class={pillClass(value)}>{value}</Badge>
{/snippet}

{#snippet boardCell(row: BoardRow, column: Column<BoardRow>)}
	{#if column.key === 'platform'}
		{@render pill(row.platform)}
	{:else if column.key === 'status' || column.key === 'checked'}
		{@render pill(column.text(row))}
	{:else if column.key === 'maintainer'}
		{#if row.owner}
			<a class="font-semibold text-molten-ink hover:underline dark:text-molten" href={`https://github.com/${row.owner}`}>@{row.owner}</a>
		{:else}
			<em class="text-coral-ink dark:text-coral">orphaned</em>
		{/if}
	{:else if column.key === 'name'}
		<span class="font-semibold">{row.name}</span>
		<span class="block text-xs text-muted-foreground">{row.vendor}</span>
	{:else if column.key === 'fqbn' && !row.fqbn}
		<span class="text-muted-foreground">&mdash;</span>
	{:else}
		{column.text(row)}
	{/if}
{/snippet}

{#snippet moduleCell(row: ModuleRow, column: Column<ModuleRow>)}
	{#if column.key === 'role' || column.key === 'status' || column.key === 'checked'}
		{@render pill(column.text(row))}
	{:else if column.key === 'name'}
		<span class="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
			{row.name}
			{#if row.unverified.length}
				<Tooltip.Root>
					<Tooltip.Trigger class={badgeVariants({ variant: 'outline', class: [pillClass('stale'), 'cursor-help'] })}>
						unconfirmed
					</Tooltip.Trigger>
					<Tooltip.Content>Not yet confirmed on hardware: {row.unverified.join(', ')}</Tooltip.Content>
				</Tooltip.Root>
			{/if}
		</span>
	{:else if column.key === 'address'}
		{#if row.address}
			{row.address}
			{#if row.alternates.length}
				<span class="text-muted-foreground">or {row.alternates.join(', ')}</span>
			{/if}
		{:else if row.interface === 'i2c'}
			<span class="font-sans font-semibold text-coral-ink dark:text-coral">unknown</span>
		{:else}
			<span class="text-muted-foreground">&mdash;</span>
		{/if}
	{:else if column.key === 'part' && !row.part}
		<span class="text-muted-foreground">&mdash;</span>
	{:else}
		{column.text(row)}
	{/if}
{/snippet}

<header class="bg-iron text-[#f4f7fb]">
	<div class="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
		<div class="flex items-center justify-between gap-4">
			<a href="https://solderpop.io" aria-label="SolderPop">
				<img src="/solderpop-lockup-dark.svg" alt="SolderPop" width="150" height="42" />
			</a>
			<nav aria-label="Machine-readable catalog" class="flex flex-wrap justify-end gap-x-4 gap-y-1 font-mono text-xs text-[#a9b6c4]">
				<a class="hover:text-molten" href="/v1/boards">/v1/boards</a>
				<a class="hover:text-molten" href="/v1/modules">/v1/modules</a>
				<a class="hover:text-molten" href="/health">/health</a>
			</nav>
		</div>
		<div class="flex flex-col gap-2">
			<div class="flex items-center gap-4">
				<img
					src="/runeweave-mark-dark.svg"
					alt=""
					width="56"
					height="56"
					class="size-12 shrink-0 drop-shadow-[0_0_14px_rgba(255,107,107,0.28)] sm:size-14"
				/>
				<h1 class="text-3xl font-extrabold tracking-tight sm:text-4xl">Runeweave board catalog</h1>
			</div>
			<p class="max-w-2xl text-[#c9d3dd]">
				Every board Runeweave builds for, and the ClickClack modules that stack on them. Sort any column,
				filter to what you need, or fetch it all as JSON.
			</p>
		</div>
		<dl class="flex flex-wrap gap-x-8 gap-y-2 text-sm">
			<div class="flex items-baseline gap-2">
				<dt class="text-[#a9b6c4]">Boards</dt>
				<dd class="text-xl font-extrabold">{data.boards.length}</dd>
			</div>
			<div class="flex items-baseline gap-2">
				<dt class="text-[#a9b6c4]">Modules</dt>
				<dd class="text-xl font-extrabold">{data.modules.length}</dd>
			</div>
			<div class="flex items-baseline gap-2">
				<dt class="text-[#a9b6c4]">Revision</dt>
				<dd class="font-mono text-molten">{data.revision}</dd>
			</div>
			<div class="flex items-baseline gap-2">
				<dt class="text-[#a9b6c4]">Built</dt>
				<dd>{built}</dd>
			</div>
		</dl>
	</div>
	<!-- The connector bar: ClickClack's accent, as a rule under the header. -->
	<div class="h-1 bg-molten"></div>
</header>

<Tooltip.Provider>
<main class="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-10 sm:px-6">
	<Card.Root class="pb-0">
		<Card.Header>
			<SectionLabel>Mainboards and FPGAs</SectionLabel>
			<Card.Title><h2 id="boards" class="text-2xl font-extrabold tracking-tight">Boards</h2></Card.Title>
			<Card.Description>Each board has a maintainer who keeps its entry true.</Card.Description>
		</Card.Header>
		<DataTable prefix="b" label="Boards" noun="boards" rows={data.boards} columns={BOARD_COLUMNS} cell={boardCell} />
	</Card.Root>

	<Card.Root class="pb-0">
		<Card.Header>
			<SectionLabel>Add-on boards</SectionLabel>
			<Card.Title>
				<h2 id="modules" class="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
					<ConnectorRune accent="#e89530" size={28} />
					ClickClack modules
				</h2>
			</Card.Title>
			<Card.Description>
				They click onto a mainboard's stack. The table shows how the board finds each one on the bus.
			</Card.Description>
		</Card.Header>
		<DataTable prefix="m" label="ClickClack modules" noun="modules" rows={data.modules} columns={MODULE_COLUMNS} cell={moduleCell} />
	</Card.Root>
</main>
</Tooltip.Provider>

<footer class="border-t">
	<div class="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
		<p>Designed in Denmark by <a class="font-semibold text-foreground hover:text-molten-ink dark:hover:text-molten" href="https://solderpop.io">SolderPop</a>.</p>
		<p>
			Add a board or module by pull request:
			<a class="font-semibold text-foreground hover:text-molten-ink dark:hover:text-molten" href={REPOSITORY}>see the repository</a>.
			Board data is CC-BY-4.0.
			<a class="font-semibold text-foreground hover:text-molten-ink dark:hover:text-molten" href="https://solderpop.io/privacy/">Privacy</a>
		</p>
	</div>
</footer>
