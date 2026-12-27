import { eq } from "drizzle-orm";
import { db } from "./db";
import { ideas } from "./schema";

async function testDatabase() {
	console.log("Testing database connection...\n");

	// Create a test idea
	console.log("Creating test idea...");
	const [testIdea] = await db
		.insert(ideas)
		.values({
			title: "Test Idea",
			content: "This is a test to verify the database connection works.",
			tags: ["test"],
		})
		.returning();
	console.log("Created:", testIdea);

	// Read it back
	console.log("\nFetching all ideas...");
	const allIdeas = await db.select().from(ideas);
	console.log(`Found ${allIdeas.length} idea(s)`);

	// Clean up
	console.log("\nCleaning up test data...");
	await db.delete(ideas).where(eq(ideas.id, testIdea.id));
	console.log("Test idea deleted");

	console.log("\n✓ Database connection working!");
}

testDatabase().catch(console.error);
