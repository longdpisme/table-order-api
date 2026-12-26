import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { type Client, createClient, type InStatement, type ResultSet } from "@libsql/client";
import { fail } from "./failure.ts";

/** What both the database and an open transaction can do. */
export type Sql = {
	execute(statement: InStatement): Promise<ResultSet>;
	batch(statements: InStatement[]): Promise<ResultSet[]>;
};

// Append only. A shipped entry never changes.
const migrations: string[][] = [
	[
		`CREATE TABLE category (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL
		)`,
		`CREATE TABLE image (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			type TEXT NOT NULL,
			bytes BLOB NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		`CREATE TABLE dish (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			category_id INTEGER NOT NULL,
			name TEXT NOT NULL,
			price INTEGER NOT NULL,
			description TEXT NOT NULL,
			image_id INTEGER,
			sold_out INTEGER NOT NULL DEFAULT 0,
			deleted_at INTEGER
		)`,
		`CREATE TABLE dining_table (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL,
			token TEXT NOT NULL UNIQUE,
			deleted_at INTEGER
		)`,
		`CREATE TABLE visit (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			table_id INTEGER NOT NULL REFERENCES dining_table (id),
			opened_at INTEGER NOT NULL,
			closed_at INTEGER,
			cart_version INTEGER NOT NULL DEFAULT 0
		)`,
		"CREATE UNIQUE INDEX one_open_visit ON visit (table_id) WHERE closed_at IS NULL",
		`CREATE TABLE cart_item (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			visit_id INTEGER NOT NULL REFERENCES visit (id),
			dish_id INTEGER NOT NULL REFERENCES dish (id),
			quantity INTEGER NOT NULL,
			note TEXT NOT NULL
		)`,
		"CREATE INDEX cart_item_visit ON cart_item (visit_id)",
		`CREATE TABLE round (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			visit_id INTEGER NOT NULL REFERENCES visit (id),
			number INTEGER NOT NULL,
			status TEXT NOT NULL,
			created_at INTEGER NOT NULL
		)`,
		"CREATE UNIQUE INDEX round_number ON round (visit_id, number)",
		`CREATE TABLE round_item (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			round_id INTEGER NOT NULL REFERENCES round (id),
			dish_id INTEGER NOT NULL REFERENCES dish (id),
			name TEXT NOT NULL,
			price INTEGER NOT NULL,
			quantity INTEGER NOT NULL,
			note TEXT NOT NULL,
			status TEXT NOT NULL
		)`,
		"CREATE INDEX round_item_round ON round_item (round_id)",
	],
];

export class Database implements Sql {
	readonly #client: Client;
	#lastWrite: Promise<unknown> = Promise.resolve();

	private constructor(client: Client) {
		this.#client = client;
	}

	static async open(url: string, authToken?: string): Promise<Database> {
		const path = url.match(/^file:([^?]+)/)?.[1];
		if (path) mkdirSync(dirname(path), { recursive: true });
		const client = createClient(authToken ? { url, authToken } : { url });
		if (path) await client.execute("PRAGMA journal_mode = WAL");
		await migrate(client);
		return new Database(client);
	}

	execute(statement: InStatement): Promise<ResultSet> {
		return this.#client.execute(statement);
	}

	/** Reads that must agree with each other, in one round trip. */
	batch(statements: InStatement[]): Promise<ResultSet[]> {
		return this.#client.batch(statements, "read");
	}

	/** One transaction. Throwing rolls it back. */
	write<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
		// one writer at a time: SQLite fails a second one with BUSY
		const result = this.#lastWrite.then(() => this.#transaction(work));
		this.#lastWrite = result.catch(() => undefined);
		return result;
	}

	async #transaction<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
		const transaction = await this.#client.transaction("write");
		try {
			const result = await work(transaction);
			await transaction.commit();
			return result;
		} finally {
			transaction.close();
		}
	}

	close(): void {
		this.#client.close();
	}
}

async function migrate(client: Client): Promise<void> {
	await client.execute("CREATE TABLE IF NOT EXISTS migration (version INTEGER PRIMARY KEY)");
	const { rows } = await client.execute(
		"SELECT COALESCE(MAX(version), 0) AS version FROM migration",
	);
	const current = Number(rows[0]?.version);
	for (const [index, statements] of migrations.entries()) {
		const version = index + 1;
		if (version <= current) continue;
		const done = { sql: "INSERT INTO migration (version) VALUES (?)", args: [version] };
		await client.batch([...statements, done], "write");
	}
}

type Values = (string | number | null | Buffer)[];

export async function insert(sql: Sql, statement: string, args: Values): Promise<number> {
	const { rows } = await sql.execute({ sql: statement, args });
	return Number(rows[0]?.id);
}

export async function changeOne(sql: Sql, statement: string, args: Values): Promise<void> {
	const { rowsAffected } = await sql.execute({ sql: statement, args });
	if (rowsAffected === 0) throw fail("not_found");
}
