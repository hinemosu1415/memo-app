# Cloudflare WorkersとD1でメモアプリを動かす

## 0. はじめに

メモを保存するとき、Honoはどのデータベースを使うかを、どこで判断しているのでしょうか？

今回は、まず `wrangler.json` と `drizzle.config.ts` を読み、テーブルを用意する手順と、Honoが `c.env.DB` からD1を利用する仕組みを確認します。

その後、実際にメモを1件追加し、ブラウザからHonoにリクエストが届くまでの流れを追います。

## 1. Cloudflare Workersとは

**Cloudflare Workers** は、Cloudflareの実行環境でリクエストを処理したり、HTMLやJavaScriptなどの静的ファイルを配信したりできるサービスです。今回のmemo-appでは、画面配信用とAPI用に2つのWorkerを用意しています。

| Worker名 | 役割 | 設定ファイル |
| --- | --- | --- |
| `memo-app-client` | Reactの画面に必要なHTML・JS・CSSを配信する | `client/wrangler.json` |
| `memo-app-server` | HonoでAPIリクエストを処理し、D1を読み書きする | `server/wrangler.json` |

**Cloudflare D1** は、SQLiteのSQLを利用できるCloudflareのデータベースです。開発中はPC上に用意したローカルD1を使います。

前回のモノレポの講義では、`package.json` を分けて、依存関係やコマンドをパッケージごとに管理しました。今回は、それぞれの `wrangler.json` に別のWorker名を指定し、**画面とAPIを個別にデプロイできる構成**にしています。パッケージの数だけでWorkerの数が決まるわけではありません。

以降、ファイル名の先頭の `workspaces/` は省略します。コマンドはリポジトリのルートで実行してください。

### 1.1 今回使用するパッケージ

今回のCloudflareへの移行に伴い、clientとserverの `package.json` の依存関係も変更しました。主なパッケージを確認しておきましょう。太字は今回追加したパッケージです。

**client（`client/package.json`）**

| パッケージ | 役割 |
| --- | --- |
| `react`、`react-dom` | Reactのコンポーネントをブラウザで表示する |
| `vite`、`@vitejs/plugin-react` | Reactの開発サーバーの起動とビルドを行う |
| **`@cloudflare/vite-plugin`** | ViteにCloudflare Workers向けの開発・ビルド処理を組み込む |
| **`wrangler`** | ビルドした静的ファイルをCloudflare Workersにデプロイする |

**server（`server/package.json`）**

| パッケージ | 役割 |
| --- | --- |
| `hono` | Workers上でHTTPリクエストを受け取り、APIの処理を行う |
| `drizzle-orm` | アプリの実行時にD1を操作する。D1用の `drizzle-orm/d1` もこのパッケージに含まれる |
| `drizzle-kit` | テーブル定義からマイグレーション用のSQLを生成する |
| **`wrangler`** | Workerをローカルで起動・デプロイし、D1にマイグレーション用のSQLを適用する |
| **`@cloudflare/workers-types`** | `D1Database` などのWorkersの型をTypeScriptに提供する |

serverでは従来の `@hono/node-server`、`better-sqlite3`、`tsx` を直接依存から削除しました。Node.js上でHonoを起動しSQLiteファイルを操作する構成から、WranglerでWorkerを起動し、実行環境から渡されるD1を操作する構成に変わったためです。

D1自体はnpmのライブラリではなく、Cloudflareが提供するデータベースサービスです。

新しく同様の構成を作る場合、Cloudflare・DB関連のパッケージは次のように追加できます。

```bash
# client
pnpm --filter @memo-app/client add -D @cloudflare/vite-plugin wrangler

# server
pnpm --filter @memo-app/server add drizzle-orm
pnpm --filter @memo-app/server add -D drizzle-kit wrangler @cloudflare/workers-types
```

今回のmemo-appにはこれらが登録済みなので、追加コマンドを実行する必要はありません。第4章の `pnpm install` でまとめてインストールできます。


## 2. wrangler.jsonとdrizzle.config.tsの初期設定

WranglerはCloudflare WorkersやD1を扱うコマンドラインツールです。Wranglerの設定は `wrangler.json` に、Drizzle KitのSQL生成に関する設定は `drizzle.config.ts` に記述します。特に、SQLの生成（Drizzle Kit）、SQLの適用（Wrangler）、アプリからのデータ操作（Drizzle ORM）の違いを意識して読み進めてください。

### 2.1 clientで配信するファイルを設定する

`client/wrangler.json`

```json
{
  "name": "memo-app-client",
  "compatibility_date": "2026-12-21",
  "assets": {
    "not_found_handling": "single-page-application"
  }
}
```

`assets` は静的ファイルの配信に関する設定です。`not_found_handling` に `single-page-application` を指定すると、ページ遷移先に該当するファイルがない場合に `index.html` を返します。

今回のclientには、Workerで実行するプログラムの入口を指定する `main` がありません。ReactのJavaScriptを受け取って実行するのはブラウザです。

ここにはD1の設定もありません。メモの保存を担当するのは、次のserver側のWorkerです。

### 2.2 serverでHonoの入口とD1を設定する

`server/wrangler.json`

```json
{
  "name": "memo-app-server",
  "main": "index.ts",
  "compatibility_date": "2026-12-21",
  "dev": {
    "port": 3001
  },
  "vars": {
    "CLIENT_ORIGIN": "http://localhost:5173"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "memo-app-local",
      "database_id": "dev",
      "migrations_dir": "drizzle"
    }
  ]
}
```

| 項目 | 何を決めるか |
| --- | --- |
| `name` | Cloudflare上でWorkerを識別する名前。pnpmのパッケージ名 `@memo-app/server` とは別に指定します。 |
| `main` | Workerの入口です。`wrangler.json` のあるディレクトリを基準に `index.ts` を探します。 |
| `compatibility_date` | どの日付までの互換性に関する変更をWorkerに適用するかを指定します。 |
| `dev.port` | `wrangler dev` の待ち受けポートです。第5章で扱うViteのプロキシの転送先と合わせます。 |
| `vars` | Workerに渡す設定値を定義します。今回は画面のオリジンを `CLIENT_ORIGIN` という名前で渡します。 |
| `d1_databases` | このWorkerから利用するD1を配列で指定します。今回は1つだけ登録しています。 |

`d1_databases` の中にある4項目を、もう少し詳しく見てみましょう。

| 項目 | 今回の値 | 使い道 |
| --- | --- | --- |
| `binding` | `"DB"` | WorkerのコードがD1を参照するときの名前です。Honoでは `c.env.DB` と書きます。 |
| `database_name` | `"memo-app-local"` | データベースに付けた名前です。テーブル名の `memos` とは区別してください。 |
| `database_id` | `"dev"` | 今回のローカル開発用の仮の値です。リモートD1を使う場合はCloudflareが発行したIDを指定します。 |
| `migrations_dir` | `"drizzle"` | Wranglerがテーブル作成や変更のためのSQLファイルを探すディレクトリです。 |

**ローカルD1を選んでいるのはどの設定でしょうか？**　今回の `db:migrate` では、コマンドの `--local` が適用先を指定します。`"dev"` という文字列やデータベース名の `-local` に、適用先を切り替える機能はありません。

### 2.3 Workerの入口を確認する

以前はNode.js上で `serve(...)` を呼び出し、アプリ側でHTTPサーバーを起動していました。現在の `server/index.ts` は、最後にHonoアプリを次のようにエクスポートします。

```ts
export default app;
```

Workersの実行環境がリクエストを受け取り、Honoアプリの `fetch` ハンドラーを呼び出します。

### 2.4 Drizzleでテーブルを定義する

D1の中に作成するテーブルを定義します。

`server/db/schema.ts` より抜粋

```ts
export const memos = sqliteTable("memos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  text: text("text").notNull(),
});
```

D1はSQLiteのSQLに対応しているため、以前と同じ `sqliteTable` を使えます。この定義では、`memos` テーブルに自動採番される主キー `id` と、`NULL` を許可しない `text` を用意します。

このファイルを保存するだけでは、D1のテーブルは作成・変更されません。では、Drizzle Kitはどのファイルを読み込み、どこにSQLを出力するのでしょうか？

### 2.5 drizzle.config.tsでSQLの生成方法を指定する

`server/drizzle.config.ts` の設定例

```ts
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./db/schema.ts",
  out: "./drizzle",
});
```

`defineConfig` は、Drizzle Kitの設定をTypeScriptの型に沿って記述するための関数です。今回の `pnpm db:generate` は、serverのディレクトリで `drizzle-kit generate` を実行します。

| 項目 | 設定の意味 |
| --- | --- |
| `dialect` | どのデータベース向けのSQLを生成するかを指定します。D1向けには `"sqlite"` を使います。 |
| `schema` | テーブル定義の読み込み元です。今回は `workspaces/server/db/schema.ts` です。 |
| `out` | 生成したSQLや、生成時点のテーブル定義を記録するファイルの出力先です。 |

Drizzle Kitは、現在のテーブル定義を前回の生成時に保存した定義（スナップショット）と比較し、差分をSQLにします。今回の `generate` は手元のファイルだけで行えるため、`drizzle.config.ts` にD1のIDや接続情報を書く必要はありません。

### 2.6 2つの設定ファイルはどこでつながるのか

```text
server/db/schema.ts          ← schema: "./db/schema.ts"
        │
        │ pnpm db:generate（Drizzle Kit）
        ↓
server/drizzle/*.sql         ← out: "./drizzle"
        │                    ← "migrations_dir": "drizzle"
        │ pnpm db:migrate（Wrangler）
        ↓
ローカルD1の memos テーブル
```

Drizzle Kitの `out` はSQLの**書き込み先**、Wranglerの `migrations_dir` はSQLの**読み込み元**です。どちらも `workspaces/server/drizzle/` を指します。

例えば、`out` だけを `"./migrations"` に変更すると、新しいSQLはそちらに出力されます。Wranglerは引き続き `drizzle/` を探すので、新しいSQLを適用できません。


## 3. D1のバインディングとHonoのContext

### 3.1 Cloudflare Workersから渡されるenv

WorkerからD1などのリソースを名前で利用できるようにする仕組みを **バインディング（Binding）** と呼びます。なぜ、`wrangler.json` に設定したD1をプログラムから利用できるのでしょうか？

まずはHonoを使わない場合を考えましょう。Cloudflare WorkersはHTTPリクエストを受け取ると、エクスポートされたオブジェクトの `fetch()` を呼び出します。

以下は仕組みを理解するための例です。memo-appのコードを書き換える必要はありません。

```ts
export default {
  async fetch(request: Request, env: { DB: D1Database }, ctx: ExecutionContext) {
    const result = await env.DB
      .prepare("SELECT id, text FROM memos ORDER BY id DESC")
      .all();

    return Response.json(result.results);
  },
};
```

| 引数 | Workersから渡される値 |
| --- | --- |
| `request` | HTTPリクエスト |
| `env` | Workerに設定されたバインディング |
| `ctx` | Workers固有の実行コンテキスト |

`wrangler.json` の `"binding": "DB"` に対応するD1の操作用オブジェクトが、`env.DB` に入っています。これを使って `prepare()` でSQLを準備し、`all()` で実行して結果を取得できます。

D1のデータそのものやデータベースIDの文字列が渡されるわけではありません。WorkerがD1を操作するためのAPIを備えたオブジェクトが渡されます。

### 3.2 Honoでのc.env

実際のmemo-appでは、`server/index.ts` の最後に `export default app` と記述しています。Honoアプリには `fetch()` が備わっているため、WorkersはHonoにリクエストと `env` などを渡すことができます。

Honoは受け取った `env` を、ハンドラーやミドルウェアに渡すContext（`c`）の `env` プロパティとして参照できるようにします。

| `server/wrangler.json` の設定 | Honoを使わない場合 | Honoを使う場合 | 値 |
| --- | --- | --- | --- |
| `vars` の `CLIENT_ORIGIN` | `env.CLIENT_ORIGIN` | `c.env.CLIENT_ORIGIN` | `"http://localhost:5173"` |
| `d1_databases` の `"binding": "DB"` | `env.DB` | `c.env.DB` | `D1Database` 型のオブジェクト |

先ほどのSQLをHonoのハンドラー内で実行する場合も、D1の操作は同じです。

```ts
const result = await c.env.DB
  .prepare("SELECT id, text FROM memos ORDER BY id DESC")
  .all();

return c.json(result.results);
```

**Hono自身がD1を用意するわけではありません。** Workersから渡された値を、HonoのContextを通して利用しています。実際のmemo-appでは、この `c.env.DB` をDrizzle ORMに渡します。

### 3.3 process.envとの違い（補足）

Node.jsのアプリケーションでは、環境変数を `process.env` から参照することがあります。例えば `CLIENT_ORIGIN` のような設定値を読み取る場合、次のように記述します。

```ts
// Node.jsのプロセス環境変数を参照する例
const origin = process.env.CLIENT_ORIGIN;
```

例えばこのように値を渡すことがあります。`.env`ローダーを使って読み込むこともあります。
本番環境ではPaaS側（Cloudflareなど）から渡されることも多いです。
```bash
API_URL=http://localhost:8787 pnpm dev
```

今回のHonoとWorkersの構成では、`const origin = c.env.CLIENT_ORIGIN;` と記述します。

| | `process.env` | Workers上のHonoの `c.env` |
| --- | --- | --- |
| 値の提供元 | プロセスの環境変数 | Workersのバインディング |
| 参照できる値 | 基本的に文字列（未設定なら `undefined`） | 文字列、D1・KV・R2などを操作するオブジェクト |
| 参照する場所 | Node.jsのコード | HonoのContextを受け取るハンドラーやミドルウェア |

WorkersでもNode.js互換機能によって環境変数へのアクセスが可能な場合がありますが、`process.env.DB` からD1の操作用オブジェクトを受け取ることはできません。今回は設定値とリソースのどちらも取得できる `c.env` を使用します。

### 3.4 BindingsとVariables

`server/factory.ts` より抜粋

```ts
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
```

`createFactory<HonoEnv>()` に型を指定すると、このfactoryから作ったHonoアプリで `c.env` や `c.var` の型が決まります。今回の `D1Database` は `server/tsconfig.json` で読み込んでいる `@cloudflare/workers-types` が提供する型です。

| 型を定義する場所 | 実際の値を用意するもの | ハンドラーからの参照方法 |
| --- | --- | --- |
| `Bindings` | Workersの実行環境 | `c.env.DB`、`c.env.CLIENT_ORIGIN` |
| `Variables` | アプリのミドルウェアが `c.set()` で設定 | `c.var.MemoRepository` |

**`Bindings` に型を書くだけでD1を使えるようになるのでしょうか？**

例えば、`binding` の名前を `DB` から `MEMO_DB` に変更する場合を考えます。

| 変更する場所 | 変更前 | 変更後 |
| --- | --- | --- |
| `server/wrangler.json` で渡す名前 | `"binding": "DB"` | `"binding": "MEMO_DB"` |
| `server/factory.ts` で宣言する型 | `DB: D1Database` | `MEMO_DB: D1Database` |
| `server/index.ts` で参照する値 | `c.env.DB` | `c.env.MEMO_DB` |
| Wranglerで適用先を指定する引数 | `apply DB --local` | `apply MEMO_DB --local` |

`Bindings` の役割は、TypeScriptに値の名前と型を伝えることです。今回の `Bindings` は手書きです。`wrangler.json` だけを変更すると、型チェックを通過しても、実行時に古い名前の `c.env.DB` から値を取得できません。逆に、型だけを書き換えても、実行環境が渡す名前は変わりません。

参照名だけを変える場合、データベース自体の名前やIDはそのままです。以下では元の `DB` を使います。

### 3.5 drizzle関数とDrizzleクライアント

ここまでで、`c.env.DB` からD1を直接操作できることが分かりました。では、なぜ `drizzle()` にこの値を渡すのでしょうか？

**`drizzle()` はDrizzle ORMが提供する関数で、データベースを操作するためのクライアントを生成します。** ここでいうクライアントは、Reactを配置したclientパッケージではなく、SQLによるデータ操作を行うためのオブジェクトです。

データベースの種類や接続方法に応じて、利用する `drizzle()` のインポート先が異なります。

| 接続先 | インポート先（ドライバー） |
| --- | --- |
| 以前のSQLite版（better-sqlite3） | `drizzle-orm/better-sqlite3` |
| 今回のD1版 | `drizzle-orm/d1` |

ドライバーとは、ここではデータベースごとの操作方法に対応する実装のことです。D1用の `drizzle()` は、受け取ったD1の操作用オブジェクトを内部で利用してSQLを実行します。

まずRepositoryを使用しない、説明用のHonoハンドラーを見てみましょう（既存のHonoアプリを利用する例です）。

```ts
import { drizzle } from "drizzle-orm/d1";
import { desc } from "drizzle-orm";
import { memos } from "./db/schema";

app.get("/api/memos", async (c) => {
  const db = drizzle(c.env.DB);

  const rows = await db.select().from(memos).orderBy(desc(memos.id)).all();
  return c.json(rows);
});
```

| 変数・関数 | 意味 |
| --- | --- |
| `c.env.DB` | D1が提供するDB操作用オブジェクト |
| `drizzle(c.env.DB)` | D1用のDrizzleクライアントを生成する関数呼び出し |
| `db` | Drizzleの `select()`、`insert()`、`delete()` などを利用できるオブジェクト |
| `memos` | `schema.ts` から読み込んだテーブル定義 |

`db.select().from(memos).orderBy(desc(memos.id))` は、次のようなSQLに対応します。

```sql
SELECT id, text FROM memos ORDER BY id DESC;
```

Drizzleはテーブル定義をもとにSQLを組み立て、D1のAPIを通じて実行します。また、取得した行の型も推論できます。今回の `rows` は `{ id: number; text: string }[]` という型になります。

`drizzle()` を呼んだだけでは、D1のデータの取得やテーブルの作成は行われません。ここではクライアントを用意し、その後 `.all()` でSQLを実行しています。

#### schemaオプション

実際のmemo-appでは、第2引数に `{ schema }` が指定されています。先ほどの説明用ハンドラーにこの指定を加えると、次のようになります。

```ts
import * as schema from "./db/schema";

// ハンドラー内
const db = drizzle(c.env.DB, { schema });
```

`import * as schema` は、`schema.ts` のエクスポートをまとめて読み込む記述です。2.4節の `export const memos` で定義したテーブルは、`schema.memos` として参照できます。

`{ schema }` は `{ schema: schema }` の省略形です。第2引数にオプションを渡し、Drizzleクライアントにテーブル定義などのスキーマ情報を登録します。

今回のように `.select().from(memos)` で対象のテーブルを直接指定する問い合わせは、第2引数を省略しても利用できます。スキーマ情報をクライアントに渡しておく構成は、Relational Query APIなどの複数テーブルの関係を扱う問い合わせなどにも利用できます。

| `schema` を書く場所 | 渡すもの | 使用するタイミング |
| --- | --- | --- |
| `drizzle.config.ts` | `"./db/schema.ts"` というファイルのパス | Drizzle KitがSQLを生成するとき |
| `db/index.ts` | `schema.memos` などを含むモジュールのオブジェクト | Drizzle ORMのクライアントを作るとき |

ここで渡しているのはテーブルの**定義**であり、D1のテーブルに保存されたデータではありません。スキーマ情報を渡しただけで、マイグレーションが実行されることもありません。

#### createDb関数

memo-appでは、Drizzleクライアントを生成する処理を関数にまとめています。

`server/db/index.ts` より抜粋

```ts
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function createDb(binding: D1Database) {
  return drizzle(binding, { schema });
}
```

`createDb(c.env.DB)` を呼び出すと、引数 `binding` にD1のオブジェクトが渡され、`drizzle()` の戻り値がそのまま返されます。

`createDb` はHono固有の関数ではありません。Context全体ではなくD1のオブジェクトだけを受け取るため、Honoを知らなくてもクライアントを生成できます。戻り値の型もTypeScriptが `drizzle()` から推論します。

### 3.6 Repositoryの生成と依存関係の注入

先ほどの説明用の例ではハンドラーでDrizzleクライアントを生成しました。実際のmemo-appでは、DB操作をRepositoryに集約しているため、ミドルウェアでクライアントとRepositoryを生成します。

`server/index.ts` より抜粋

```ts
app.use("/api/*", cors({ origin: (_origin, c) => c.env.CLIENT_ORIGIN }));

app.use("*", async (c, next) => {
  c.set("MemoRepository", new D1MemoRepository(createDb(c.env.DB)));
  await next();
});

app.route("/api/memos", memoRoute);
```

`c.set()` の行を、内側から順番に分解してみましょう。次の3行は説明用に書き換えたものです。

```ts
const db = createDb(c.env.DB);
const repository = new D1MemoRepository(db);
c.set("MemoRepository", repository);
```

1. 実行環境から受け取ったD1を使ってDrizzleクライアントを生成する。
2. クライアントをコンストラクターの引数として渡し、Repositoryを生成する。
3. そのリクエストの後続処理でRepositoryを参照できるよう、Contextに登録する。

Repositoryの内部では、渡されたクライアントを `this.client` で参照します。

`server/infrastructure/repository/d1/memo.ts` より抜粋（ほかのメソッドは省略）

```ts
export class D1MemoRepository implements IMemoRepository {
  constructor(private readonly client: Db) {}

  async getMemos(): Promise<Memo[]> {
    return this.client.select().from(memos).orderBy(desc(memos.id)).all();
  }
}
```

コンストラクターで指定されている `Db` はDrizzleクライアントの型です。直接SQLを実行するD1のオブジェクトの型 `D1Database` とは区別してください。

これは3.5節の説明用ハンドラーで行ったクエリと同じ処理です。ルートは、その処理を `c.var.MemoRepository.getMemos()` で呼び出せます。

| 処理 | 担当 |
| --- | --- |
| D1バインディングを渡す | Cloudflare Workers |
| バインディングをContextから参照できるようにする | Hono |
| DrizzleクライアントやRepositoryを生成する | アプリのコード |
| RepositoryをContextに登録する | アプリのミドルウェア（`c.set()`） |

D1のバインディングは実行環境から渡されますが、クライアントやRepositoryの生成・注入は自分たちで実装しています。

以前のSQLite版では起動時にRepositoryを1つ作っていました。今回はミドルウェア内で生成するため、メモを追加するPOSTと、一覧を読み直すGETでは、**クライアントとRepositoryは別々に作られますが、参照するD1は同じです。** どちらもデータベース自体を新規作成する処理ではないため、POSTで保存したメモを次のGETで取得できます。

### 3.7 drizzleクライアントの型Db
```ts
export function createDb(binding: D1Database) {
	return drizzle(binding, { schema });
}

export type Db = ReturnType<typeof createDb>;
```
Dbについて見て行きたいと思います。
このコードには**型クエリ**・**ユーティリティ型**というTSの文法が使われています。

**型エイリアス**
型エイリアス `type` は自分で型を作成することができるものです。
```ts
type User = {
  id: string;
  name: string;
  age?: number; // オプションプロパティ
};

const user: User = { id: "u1", name: "Taro" };
```

**型クエリ**　Query:質問、問い
型クエリ`typeof`は、TypeScriptでは変数やオブジェクトから型を取得するための演算子として使用できます。
```ts
const user = {
  name: "田中",
  age: 20
};

type User = typeof user;
```
この User は、以下の型定義と同じです。
```ts
type User = {
  name: string;
  age: number;
};
```

**組み込みユーティリティ型 ReturnType**
ReturnTypeは関数の型から戻り値の型を取得するものです。
```ts
function getName() {
  return "田中";
}

// type Name = string; (typeはそのオブジェクトの型を出力するものです。)
type Name = ReturnType<typeof getName>;
```


## 4. ローカルで通信を確認してみよう

ここからは、設定したD1にメモを保存し、一覧を読み直すところまで確認してみましょう。

このリポジトリには、必要なパッケージの設定と、テーブルを作成するSQLが含まれています。初めて起動する場合は、次の順番で実行してください。

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

`pnpm db:migrate` は、用意されているSQLをローカルD1に適用し、`memos` テーブルを作成します。以前のSQLite版と違い、今回の構成ではサーバー起動時にマイグレーションが自動実行されません。

### 4.1 2つのURLを開く

`pnpm dev` で、clientのViteとserverの `wrangler dev` が並行して起動します。`VITE_API_BASE_URL` を設定していない状態で、次の2つのURLを開いてみてください。

| URL | リクエストの経路 |
| --- | --- |
| [localhost:3001/api/memos](http://localhost:3001/api/memos) | ブラウザ → Hono |
| [localhost:5173/api/memos](http://localhost:5173/api/memos) | ブラウザ → Vite → Hono |

どちらも同じメモの一覧を返します。メモがまだなければ、空の配列 `[]` が返ります。

### 4.2 メモを追加する

[メモアプリ](http://localhost:5173)を開き、開発者ツールの「Network」で `memos` に絞り込みます。初回読み込みの記録を消してから、「牛乳を買う」と入力して追加してみましょう。

| 順番 | リクエスト | 成功時のレスポンス |
| --- | --- | --- |
| 1 | `POST /api/memos` | `201`。保存が完了し、本文は空 |
| 2 | `GET /api/memos` | `200`。新しいメモを含む一覧のJSON |

`client/use-memos.ts` の `addMemo` は、POSTの成功後にGETで一覧を取り直し、`setMemos` で画面を更新します。Networkで確認できる送信先はどちらも `5173` です。

## 5. Viteはどこにリクエストを送っているのか

第2章で確認したserverの待ち受けポートは `3001` です。ところが、第4章では `5173` にアクセスしても同じメモの一覧が返ってきました。**なぜ、Reactの画面と同じポートでHonoからデータを取得できるのでしょうか？**

`client/vite.config.ts`
```ts
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), cloudflare()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
});
```

ここでは、`cloudflare()` と `server.proxy` の役割を分けて考えます。

- **`cloudflare()`** は、Cloudflare向けの開発・ビルド処理をViteに組み込みます。今回の設定ではclient側の `wrangler.json` を読み込みます。
- **`server.proxy`** は、開発中に `/api` で始まるリクエストを `http://localhost:3001` に転送します。

このように、リクエストを受け取って別のサーバーへ転送する仕組みを **プロキシ** と呼びます。

```text
ブラウザ  ── GET /api/memos ──→  Vite（5173）
                                 │
                                 │ server.proxy
                                 ↓
                               Hono（3001）──→ ローカルD1
```

ブラウザが通信する相手はViteです。ViteからHonoへの転送は開発サーバーの内部で行われるため、ブラウザのNetworkにはポート `5173` への通信だけが表示されます。

## 6. resultオブジェクトの変更

前回のSQLite版では、削除できたかどうかを `result.changes` から判定していました。D1版では、同じ情報を `result.meta.changes` から取得します。

**変更前**　`server/infrastructure/repository/sqlite/memo.ts` より抜粋

```ts
async deleteMemo(id: number): Promise<boolean> {
  const result = this.client.delete(memos).where(eq(memos.id, id)).run();
  return result.changes > 0;
}
```

**変更後**　`server/infrastructure/repository/d1/memo.ts` より抜粋

```ts
async deleteMemo(id: number): Promise<boolean> {
  const result = await this.client.delete(memos).where(eq(memos.id, id)).run();
  return result.meta.changes > 0;
}
```

D1版では `.run()` の完了を `await` で待ちます。戻り値の形が変わっても、どちらの実装も「削除できたかどうか」を真偽値で返しています。

そのため、`server/repository/memo.ts` の `IMemoRepository` では、次の定義をそのまま使えました。

```ts
deleteMemo: (id: number) => Promise<boolean>;
```

この違いはReturn Objectの違いによるものです。
- better-sqlite3 : (https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md)
- cloudflare d1 : (https://developers.cloudflare.com/d1/worker-api/return-object)


## 7. デプロイ方法

1. Cloudflareにログイン
```bash
pnpm --filter @memo-app/server exec wrangler login
```
ブラウザが開くので、ログインしてWranglerを認証します。

2. D1データベースの作成
```bash
pnpm --filter @memo-app/server exec wrangler d1 create memo-app-prod
```
作成時に表示されるデータベース名とIDを確認します。

3. serverの設定変更
workspaces/server/wrangler.json の該当箇所を変更します。
```json
{
  "vars": {
    "CLIENT_ORIGIN": "https://memo-app-client.YOUR_SUBDOMAIN.workers.dev"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "memo-app-prod",
      "database_id": "作成時に発行されたID",
      "migrations_dir": "drizzle"
    }
  ]
}
```
YOUR_SUBDOMAIN はCloudflareのダッシュボードから確認できる、自分のWorkers用サブドメインに置き換えてください。未設定の場合は登録します。

- `Would you like Wrangler to add it on your behalf?`はyesを選んでください。設定を進めると`server/wrangler.json`が自動で書き変わるはずです。
- `"binding": "DB",`なので`What binding name would you like to use? › DB`を入力してください。
- `For local dev, do you want to connect to the remote resource instead of a local resource?`これはローカル開発中にリモートサーバーに接続するかです。`no`を選んでください。

4. マイグレーションの適用
リモートD1にテーブルを作成します。
```bash
pnpm --filter @memo-app/server exec wrangler d1 migrations apply DB --remote
```
--remote を指定することで、Cloudflare上のD1にSQLが適用されます。 

5. serverのデプロイ
```bash
pnpm --filter @memo-app/server exec wrangler deploy
```

デプロイ後、APIの公開URLが表示されます。
https://memo-app-server.YOUR_SUBDOMAIN.workers.dev
URLの末尾に /api/memos を追加し、APIが動作することを確認します。

6. clientの設定変更
workspaces/client/.env.production を作成し、先ほどのAPIの公開URLを指定します。
```dotenv
VITE_API_BASE_URL=https://memo-app-server.YOUR_SUBDOMAIN.workers.dev
```
本番環境ではViteの開発用プロキシが存在しないため、APIの公開URLを指定する必要があります。

7. clientのデプロイ
```bash
pnpm build
pnpm --filter @memo-app/client exec wrangler deploy
```
`pnpm build`はReactからHTMLなどの静的ファイルを作成することです。
Cloudflare Vite Pluginがビルド時に生成した設定をWranglerが読み込み、静的ファイルをデプロイします。 
表示されたclientの公開URLにアクセスすれば完了です。

---

### 参考資料

- Drizzle Kit　[設定ファイルの各項目](https://orm.drizzle.team/docs/drizzle-config-file)・[マイグレーションの生成](https://orm.drizzle.team/docs/drizzle-kit-generate)
- Cloudflare　[Wranglerの設定](https://developers.cloudflare.com/workers/wrangler/configuration/)・[バインディング](https://developers.cloudflare.com/workers/runtime-apis/bindings/)・[fetchハンドラー](https://developers.cloudflare.com/workers/runtime-apis/handlers/fetch/)・[環境変数](https://developers.cloudflare.com/workers/configuration/environment-variables/)・[D1の初期設定](https://developers.cloudflare.com/d1/get-started/)・[D1のコマンド](https://developers.cloudflare.com/d1/cli-commands/)
- Cloudflare　[静的ファイルの配信とVite Plugin](https://developers.cloudflare.com/workers/vite-plugin/reference/static-assets/)・[プラグインのバージョンによる違い](https://developers.cloudflare.com/workers/vite-plugin/v2-beta/)
- Cloudflare　[D1のローカル開発](https://developers.cloudflare.com/d1/best-practices/local-development/)・[D1のマイグレーション](https://developers.cloudflare.com/d1/reference/migrations/)・[D1の実行結果](https://developers.cloudflare.com/d1/worker-api/return-object/)
- Hono　[Cloudflare Workers](https://hono.dev/docs/getting-started/cloudflare-workers)・[Context](https://hono.dev/docs/api/context)・[CORS](https://hono.dev/docs/middleware/builtin/cors)
- Drizzle ORM　[Cloudflare D1との接続](https://orm.drizzle.team/docs/sqlite/connect-cloudflare-d1)・[SELECT](https://orm.drizzle.team/docs/select)
- Vite　[開発サーバーの設定](https://vite.dev/config/server-options.html#server-proxy)・[環境変数](https://vite.dev/guide/env-and-mode)
