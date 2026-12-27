import { apiFetch } from "./api";
import type { Idea, NewIdea } from "./schema";

/** JSON has no date type, so timestamps arrive as strings. */
function parseIdea(idea: Idea): Idea {
	return {
		...idea,
		createdAt: new Date(idea.createdAt),
		updatedAt: new Date(idea.updatedAt),
	};
}

/**
 * Fetch all ideas, newest first.
 */
export async function getAllIdeas(): Promise<Idea[]> {
	const response = await apiFetch("/api/ideas");
	const ideas: Idea[] = await response.json();
	return ideas.map(parseIdea);
}

/**
 * Create a new idea.
 * Returns the created idea with its generated ID.
 */
export async function createIdea(data: NewIdea): Promise<Idea> {
	const response = await apiFetch("/api/ideas", "POST", data);
	return parseIdea(await response.json());
}

/**
 * Update an existing idea.
 * Returns undefined if it no longer exists.
 */
export async function updateIdea(
	id: number,
	data: Partial<NewIdea>,
): Promise<Idea | undefined> {
	const response = await apiFetch(`/api/ideas/${id}`, "PATCH", data);
	const updated: Idea | null = await response.json();
	return updated ? parseIdea(updated) : undefined;
}

/**
 * Permanently delete an idea.
 * Consider using archiveIdea for soft delete instead.
 */
export async function deleteIdea(id: number): Promise<void> {
	await apiFetch(`/api/ideas/${id}`, "DELETE");
}

/**
 * Archive an idea (soft delete).
 * Archived ideas can be restored; deleted ones cannot.
 */
export async function archiveIdea(id: number): Promise<Idea | undefined> {
	return updateIdea(id, { archived: true });
}
