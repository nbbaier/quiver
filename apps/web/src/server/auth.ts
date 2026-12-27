import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "quiver_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const FAILED_LOGIN_DELAY_MS = 1000;

/**
 * Read the auth settings, refusing to run with missing or weak ones.
 *
 * Serverless functions have no shared state for rate limiting, so a long
 * password is what makes guessing impractical.
 */
function getConfig() {
	const password = process.env.QUIVER_PASSWORD ?? "";
	const secret = process.env.SESSION_SECRET ?? "";
	if (password.length < 16 || secret.length < 32) {
		throw new Error(
			"QUIVER_PASSWORD (16+ characters) and SESSION_SECRET (32+ characters) must be set",
		);
	}
	return { password, secret };
}

function safeEqual(a: string, b: string): boolean {
	const hash = (value: string) => createHash("sha256").update(value).digest();
	return timingSafeEqual(hash(a), hash(b));
}

/** The password is part of the signature, so changing it signs everyone out. */
function sign(expires: string): string {
	const { password, secret } = getConfig();
	return createHmac("sha256", secret)
		.update(JSON.stringify([expires, password]))
		.digest("base64url");
}

export function isAuthenticated(
	cookieHeader: string | null | undefined,
): boolean {
	getConfig();
	const session = cookieHeader
		?.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${COOKIE_NAME}=`))
		?.slice(COOKIE_NAME.length + 1);
	if (!session) return false;

	const [expires, signature] = session.split(".");
	if (!expires || !signature || !safeEqual(signature, sign(expires))) {
		return false;
	}
	return Number(expires) > Date.now();
}

/** POST /api/session: exchange the password for a signed session cookie. */
export async function createSession(request: Request): Promise<Response> {
	try {
		const { password: expected } = getConfig();
		const body = await request.json().catch(() => null);
		const password = body?.password;

		if (typeof password !== "string" || !safeEqual(password, expected)) {
			await new Promise((resolve) =>
				setTimeout(resolve, FAILED_LOGIN_DELAY_MS),
			);
			return Response.json({ error: "Incorrect password" }, { status: 401 });
		}

		const expires = String(Date.now() + MAX_AGE_SECONDS * 1000);
		const isLocal = new URL(request.url).hostname === "localhost";
		const cookie = [
			`${COOKIE_NAME}=${expires}.${sign(expires)}`,
			"HttpOnly",
			"SameSite=Strict",
			"Path=/api",
			`Max-Age=${MAX_AGE_SECONDS}`,
			// Safari rejects Secure cookies on http://localhost
			...(isLocal ? [] : ["Secure"]),
		].join("; ");
		return new Response(null, {
			status: 204,
			headers: { "Set-Cookie": cookie },
		});
	} catch (error) {
		console.error("Failed to create session:", error);
		return Response.json({ error: "Internal server error" }, { status: 500 });
	}
}
