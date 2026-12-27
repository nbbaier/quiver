import { beforeEach, expect, mock, test } from "bun:test";

// In-memory stand-ins for IndexedDB, the browser globals and the server
let localIdeas = new Map<number, { id: number }>();
let pending: { id: string; type: string }[] = [];
let respond: (method: string) => Response;

mock.module("../src/lib/local-db", () => ({
	getLocalIdeas: async () => [...localIdeas.values()],
	saveLocalIdea: async (idea: { id: number }) => localIdeas.set(idea.id, idea),
	saveLocalIdeas: async (ideas: { id: number }[]) => {
		for (const idea of ideas) localIdeas.set(idea.id, idea);
	},
	deleteLocalIdea: async (id: number) => localIdeas.delete(id),
	clearLocalIdeas: async () => localIdeas.clear(),
	addPendingChange: async (change: { type: string }) =>
		pending.push({ ...change, id: crypto.randomUUID() }),
	getPendingChanges: async () => [...pending],
	removePendingChange: async (id: string) => {
		pending = pending.filter((change) => change.id !== id);
	},
}));
Object.assign(globalThis, {
	window: new EventTarget(),
	fetch: async (_path: string, init: RequestInit) =>
		respond(init.method ?? "GET"),
});
Object.defineProperty(globalThis, "navigator", { value: { onLine: true } });

const sync = await import("../src/lib/sync");

const idea = { id: 7, title: "T", content: "C", createdAt: 0, updatedAt: 0 };
const signedOut = () => Response.json({}, { status: 401 });
const signedIn = (method: string) =>
	method === "DELETE"
		? new Response(null, { status: 204 })
		: Response.json(method === "GET" ? [idea] : idea);

beforeEach(() => {
	localIdeas = new Map();
	pending = [];
});

test("an idea created while signed out is kept, then synced", async () => {
	respond = signedOut;
	const created = await sync.createIdeaOfflineFirst({
		title: "T",
		content: "C",
	});
	expect(created.id).toBeLessThan(0);
	expect(await sync.fetchAndCacheIdeas()).toHaveLength(1);
	expect(await sync.syncToRemote()).toEqual({ success: false, synced: 0 });
	expect(pending).toHaveLength(1);
	expect(localIdeas.size).toBe(1);

	respond = signedIn;
	expect(await sync.syncToRemote()).toEqual({ success: true, synced: 1 });
	expect(pending).toHaveLength(0);
	expect([...localIdeas.keys()]).toEqual([7]);
});

test("deletes and archives are queued while signed out", async () => {
	respond = signedOut;
	localIdeas.set(7, idea);
	await sync.archiveIdeaOfflineFirst(7);
	await sync.deleteIdeaOfflineFirst(7);
	expect(pending.map((change) => change.type)).toEqual(["update", "delete"]);
});

test("server errors are reported, not queued, to avoid duplicates", async () => {
	respond = () => Response.json({}, { status: 500 });
	expect(
		sync.createIdeaOfflineFirst({ title: "T", content: "C" }),
	).rejects.toThrow();
	expect(pending).toHaveLength(0);
});
