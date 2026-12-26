import type { Row } from "@libsql/client";
import type {
	AdminTable,
	CartItem,
	Category,
	Dish,
	ItemStatus,
	Round,
	RoundItem,
	RoundStatus,
} from "./contract.ts";

export function toCategory(row: Row): Category {
	return { id: Number(row.id), name: String(row.name) };
}

export function toDish(row: Row): Dish {
	return {
		id: Number(row.id),
		categoryId: Number(row.category_id),
		name: String(row.name),
		price: Number(row.price),
		description: String(row.description),
		imageId: row.image_id === null ? null : Number(row.image_id),
		soldOut: Boolean(row.sold_out),
	};
}

export function toCartItem(row: Row): CartItem {
	return {
		id: Number(row.id),
		dishId: Number(row.dish_id),
		name: String(row.name),
		price: Number(row.price),
		quantity: Number(row.quantity),
		note: String(row.note),
		soldOut: Boolean(row.sold_out) || row.deleted_at !== null,
	};
}

export function toAdminTable(row: Row): AdminTable {
	return { id: Number(row.id), name: String(row.name), token: String(row.token) };
}

function toRoundItem(row: Row): RoundItem {
	return {
		id: Number(row.id),
		name: String(row.name),
		price: Number(row.price),
		quantity: Number(row.quantity),
		note: String(row.note),
		status: row.status as ItemStatus,
	};
}

/** Joins rounds with their items. Both must be sorted. */
export function toRounds(rounds: Row[], items: Row[]): Round[] {
	const itemsByRound = Map.groupBy(items, (item) => item.round_id);
	return rounds.map((round) => ({
		id: Number(round.id),
		number: Number(round.number),
		status: round.status as RoundStatus,
		createdAt: Number(round.created_at),
		items: (itemsByRound.get(round.id ?? null) ?? []).map(toRoundItem),
	}));
}
