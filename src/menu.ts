import type { DishRequest } from "./contract.ts";
import { changeOne, type Database, insert, type Sql } from "./database.ts";
import { fail } from "./failure.ts";

const day = 24 * 60 * 60 * 1000;

export async function addCategory(database: Database, name: string): Promise<number> {
	return database.write((sql) =>
		insert(sql, "INSERT INTO category (name) VALUES (?) RETURNING id", [name]),
	);
}

export async function renameCategory(database: Database, id: number, name: string): Promise<void> {
	await database.write((sql) =>
		changeOne(sql, "UPDATE category SET name = ? WHERE id = ?", [name, id]),
	);
}

export async function deleteCategory(database: Database, id: number): Promise<void> {
	await database.write(async (sql) => {
		const { rows } = await sql.execute({
			sql: "SELECT 1 FROM dish WHERE category_id = ? AND deleted_at IS NULL LIMIT 1",
			args: [id],
		});
		if (rows.length > 0) throw fail("category_in_use");
		await changeOne(sql, "DELETE FROM category WHERE id = ?", [id]);
	});
}

export async function addDish(database: Database, dish: DishRequest): Promise<number> {
	return database.write(async (sql) => {
		await checkReferences(sql, dish);
		return insert(
			sql,
			`INSERT INTO dish (category_id, name, price, description, image_id)
				VALUES (?, ?, ?, ?, ?) RETURNING id`,
			[dish.categoryId, dish.name, dish.price, dish.description, dish.imageId],
		);
	});
}

export async function editDish(database: Database, id: number, dish: DishRequest): Promise<void> {
	await database.write(async (sql) => {
		await checkReferences(sql, dish);
		await changeOne(
			sql,
			`UPDATE dish SET category_id = ?, name = ?, price = ?, description = ?, image_id = ?
				WHERE id = ? AND deleted_at IS NULL`,
			[
				dish.categoryId,
				dish.name,
				dish.price,
				dish.description,
				dish.imageId,
				id,
			],
		);
	});
}

export async function deleteDish(database: Database, id: number, now: number): Promise<void> {
	await database.write((sql) =>
		changeOne(
			sql,
			"UPDATE dish SET deleted_at = ?, image_id = NULL WHERE id = ? AND deleted_at IS NULL",
			[now, id],
		),
	);
}

export async function setSoldOut(database: Database, id: number, soldOut: boolean): Promise<void> {
	await database.write((sql) =>
		changeOne(sql, "UPDATE dish SET sold_out = ? WHERE id = ? AND deleted_at IS NULL", [
			soldOut ? 1 : 0,
			id,
		]),
	);
}

export async function addImage(database: Database, bytes: Buffer, now: number): Promise<number> {
	const type = imageType(bytes);
	if (type === null) throw fail("invalid_input");
	return database.write(async (sql) => {
		// a day of grace: admin may still be filling in the dish
		await sql.execute({
			sql: `DELETE FROM image WHERE created_at < ?
				AND id NOT IN (SELECT image_id FROM dish WHERE image_id IS NOT NULL)`,
			args: [now - day],
		});
		return insert(
			sql,
			"INSERT INTO image (type, bytes, created_at) VALUES (?, ?, ?) RETURNING id",
			[type, bytes, now],
		);
	});
}

export type Image = { type: string; bytes: Buffer };

export async function findImage(sql: Sql, id: number): Promise<Image | null> {
	const { rows } = await sql.execute({
		sql: "SELECT type, bytes FROM image WHERE id = ?",
		args: [id],
	});
	const row = rows[0];
	if (!row) return null;
	return { type: String(row.type), bytes: Buffer.from(row.bytes as ArrayBuffer) };
}

/** Looks at the bytes, because the sender picks the header. */
export function imageType(bytes: Buffer): string | null {
	if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
	if (bytes.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1")))
		return "image/png";
	const isWebp =
		bytes.toString("latin1", 0, 4) === "RIFF" &&
		bytes.toString("latin1", 8, 12) === "WEBP";
	return isWebp ? "image/webp" : null;
}

async function checkReferences(sql: Sql, dish: DishRequest): Promise<void> {
	const { rows } = await sql.execute({
		sql: `SELECT EXISTS (SELECT 1 FROM category WHERE id = ?) AS category,
			? IS NULL OR EXISTS (SELECT 1 FROM image WHERE id = ?) AS image`,
		args: [dish.categoryId, dish.imageId, dish.imageId],
	});
	if (!rows[0]?.category || !rows[0]?.image) throw fail("invalid_input");
}
