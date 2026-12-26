import type { AdminTable, CreatedResponse, DishRequest } from "../contract.ts";
import { limits } from "../contract.ts";
import { fail } from "../failure.ts";
import {
	addCategory,
	addDish,
	addImage,
	deleteCategory,
	deleteDish,
	editDish,
	renameCategory,
} from "../menu.ts";
import { addTable, deleteTable, renameTable, replaceToken } from "../tables.ts";
import { loadAdminTables } from "../views.ts";
import { type App, type Context, requireRole } from "./context.ts";
import { DishFields, IdParams, Named } from "./schemas.ts";

export function adminRoutes(app: App, context: Context): void {
	requireRole(app, context, "admin");
	categoryRoutes(app, context);
	dishRoutes(app, context);
	tableRoutes(app, context);
	// own scope: only this route takes image bodies
	app.register(async (scope) => imageRoute(scope, context));
}

function categoryRoutes(app: App, { database, live }: Context): void {
	app.post("/categories", { schema: { body: Named } }, async (request, reply) => {
		const id = await addCategory(database, request.body.name.trim());
		live.changed({ kind: "menu" });
		return reply.code(201).send({ id } satisfies CreatedResponse);
	});

	app.patch(
		"/categories/:id",
		{ schema: { params: IdParams, body: Named } },
		async (request, reply) => {
			await renameCategory(
				database,
				Number(request.params.id),
				request.body.name.trim(),
			);
			live.changed({ kind: "menu" });
			return reply.code(204).send();
		},
	);

	app.delete("/categories/:id", { schema: { params: IdParams } }, async (request, reply) => {
		await deleteCategory(database, Number(request.params.id));
		live.changed({ kind: "menu" });
		return reply.code(204).send();
	});
}

function dishRoutes(app: App, { database, live, now }: Context): void {
	const trimmed = (dish: DishRequest): DishRequest => ({
		...dish,
		name: dish.name.trim(),
		description: dish.description.trim(),
	});

	app.post("/dishes", { schema: { body: DishFields } }, async (request, reply) => {
		const id = await addDish(database, trimmed(request.body));
		live.changed({ kind: "menu" });
		return reply.code(201).send({ id } satisfies CreatedResponse);
	});

	app.patch(
		"/dishes/:id",
		{ schema: { params: IdParams, body: DishFields } },
		async (request, reply) => {
			await editDish(database, Number(request.params.id), trimmed(request.body));
			live.changed({ kind: "menu" });
			return reply.code(204).send();
		},
	);

	app.delete("/dishes/:id", { schema: { params: IdParams } }, async (request, reply) => {
		await deleteDish(database, Number(request.params.id), now());
		live.changed({ kind: "menu" });
		return reply.code(204).send();
	});
}

function tableRoutes(app: App, { database, live, now }: Context): void {
	app.get("/tables", async (): Promise<AdminTable[]> => loadAdminTables(database));

	app.post("/tables", { schema: { body: Named } }, async (request, reply) => {
		const id = await addTable(database, request.body.name.trim());
		live.changed({ kind: "table", tableId: id });
		return reply.code(201).send({ id } satisfies CreatedResponse);
	});

	app.patch(
		"/tables/:id",
		{ schema: { params: IdParams, body: Named } },
		async (request, reply) => {
			const tableId = Number(request.params.id);
			await renameTable(database, tableId, request.body.name.trim());
			live.changed({ kind: "table", tableId });
			return reply.code(204).send();
		},
	);

	app.post("/tables/:id/token", { schema: { params: IdParams } }, async (request, reply) => {
		const tableId = Number(request.params.id);
		await replaceToken(database, tableId);
		live.changed({ kind: "table", tableId });
		return reply.code(204).send();
	});

	app.delete("/tables/:id", { schema: { params: IdParams } }, async (request, reply) => {
		const tableId = Number(request.params.id);
		await deleteTable(database, tableId, now());
		live.changed({ kind: "table", tableId });
		return reply.code(204).send();
	});
}

function imageRoute(app: App, { database, now }: Context): void {
	app.addContentTypeParser(
		["image/jpeg", "image/png", "image/webp"],
		{ parseAs: "buffer", bodyLimit: limits.imageBytes },
		(_request, body, done) => done(null, body),
	);

	app.post("/images", { bodyLimit: limits.imageBytes }, async (request, reply) => {
		if (!Buffer.isBuffer(request.body)) throw fail("invalid_input");
		const id = await addImage(database, request.body, now());
		return reply.code(201).send({ id } satisfies CreatedResponse);
	});
}
