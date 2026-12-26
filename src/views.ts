import type { ResultSet } from "@libsql/client";
import type { AdminTable, GuestState, Menu, Round, StaffState, Visit } from "./contract.ts";
import type { Sql } from "./database.ts";
import { totalOf } from "./ordering.ts";
import { toAdminTable, toCartItem, toCategory, toDish, toRounds } from "./rows.ts";

const menuQueries = [
	"SELECT id, name FROM category ORDER BY id",
	"SELECT * FROM dish WHERE deleted_at IS NULL ORDER BY id",
];

export const cartQuery = `
	SELECT cart_item.id, dish_id, quantity, note, name, price, sold_out, deleted_at
	FROM cart_item JOIN dish ON dish.id = dish_id
	WHERE visit_id = ? ORDER BY cart_item.id`;

const visitOfToken = `
	SELECT visit.id FROM visit JOIN dining_table ON dining_table.id = table_id
	WHERE token = ? AND closed_at IS NULL`;

export type GuestView = { tableId: number; state: GuestState };

/** Null when the token opens no table. */
export async function loadGuestView(sql: Sql, token: string): Promise<GuestView | null> {
	const [table, categories, dishes, cart, rounds, items] = await sql.batch([
		{
			sql: `SELECT dining_table.id, name, COALESCE(cart_version, 0) AS cart_version
				FROM dining_table LEFT JOIN visit ON table_id = dining_table.id AND closed_at IS NULL
				WHERE token = ? AND deleted_at IS NULL`,
			args: [token],
		},
		...menuQueries,
		{ sql: cartQuery.replace("= ?", `= (${visitOfToken})`), args: [token] },
		{
			sql: `SELECT * FROM round WHERE visit_id = (${visitOfToken}) ORDER BY number`,
			args: [token],
		},
		{
			sql: `SELECT round_item.* FROM round_item JOIN round ON round.id = round_id
				WHERE visit_id = (${visitOfToken}) ORDER BY round_item.id`,
			args: [token],
		},
	]);
	const row = table?.rows[0];
	if (!row) return null;
	const guestRounds = toRounds(rounds?.rows ?? [], items?.rows ?? []);
	return {
		tableId: Number(row.id),
		state: {
			tableName: String(row.name),
			menu: toMenu(categories, dishes),
			cart: {
				version: Number(row.cart_version),
				items: (cart?.rows ?? []).map(toCartItem),
			},
			rounds: guestRounds,
			total: totalOf(guestRounds),
		},
	};
}

export async function loadStaffState(sql: Sql): Promise<StaffState> {
	const [tables, visits, rounds, items, categories, dishes] = await sql.batch([
		"SELECT id, name FROM dining_table WHERE deleted_at IS NULL ORDER BY id",
		"SELECT id, table_id, opened_at FROM visit WHERE closed_at IS NULL",
		`SELECT round.* FROM round JOIN visit ON visit.id = visit_id
			WHERE closed_at IS NULL ORDER BY number`,
		`SELECT round_item.* FROM round_item
			JOIN round ON round.id = round_id JOIN visit ON visit.id = visit_id
			WHERE closed_at IS NULL ORDER BY round_item.id`,
		...menuQueries,
	]);
	const roundRows = Map.groupBy(rounds?.rows ?? [], (round) => Number(round.visit_id));
	const visitByTable = new Map<number, Visit>();
	for (const visit of visits?.rows ?? []) {
		const own = toRounds(roundRows.get(Number(visit.id)) ?? [], items?.rows ?? []);
		visitByTable.set(Number(visit.table_id), openVisit(Number(visit.opened_at), own));
	}
	return {
		tables: (tables?.rows ?? []).map((table) => ({
			id: Number(table.id),
			name: String(table.name),
			visit: visitByTable.get(Number(table.id)) ?? { kind: "none" },
		})),
		menu: toMenu(categories, dishes),
	};
}

export async function loadAdminTables(sql: Sql): Promise<AdminTable[]> {
	const { rows } = await sql.execute(
		"SELECT id, name, token FROM dining_table WHERE deleted_at IS NULL ORDER BY id",
	);
	return rows.map(toAdminTable);
}

export async function loadRounds(sql: Sql, visitId: number): Promise<Round[]> {
	const [rounds, items] = await sql.batch([
		{ sql: "SELECT * FROM round WHERE visit_id = ? ORDER BY number", args: [visitId] },
		{
			sql: `SELECT round_item.* FROM round_item JOIN round ON round.id = round_id
				WHERE visit_id = ? ORDER BY round_item.id`,
			args: [visitId],
		},
	]);
	return toRounds(rounds?.rows ?? [], items?.rows ?? []);
}

function openVisit(openedAt: number, rounds: Round[]): Visit {
	return { kind: "open", openedAt, rounds, total: totalOf(rounds) };
}

function toMenu(categories: ResultSet | undefined, dishes: ResultSet | undefined): Menu {
	return {
		categories: (categories?.rows ?? []).map(toCategory),
		dishes: (dishes?.rows ?? []).map(toDish),
	};
}
