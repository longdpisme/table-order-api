import type { GuestState } from "../contract.ts";
import { fail } from "../failure.ts";
import { loadGuestView } from "../views.ts";
import { addToCart, editCartItem, removeCartItem, sendRound } from "../visits.ts";
import { type App, bearer, type Context } from "./context.ts";
import { CartAdd, CartEdit, IdParams, SendCart } from "./schemas.ts";

export function guestRoutes(app: App, { database, live, now }: Context): void {
	app.get("/table", async (request): Promise<GuestState> => {
		const view = await loadGuestView(database, bearer(request));
		if (view === null) throw fail("invalid_token");
		return view.state;
	});

	app.post("/table/cart", { schema: { body: CartAdd } }, async (request, reply) => {
		const item = { ...request.body, note: request.body.note.trim() };
		const tableId = await addToCart(database, bearer(request), item, now());
		live.changed({ kind: "table", tableId });
		return reply.code(204).send();
	});

	app.patch(
		"/table/cart/:id",
		{ schema: { params: IdParams, body: CartEdit } },
		async (request, reply) => {
			const edit = { ...request.body, note: request.body.note.trim() };
			const itemId = Number(request.params.id);
			const tableId = await editCartItem(database, bearer(request), itemId, edit);
			live.changed({ kind: "table", tableId });
			return reply.code(204).send();
		},
	);

	app.delete("/table/cart/:id", { schema: { params: IdParams } }, async (request, reply) => {
		const tableId = await removeCartItem(
			database,
			bearer(request),
			Number(request.params.id),
		);
		live.changed({ kind: "table", tableId });
		return reply.code(204).send();
	});

	app.post("/table/rounds", { schema: { body: SendCart } }, async (request, reply) => {
		const { cartVersion } = request.body;
		const tableId = await sendRound(database, bearer(request), cartVersion, now());
		live.changed({ kind: "table", tableId });
		return reply.code(204).send();
	});
}
