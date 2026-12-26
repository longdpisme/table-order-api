import { newTableToken } from "./access.ts";
import { changeOne, type Database, insert } from "./database.ts";
import { fail } from "./failure.ts";

export async function addTable(database: Database, name: string): Promise<number> {
	return database.write((sql) =>
		insert(sql, "INSERT INTO dining_table (name, token) VALUES (?, ?) RETURNING id", [
			name,
			newTableToken(),
		]),
	);
}

export async function renameTable(database: Database, id: number, name: string): Promise<void> {
	await database.write((sql) =>
		changeOne(
			sql,
			"UPDATE dining_table SET name = ? WHERE id = ? AND deleted_at IS NULL",
			[name, id],
		),
	);
}

export async function replaceToken(database: Database, id: number): Promise<void> {
	await database.write((sql) =>
		changeOne(
			sql,
			"UPDATE dining_table SET token = ? WHERE id = ? AND deleted_at IS NULL",
			[newTableToken(), id],
		),
	);
}

export async function deleteTable(database: Database, id: number, now: number): Promise<void> {
	await database.write(async (sql) => {
		const { rows } = await sql.execute({
			sql: "SELECT 1 FROM visit WHERE table_id = ? AND closed_at IS NULL",
			args: [id],
		});
		if (rows.length > 0) throw fail("table_in_use");
		await changeOne(
			sql,
			"UPDATE dining_table SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL",
			[now, id],
		);
	});
}
