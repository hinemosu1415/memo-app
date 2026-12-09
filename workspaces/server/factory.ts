import { createFactory } from "hono/factory";
import type { IMemoRepository } from "./repository/memo";

type HonoEnv = {
	Variables: {
		MemoRepository: IMemoRepository;
	};
};

export const factory = createFactory<HonoEnv>();
