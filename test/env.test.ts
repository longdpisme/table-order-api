import { expect, test } from "vitest";
import { parseEnv } from "../src/env.ts";
import { vars } from "./server.ts";

test("good settings are accepted, with a local database by default", () => {
	expect(parseEnv(vars)).toMatchObject({
		kind: "ok",
		env: { port: 3000, databaseUrl: "file:data/table-order.sqlite" },
	});
});

test.each([
	["no admin PIN", { ADMIN_PIN: "" }, "ADMIN_PIN"],
	["a short staff PIN", { STAFF_PIN: "12345" }, "STAFF_PIN"],
	["letters in a PIN", { STAFF_PIN: "abcdef" }, "STAFF_PIN"],
	["the same PIN twice", { STAFF_PIN: vars.ADMIN_PIN }, "must differ"],
	["a short secret", { TOKEN_SECRET: "short" }, "TOKEN_SECRET"],
	["a path in the web address", { WEB_ORIGIN: "https://web.test/app" }, "WEB_ORIGIN"],
	["no web address", { WEB_ORIGIN: "" }, "WEB_ORIGIN"],
	["a bad port", { PORT: "x" }, "PORT"],
])("%s stops the server and names the setting", (_case, change, problem) => {
	const result = parseEnv({ ...vars, ...change });
	expect(result.kind === "invalid" && result.problems.join()).toContain(problem);
});
