import type { WebSocket } from "ws";
import { readToken, type Secrets } from "./access.ts";
import { type ClientMessage, closeCodes, type ServerMessage } from "./contract.ts";
import type { Database } from "./database.ts";
import { loadGuestView, loadStaffState } from "./views.ts";

const helloTimeout = 5_000;
const silenceTimeout = 75_000;
const serverError = 1011;
const badMessage = 1008;

type Who =
	| { kind: "unknown"; since: number }
	/** table is null until the first load */
	| { kind: "guest"; token: string; tableId: number | null }
	| { kind: "staff"; expiresAt: number };

type Connection = { socket: WebSocket; who: Who; lastSeen: number };

export type Change = { kind: "table"; tableId: number } | { kind: "menu" };

type Hello = Extract<ClientMessage, { kind: "hello" }>;

type Options = {
	database: Database;
	secrets: Secrets;
	now: () => number;
	onError: (error: unknown) => void;
};

/** Open sockets, and which of them still have to get the newest state. */
export class Live {
	readonly #options: Options;
	readonly #connections = new Set<Connection>();
	#stale = new Set<Connection>();
	#isSending = false;

	constructor(options: Options) {
		this.#options = options;
	}

	add(socket: WebSocket): void {
		const now = this.#options.now();
		const connection: Connection = {
			socket,
			who: { kind: "unknown", since: now },
			lastSeen: now,
		};
		this.#connections.add(connection);
		socket.on("message", (data) => this.#receive(connection, String(data)));
		socket.on("close", () => this.#connections.delete(connection));
		socket.on("error", this.#options.onError);
	}

	changed(change: Change): void {
		for (const connection of this.#connections) {
			if (concerns(change, connection.who)) this.#stale.add(connection);
		}
		void this.#sendAll();
	}

	/** Closes sockets that waited or slept too long, or whose token ran out. */
	sweep(): void {
		const now = this.#options.now();
		for (const { socket, who, lastSeen } of this.#connections) {
			if (who.kind === "unknown" && now - who.since >= helloTimeout) {
				socket.close(closeCodes.timeout);
			} else if (who.kind === "staff" && now >= who.expiresAt) {
				socket.close(closeCodes.invalidToken);
			} else if (now - lastSeen >= silenceTimeout) {
				// phone is gone, close would wait for an answer
				socket.terminate();
			}
		}
	}

	#receive(connection: Connection, data: string): void {
		const message = parseMessage(data);
		if (message === null) {
			connection.socket.close(badMessage);
			return;
		}
		connection.lastSeen = this.#options.now();
		if (message.kind === "hello") this.#hello(connection, message);
		else send([connection], { kind: "pong" });
	}

	#hello(connection: Connection, message: Hello): void {
		// one socket, one identity
		const who = connection.who.kind === "unknown" ? this.#identify(message) : null;
		if (who === null) {
			connection.socket.close(closeCodes.invalidToken);
			return;
		}
		connection.who = who;
		this.#stale.add(connection);
		void this.#sendAll();
	}

	#identify({ as, token }: Hello): Who | null {
		if (as === "guest") return { kind: "guest", token, tableId: null };
		const access = readToken(this.#options.secrets, token, this.#options.now());
		return access && { kind: "staff", expiresAt: access.expiresAt };
	}

	/** One loop at a time, so an older state never lands after a newer one. */
	async #sendAll(): Promise<void> {
		if (this.#isSending) return;
		this.#isSending = true;
		while (this.#stale.size > 0) {
			const connections = [...this.#stale];
			this.#stale = new Set();
			await Promise.all(
				[...Map.groupBy(connections, viewKey)].map(([key, group]) =>
					this.#sendView(key, group),
				),
			);
		}
		this.#isSending = false;
	}

	async #sendView(token: string | null, connections: Connection[]): Promise<void> {
		try {
			if (token === null) {
				const state = await loadStaffState(this.#options.database);
				send(connections, { kind: "staff", state });
				return;
			}
			const view = await loadGuestView(this.#options.database, token);
			if (view === null) {
				for (const { socket } of connections)
					socket.close(closeCodes.invalidToken);
				return;
			}
			for (const connection of connections) {
				connection.who = { kind: "guest", token, tableId: view.tableId };
			}
			send(connections, { kind: "guest", state: view.state });
		} catch (error) {
			this.#options.onError(error);
			// phones reconnect and get the state then
			for (const { socket } of connections) socket.close(serverError);
		}
	}
}

function concerns(change: Change, who: Who): boolean {
	switch (who.kind) {
		case "unknown":
			return false;
		case "staff":
			return true;
		case "guest":
			// null: first load may have read just before this change
			return (
				change.kind === "menu" ||
				who.tableId === null ||
				who.tableId === change.tableId
			);
	}
}

/** The guest token, or null for the view all staff share. */
function viewKey({ who }: Connection): string | null {
	return who.kind === "guest" ? who.token : null;
}

function send(connections: Connection[], message: ServerMessage): void {
	const data = JSON.stringify(message);
	for (const { socket } of connections) {
		if (socket.readyState === socket.OPEN) socket.send(data);
	}
}

function parseMessage(data: string): ClientMessage | null {
	const value = parseJson(data);
	if (typeof value !== "object" || value === null || !("kind" in value)) return null;
	if (value.kind === "ping") return { kind: "ping" };
	if (value.kind !== "hello" || !("as" in value) || !("token" in value)) return null;
	const { as, token } = value;
	if ((as !== "guest" && as !== "staff") || typeof token !== "string") return null;
	return { kind: "hello", as, token };
}

function parseJson(data: string): unknown {
	try {
		return JSON.parse(data);
	} catch {
		return null;
	}
}
