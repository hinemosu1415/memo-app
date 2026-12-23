import { cors } from "hono/cors";
import { createDb } from "./db";
import { factory } from "./factory";
import { D1MemoRepository } from "./infrastructure/repository/d1/memo";
import { memoRoute } from "./routes/memo";

const app = factory.createApp();

app.use("/api/*", cors({ origin: (_origin, c) => c.env.CLIENT_ORIGIN }));

app.use("*", async (c, next) => {
	c.set("MemoRepository", new D1MemoRepository(createDb(c.env.DB)));
	await next();
});

app.route("/api/memos", memoRoute);

export default app;
