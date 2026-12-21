import { defineConfig } from "drizzle-kit";

export default defineConfig({
	dialect: "sqlite",
	schema: "./db/schema.ts",
	out: "./drizzle",
	dbCredentials: {
		url: process.env.MEMO_DB_PATH ?? "./data/app.sqlite",
	},
});
