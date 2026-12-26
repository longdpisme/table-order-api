import { expect, test } from "vitest";
import type { CreatedResponse } from "../src/contract.ts";
import { openRestaurant, startServer, tokenOf, webOrigin } from "./server.ts";

const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(100)]);

test("admin changes categories and dishes, and guests see it", async () => {
	const server = await startServer();
	const { admin, guest, categoryId, beef, tofu } = await openRestaurant(server);
	const dish = {
		categoryId,
		name: " Bò Úc ",
		price: 150_000,
		description: "200g",
		imageId: null,
	};
	await server.call("PATCH", `/admin/categories/${categoryId}`, {
		token: admin,
		body: { name: "Nhúng lẩu" },
	});
	await server.call("PATCH", `/admin/dishes/${beef}`, { token: admin, body: dish });
	await server.call("DELETE", `/admin/dishes/${tofu}`, { token: admin });
	expect((await guest()).menu).toEqual({
		categories: [{ id: categoryId, name: "Nhúng lẩu" }],
		dishes: [{ ...dish, id: beef, name: "Bò Úc", soldOut: false }],
	});
});

test("a category with dishes stays, an empty one can go", async () => {
	const server = await startServer();
	const { admin, categoryId, beef, tofu, guest } = await openRestaurant(server);
	const remove = () =>
		server.call("DELETE", `/admin/categories/${categoryId}`, { token: admin });
	expect(await remove()).toMatchObject({
		status: 409,
		body: { error: { code: "category_in_use" } },
	});
	for (const id of [beef, tofu]) {
		await server.call("DELETE", `/admin/dishes/${id}`, { token: admin });
	}
	expect((await remove()).status).toBe(204);
	expect((await guest()).menu.categories).toEqual([]);
});

test.each([
	["a price with decimals", { price: 1.5 }],
	["a negative price", { price: -1 }],
	["a price as text", { price: "1000" }],
	["a blank name", { name: "  " }],
	["an unknown category", { categoryId: 999 }],
	["an unknown image", { imageId: 999 }],
])("a dish with %s is refused", async (_case, change) => {
	const server = await startServer();
	const { admin, categoryId, guest } = await openRestaurant(server);
	const dish = { categoryId, name: "Nấm", price: 1000, description: "", imageId: null };
	const reply = await server.call("POST", "/admin/dishes", {
		token: admin,
		body: { ...dish, ...change },
	});
	expect(reply).toMatchObject({ status: 400, body: { error: { code: "invalid_input" } } });
	expect((await guest()).menu.dishes).toHaveLength(2);
});

test("a photo is stored and served to everyone", async () => {
	const server = await startServer();
	const { admin, categoryId, add, guest } = await openRestaurant(server);
	const { status, body } = await server.call<CreatedResponse>("POST", "/admin/images", {
		token: admin,
		body: png,
		type: "image/png",
	});
	expect(status).toBe(201);
	const imageId = body.id;
	await add("/admin/dishes", { categoryId, name: "Nấm", price: 1, description: "", imageId });
	expect((await guest()).menu.dishes.at(-1)).toMatchObject({ imageId });
	const image = await server.call("GET", `/images/${imageId}`);
	expect(image.headers.get("content-type")).toBe("image/png");
	expect(image.headers.get("content-length")).toBe(String(png.length));
});

test.each([
	["over 500 KB", Buffer.concat([png, Buffer.alloc(500 * 1024)]), "image/png"],
	["that is not an image", Buffer.from("<svg onload=alert(1)>"), "image/png"],
	["of another type", Buffer.from("GIF89a"), "image/gif"],
])("a file %s is refused", async (_case, body, type) => {
	const server = await startServer();
	const { admin } = await openRestaurant(server);
	const reply = await server.call("POST", "/admin/images", { token: admin, body, type });
	expect(reply).toMatchObject({ status: 400, body: { error: { code: "invalid_input" } } });
});

test("photos no dish uses are gone after a day, used ones stay", async () => {
	const server = await startServer();
	const { admin, categoryId, add } = await openRestaurant(server);
	const upload = async () =>
		(
			await server.call<CreatedResponse>("POST", "/admin/images", {
				token: admin,
				body: png,
				type: "image/png",
			})
		).body.id;
	const used = await upload();
	const unused = await upload();
	await add("/admin/dishes", {
		categoryId,
		name: "Nấm",
		price: 1,
		description: "",
		imageId: used,
	});
	server.clock.now += 11 * 3_600_000;
	await upload();
	expect((await server.call("GET", `/images/${unused}`)).status).toBe(200);
	server.clock.now += 14 * 3_600_000;
	const fresh = await openRestaurant(server);
	await server.call("POST", "/admin/images", {
		token: fresh.admin,
		body: png,
		type: "image/png",
	});
	expect((await server.call("GET", `/images/${unused}`)).status).toBe(404);
	expect((await server.call("GET", `/images/${used}`)).status).toBe(200);
});

test("a new QR code replaces the old one and opens the same table", async () => {
	const server = await startServer();
	const { admin, tableId, table } = await openRestaurant(server);
	await server.call("POST", `/admin/tables/${tableId}/token`, { token: admin });
	expect(await server.call("GET", "/table", { token: table })).toMatchObject({
		status: 401,
		body: { error: { code: "invalid_token" } },
	});
	const token = await tokenOf(server, admin, tableId);
	expect((await server.call("GET", "/table", { token })).body).toMatchObject({
		tableName: "Bàn 1",
	});
});

test("a table with guests cannot be deleted, a free one can", async () => {
	const server = await startServer();
	const { admin, tableId, table, order, beef, asStaff } = await openRestaurant(server);
	const remove = () => server.call("DELETE", `/admin/tables/${tableId}`, { token: admin });
	await order(beef);
	expect(await remove()).toMatchObject({
		status: 409,
		body: { error: { code: "table_in_use" } },
	});
	await asStaff("POST", `/staff/tables/${tableId}/close`, { force: false });
	expect((await remove()).status).toBe(204);
	expect((await server.call("GET", "/table", { token: table })).status).toBe(401);
});

test("a table can be renamed", async () => {
	const server = await startServer();
	const { admin, tableId, guest } = await openRestaurant(server);
	const body = { name: "Bàn cửa sổ" };
	await server.call("PATCH", `/admin/tables/${tableId}`, { token: admin, body });
	expect((await guest()).tableName).toBe("Bàn cửa sổ");
});

test.each([
	["PATCH", "/admin/categories/99", { name: "x" }],
	["DELETE", "/admin/dishes/99", undefined],
	["POST", "/admin/tables/99/token", undefined],
	["PUT", "/staff/dishes/99/sold-out", { soldOut: true }],
	["GET", "/nowhere", undefined],
])("%s %s answers not found", async (method, path, body) => {
	const server = await startServer();
	const { admin } = await openRestaurant(server);
	const reply = await server.call(method, path, { token: admin, body });
	expect(reply).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
});

test("only the web app may call from a browser", async () => {
	const server = await startServer();
	const reply = await server.call("GET", "/health");
	expect(reply.headers.get("access-control-allow-origin")).toBe(webOrigin);
});
