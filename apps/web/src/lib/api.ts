/** Fired on `window` when the API rejects a request for lack of a session. */
export const SIGN_IN_REQUIRED_EVENT = "quiver:sign-in-required";

export class UnauthorizedError extends Error {
	constructor() {
		super("Sign in required");
	}
}

/** Call the API with an optional JSON body, throwing on any failure. */
export async function apiFetch(
	path: string,
	method = "GET",
	body?: unknown,
): Promise<Response> {
	const response = await fetch(path, {
		method,
		...(body !== undefined && {
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
	});
	if (response.status === 401) {
		window.dispatchEvent(new Event(SIGN_IN_REQUIRED_EVENT));
		throw new UnauthorizedError();
	}
	if (!response.ok) {
		throw new Error(`${method} ${path} failed (${response.status})`);
	}
	return response;
}

/** Sign in. Returns false if the password is wrong. */
export async function signIn(password: string): Promise<boolean> {
	try {
		await apiFetch("/api/session", "POST", { password });
		return true;
	} catch (error) {
		if (error instanceof UnauthorizedError) return false;
		throw error;
	}
}
