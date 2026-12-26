import { expect, test } from "vitest";
import type { LoginResponse } from "../src/contract.ts";
import { login, openRestaurant, startServer, vars } from "./server.ts";

const managing = [
	["GET", "/staff/tables"],
	["POST", "/admin/categories"],
	["PATCH", "/admin/tables/1"],
	["DELETE", "/admin/dishes/1"],
	["POST", "/admin/images"],
] as const;

test.each(managing)(
	"%s %s without a token or with a wrong one is refused",
	async (method, path) => {
		const server = await startServer();
		for (const token of [undefined, "wrong", "admin.9999999999999.forged"]) {
			const reply = await server.call(method, path, token ? { token } : {});
			expect(reply).toMatchObject({
				status: 401,
				body: { error: { code: "invalid_token" } },
			});
		}
	},
);

test("a refused change leaves the data as it was", async () => {
	const server = await startServer();
	const { admin, categoryId } = await openRestaurant(server);
	await server.call("PATCH", `/admin/categories/${categoryId}`, { body: { name: "Hỏng" } });
	const menu = await server.call("GET", "/staff/menu", { token: admin });
	expect(menu.body).toMatchObject({ categories: [{ name: "Lẩu" }] });
});

test("staff may not change the menu or tables, but may mark a dish sold out", async () => {
	const server = await startServer();
	const { asStaff, beef, tableId, guest } = await openRestaurant(server);
	const refused = [
		await asStaff("POST", "/admin/categories", { name: "Nước" }),
		await asStaff("DELETE", `/admin/dishes/${beef}`),
		await asStaff("PATCH", `/admin/tables/${tableId}`, { name: "VIP" }),
		await asStaff("GET", "/admin/tables"),
	];
	expect(refused.map(({ status }) => status)).toEqual([403, 403, 403, 403]);

	expect(
		(await asStaff("PUT", `/staff/dishes/${beef}/sold-out`, { soldOut: true })).status,
	).toBe(204);
	expect((await guest()).menu.dishes).toMatchObject([
		{ name: "Bò Mỹ", soldOut: true },
		{ name: "Đậu phụ", soldOut: false },
	]);
});

test("admin may do what staff do", async () => {
	const server = await startServer();
	const admin = await login(server, vars.ADMIN_PIN);
	expect((await server.call("GET", "/staff/tables", { token: admin })).status).toBe(200);
});

test("5 wrong PINs in a row lock the address for a minute, even for the right PIN", async () => {
	const server = await startServer();
	const attempt = (pin: string) => server.call("POST", "/login", { body: { pin } });
	for (let i = 0; i < 5; i++) {
		expect(await attempt("000000")).toMatchObject({ status: 401 });
	}
	expect(await attempt(vars.STAFF_PIN)).toMatchObject({
		status: 429,
		body: { error: { code: "pin_locked", retryAfterSeconds: 60 } },
	});
	server.clock.now += 59_000;
	expect((await attempt(vars.STAFF_PIN)).status).toBe(429);
	server.clock.now += 1_000;
	expect((await attempt(vars.STAFF_PIN)).status).toBe(200);
});

test("a right PIN starts the count again", async () => {
	const server = await startServer();
	const attempt = (pin: string) => server.call("POST", "/login", { body: { pin } });
	for (const pin of ["0", "0", "0", "0", vars.STAFF_PIN, "0", "0", "0", "0"])
		await attempt(pin);
	expect((await attempt(vars.STAFF_PIN)).status).toBe(200);
});

test("the lock counts per address, as told by the configured proxy header", async () => {
	const server = await startServer({ vars: { CLIENT_IP_HEADER: "CF-Connecting-IP" } });
	const url = server.url.replace("ws:", "http:").replace("/live", "/login");
	const attempt = async (address: string, pin: string) => {
		const headers = { "cf-connecting-ip": address, "Content-Type": "application/json" };
		return (
			await fetch(url, { method: "POST", headers, body: JSON.stringify({ pin }) })
		).status;
	};
	for (let i = 0; i < 5; i++) await attempt("10.0.0.1", "000000");
	expect(await attempt("10.0.0.1", vars.STAFF_PIN)).toBe(429);
	expect(await attempt("10.0.0.2", vars.STAFF_PIN)).toBe(200);
});

test("a token lasts 12 hours", async () => {
	const server = await startServer();
	const { body } = await server.call<LoginResponse>("POST", "/login", {
		body: { pin: vars.STAFF_PIN },
	});
	expect(body).toMatchObject({ role: "staff", expiresAt: server.clock.now + 12 * 3_600_000 });
	server.clock.now = body.expiresAt - 1;
	expect((await server.call("GET", "/staff/tables", { token: body.token })).status).toBe(200);
	server.clock.now = body.expiresAt;
	expect((await server.call("GET", "/staff/tables", { token: body.token })).status).toBe(401);
});

test("a token survives a restart, but not a new PIN", async () => {
	const first = await startServer();
	const token = await login(first, vars.STAFF_PIN);
	await first.stop();
	const same = await startServer({ file: first.file });
	expect((await same.call("GET", "/staff/tables", { token })).status).toBe(200);
	await same.stop();
	const changed = await startServer({ file: first.file, vars: { STAFF_PIN: "333333" } });
	expect((await changed.call("GET", "/staff/tables", { token })).status).toBe(401);
});
