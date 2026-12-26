import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * The subset of Vercel's Node.js request/response helpers used in `api/`.
 *
 * Vercel's runtime adds these at deploy time, so only the types are needed here.
 */
export interface VercelRequest<Body = unknown> extends IncomingMessage {
	query: Partial<Record<string, string | string[]>>;
	body: Body;
}

export interface VercelResponse extends ServerResponse {
	status(statusCode: number): VercelResponse;
	json(body: unknown): VercelResponse;
}
