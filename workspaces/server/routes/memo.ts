import { vValidator } from "@hono/valibot-validator";
import * as v from "valibot";
import { factory } from "../factory";

const createMemoSchema = v.object({
	text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
});

const memoIdSchema = v.object({
	id: v.pipe(
		v.string(),
		v.transform(Number),
		v.check((id) => Number.isSafeInteger(id) && id > 0),
	),
});

const app = factory.createApp();

export const memoRoute = app
	.get("/", async (c) => {
		const memos = await c.var.MemoRepository.getMemos();
		return c.json(memos);
	})
	.post(
		"/",
		vValidator("json", createMemoSchema, (result, c) => {
			if (!result.success) {
				return c.json({ error: "メモは1〜200文字で入力してください" }, 400);
			}
		}),
		async (c) => {
			const { text } = c.req.valid("json");
			await c.var.MemoRepository.createMemo(text);
			return c.body(null, 201);
		},
	)
	.delete(
		"/:id",
		vValidator("param", memoIdSchema, (result, c) => {
			if (!result.success) {
				return c.json({ error: "不正なIDです" }, 400);
			}
		}),
		async (c) => {
			const { id } = c.req.valid("param");
			const deleted = await c.var.MemoRepository.deleteMemo(id);
			if (!deleted) {
				return c.json({ error: "メモが見つかりません" }, 404);
			}
			return c.body(null, 204);
		},
	);
