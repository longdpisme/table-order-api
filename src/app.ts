import cors from "@fastify/cors";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import websocket from "@fastify/websocket";
import fastify, { type FastifyError } from "fastify";
import type { ErrorResponse } from "./contract.ts";
import type { Database } from "./database.ts";
import type { Env } from "./env.ts";
import { Failure, fail, httpStatus } from "./failure.ts";
import { Live } from "./live.ts";
import { adminRoutes } from "./routes/admin.ts";
import type { App, Context } from "./routes/context.ts";
import { guestRoutes } from "./routes/guest.ts";
import { publicRoutes } from "./routes/public.ts";
import { staffRoutes } from "./routes/staff.ts";

const maxLiveMessageBytes = 1024;

type Options = { env: Env; database: Database; now: () => number; logger: boolean };

export async function buildApp(options: Options): Promise<{ app: App; live: Live }> {
	const { env, database, now, logger } = options;
	const app: App = fastify({
		logger,
		// "5" is not 5
		ajv: { customOptions: { coerceTypes: false } },
	}).withTypeProvider<TypeBoxTypeProvider>();
	const live = new Live({
		database,
		secrets: env,
		now,
		onError: (error) => app.log.error(error, "live update failed"),
	});
	const context: Context = { env, database, live, now };

	handleErrors(app);
	await app.register(cors, {
		origin: env.webOrigin,
		methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
		allowedHeaders: ["Authorization", "Content-Type"],
		maxAge: 86_400,
	});
	await app.register(websocket, { options: { maxPayload: maxLiveMessageBytes } });
	await app.register(async (scope: App) => publicRoutes(scope, context));
	await app.register(async (scope: App) => guestRoutes(scope, context));
	await app.register(async (scope: App) => staffRoutes(scope, context), { prefix: "/staff" });
	await app.register(async (scope: App) => adminRoutes(scope, context), { prefix: "/admin" });
	return { app, live };
}

function handleErrors(app: App): void {
	app.setNotFoundHandler(() => {
		throw fail("not_found");
	});
	app.setErrorHandler((error: FastifyError | Failure, request, reply) => {
		const { error: body } = toFailure(error);
		if (body.code === "internal") request.log.error(error, "request failed");
		return reply.code(httpStatus(body)).send({ error: body } satisfies ErrorResponse);
	});
}

function toFailure(error: FastifyError | Failure): Failure {
	if (error instanceof Failure) return error;
	const isBadRequest = error.statusCode !== undefined && error.statusCode < 500;
	return fail(isBadRequest ? "invalid_input" : "internal");
}
