import { buildApp } from "./app.ts";
import { Database } from "./database.ts";
import { parseEnv } from "./env.ts";

const parsed = parseEnv(process.env);
if (parsed.kind === "invalid") {
	process.stderr.write(
		`Cannot start:\n${parsed.problems.map((line) => `- ${line}\n`).join("")}`,
	);
	process.exit(1);
}

const { env } = parsed;
const database = await Database.open(env.databaseUrl, env.databaseAuthToken);
const { app, live } = await buildApp({ env, database, now: Date.now, logger: true });
const sweeping = setInterval(() => live.sweep(), 1000);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.once(signal, async () => {
		clearInterval(sweeping);
		await app.close();
		database.close();
	});
}

await app.listen({ host: env.host, port: env.port });
