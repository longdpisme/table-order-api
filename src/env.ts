export type Env = {
	host: string;
	port: number;
	adminPin: string;
	staffPin: string;
	tokenSecret: string;
	webOrigin: string;
	databaseUrl: string;
	databaseAuthToken: string | undefined;
	clientIpHeader: string | undefined;
};

export type EnvResult = { kind: "ok"; env: Env } | { kind: "invalid"; problems: string[] };

const pinPattern = /^\d{6,12}$/;

export function parseEnv(vars: Record<string, string | undefined>): EnvResult {
	const adminPin = vars.ADMIN_PIN ?? "";
	const staffPin = vars.STAFF_PIN ?? "";
	const tokenSecret = vars.TOKEN_SECRET ?? "";
	const webOrigin = vars.WEB_ORIGIN ?? "";
	const port = Number(vars.PORT || 3000);
	const checks: [boolean, string][] = [
		[pinPattern.test(adminPin), "ADMIN_PIN must have 6 to 12 digits"],
		[pinPattern.test(staffPin), "STAFF_PIN must have 6 to 12 digits"],
		[adminPin !== staffPin || adminPin === "", "ADMIN_PIN and STAFF_PIN must differ"],
		[tokenSecret.length >= 32, "TOKEN_SECRET must have at least 32 characters"],
		[
			isWebOrigin(webOrigin),
			"WEB_ORIGIN must be like https://example.com, without a path",
		],
		[Number.isInteger(port) && port >= 0 && port < 65536, "PORT must be a port number"],
	];
	const problems = checks.filter(([ok]) => !ok).map(([, problem]) => problem);
	if (problems.length > 0) return { kind: "invalid", problems };
	return {
		kind: "ok",
		env: {
			host: vars.HOST || "127.0.0.1",
			port,
			adminPin,
			staffPin,
			tokenSecret,
			webOrigin,
			databaseUrl: vars.DATABASE_URL || "file:data/table-order.sqlite",
			databaseAuthToken: vars.DATABASE_AUTH_TOKEN || undefined,
			clientIpHeader: vars.CLIENT_IP_HEADER?.toLowerCase() || undefined,
		},
	};
}

function isWebOrigin(value: string): boolean {
	const url = URL.parse(value);
	return url !== null && /^https?:$/.test(url.protocol) && url.origin === value;
}
