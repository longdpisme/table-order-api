import type { ApiError } from "./contract.ts";

/** Thrown by routes and stores, turned into the error response in one place. */
export class Failure extends Error {
	readonly error: ApiError;

	constructor(error: ApiError) {
		super(error.code);
		this.error = error;
	}
}

export function fail(code: Exclude<ApiError["code"], "sold_out" | "pin_locked">): Failure {
	return new Failure({ code });
}

export function httpStatus(error: ApiError): number {
	switch (error.code) {
		case "invalid_input":
			return 400;
		case "wrong_pin":
		case "invalid_token":
			return 401;
		case "forbidden":
			return 403;
		case "not_found":
			return 404;
		case "cart_empty":
		case "cart_changed":
		case "sold_out":
		case "wrong_status":
		case "table_in_use":
		case "category_in_use":
		case "unserved_items":
			return 409;
		case "pin_locked":
			return 429;
		case "internal":
			return 500;
	}
}
