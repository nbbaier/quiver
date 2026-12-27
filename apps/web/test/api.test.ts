import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";

// Set before importing the app, so tests can never touch a real database.
const dir = mkdtempSync(join(tmpdir(), "quiver-test-"));
const password = "correct horse battery";
process.env.TURSO_DATABASE_URL = `file:${join(dir, "test.db")}`;
process.env.TURSO_AUTH_TOKEN = "unused";
process.env.QUIVER_PASSWORD = password;
process.env.SESSION_SECRET = "s".repeat(32);
process.env.ANTHROPIC_API_KEY = "unused";

const { default: app } = await import("../src/api/server");
const { createSession, isAuthenticated } = await import("../src/server/auth");
const { default: startBrainstorm } = await import("../api/brainstorm/index");
const { default: pollBrainstorm } = await import("../api/brainstorm/[id]");

let cookie = "";

function call(method: string, path: string, body?: unknown, auth = true) {
	return app.request(`http://localhost${path}`, {
		method,
		headers: auth ? { cookie } : {},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

beforeAll(async () => {
	const client = createClient({ url: process.env.TURSO_DATABASE_URL ?? "" });
	await client.executeMultiple(
		readFileSync(
			join(import.meta.dir, "../drizzle/0000_amazing_susan_delgado.sql"),
			"utf8",
		),
	);
	client.close();
	const response = await call("POST", "/api/session", { password }, false);
	expect(response.status).toBe(204);
	cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("every data route rejects requests without a session", async () => {
	for (const [method, path] of [
		["GET", "/api/ideas"],
		["POST", "/api/ideas"],
		["PATCH", "/api/ideas/1"],
		["DELETE", "/api/ideas/1"],
		["POST", "/api/brainstorm"],
		["GET", "/api/brainstorm/1"],
		["POST", "/api/brainstorm/stream"],
	]) {
		const body = method === "GET" ? undefined : {};
		expect((await call(method, path, body, false)).status).toBe(401);
	}
});

test("the Vercel brainstorm handlers reject requests without a session", async () => {
	for (const [handler, method] of [
		[startBrainstorm, "POST"],
		[pollBrainstorm, "GET"],
	] as const) {
		let status = 0;
		const res = {
			status(code: number) {
				status = code;
				return res;
			},
			json: () => res,
		};
		const req = { method, headers: {}, query: { id: "1" }, body: {} };
		await handler(req as never, res as never);
		expect(status).toBe(401);
	}
});

test("rejects a wrong password", async () => {
	const response = await call("POST", "/api/session", { password: "x" }, false);
	expect(response.status).toBe(401);
	expect(response.headers.get("set-cookie")).toBeNull();
});

test("rejects tampered and expired sessions", () => {
	expect(isAuthenticated(cookie)).toBe(true);
	const [name, value] = cookie.split("=");
	const [expires, signature] = value.split(".");
	expect(
		isAuthenticated(`${name}=${Number(expires) + 1}.${signature}`),
	).toBe(false);
	expect(isAuthenticated(`${name}=${expires}.`)).toBe(false);

	const realNow = Date.now;
	Date.now = () => Number(expires) + 1;
	try {
		expect(isAuthenticated(cookie)).toBe(false);
	} finally {
		Date.now = realNow;
	}
});

test("fails closed when auth is not configured", async () => {
	const secret = process.env.SESSION_SECRET;
	process.env.SESSION_SECRET = "";
	try {
		expect((await call("GET", "/api/ideas")).status).toBe(500);
	} finally {
		process.env.SESSION_SECRET = secret;
	}
});

test("session cookies are locked down in production", async () => {
	const response = await createSession(
		new Request("https://quiver.example/api/session", {
			method: "POST",
			body: JSON.stringify({ password }),
		}),
	);
	const header = response.headers.get("set-cookie") ?? "";
	for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"]) {
		expect(header).toContain(flag);
	}
});

test("creates, lists, updates and deletes ideas", async () => {
	const created = await call("POST", "/api/ideas", {
		id: 999,
		title: "T",
		content: "C",
		tags: ["a"],
	});
	expect(created.status).toBe(201);
	const idea = await created.json();
	expect(idea).toMatchObject({ id: 1, title: "T", tags: ["a"], urls: [] });

	const updated = await call("PATCH", "/api/ideas/1", { archived: true });
	expect(await updated.json()).toMatchObject({ archived: true, title: "T" });
	expect(await (await call("GET", "/api/ideas")).json()).toHaveLength(1);

	expect((await call("DELETE", "/api/ideas/1")).status).toBe(204);
	expect(await (await call("GET", "/api/ideas")).json()).toEqual([]);
	const missing = await call("PATCH", "/api/ideas/1", { archived: true });
	expect(await missing.json()).toBeNull();
});

test("rejects invalid input", async () => {
	expect((await call("POST", "/api/ideas", { title: "T" })).status).toBe(400);
	expect(
		(await call("POST", "/api/ideas", { title: 1, content: "C" })).status,
	).toBe(400);
	expect((await call("PATCH", "/api/ideas/abc", {})).status).toBe(400);
});
