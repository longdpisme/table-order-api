import { expect, test, vi } from "vitest";
import { closeCodes } from "../src/contract.ts";
import { connect, openRestaurant, startServer, tokenOf } from "./server.ts";

/** The limit the spec gives for an update to arrive. */
const within3s = { timeout: 3000, interval: 5 };

async function watch(server: Awaited<ReturnType<typeof startServer>>, as: string, token: string) {
	const screen = connect(server);
	await screen.say({ kind: "hello", as, token });
	await vi.waitFor(() => expect(screen.messages).toHaveLength(1), within3s);
	return screen;
}

test("phones at the table and staff see each change within 3 seconds", async () => {
	const server = await startServer();
	const { table, staff, order, send, beef, tableId, asStaff, guest } =
		await openRestaurant(server);
	const phone = await watch(server, "guest", table);
	const friend = await watch(server, "guest", table);
	const screen = await watch(server, "staff", staff);
	const bothSee = (state: object) =>
		vi.waitFor(() => {
			expect(phone.messages.at(-1)).toMatchObject({ kind: "guest", state });
			expect(friend.messages.at(-1)).toMatchObject({ kind: "guest", state });
		}, within3s);
	const staffSee = (visit: object) =>
		vi.waitFor(
			() =>
				expect(screen.messages.at(-1)).toMatchObject({
					kind: "staff",
					state: { tables: [{ name: "Bàn 1", visit }] },
				}),
			within3s,
		);

	await order(beef);
	await bothSee({ cart: { items: [{ name: "Bò Mỹ" }] } });
	await staffSee({ kind: "open", rounds: [] });
	await send();
	await bothSee({ cart: { items: [] }, rounds: [{ status: "waiting" }] });
	await staffSee({ rounds: [{ status: "waiting" }] });
	const round = (await guest()).rounds[0];
	await asStaff("POST", `/staff/rounds/${round?.id}/accept`);
	await bothSee({ rounds: [{ status: "accepted" }], total: 120_000 });
	await asStaff("POST", `/staff/items/${round?.items[0]?.id}/status`, { status: "cooking" });
	await bothSee({ rounds: [{ items: [{ status: "cooking" }] }] });
	await asStaff("PUT", `/staff/dishes/${beef}/sold-out`, { soldOut: true });
	await bothSee({ menu: { dishes: [{ soldOut: true }, { soldOut: false }] } });
	await asStaff("POST", `/staff/tables/${tableId}/close`, { force: true });
	await bothSee({ rounds: [], total: 0 });
	await staffSee({ kind: "none" });
});

test("the last message is the newest state, also after many changes at once", async () => {
	const server = await startServer();
	const { table, order, beef } = await openRestaurant(server);
	const phone = await watch(server, "guest", table);
	await Promise.all(Array.from({ length: 20 }, () => order(beef)));
	await vi.waitFor(
		() =>
			expect(phone.messages.at(-1)).toMatchObject({
				state: { cart: { version: 20, items: [{ quantity: 20 }] } },
			}),
		within3s,
	);
});

test("a phone hears nothing of another table", async () => {
	const server = await startServer();
	const { admin, add, order, beef, staff } = await openRestaurant(server);
	const other = await add("/admin/tables", { name: "Bàn 2" });
	const phone = await watch(server, "guest", await tokenOf(server, admin, other));
	const screen = await watch(server, "staff", staff);
	await order(beef);
	await vi.waitFor(() => expect(screen.messages).toHaveLength(2), within3s);
	expect(phone.messages).toHaveLength(1);
});

test("staff are never sent the QR tokens", async () => {
	const server = await startServer();
	const { table, staff } = await openRestaurant(server);
	const screen = await watch(server, "staff", staff);
	expect(JSON.stringify(screen.messages)).not.toContain(table);
});

test.each(["guest", "staff"])("a wrong token as %s closes the socket", async (as) => {
	const server = await startServer();
	const phone = connect(server);
	await phone.say({ kind: "hello", as, token: "wrong" });
	expect(await phone.closed).toBe(closeCodes.invalidToken);
});

test("a replaced QR code closes the phones that used it", async () => {
	const server = await startServer();
	const { admin, table, tableId } = await openRestaurant(server);
	const phone = await watch(server, "guest", table);
	await server.call("POST", `/admin/tables/${tableId}/token`, { token: admin });
	expect(await phone.closed).toBe(closeCodes.invalidToken);
});

test("an expired staff token closes the screen", async () => {
	const server = await startServer();
	const { staff } = await openRestaurant(server);
	const screen = await watch(server, "staff", staff);
	server.clock.now += 12 * 3_600_000;
	server.live.sweep();
	expect(await screen.closed).toBe(closeCodes.invalidToken);
});

test("no hello within 5 seconds closes the socket", async () => {
	const server = await startServer();
	const phone = connect(server);
	await phone.opened;
	server.clock.now += 5_000;
	server.live.sweep();
	expect(await phone.closed).toBe(closeCodes.timeout);
});

test("a silent phone is dropped, a pinging one stays", async () => {
	const server = await startServer();
	const { table, order, beef } = await openRestaurant(server);
	const silent = await watch(server, "guest", table);
	const alive = await watch(server, "guest", table);
	server.clock.now += 60_000;
	await alive.say({ kind: "ping" });
	await alive.say({ kind: "ping" });
	// a reply to an HTTP call after the pings: both sockets were read by then
	await order(beef);
	await vi.waitFor(() => expect(alive.messages).toHaveLength(2), within3s);
	server.clock.now += 20_000;
	server.live.sweep();
	await silent.closed;
	await order(beef);
	await vi.waitFor(() => expect(alive.messages).toHaveLength(3), within3s);
});

test("nonsense closes the socket", async () => {
	const server = await startServer();
	const phone = connect(server);
	await phone.say("{");
	expect(await phone.closed).toBe(1008);
});

test("another website cannot open the socket", async () => {
	const server = await startServer();
	const phone = connect(server, { Origin: "https://evil.test" });
	expect(await phone.closed).toBe(1006);
});
