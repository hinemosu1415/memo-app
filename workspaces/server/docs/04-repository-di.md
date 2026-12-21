# Repository・Hono Context・ジェネリクス

フォームに「牛乳を買う」と入力して追加すると、一覧の先頭に新しいメモが表示されます。ところが、サーバーの作成処理を読むと、戻り値は `Promise<void>` です。

**作成したメモを返していないのに、Reactはどこから新しいメモのIDと本文を取得するのでしょうか。**

## 1. 追加ボタンを押すと、何が送られるか

Node.js 22.13以上とpnpmを用意し、リポジトリのルートで起動します。

```bash
pnpm install
pnpm dev
```

[開発画面](http://localhost:5173)を開き、開発者ツールの「Network」で `memos` に絞り込みます。初回読み込みの記録を消してから、メモを1件追加してください。

| 順番 | Reactからのリクエスト | Honoからのレスポンス |
| --- | --- | --- |
| ① 保存 | `POST /api/memos` に `{"text":"牛乳を買う"}` を送信 | `201 Created`、本文なし |
| ② 一覧の再取得 | `GET /api/memos` | `200 OK`、IDを含むメモの配列 |

開発中は、[Viteのプロキシ設定](./vite.config.ts#L6-L11)がポート5173に届いた `/api` へのリクエストを、ポート3001のHonoに転送します。

[client/main.tsx のフォーム](./workspaces/client/main.tsx#L20-L26)から呼ばれる `addMemo` は、状態管理とAPI通信をまとめたカスタムフック `useMemos` の中にあります。まず、①の送信部分を読みます。

[client/use-memos.ts 27〜37行](./workspaces/client/use-memos.ts#L27-L37) より抜粋

```ts
const response = await fetch("/api/memos", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text }),
});
if (!response.ok) throw new Error("メモを追加できませんでした");
```

`JSON.stringify({ text })` で送るのは本文だけです。では、この文字列を受け取ったHonoは、どのようにSQLiteへ保存するのでしょうか。

## 2. ルートから保存処理をたどる

[server/routes/memo.ts 31〜35行](./workspaces/server/routes/memo.ts#L31-L35) のPOSTハンドラーには、次の呼び出しがあります。

```ts
await c.var.MemoRepository.createMemo(text);
```

この1行には、二つの疑問があります。**どんな引数で呼べるのか**は型定義を、**実際に何が動くのか**はクラスの実装を読むと分かります。

### interfaceで操作を定義する

[server/repository/memo.ts 1〜10行](./workspaces/server/repository/memo.ts#L1-L10)

```ts
export type Memo = {
  id: number;
  text: string;
};

export interface IMemoRepository {
  getMemos: () => Promise<Memo[]>;
  createMemo: (text: string) => Promise<void>;
  deleteMemo: (id: number) => Promise<boolean>;
}
```

`Memo` はメモ1件の形を表します。`IMemoRepository` は、メモを扱うために必要な操作と、その引数・戻り値を定めたインターフェースです。

`Promise<T>` の `T` は、処理が成功したときに得られる値の型です。`await` すると、成功時にはその値を取得でき、失敗時には例外が発生します。

| 操作 | 呼び出した直後の型 | `await` 後にルートが利用するもの |
| --- | --- | --- |
| `getMemos()` | `Promise<Memo[]>` | 一覧として返すメモの配列 |
| `createMemo(text)` | `Promise<void>` | 保存の完了を待つ。返り値は使わない |
| `deleteMemo(id)` | `Promise<boolean>` | 削除できたかを示す真偽値 |

### implementsで実装を確認する

[server/infrastructure/repository/sqlite/memo.ts 6〜21行](./workspaces/server/infrastructure/repository/sqlite/memo.ts#L6-L21)

```ts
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
```

`implements IMemoRepository` を付けると、TypeScriptが3つのメソッドの有無と型を検査します。例えば、クラスから `deleteMemo` を削ると、インターフェースが要求する操作が足りないため、型エラーになります。

コンストラクターで受け取ったDrizzleのDBクライアントを `this.client` に保持し、3つのメソッドで使います。

このクラスの役割がよく分かるのは削除処理です。SQLiteの実行結果には変更された行数が入っています。クラスはそれを `result.changes > 0` で真偽値に変換し、ルートはその値で成功の `204` と対象がない場合の `404` を選びます。

このように、データの読み書きをまとめ、アプリが必要とする操作として提供する部分を **Repository** と呼びます。ルート側は、SQLiteが変更行数をどのプロパティに格納するかを知る必要がありません。

## 3. HonoのContextにRepositoryを渡す

ルートには `new SqliteMemoRepository(db)` がありません。それでも `c.var.MemoRepository` を使える仕組みを、型・生成・受け渡しの順に確認します。

### Contextで扱う型を決める

[server/factory.ts 1〜10行](./workspaces/server/factory.ts#L1-L10)

```ts
import { createFactory } from "hono/factory";
import type { IMemoRepository } from "./repository/memo";

type HonoEnv = {
  Variables: {
    MemoRepository: IMemoRepository;
  };
};

export const factory = createFactory<HonoEnv>();
```

HonoのContext（`c`）は、1件のリクエストを処理する間、ミドルウェアとハンドラーが情報を共有するためのオブジェクトです。

`Variables` の `MemoRepository: IMemoRepository` は、`MemoRepository` という名前で扱う値の型を指定します。サーバー本体と[メモのルーター](./workspaces/server/routes/memo.ts#L17)はどちらも `factory.createApp()` を使うため、同じ型定義が適用されます。

### インスタンスを生成し、Contextに設定する

[server/index.ts 7〜15行](./workspaces/server/index.ts#L7-L15)

```ts
const memoRepository = new SqliteMemoRepository(db);
const app = factory.createApp();

app.use("*", async (c, next) => {
  c.set("MemoRepository", memoRepository);
  await next();
});

app.route("/api/memos", memoRoute);
```

| 実行するタイミング | 処理 |
| --- | --- |
| サーバー起動時に1回 | `new SqliteMemoRepository(db)` で実体を作り、`app.use` と `app.route` で処理を登録する |
| リクエストごと | 共通ミドルウェアが、そのリクエストの `c` に `c.set` で既存の実体を設定する |
| `await next()` の先 | 後続の検証やルート処理が実行され、ハンドラーが `c.var.MemoRepository` を参照する |

`app.route("/api/memos", memoRoute)` は、ルーター内の `"/"` を `/api/memos` に、`"/:id"` を `/api/memos/:id` に対応させます。

**POSTとGETのContextは別々ですが、そこに設定されるRepositoryは同じインスタンスです。** `new` がミドルウェアの外にあることを確認してください。

ルートが必要とするRepositoryを外部の `index.ts` で用意して渡す仕組みが、依存性の注入（DI）です。型と実体の関係を整理すると、次のようになります。

```text
型を確認するとき
  routes/memo.ts → factory.ts → IMemoRepository
  SqliteMemoRepository は implements で同じ型に従う

リクエストを処理するとき
  c.var.MemoRepository.createMemo(text)
    → SqliteMemoRepository の createMemo(text)
    → Drizzle → SQLite
```

もし `c.set` の行だけを削っても、`HonoEnv` の型定義は残ります。TypeScript上はメソッドを参照できても、実行時にはRepositoryが未設定のため、呼び出しに失敗します。

## 4. 送られてきた本文を検証する

`createMemo(text: string)` の引数には `string` と書いてあります。では、外部から `{"text":123}` が送られてきた場合、どこで気づけるでしょうか。

[server/routes/memo.ts 1〜15行](./workspaces/server/routes/memo.ts#L1-L15) より抜粋

```ts
const createMemoSchema = v.object({
  text: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
});
```

POSTでは、`vValidator` がこのValibotのスキーマを使ってJSONを検証します。`v.pipe` は左から順に処理するため、文字列かどうかを確認し、前後の空白を除いてから長さを判定します。

| 受信した `text` | 検証結果 | 後続の処理 |
| --- | --- | --- |
| `"  牛乳を買う  "` | `"牛乳を買う"` | 空白を除いた本文で保存 |
| `"   "` | 空白を除くと0文字 | `400` で終了 |
| `123` | 文字列ではない | `400` で終了 |

[POSTハンドラー](./workspaces/server/routes/memo.ts#L24-L35)は `c.req.valid("json")` から検証済みの本文を取得し、`createMemo(text)` に渡します。検証に失敗したとき、INSERTは実行されません。

Reactの `if (!text.trim()) return;` は空白だけの送信を防ぎます。ただし、APIはフォームを経由せずに呼ぶこともできます。サーバー側で検証する理由はここにあります。

## 5. Drizzleが実行するSQLを読む

### テーブルと列の対応

[server/db/schema.ts 3〜6行](./workspaces/server/db/schema.ts#L3-L6)

```ts
export const memos = sqliteTable("memos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  text: text("text").notNull(),
});
```

`text: text("text").notNull()` には `text` が3回出てきます。

| 記述 | 意味 |
| --- | --- |
| 左端の `text:` | TypeScriptで `memos.text` と参照するためのプロパティ名 |
| 関数の `text(...)` | SQLiteのTEXT列を定義するDrizzleの関数 |
| 引数の `"text"` | SQLite上のカラム名 |

`notNull()` はSQLの `NULL` を禁止します。空文字列 `""` は文字列なので、この制約だけでは防げません。第4章の `v.minLength(1)` がここで効いてきます。

### 1件保存する

第2章の `createMemo` が実行する処理を、生成されるSQLと並べます。

```ts
this.client.insert(memos).values({ text }).run();
```

```sql
insert into "memos" ("id", "text") values (null, ?)
```

`?` には検証後の値 `"牛乳を買う"` が別途渡されます。`id` は整数の主キーで自動採番されるため、ReactからIDを送る必要はありません。

`createMemo` は `.run()` の結果を返さずに終了し、ルートは保存完了後に本文なしの `201` を返します。ここまでで、データベースには新しい行があり、Reactの一覧はまだ更新されていません。

> **補足**　この構成では、Drizzleが使う `better-sqlite3` の `.run()` と `.all()` は同期処理です。Repositoryのメソッドは `async` なので、呼び出し側には `Promise` を返します。

## 6. 一覧を取り直してReactに表示する

### GETでIDを受け取る

[client/use-memos.ts 39〜42行](./workspaces/client/use-memos.ts#L39-L42) に戻り、POST成功後の処理を読みます。

```ts
setText("");
const listResponse = await fetch("/api/memos");
if (!listResponse.ok) throw new Error("メモを読み込めませんでした");
setMemos((await listResponse.json()) as Memo[]);
```

`setText("")` で入力欄を空にし、次の `fetch` で一覧を取得します。HTTPメソッドの指定がないため、このリクエストはGETです。

[GETハンドラー](./workspaces/server/routes/memo.ts#L19-L22)は `await c.var.MemoRepository.getMemos()` で配列を受け取り、`c.json(memos)` で返します。`getMemos` が実行するSQLは次のとおりです。

```sql
select "id", "text" from "memos" order by "memos"."id" desc
```

例えば、既存のメモが1件あり、新しいメモにIDとして2が割り当てられたとします。`id` の降順で取得するので、レスポンスは次のようになります。

```json
[
  { "id": 2, "text": "牛乳を買う" },
  { "id": 1, "text": "図書館に行く" }
]
```

この配列を `setMemos` に渡すと、[Appの一覧部分](./workspaces/client/main.tsx#L31-L35)が再レンダリングされ、`memos.map(...)` で新しいメモが先頭に表示されます。

### ジェネリクスで何の型が決まるか

ジェネリクスは、型の一部を利用時に指定できる仕組みです。`Promise<T>` のように定義側が用意する `T` を**型パラメーター**、`Promise<Memo[]>` のように利用側が渡す `Memo[]` を**型引数**と呼びます。

| このアプリのコード | 型引数 | 決まること |
| --- | --- | --- |
| `createFactory<HonoEnv>()` | `HonoEnv` | Contextで扱う変数の名前と型 |
| `Promise<Memo[]>` | `Memo[]` | 成功時に `await` で得られる配列の型 |
| `useState<Memo[]>([])` | `Memo[]` | Reactの状態に保持する配列の型 |

[client/use-memos.ts 8〜10行](./workspaces/client/use-memos.ts#L8-L10) の `useState<Memo[]>([])` では、丸括弧の `[]` が初期値で、山括弧の `Memo[]` が今後どんな要素を入れるかを示します。入力欄の `useState("")` では、初期値から `string` と推論できます。

一方、`(await listResponse.json()) as Memo[]` の `as` は**型アサーション**です。クライアントとサーバーはそれぞれ独立に `Memo` 型を定義しています。仮にサーバーが `text` の代わりに `body` を返しても、`as Memo[]` はその違いを検出せず、プロパティ名も変換しません。

## 確認問題　削除ボタンを押したらどうなるか

追加と同じ要領で、[削除ボタン](./workspaces/client/main.tsx#L35) → [removeMemo](./workspaces/client/use-memos.ts#L48-L59) → [DELETEハンドラー](./workspaces/server/routes/memo.ts#L37-L52) → [deleteMemo](./workspaces/server/infrastructure/repository/sqlite/memo.ts#L17-L20) をたどってください。

1. `DELETE /api/memos/2` の `2` は、どこで文字列から数値に変わりますか。
2. IDが2の行がすでに削除されていた場合、何を根拠に `404` を返しますか。
3. 削除に成功すると `204` が返ります。画面から該当するメモが消えるのはいつですか。

### 解答

1. サーバーの `memoIdSchema` が `v.transform(Number)` で数値に変換し、正の安全な整数かを確認します。不正なIDは `400` になります。
2. `delete from "memos" where "memos"."id" = ?` の変更行数が0件なので、Repositoryが `false` を返し、ルートが `404` を選びます。
3. 削除後のGETで一覧を再取得し、`setMemos` で状態を更新したときです。削除が成功しても、続くGETが失敗すると画面には古い一覧が残ります。

---

パスはリポジトリ直下を基準とし、本文では `workspaces/` を省略しています。行番号と生成SQLは添付のコード調査時点のものです。入力例とレスポンス例は説明用です。
