import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { buildApp } from "../src/app.ts";
import type {
	AdminTable,
	CreatedResponse,
	GuestState,
	LoginResponse,
	ServerMessage,
	StaffTable,
} from "../src/contract.ts";
import { Database } from "../src/database.ts";
import { parseEnv } from "../src/env.ts";

export const webOrigin = "https://web.test";

export const vars = {
	ADMIN_PIN: "111111",
	STAFF_PIN: "222222",
	TOKEN_SECRET: "a-secret-that-is-only-for-the-tests",
	WEB_ORIGIN: webOrigin,
};

export type Reply<T = unknown> = { status: number; body: T; headers: Headers };

type Call = { token?: string; body?: unknown; type?: string };

export type Server = Awaited<ReturnType<typeof startServer>>;

export async function startServer(options: { vars?: Record<string, string>; file?: string } = {}) {
	const file = options.file ?? join(await temporaryFolder(), "test.sqlite");
	const parsed = parseEnv({ ...vars, DATABASE_URL: `file:${file}`, ...options.vars });
	if (parsed.kind === "invalid") throw new Error(parsed.problems.join());
	const clock = { now: Date.UTC(2027, 0, 1) };
	const database = await Database.open(parsed.env.databaseUrl);
	const { app, live } = await buildApp({
		env: parsed.env,
		database,
		now: () => clock.now,
		logger: false,
	});
	await app.listen({ host: "127.0.0.1", port: 0 });
	const { port } = app.server.address() as AddressInfo;
	let isOpen = true;
	const stop = async () => {
		if (!isOpen) return;
		isOpen = false;
		await app.close();
		database.close();
	};
	onTestFinished(stop);

	const call = async <T = unknown>(
		method: string,
		path: string,
		{ token, body, type = "application/json" }: Call = {},
	): Promise<Reply<T>> => {
		const headers: Record<string, string> = {};
		if (token !== undefined) headers.Authorization = `Bearer ${token}`;
		if (body !== undefined) headers["Content-Type"] = type;
		const payload =
			body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body);
		const response = await fetch(`http://127.0.0.1:${port}${path}`, {
			method,
			headers,
			...(body === undefined ? {} : { body: payload }),
		});
		const text = await response.text();
		const isJson = response.headers.get("content-type")?.includes("json");
		return {
			status: response.status,
			body: (isJson ? JSON.parse(text) : text) as T,
			headers: response.headers,
		};
	};
	return { call, clock, live, stop, file, database, url: `ws://127.0.0.1:${port}/live` };
}

async function temporaryFolder(): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "table-order-"));
	onTestFinished(() => rm(folder, { recursive: true, force: true }));
	return folder;
}

export async function login(server: Server, pin: string): Promise<string> {
	return (await server.call<LoginResponse>("POST", "/login", { body: { pin } })).body.token;
}

/** A restaurant with two dishes and one table. */
export async function openRestaurant(server: Server) {
	const admin = await login(server, vars.ADMIN_PIN);
	const staff = await login(server, vars.STAFF_PIN);
	const add = async (path: string, body: unknown) =>
		(await server.call<CreatedResponse>("POST", path, { token: admin, body })).body.id;
	const categoryId = await add("/admin/categories", { name: "Lẩu" });
	const dish = { categoryId, description: "", imageId: null };
	const beef = await add("/admin/dishes", { ...dish, name: "Bò Mỹ", price: 120_000 });
	const tofu = await add("/admin/dishes", { ...dish, name: "Đậu phụ", price: 30_000 });
	const tableId = await add("/admin/tables", { name: "Bàn 1" });
	const table = await tokenOf(server, admin, tableId);

	const guest = async () =>
		(await server.call<GuestState>("GET", "/table", { token: table })).body;
	const order = async (dishId: number, quantity = 1, note = "") =>
		server.call("POST", "/table/cart", {
			token: table,
			body: { dishId, quantity, note },
		});
	const send = async (cartVersion?: number) =>
		server.call("POST", "/table/rounds", {
			token: table,
			body: { cartVersion: cartVersion ?? (await guest()).cart.version },
		});
	const asStaff = (method: string, path: string, body?: unknown) =>
		server.call(method, path, { token: staff, body });
	const staffTable = async () =>
		(
			await server.call<StaffTable[]>("GET", "/staff/tables", { token: staff })
		).body.find(({ id }) => id === tableId);
	return {
		...{ admin, staff, categoryId, beef, tofu, tableId, table },
		...{ add, guest, order, send, asStaff, staffTable },
	};
}

export async function tokenOf(server: Server, admin: string, tableId: number): Promise<string> {
	const { body } = await server.call<AdminTable[]>("GET", "/admin/tables", { token: admin });
	return body.find(({ id }) => id === tableId)?.token ?? "";
}

/** A phone or a staff screen: keeps what it was told, like the web app does. */
export function connect(server: Server, headers: Record<string, string> = {}) {
	// Node takes headers here, its types follow the browser
	const Socket = WebSocket as unknown as new (url: string, options: object) => WebSocket;
	const socket = new Socket(server.url, { headers });
	const messages: ServerMessage[] = [];
	const closed = new Promise<number>((resolve) => {
		socket.addEventListener("close", ({ code }) => resolve(code));
	});
	const opened = new Promise<void>((resolve) => {
		socket.addEventListener("open", () => resolve());
	});
	socket.addEventListener("message", ({ data }) => messages.push(JSON.parse(String(data))));
	onTestFinished(() => socket.close());
	return {
		messages,
		closed,
		opened,
		say: async (message: unknown) => {
			await opened;
			socket.send(
				typeof message === "string" ? message : JSON.stringify(message),
			);
		},
	};
}
