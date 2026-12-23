import { createFactory } from "hono/factory";
import type { IMemoRepository } from "./repository/memo";

type HonoEnv = {
	Bindings: {
		DB: D1Database;
		CLIENT_ORIGIN: string;
	};
	Variables: {
		MemoRepository: IMemoRepository;
	};
};

export const factory = createFactory<HonoEnv>();
