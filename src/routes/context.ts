import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type {
	FastifyBaseLogger,
	FastifyInstance,
	FastifyRequest,
	RawReplyDefaultExpression,
	RawRequestDefaultExpression,
	RawServerDefault,
} from "fastify";
import { readToken } from "../access.ts";
import type { Role } from "../contract.ts";
import type { Database } from "../database.ts";
import type { Env } from "../env.ts";
import { fail } from "../failure.ts";
import type { Live } from "../live.ts";

export type Context = { env: Env; database: Database; live: Live; now: () => number };

export type App = FastifyInstance<
	RawServerDefault,
	RawRequestDefaultExpression,
	RawReplyDefaultExpression,
	FastifyBaseLogger,
	TypeBoxTypeProvider
>;

export function bearer(request: FastifyRequest): string {
	const token = request.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
	if (!token) throw fail("invalid_token");
	return token;
}

/** Runs before the body is read, so a stranger learns nothing from it. */
export function requireRole(app: App, { env, now }: Context, needed: Role): void {
	app.addHook("onRequest", async (request) => {
		const access = readToken(env, bearer(request), now());
		if (access === null) throw fail("invalid_token");
		if (needed === "admin" && access.role !== "admin") throw fail("forbidden");
	});
}
