import { desc, eq } from "drizzle-orm";
import { db } from "../lib/db.js";
import { ideas, type NewIdea } from "../lib/schema.js";
import { isAuthenticated } from "./auth.js";

class BadRequestError extends Error {}

type Handler = (request: Request) => Promise<Response>;

/** Require a session, and turn thrown errors into JSON responses. */
function protect(handler: Handler): Handler {
	return async (request) => {
		try {
			if (!isAuthenticated(request.headers.get("cookie"))) {
				return Response.json({ error: "Sign in required" }, { status: 401 });
			}
			const response = await handler(request);
			response.headers.set("Cache-Control", "no-store");
			return response;
		} catch (error) {
			if (error instanceof BadRequestError) {
				return Response.json({ error: error.message }, { status: 400 });
			}
			console.error("Ideas API error:", error);
			return Response.json({ error: "Internal server error" }, { status: 500 });
		}
	};
}

const isString = (value: unknown) => typeof value === "string";
const isStringArray = (value: unknown) =>
	Array.isArray(value) && value.every(isString);

/** The only fields a client may set, and what each must look like. */
const EDITABLE_FIELDS: Record<string, (value: unknown) => boolean> = {
	title: isString,
	content: isString,
	urls: isStringArray,
	tags: isStringArray,
	archived: (value) => typeof value === "boolean",
};

async function readFields(request: Request): Promise<Partial<NewIdea>> {
	const body: unknown = await request.json().catch(() => null);
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		throw new BadRequestError("Expected a JSON object");
	}
	const fields: Record<string, unknown> = {};
	for (const [name, isValid] of Object.entries(EDITABLE_FIELDS)) {
		const value = (body as Record<string, unknown>)[name];
		if (value === undefined) continue;
		if (!isValid(value)) throw new BadRequestError(`Invalid ${name}`);
		fields[name] = value;
	}
	return fields;
}

function readId(request: Request): number {
	const id = Number(new URL(request.url).pathname.split("/").at(-1));
	if (!Number.isSafeInteger(id) || id <= 0) {
		throw new BadRequestError("Invalid idea ID");
	}
	return id;
}

/** GET /api/ideas: every idea, newest first. */
export const listIdeas = protect(async () =>
	Response.json(await db.select().from(ideas).orderBy(desc(ideas.createdAt))),
);

/** POST /api/ideas */
export const createIdea = protect(async (request) => {
	const { title, content, ...rest } = await readFields(request);
	if (!title || content === undefined) {
		throw new BadRequestError("Missing title or content");
	}
	const [created] = await db
		.insert(ideas)
		.values({ ...rest, title, content })
		.returning();
	return Response.json(created, { status: 201 });
});

/** PATCH /api/ideas/:id: responds with null if the idea no longer exists. */
export const updateIdea = protect(async (request) => {
	const id = readId(request);
	const fields = await readFields(request);
	const [updated] = await db
		.update(ideas)
		.set({ ...fields, updatedAt: new Date() })
		.where(eq(ideas.id, id))
		.returning();
	return Response.json(updated ?? null);
});

/** DELETE /api/ideas/:id */
export const deleteIdea = protect(async (request) => {
	await db.delete(ideas).where(eq(ideas.id, readId(request)));
	return new Response(null, { status: 204 });
});
