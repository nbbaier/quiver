import { streamText } from "ai";
import { Hono } from "hono";
import { serve } from "inngest/hono";
import { anthropic, systemPrompt, userPrompt } from "../lib/ai.js";
import { inngest } from "../lib/inngest";
import { functions } from "../lib/inngest-functions";
import { createSession, isAuthenticated } from "../server/auth";
import {
	createIdea,
	deleteIdea,
	listIdeas,
	updateIdea,
} from "../server/ideas";

const app = new Hono();

// The same handlers Vercel serves from api/
app.post("/api/session", (c) => createSession(c.req.raw));
app.get("/api/ideas", (c) => listIdeas(c.req.raw));
app.post("/api/ideas", (c) => createIdea(c.req.raw));
app.patch("/api/ideas/:id", (c) => updateIdea(c.req.raw));
app.delete("/api/ideas/:id", (c) => deleteIdea(c.req.raw));

app.use("/api/brainstorm/*", async (c, next) => {
	if (!isAuthenticated(c.req.header("cookie"))) {
		return c.json({ error: "Sign in required" }, 401);
	}
	await next();
});

app.on(
	["GET", "POST", "PUT"],
	"/api/inngest",
	serve({ client: inngest, functions }),
);

/**
 * Start a brainstorm via Inngest.
 *
 * Instead of calling Claude directly, we send an event to Inngest.
 * This returns immediately—the actual work happens in the background.
 */
app.post("/api/brainstorm", async (c) => {
	const { ideaId, idea, context } = await c.req.json();

	// Initialize as pending so polling knows it's in progress
	brainstormResults.set(ideaId, {
		status: "pending",
	});

	// Send event to Inngest (returns immediately)
	await inngest.send({
		name: "idea/brainstorm",
		data: {
			ideaId,
			title: idea.title,
			content: idea.content,
			context,
		},
	});

	// Return immediately—brainstorm runs in background
	return c.json({
		status: "started",
		message: "Brainstorm started. Poll /api/brainstorm/:id for results.",
	});
});

const brainstormResults = new Map<
	number,
	{
		status: "pending" | "completed" | "failed";
		result?: string;
		error?: string;
	}
>();

/**
 * Event handler for brainstorm completion.
 *
 * When Inngest finishes a brainstorm, it sends a completion event.
 * We listen for this and store the result.
 */
app.post("/api/inngest/webhook", async (c) => {
	const event = await c.req.json();

	console.log("[Webhook] Received event:", event.name, event.data);

	if (event.name === "idea/brainstorm.completed") {
		brainstormResults.set(event.data.ideaId, {
			status: "completed",
			result: event.data.result,
		});
		console.log(
			`[Webhook] Stored completed result for ideaId: ${event.data.ideaId}`,
		);
	} else if (event.name === "idea/brainstorm.failed") {
		brainstormResults.set(event.data.ideaId, {
			status: "failed",
			error: event.data.error,
		});
		console.log(
			`[Webhook] Stored failed result for ideaId: ${event.data.ideaId}`,
		);
	}

	return c.json({ received: true });
});

/**
 * Poll for brainstorm results.
 *
 * The frontend calls this repeatedly until the brainstorm completes.
 */
app.get("/api/brainstorm/:id", async (c) => {
	const ideaId = parseInt(c.req.param("id"));
	const result = brainstormResults.get(ideaId);

	if (!result) {
		return c.json({ status: "pending" });
	}

	// Clean up after returning completed result
	if (result.status !== "pending") {
		brainstormResults.delete(ideaId);
	}

	return c.json(result);
});

app.post("/api/brainstorm/stream", async (c) => {
	const { idea, context } = await c.req.json();

	console.log("[Server] Brainstorm request received", { idea, context });

	// Create the streaming response
	const result = streamText({
		model: anthropic("claude-haiku-4-5-20251001"),
		system: systemPrompt,
		prompt: userPrompt(idea.title, idea.content, context),
	});

	console.log("[Server] streamText result created");

	// Return the streaming response with explicit headers
	const streamResponse = result.toTextStreamResponse();

	console.log("[Server] Response created", {
		originalHeaders: Object.fromEntries(streamResponse.headers.entries()),
		hasBody: !!streamResponse.body,
	});

	// Ensure proper streaming headers are set
	return new Response(streamResponse.body, {
		status: streamResponse.status,
		statusText: streamResponse.statusText,
		headers: {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-cache",
			Connection: "keep-alive",
			"X-Accel-Buffering": "no", // Disable nginx buffering if present
			...Object.fromEntries(streamResponse.headers.entries()),
		},
	});
});

export default app;
