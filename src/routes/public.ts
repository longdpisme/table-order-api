import type { FastifyRequest } from "fastify";
import { issueToken, PinGuard, roleOfPin } from "../access.ts";
import type { LoginResponse } from "../contract.ts";
import { Failure, fail } from "../failure.ts";
import { findImage } from "../menu.ts";
import type { App, Context } from "./context.ts";
import { IdParams, Login } from "./schemas.ts";

export function publicRoutes(app: App, { env, database, live, now }: Context): void {
	const guard = new PinGuard();

	const addressOf = (request: FastifyRequest): string => {
		const header = env.clientIpHeader && request.headers[env.clientIpHeader];
		return typeof header === "string" ? header : request.ip;
	};

	app.get("/health", async () => ({ status: "ok" }));

	app.post("/login", { schema: { body: Login } }, async (request): Promise<LoginResponse> => {
		const address = addressOf(request);
		const retryAfterSeconds = guard.lockedSeconds(address, now());
		if (retryAfterSeconds > 0)
			throw new Failure({ code: "pin_locked", retryAfterSeconds });
		const role = roleOfPin(env, request.body.pin);
		if (role === null) {
			guard.wrong(address, now());
			throw fail("wrong_pin");
		}
		guard.right(address);
		return issueToken(env, role, now());
	});

	app.get("/images/:id", { schema: { params: IdParams } }, async (request, reply) => {
		const image = await findImage(database, Number(request.params.id));
		if (image === null) throw fail("not_found");
		return reply
			.type(image.type)
			.header("Cache-Control", "public, max-age=31536000, immutable")
			.header("X-Content-Type-Options", "nosniff")
			.send(image.bytes);
	});

	app.get(
		"/live",
		{
			websocket: true,
			preValidation: async (request) => {
				// browsers always send Origin, and CORS does not cover WebSocket
				const { origin } = request.headers;
				if (origin !== undefined && origin !== env.webOrigin)
					throw fail("forbidden");
			},
		},
		(socket) => live.add(socket),
	);
}
