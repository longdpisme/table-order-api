import { expect, test } from "vitest";
import type { StaffTable } from "../src/contract.ts";
import { openRestaurant, type Server, startServer } from "./server.ts";

const refused = (code: string, status = 409) => ({ status, body: { error: { code } } });

function roundsOf(table: StaffTable | undefined) {
	return table?.visit.kind === "open" ? table.visit.rounds : [];
}

async function acceptFirst(server: Server, restaurant: Awaited<ReturnType<typeof openRestaurant>>) {
	const round = (await restaurant.guest()).rounds.find(({ status }) => status === "waiting");
	return server.call("POST", `/staff/rounds/${round?.id}/accept`, {
		token: restaurant.staff,
	});
}

test("everyone at the table shares one cart", async () => {
	const server = await startServer();
	const { guest, order, beef, tofu, table } = await openRestaurant(server);
	await order(beef, 2, " ít cay ");
	await order(tofu);
	const [first, second] = (await guest()).cart.items;
	expect(first).toMatchObject({ name: "Bò Mỹ", price: 120_000, quantity: 2, note: "ít cay" });
	await server.call("PATCH", `/table/cart/${first?.id}`, {
		token: table,
		body: { quantity: 5, note: "" },
	});
	await server.call("DELETE", `/table/cart/${second?.id}`, { token: table });
	expect((await guest()).cart.items).toMatchObject([{ quantity: 5, note: "" }]);
});

test("the same dish with the same note adds up, up to 20", async () => {
	const server = await startServer();
	const { guest, order, beef } = await openRestaurant(server);
	await order(beef, 12);
	await order(beef, 8);
	await order(beef, 1, "không hành");
	expect((await guest()).cart.items.map(({ quantity }) => quantity)).toEqual([20, 1]);
	expect(await order(beef, 1)).toMatchObject(refused("invalid_input", 400));
});

test("carts of two tables stay apart", async () => {
	const server = await startServer();
	const { admin, add, order, beef, guest } = await openRestaurant(server);
	await order(beef);
	await add("/admin/tables", { name: "Bàn 2" });
	const tables = await server.call<{ token: string }[]>("GET", "/admin/tables", {
		token: admin,
	});
	const token = tables.body[1]?.token ?? "";
	const itemId = (await guest()).cart.items[0]?.id;
	expect((await server.call("GET", "/table", { token })).body).toMatchObject({
		cart: { version: 0, items: [] },
	});
	const steal = await server.call("DELETE", `/table/cart/${itemId}`, { token });
	expect(steal).toMatchObject(refused("not_found", 404));
	expect((await guest()).cart.items).toHaveLength(1);
});

test.each([
	["0 pieces", { quantity: 0 }],
	["21 pieces", { quantity: 21 }],
	["half a piece", { quantity: 1.5 }],
	["a note of 201 characters", { note: "x".repeat(201) }],
])("%s is refused, both new and edited", async (_case, change) => {
	const server = await startServer();
	const { guest, order, beef, tofu, table } = await openRestaurant(server);
	await order(beef);
	const body = { dishId: tofu, quantity: 1, note: "", ...change };
	expect(await server.call("POST", "/table/cart", { token: table, body })).toMatchObject(
		refused("invalid_input", 400),
	);
	const path = `/table/cart/${(await guest()).cart.items[0]?.id}`;
	expect(await server.call("PATCH", path, { token: table, body })).toMatchObject(
		refused("invalid_input", 400),
	);
	expect((await guest()).cart.items).toMatchObject([{ quantity: 1, note: "" }]);
});

test("20 pieces and a note of 200 characters are fine", async () => {
	const server = await startServer();
	const { order, beef } = await openRestaurant(server);
	expect((await order(beef, 20, "x".repeat(200))).status).toBe(204);
});

test("an empty cart cannot be sent", async () => {
	const server = await startServer();
	const { guest, send, order, beef, table } = await openRestaurant(server);
	expect(await send()).toMatchObject(refused("cart_empty"));
	await order(beef);
	await server.call("DELETE", `/table/cart/${(await guest()).cart.items[0]?.id}`, {
		token: table,
	});
	expect(await send()).toMatchObject(refused("cart_empty"));
	expect((await guest()).rounds).toEqual([]);
});

test("a sold out or removed dish stops the whole round and is named", async () => {
	const server = await startServer();
	const { admin, asStaff, guest, send, order, beef, tofu } = await openRestaurant(server);
	await order(beef);
	await order(tofu);
	await asStaff("PUT", `/staff/dishes/${beef}/sold-out`, { soldOut: true });
	await server.call("DELETE", `/admin/dishes/${tofu}`, { token: admin });
	expect(await send()).toMatchObject({
		status: 409,
		body: { error: { code: "sold_out", dishes: ["Bò Mỹ", "Đậu phụ"] } },
	});
	expect(await guest()).toMatchObject({
		rounds: [],
		cart: { items: [{ soldOut: true }, { soldOut: true }] },
	});
});

test("a sold out dish cannot be added", async () => {
	const server = await startServer();
	const { asStaff, order, beef } = await openRestaurant(server);
	await asStaff("PUT", `/staff/dishes/${beef}/sold-out`, { soldOut: true });
	expect(await order(beef)).toMatchObject(refused("sold_out"));
	await asStaff("PUT", `/staff/dishes/${beef}/sold-out`, { soldOut: false });
	expect((await order(beef)).status).toBe(204);
});

test("many people sending at once make one round", async () => {
	const server = await startServer();
	const { guest, order, send, beef } = await openRestaurant(server);
	await order(beef);
	const { version } = (await guest()).cart;
	const replies = await Promise.all(Array.from({ length: 8 }, () => send(version)));
	expect(replies.filter(({ status }) => status === 204)).toHaveLength(1);
	for (const reply of replies.filter(({ status }) => status !== 204)) {
		expect(reply).toMatchObject(refused("cart_changed"));
	}
	expect((await guest()).rounds).toHaveLength(1);
});

test("a cart that changed since the guest looked is not sent", async () => {
	const server = await startServer();
	const { guest, order, send, beef, tofu } = await openRestaurant(server);
	await order(beef);
	const { version } = (await guest()).cart;
	await order(tofu);
	expect(await send(version)).toMatchObject(refused("cart_changed"));
	expect((await guest()).cart.items).toHaveLength(2);
});

test("a sent round empties the cart and keeps its prices", async () => {
	const server = await startServer();
	const restaurant = await openRestaurant(server);
	const { admin, guest, order, send, beef, categoryId } = restaurant;
	await order(beef, 2, "tái");
	await send();
	await acceptFirst(server, restaurant);
	await server.call("PATCH", `/admin/dishes/${beef}`, {
		token: admin,
		body: { categoryId, name: "Bò Úc", price: 999_000, description: "", imageId: null },
	});
	expect(await guest()).toMatchObject({
		cart: { items: [] },
		rounds: [{ items: [{ name: "Bò Mỹ", price: 120_000, quantity: 2, note: "tái" }] }],
		total: 240_000,
	});
});

test("the first round waits for staff, later rounds go straight in", async () => {
	const server = await startServer();
	const restaurant = await openRestaurant(server);
	const { guest, order, send, beef, tofu } = restaurant;
	await order(beef);
	await send();
	expect(await guest()).toMatchObject({
		rounds: [{ number: 1, status: "waiting" }],
		total: 0,
	});
	expect((await acceptFirst(server, restaurant)).status).toBe(204);
	await order(tofu);
	await send();
	expect(await guest()).toMatchObject({
		rounds: [
			{ number: 1, status: "accepted" },
			{ number: 2, status: "accepted" },
		],
		total: 150_000,
	});
});

test("a rejected round costs nothing and the next one waits too", async () => {
	const server = await startServer();
	const { guest, order, send, beef, tofu, asStaff } = await openRestaurant(server);
	await order(beef);
	await send();
	const roundId = (await guest()).rounds[0]?.id;
	expect((await asStaff("POST", `/staff/rounds/${roundId}/reject`)).status).toBe(204);
	expect(await asStaff("POST", `/staff/rounds/${roundId}/accept`)).toMatchObject(
		refused("wrong_status"),
	);
	await order(tofu);
	await send();
	expect(await guest()).toMatchObject({
		rounds: [{ status: "rejected" }, { status: "waiting" }],
		total: 0,
	});
});

test("a dish goes pending, cooking, served and never back", async () => {
	const server = await startServer();
	const restaurant = await openRestaurant(server);
	const { guest, order, send, beef, asStaff } = restaurant;
	await order(beef);
	await send();
	const itemId = (await guest()).rounds[0]?.items[0]?.id;
	const move = (status: string) =>
		asStaff("POST", `/staff/items/${itemId}/status`, { status });
	expect(await move("cooking")).toMatchObject(refused("wrong_status"));
	await acceptFirst(server, restaurant);
	expect(await move("served")).toMatchObject(refused("wrong_status"));
	expect((await move("cooking")).status).toBe(204);
	expect(await move("cooking")).toMatchObject(refused("wrong_status"));
	expect(await move("cancelled")).toMatchObject(refused("wrong_status"));
	expect((await move("served")).status).toBe(204);
	expect(await move("cooking")).toMatchObject(refused("wrong_status"));
	expect(await move("cancelled")).toMatchObject(refused("wrong_status"));
	expect(await move("pending")).toMatchObject(refused("invalid_input", 400));
	expect((await guest()).rounds).toMatchObject([{ items: [{ status: "served" }] }]);
});

test("a cancelled dish leaves the total", async () => {
	const server = await startServer();
	const restaurant = await openRestaurant(server);
	const { guest, order, send, beef, tofu, asStaff, staffTable } = restaurant;
	await order(beef);
	await order(tofu, 2);
	await send();
	await acceptFirst(server, restaurant);
	expect((await guest()).total).toBe(180_000);
	const itemId = (await guest()).rounds[0]?.items[0]?.id;
	await asStaff("POST", `/staff/items/${itemId}/status`, { status: "cancelled" });
	expect((await guest()).total).toBe(60_000);
	expect(await staffTable()).toMatchObject({ visit: { total: 60_000 } });
});

test("a closed table is empty for the next guests, whose first round waits", async () => {
	const server = await startServer();
	const restaurant = await openRestaurant(server);
	const { guest, order, send, beef, tableId, asStaff, staffTable } = restaurant;
	await order(beef);
	await send();
	await acceptFirst(server, restaurant);
	const itemId = (await guest()).rounds[0]?.items[0]?.id;
	for (const status of ["cooking", "served"]) {
		await asStaff("POST", `/staff/items/${itemId}/status`, { status });
	}
	await order(beef);
	const close = () => asStaff("POST", `/staff/tables/${tableId}/close`, { force: false });
	expect((await close()).status).toBe(204);
	expect(await close()).toMatchObject(refused("not_found", 404));
	expect(await staffTable()).toMatchObject({ visit: { kind: "none" } });
	expect(await guest()).toMatchObject({ cart: { items: [] }, rounds: [], total: 0 });
	await order(beef);
	await send();
	expect((await guest()).rounds).toMatchObject([{ number: 1, status: "waiting" }]);

	const kept = await server.database.execute("SELECT COUNT(*) AS n FROM round_item");
	expect(Number(kept.rows[0]?.n)).toBe(2);
});

test("a table with unserved dishes closes only when forced", async () => {
	const server = await startServer();
	const restaurant = await openRestaurant(server);
	const { guest, order, send, beef, tableId, asStaff, staffTable } = restaurant;
	const close = (force: boolean) =>
		asStaff("POST", `/staff/tables/${tableId}/close`, { force });
	await order(beef);
	await send();
	expect(await close(false)).toMatchObject(refused("unserved_items"));
	await acceptFirst(server, restaurant);
	expect(await close(false)).toMatchObject(refused("unserved_items"));
	const item = roundsOf(await staffTable())[0]?.items[0];
	await asStaff("POST", `/staff/items/${item?.id}/status`, { status: "cooking" });
	expect(await close(false)).toMatchObject(refused("unserved_items"));
	expect((await close(true)).status).toBe(204);
	expect((await guest()).rounds).toEqual([]);
	expect(
		await asStaff("POST", `/staff/items/${item?.id}/status`, { status: "served" }),
	).toMatchObject(refused("wrong_status"));
});

test("orders survive a restart", async () => {
	const first = await startServer();
	const { order, send, beef, tofu, table } = await openRestaurant(first);
	await order(beef);
	await send();
	await order(tofu);
	await first.stop();
	const second = await startServer({ file: first.file });
	expect((await second.call("GET", "/table", { token: table })).body).toMatchObject({
		cart: { items: [{ name: "Đậu phụ" }] },
		rounds: [{ status: "waiting", items: [{ name: "Bò Mỹ" }] }],
	});
});
