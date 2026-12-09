export type Memo = {
	id: number;
	text: string;
};

export interface IMemoRepository {
	getMemos: () => Promise<Memo[]>;
	createMemo: (text: string) => Promise<void>;
	deleteMemo: (id: number) => Promise<boolean>;
}
