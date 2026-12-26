import {
	type CartAddRequest,
	type CartEditRequest,
	type ItemStatusRequest,
	limits,
} from "./contract.ts";
import { changeOne, type Database, insert, type Sql } from "./database.ts";
import { Failure, fail } from "./failure.ts";
import { hasUnserved, sendCart, statusBefore } from "./ordering.ts";
import { toCartItem } from "./rows.ts";
import { cartQuery, loadRounds } from "./views.ts";

type OpenVisit = { id: number; cartVersion: number };

// Changes return the table they touched, so that its phones can be told.

export async function addToCart(
	database: Database,
	token: string,
	{ dishId, quantity, note }: CartAddRequest,
	now: number,
): Promise<number> {
	return database.write(async (sql) => {
		const tableId = await tableOfToken(sql, token);
		const { rows } = await sql.execute({
			sql: "SELECT name, sold_out FROM dish WHERE id = ? AND deleted_at IS NULL",
			args: [dishId],
		});
		const dish = rows[0];
		if (!dish) throw fail("not_found");
		if (dish.sold_out)
			throw new Failure({ code: "sold_out", dishes: [String(dish.name)] });
		const visitId =
			(await openVisitOf(sql, tableId))?.id ??
			(await openVisit(sql, tableId, now));
		await mergeIntoCart(sql, visitId, { dishId, quantity, note });
		await bumpCart(sql, visitId);
		return tableId;
	});
}

async function mergeIntoCart(
	sql: Sql,
	visitId: number,
	{ dishId, quantity, note }: CartAddRequest,
): Promise<void> {
	const { rows } = await sql.execute({
		sql: "SELECT id, quantity FROM cart_item WHERE visit_id = ? AND dish_id = ? AND note = ?",
		args: [visitId, dishId, note],
	});
	const same = rows[0];
	if (!same) {
		await sql.execute({
			sql: "INSERT INTO cart_item (visit_id, dish_id, quantity, note) VALUES (?, ?, ?, ?)",
			args: [visitId, dishId, quantity, note],
		});
		return;
	}
	const sum = Number(same.quantity) + quantity;
	if (sum > limits.quantity) throw fail("invalid_input");
	await sql.execute({
		sql: "UPDATE cart_item SET quantity = ? WHERE id = ?",
		args: [sum, Number(same.id)],
	});
}

export async function editCartItem(
	database: Database,
	token: string,
	itemId: number,
	{ quantity, note }: CartEditRequest,
): Promise<number> {
	return changeCart(database, token, (sql, visitId) =>
		changeOne(
			sql,
			"UPDATE cart_item SET quantity = ?, note = ? WHERE id = ? AND visit_id = ?",
			[quantity, note, itemId, visitId],
		),
	);
}

export async function removeCartItem(
	database: Database,
	token: string,
	itemId: number,
): Promise<number> {
	return changeCart(database, token, (sql, visitId) =>
		changeOne(sql, "DELETE FROM cart_item WHERE id = ? AND visit_id = ?", [
			itemId,
			visitId,
		]),
	);
}

async function changeCart(
	database: Database,
	token: string,
	change: (sql: Sql, visitId: number) => Promise<void>,
): Promise<number> {
	return database.write(async (sql) => {
		const tableId = await tableOfToken(sql, token);
		const visit = await openVisitOf(sql, tableId);
		if (!visit) throw fail("not_found");
		await change(sql, visit.id);
		await bumpCart(sql, visit.id);
		return tableId;
	});
}

export async function sendRound(
	database: Database,
	token: string,
	seenVersion: number,
	now: number,
): Promise<number> {
	return database.write(async (sql) => {
		const tableId = await tableOfToken(sql, token);
		const visit = await openVisitOf(sql, tableId);
		const visitId = visit?.id ?? null;
		const { rows } = await sql.execute({ sql: cartQuery, args: [visitId] });
		const { rows: counts } = await sql.execute({
			sql: `SELECT COUNT(*) AS rounds, COALESCE(SUM(status = 'accepted'), 0) AS accepted
				FROM round WHERE visit_id = ?`,
			args: [visitId],
		});
		const result = sendCart({
			seenVersion,
			version: visit?.cartVersion ?? 0,
			items: rows.map(toCartItem),
			hasAcceptedRound: Number(counts[0]?.accepted) > 0,
		});
		if (result.kind === "refuse") throw new Failure(result.error);
		if (visitId === null) throw fail("cart_empty");
		const roundId = await insert(
			sql,
			"INSERT INTO round (visit_id, number, status, created_at) VALUES (?, ?, ?, ?) RETURNING id",
			[visitId, Number(counts[0]?.rounds) + 1, result.status, now],
		);
		await moveCartToRound(sql, visitId, roundId);
		return tableId;
	});
}

async function moveCartToRound(sql: Sql, visitId: number, roundId: number): Promise<void> {
	await sql.execute({
		sql: `INSERT INTO round_item (round_id, dish_id, name, price, quantity, note, status)
			SELECT ?, dish_id, name, price, quantity, note, 'pending'
			FROM cart_item JOIN dish ON dish.id = dish_id
			WHERE visit_id = ? ORDER BY cart_item.id`,
		args: [roundId, visitId],
	});
	await sql.execute({ sql: "DELETE FROM cart_item WHERE visit_id = ?", args: [visitId] });
	await bumpCart(sql, visitId);
}

export async function decideRound(
	database: Database,
	roundId: number,
	status: "accepted" | "rejected",
): Promise<number> {
	return database.write(async (sql) => {
		const { rows } = await sql.execute({
			sql: `SELECT table_id, status, closed_at FROM round
				JOIN visit ON visit.id = visit_id WHERE round.id = ?`,
			args: [roundId],
		});
		const round = rows[0];
		if (!round) throw fail("not_found");
		if (round.status !== "waiting" || round.closed_at !== null)
			throw fail("wrong_status");
		await sql.execute({
			sql: "UPDATE round SET status = ? WHERE id = ?",
			args: [status, roundId],
		});
		return Number(round.table_id);
	});
}

export async function moveItem(
	database: Database,
	itemId: number,
	next: ItemStatusRequest["status"],
): Promise<number> {
	return database.write(async (sql) => {
		const { rows } = await sql.execute({
			sql: `SELECT table_id, closed_at, round.status AS round_status, round_item.status
				FROM round_item JOIN round ON round.id = round_id JOIN visit ON visit.id = visit_id
				WHERE round_item.id = ?`,
			args: [itemId],
		});
		const item = rows[0];
		if (!item) throw fail("not_found");
		const isServing = item.round_status === "accepted" && item.closed_at === null;
		if (!isServing || item.status !== statusBefore(next)) throw fail("wrong_status");
		await sql.execute({
			sql: "UPDATE round_item SET status = ? WHERE id = ?",
			args: [next, itemId],
		});
		return Number(item.table_id);
	});
}

export async function closeVisit(
	database: Database,
	tableId: number,
	force: boolean,
	now: number,
): Promise<void> {
	await database.write(async (sql) => {
		const visit = await openVisitOf(sql, tableId);
		if (!visit) throw fail("not_found");
		if (!force && hasUnserved(await loadRounds(sql, visit.id)))
			throw fail("unserved_items");
		await sql.execute({
			sql: "DELETE FROM cart_item WHERE visit_id = ?",
			args: [visit.id],
		});
		await sql.execute({
			sql: "UPDATE visit SET closed_at = ? WHERE id = ?",
			args: [now, visit.id],
		});
	});
}

async function tableOfToken(sql: Sql, token: string): Promise<number> {
	const { rows } = await sql.execute({
		sql: "SELECT id FROM dining_table WHERE token = ? AND deleted_at IS NULL",
		args: [token],
	});
	if (!rows[0]) throw fail("invalid_token");
	return Number(rows[0].id);
}

async function openVisitOf(sql: Sql, tableId: number): Promise<OpenVisit | null> {
	const { rows } = await sql.execute({
		sql: "SELECT id, cart_version FROM visit WHERE table_id = ? AND closed_at IS NULL",
		args: [tableId],
	});
	return rows[0]
		? { id: Number(rows[0].id), cartVersion: Number(rows[0].cart_version) }
		: null;
}

function openVisit(sql: Sql, tableId: number, now: number): Promise<number> {
	return insert(sql, "INSERT INTO visit (table_id, opened_at) VALUES (?, ?) RETURNING id", [
		tableId,
		now,
	]);
}

async function bumpCart(sql: Sql, visitId: number): Promise<void> {
	await sql.execute({
		sql: "UPDATE visit SET cart_version = cart_version + 1 WHERE id = ?",
		args: [visitId],
	});
}
