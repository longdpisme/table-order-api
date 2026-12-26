import type { Menu, StaffTable } from "../contract.ts";
import { setSoldOut } from "../menu.ts";
import { loadStaffState } from "../views.ts";
import { closeVisit, decideRound, moveItem } from "../visits.ts";
import { type App, type Context, requireRole } from "./context.ts";
import { CloseTable, IdParams, ItemStatusChange, SoldOut } from "./schemas.ts";

export function staffRoutes(app: App, context: Context): void {
	const { database, live } = context;
	requireRole(app, context, "staff");
	servingRoutes(app, context);

	app.get(
		"/tables",
		async (): Promise<StaffTable[]> => (await loadStaffState(database)).tables,
	);

	app.get("/menu", async (): Promise<Menu> => (await loadStaffState(database)).menu);

	app.put(
		"/dishes/:id/sold-out",
		{ schema: { params: IdParams, body: SoldOut } },
		async (request, reply) => {
			await setSoldOut(database, Number(request.params.id), request.body.soldOut);
			live.changed({ kind: "menu" });
			return reply.code(204).send();
		},
	);
}

function servingRoutes(app: App, { database, live, now }: Context): void {
	const decisions = [
		["accept", "accepted"],
		["reject", "rejected"],
	] as const;
	for (const [verb, status] of decisions) {
		app.post(
			`/rounds/:id/${verb}`,
			{ schema: { params: IdParams } },
			async (request, reply) => {
				const tableId = await decideRound(
					database,
					Number(request.params.id),
					status,
				);
				live.changed({ kind: "table", tableId });
				return reply.code(204).send();
			},
		);
	}

	app.post(
		"/items/:id/status",
		{ schema: { params: IdParams, body: ItemStatusChange } },
		async (request, reply) => {
			const tableId = await moveItem(
				database,
				Number(request.params.id),
				request.body.status,
			);
			live.changed({ kind: "table", tableId });
			return reply.code(204).send();
		},
	);

	app.post(
		"/tables/:id/close",
		{ schema: { params: IdParams, body: CloseTable } },
		async (request, reply) => {
			const tableId = Number(request.params.id);
			await closeVisit(database, tableId, request.body.force, now());
			live.changed({ kind: "table", tableId });
			return reply.code(204).send();
		},
	);
}
