import { Type } from "typebox";
import { limits } from "../contract.ts";

const maxId = Number.MAX_SAFE_INTEGER;

export const Id = Type.Integer({ minimum: 1, maximum: maxId });
export const IdParams = Type.Object({ id: Type.String({ pattern: "^[1-9][0-9]{0,14}$" }) });

const Name = Type.String({ maxLength: limits.name, pattern: "\\S" });
const Quantity = Type.Integer({ minimum: 1, maximum: limits.quantity });
const Note = Type.String({ maxLength: limits.note });

export const Login = Type.Object({ pin: Type.String({ maxLength: 100 }) });
export const CartAdd = Type.Object({ dishId: Id, quantity: Quantity, note: Note });
export const CartEdit = Type.Object({ quantity: Quantity, note: Note });
export const SendCart = Type.Object({ cartVersion: Type.Integer({ minimum: 0, maximum: maxId }) });

export const ItemStatusChange = Type.Object({
	status: Type.Union([
		Type.Literal("cooking"),
		Type.Literal("served"),
		Type.Literal("cancelled"),
	]),
});
export const CloseTable = Type.Object({ force: Type.Boolean() });
export const SoldOut = Type.Object({ soldOut: Type.Boolean() });

export const Named = Type.Object({ name: Name });
export const DishFields = Type.Object({
	categoryId: Id,
	name: Name,
	price: Type.Integer({ minimum: 0, maximum: limits.price }),
	description: Type.String({ maxLength: limits.description }),
	imageId: Type.Union([Id, Type.Null()]),
});
