import { desc, eq } from "drizzle-orm";
import type { db } from "../../../db";
import { memos } from "../../../db/schema";
import type { IMemoRepository, Memo } from "../../../repository/memo";

export class SqliteMemoRepository implements IMemoRepository {
	constructor(private readonly client: typeof db) {}

	async getMemos(): Promise<Memo[]> {
		return this.client.select().from(memos).orderBy(desc(memos.id)).all();
	}

	async createMemo(text: string): Promise<void> {
		this.client.insert(memos).values({ text }).run();
	}

	async deleteMemo(id: number): Promise<boolean> {
		const result = this.client.delete(memos).where(eq(memos.id, id)).run();
		return result.changes > 0;
	}
}
