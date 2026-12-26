import type { ApiError, CartItem, ItemStatus, Round, RoundStatus } from "./contract.ts";

export type SendResult =
	{ kind: "send"; status: RoundStatus } | { kind: "refuse"; error: ApiError };

type Sending = {
	/** version the guest was looking at */
	seenVersion: number;
	version: number;
	items: Pick<CartItem, "name" | "soldOut">[];
	hasAcceptedRound: boolean;
};

export function sendCart({ seenVersion, version, items, hasAcceptedRound }: Sending): SendResult {
	// version first: the loser of a double send must hear "changed", not "empty"
	if (seenVersion !== version) return { kind: "refuse", error: { code: "cart_changed" } };
	if (items.length === 0) return { kind: "refuse", error: { code: "cart_empty" } };
	const soldOut = items.filter((item) => item.soldOut).map((item) => item.name);
	if (soldOut.length > 0) {
		return {
			kind: "refuse",
			error: { code: "sold_out", dishes: [...new Set(soldOut)] },
		};
	}
	return { kind: "send", status: hasAcceptedRound ? "accepted" : "waiting" };
}

/** The status an item must have now to move to `next`. */
export function statusBefore(next: Exclude<ItemStatus, "pending">): ItemStatus {
	switch (next) {
		case "cooking":
		case "cancelled":
			return "pending";
		case "served":
			return "cooking";
	}
}

export function totalOf(rounds: Round[]): number {
	return rounds
		.filter((round) => round.status === "accepted")
		.flatMap((round) => round.items)
		.filter((item) => item.status !== "cancelled")
		.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function hasUnserved(rounds: Round[]): boolean {
	return rounds.some(isUnserved);
}

function isUnserved(round: Round): boolean {
	switch (round.status) {
		case "waiting":
			return true;
		case "rejected":
			return false;
		case "accepted":
			return round.items.some(
				(item) => item.status === "pending" || item.status === "cooking",
			);
	}
}
