import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { LoginResponse, Role } from "./contract.ts";

export type Secrets = { adminPin: string; staffPin: string; tokenSecret: string };

const tokenLifetime = 12 * 60 * 60 * 1000;
const maxFailures = 5;
const lockTime = 60 * 1000;
const maxTrackedAddresses = 10_000;

export function newTableToken(): string {
	return randomBytes(16).toString("base64url");
}

export function roleOfPin(secrets: Secrets, pin: string): Role | null {
	// both compares always run, so timing tells nothing
	const admin = sameText(pin, secrets.adminPin);
	const staff = sameText(pin, secrets.staffPin);
	if (admin) return "admin";
	return staff ? "staff" : null;
}

export function issueToken(secrets: Secrets, role: Role, now: number): LoginResponse {
	const expiresAt = now + tokenLifetime;
	const payload = `${role}.${expiresAt}`;
	return { token: `${payload}.${sign(secrets, role, payload)}`, role, expiresAt };
}

export type StaffAccess = { role: Role; expiresAt: number };

export function readToken(secrets: Secrets, token: string, now: number): StaffAccess | null {
	const [role, expiry, signature, ...rest] = token.split(".");
	if ((role !== "admin" && role !== "staff") || !expiry || !signature || rest.length > 0)
		return null;
	if (!sameText(signature, sign(secrets, role, `${role}.${expiry}`))) return null;
	const expiresAt = Number(expiry);
	return expiresAt > now ? { role, expiresAt } : null;
}

function sign(secrets: Secrets, role: Role, payload: string): string {
	// PIN in the key: new PIN kills old tokens
	const pin = role === "admin" ? secrets.adminPin : secrets.staffPin;
	const key = `${secrets.tokenSecret}:${pin}`;
	return createHmac("sha256", key).update(payload).digest("base64url");
}

function sameText(a: string, b: string): boolean {
	const digest = (text: string) => createHmac("sha256", "compare").update(text).digest();
	return timingSafeEqual(digest(a), digest(b));
}

export type Attempts = { failures: number; lockedUntil: number };

export const noAttempts: Attempts = { failures: 0, lockedUntil: 0 };

export function afterWrongPin(attempts: Attempts, now: number): Attempts {
	const failures = attempts.failures + 1;
	if (failures < maxFailures) return { failures, lockedUntil: 0 };
	return { failures: 0, lockedUntil: now + lockTime };
}

/** Wrong PINs per address. In memory: a restart only forgives. */
export class PinGuard {
	readonly #attempts = new Map<string, Attempts>();

	lockedSeconds(address: string, now: number): number {
		const { lockedUntil } = this.#attempts.get(address) ?? noAttempts;
		return Math.max(0, Math.ceil((lockedUntil - now) / 1000));
	}

	wrong(address: string, now: number): void {
		const next = afterWrongPin(this.#attempts.get(address) ?? noAttempts, now);
		// re-insert keeps the map in order of last use
		this.#attempts.delete(address);
		this.#attempts.set(address, next);
		const oldest = this.#attempts.keys().next().value;
		if (this.#attempts.size > maxTrackedAddresses && oldest !== undefined) {
			this.#attempts.delete(oldest);
		}
	}

	right(address: string): void {
		this.#attempts.delete(address);
	}
}
