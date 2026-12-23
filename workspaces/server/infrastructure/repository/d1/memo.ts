import { desc, eq } from "drizzle-orm";
import type { Db } from "../../../db";
import { memos } from "../../../db/schema";
import type { IMemoRepository, Memo } from "../../../repository/memo";

export class D1MemoRepository implements IMemoRepository {
	constructor(private readonly client: Db) {}

	async getMemos(): Promise<Memo[]> {
		return this.client.select().from(memos).orderBy(desc(memos.id)).all();
	}

	async createMemo(text: string): Promise<void> {
		await this.client.insert(memos).values({ text }).run();
	}

	async deleteMemo(id: number): Promise<boolean> {
		const result = await this.client.delete(memos).where(eq(memos.id, id)).run();
		return result.meta.changes > 0;
	}
}
