import { serve } from "@hono/node-server";
import { db } from "./db";
import { factory } from "./factory";
import { SqliteMemoRepository } from "./infrastructure/repository/sqlite/memo";
import { memoRoute } from "./routes/memo";

const memoRepository = new SqliteMemoRepository(db);
const app = factory.createApp();

app.use("*", async (c, next) => {
	c.set("MemoRepository", memoRepository);
	await next();
});

app.route("/api/memos", memoRoute);

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port, hostname: "localhost" });
console.log(`Hono: http://localhost:${port}`);
