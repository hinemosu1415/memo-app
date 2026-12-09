# Repository・Hono Context・ジェネリクス基礎

## 1. インターフェースとは

TypeScriptのインターフェースは、簡単に言うと**「このような形や機能を持っていてください」というルールを定義するもの**です。

例えば、次のインターフェースを考えます。

```ts
interface UserRepository {
  findUser: (id: string) => Promise<User | undefined>;
  deleteUser: (id: string) => Promise<void>;
}
```

このコードでは、実際にユーザーを検索したり削除したりする処理はまだ書かれていません。

定義しているのは、

```text
findUserというメソッドがある
deleteUserというメソッドがある
```

という**操作のルールだけ**です。

つまり、インターフェースは

```text
何ができるか
```

を定義します。

一方、

```text
実際にどのように処理するか
```

は別のクラスなどで実装します。

---

## 2. インターフェースと実装

先ほどの `UserRepository` を実装すると、例えば次のようになります。

```ts
class DatabaseUserRepository implements UserRepository {
  async findUser(id: string) {
    // データベースからユーザーを検索する
  }

  async deleteUser(id: string) {
    // データベースからユーザーを削除する
  }
}
```

`implements UserRepository` と書くことで、

```text
DatabaseUserRepositoryは
UserRepositoryで決められたルールに従います
```

という意味になります。

そのため、例えば `deleteUser` を書き忘れると、TypeScriptがエラーを出します。

```ts
class DatabaseUserRepository implements UserRepository {
  async findUser(id: string) {
    // ...
  }

  // deleteUser がない
}
```

この場合、

```text
UserRepositoryに必要なdeleteUserが実装されていない
```

ことをTypeScriptが検出できます。

---

# 3. なぜインターフェースを使うのか

例えば、ルート処理の中に直接データベース処理を書くこともできます。

```ts
app.get("/user", async (c) => {
  const db = c.env.DB;

  const user = await db
    .prepare("SELECT * FROM users WHERE id = ?")
    .bind("123")
    .first();

  return c.json(user);
});
```

小さなプログラムであれば、この書き方でも動きます。

しかし、この方法ではルート処理が、

```text
ユーザー情報を取得する
```

という本来の仕事だけでなく、

```text
どのデータベースを使うか
どのSQLを書くか
どのORMを使うか
```

まで知る必要があります。

つまり、

```text
route
  ↓
Cloudflare D1
  ↓
Drizzle ORM
  ↓
SQL
```

のように、ルート処理と具体的なデータベース処理の結びつきが強くなります。

---

## 4. インターフェースを間に置く

そこで、ルート処理とデータベース処理の間にRepositoryを置きます。

```text
route
  ↓
Repository
  ↓
Database
```

Repositoryをインターフェースとして定義すると、ルート側は

```text
どのように保存されているか
```

を知る必要がありません。

例えば、

```ts
const user = await repositories.users.findUser(id);
```

とだけ書きます。

ルート処理から見ると、

```text
findUserを呼べばユーザーを取得できる
```

ということだけ分かれば十分です。

内部で、

```text
Cloudflare D1
Drizzle ORM
SQL
```

のどれを使っているかは意識しません。

---

# 5. 「何をするか」と「どうやるか」を分ける

Repositoryのインターフェースと実装の関係は、次のように考えると分かりやすいです。

```text
Interface
「何ができるか」

Implementation
「どうやって実現するか」
```

今回のコードでは、

```ts
export interface ISessionRepository {
  findUser: (id: string, now: number) => Promise<SessionUser | undefined>;
  replace: (session: Session, previousId?: string) => Promise<void>;
  delete: (id: string) => Promise<void>;
}
```

というインターフェースがあります。

これは、

```text
Session Repositoryでは

・ユーザーを検索できる
・セッションを置き換えられる
・セッションを削除できる
```

というルールを定義しています。

一方、

```ts
export class CloudflareSessionRepository
  implements ISessionRepository {
  // ...
}
```

では、それらの処理をCloudflare D1やDrizzle ORMを使って実際に実装します。

したがって、

```text
ISessionRepository
    ↓
何ができるかを定義

CloudflareSessionRepository
    ↓
どうやって実現するかを定義
```

という関係になります。

---

# 6. インターフェースを使うメリット

## 6.1 呼び出す側がデータベースを意識しなくてよい

ルート処理では、

```ts
await repositories.sessions.delete(sessionId);
```

とだけ書けます。

Cloudflare D1のAPIやSQLを知る必要はありません。

---

## 6.2 実装を変更しやすい

例えば、現在はCloudflare D1を使っていても、将来PostgreSQLへ変更する場合を考えます。

Repositoryを使っていれば、

```text
ISessionRepository
```

というインターフェースはそのままにして、

```ts
class PostgresSessionRepository implements ISessionRepository {
  // PostgreSQLで実装
}
```

のような別実装を作れます。

呼び出す側では引き続き、

```ts
repositories.sessions.findUser(...)
```

を利用できます。

---

## 6.3 テストしやすい

実際のデータベースを使わず、テスト専用のRepositoryを作ることもできます。

```ts
class MockSessionRepository implements ISessionRepository {
  async findUser(id: string, now: number) {
    return {
      id: "test-user",
      name: "Test User",
    };
  }

  async replace(session: Session, previousId?: string) {}

  async delete(id: string) {}
}
```

ルート処理から見ると、

```text
CloudflareSessionRepository
```

でも

```text
MockSessionRepository
```

でも、どちらも `ISessionRepository` です。

---

# 7. `repository` ディレクトリとは

`server/repository` は、アプリケーションがデータを保存・取得するために必要な操作を、TypeScriptのインターフェースとして定義するディレクトリです。

ここにはCloudflare D1やSQLを直接操作するコードはありません。

実際のデータベース処理は、

```text
server/infrastructure/repository
```

に実装されています。

```text
routes・auth
    ↓ Repositoryを利用する
server/repository
    ↓ 必要な操作をインターフェースとして定義する
server/infrastructure/repository
    ↓ Cloudflare D1とDrizzle ORMを使って実装する
Cloudflare D1
```

重要なのは、

```text
server/repository
= 何ができるか

server/infrastructure/repository
= どうやって実現するか
```

という役割の違いです。

Repositoryのインターフェースは、**アプリケーション側とデータベース側の約束事**と考えると分かりやすいです。

---

# 8. ファイル構成

```text
server/repository/
├── index.ts    # Repositoryを一つの型にまとめる
├── oauth.ts    # OIDC認証フローの一時データを扱う操作
└── session.ts  # ログインセッションを扱う操作
```

---

# 9. `oauth.ts`

`oauth.ts` は、OIDC認証を開始してからコールバックを受け取るまでに必要な一時データを操作する `IOAuthRepository` を定義しています。

```ts
export interface IOAuthRepository {
  deleteExpired: (now: number) => Promise<void>;
  deleteFlow: (id: string) => Promise<void>;
  createFlow: (flow: OAuthFlow) => Promise<void>;
  consumeFlow: (id: string) => Promise<OAuthFlow | undefined>;
}
```

| メソッド | 役割 |
| --- | --- |
| `deleteExpired(now)` | 指定時刻以前に期限切れとなった認証フローを削除する |
| `deleteFlow(id)` | 指定した認証フローを削除する |
| `createFlow(flow)` | `state`、`nonce`、PKCEの `verifier` などを含む認証フローを保存する |
| `consumeFlow(id)` | 認証フローを取得すると同時に削除する |

`consumeFlow` が単なる取得ではなく削除も行うのは、同じ認証フローが複数回使われることを防ぐためです。

該当するデータがない場合は `undefined` を返します。

保存する `OAuthFlow` の型は、

```text
schema/entity/oauth.ts
```

で定義されています。

---

# 10. `session.ts`

`session.ts` は、ログイン後のセッションを操作する `ISessionRepository` を定義しています。

```ts
export interface ISessionRepository {
  findUser: (id: string, now: number) => Promise<SessionUser | undefined>;
  replace: (session: Session, previousId?: string) => Promise<void>;
  delete: (id: string) => Promise<void>;
}
```

| メソッド | 役割 |
| --- | --- |
| `findUser(id, now)` | IDが一致し、かつ有効期限が指定時刻より後のセッションからユーザー情報を取得する |
| `replace(session, previousId?)` | 新しいセッションを保存し、以前のセッションIDがあれば古いセッションを削除する |
| `delete(id)` | 指定したセッションを削除する |

`findUser` はセッション全体ではなく、画面で利用する `SessionUser` だけを返します。

セッションが存在しない場合や期限切れの場合は `undefined` を返します。

`replace` はログイン成功時に使われます。

すでにセッションを持っている場合、古いセッションの削除と新しいセッションの保存をまとめて実行します。

---

# 11. `index.ts`

`index.ts` は、2種類のRepositoryを `Repositories` 型としてまとめています。

```ts
export type Repositories = {
  oauth: IOAuthRepository;
  sessions: ISessionRepository;
};
```

これにより、アプリケーション内では次のように目的ごとのRepositoryへアクセスできます。

```ts
const repositories = c.get("repositories");

await repositories.oauth.createFlow(flow);
await repositories.sessions.delete(sessionId);
```

---

# 12. Repositoryが利用可能になるまで

Repositoryが実際に利用できるようになる流れは次のとおりです。

```text
Cloudflare D1
    ↓
createRepositories()
    ↓
CloudflareOAuthRepository
CloudflareSessionRepository
    ↓
c.set("repositories", ...)
    ↓
c.get("repositories")
    ↓
routes・auth
```

`server/infrastructure/repository/index.ts` の `createRepositories` が、Cloudflare D1のバインディングを受け取ります。

その後、

```text
CloudflareOAuthRepository
CloudflareSessionRepository
```

のインスタンスを生成します。

`server/app.ts` では、

```ts
c.set("repositories", createRepositories(c.env.DB));
```

としてHonoのContextへ保存します。

ルート処理や認証処理では、

```ts
const repositories = c.get("repositories");
```

として取得します。

---

# 13. インターフェースと実装の対応

| `server/repository` の定義 | `server/infrastructure/repository` の実装 |
| --- | --- |
| `IOAuthRepository` | `CloudflareOAuthRepository` |
| `ISessionRepository` | `CloudflareSessionRepository` |

実装クラスに `implements` を付けることで、インターフェースが要求するメソッドの不足や型の不一致をTypeScriptが検出できます。

```ts
export class CloudflareSessionRepository implements ISessionRepository {
  // Cloudflare D1とDrizzle ORMを使った具体的な処理
}
```

---

# 14. IDをハッシュ化する場所

Cookieに保存するIDは、Repositoryへ渡す前にルート処理や認証処理でハッシュ化されます。

```ts
await repositories.sessions.delete(await hash(id));
```

そのため、Repositoryが受け取る `id` はCookieに入っている生の値ではなく、原則としてハッシュ化済みの値です。

Repository自身はハッシュ化を担当せず、受け取ったIDを使ってデータを検索・削除します。

---

# 15. Honoの `AppEnv`

次に、RepositoryがHonoからどのように利用されているかを確認します。

```ts
export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    repositories: Repositories;
    config: Config;
  };
};
```

`AppEnv` は、HonoのContext `c` からどのような値を利用できるかをTypeScriptへ教えるための型です。

大きく、

```text
AppEnv
├── Bindings
└── Variables
```

の2種類があります。

---

# 16. `Bindings`

```ts
export type Bindings = {
  DB: D1Database;
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  APP_ORIGIN: string;
  OIDC_CLIENT_ID?: string;
  OIDC_CLIENT_SECRET?: string;
  OIDC_ISSUER: string;
  OIDC_AUTHORIZATION_URL: string;
  OIDC_TOKEN_URL: string;
  OIDC_JWKS_URL: string;
};
```

`Bindings` は、Cloudflare Workersからアプリケーションへ渡される環境変数やサービスの型です。

ルート内では、

```ts
c.env
```

から参照できます。

例えば、

```ts
const database = c.env.DB;
const origin = c.env.APP_ORIGIN;
```

と書けます。

関係は、

```text
Cloudflare Workers
        ↓
     Bindings
        ↓
      c.env
```

です。

---

# 17. `Bindings` は値を作るものではない

例えば、

```ts
type Bindings = {
  DB: D1Database;
  APP_ORIGIN: string;
};
```

と定義しても、これによってD1 Databaseが作られたり、`APP_ORIGIN` に値が設定されたりするわけではありません。

これは、

```text
c.env.DBはD1Database型
c.env.APP_ORIGINはstring型
```

とTypeScriptへ教えているだけです。

実際の値はCloudflare Workersが実行時に渡します。

---

# 18. `Variables`

一方、

```ts
Variables: {
  repositories: Repositories;
  config: Config;
};
```

は、Honoの

```ts
c.set()
c.get()
```

で扱う値の型を定義しています。

つまり、

```text
Bindings
→ Cloudflareから渡される値

Variables
→ アプリケーション内部でContextに設定する値
```

という違いがあります。

---

# 19. `Variables` の実際の値を設定する

`server/app.ts` では次のようになっています。

```ts
const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  c.set("config", {
    origin: c.env.APP_ORIGIN,
    clientId: c.env.OIDC_CLIENT_ID ?? "",
    clientSecret: c.env.OIDC_CLIENT_SECRET ?? "",
    issuer: c.env.OIDC_ISSUER,
    authorizationUrl: c.env.OIDC_AUTHORIZATION_URL,
    tokenUrl: c.env.OIDC_TOKEN_URL,
    jwksUrl: c.env.OIDC_JWKS_URL,
  });

  c.set("repositories", createRepositories(c.env.DB));

  await next();
});
```

`AppEnv["Variables"]` に書いた、

```text
config
repositories
```

の実際の値を、`c.set()` で設定しています。

その後、

```ts
const config = c.get("config");
const repositories = c.get("repositories");
```

として取得できます。

---

# 20. `AppEnv` は値を設定しない

ここは重要です。

```ts
export type AppEnv = {
  Variables: {
    config: Config;
  };
};
```

と書いても、

```ts
c.get("config")
```

に自動で値が入るわけではありません。

`AppEnv` は、

```text
configという名前でConfig型の値を扱う
```

とTypeScriptへ教えているだけです。

実際の値は、

```ts
c.set("config", ...)
```

で設定します。

つまり、

```text
AppEnv
    ↓
型を定義する

c.set()
    ↓
実際の値を設定する
```

という違いがあります。

---

# 21. `config` が作られる流れ

例えば、

```ts
c.set("config", {
  origin: c.env.APP_ORIGIN,
  clientId: c.env.OIDC_CLIENT_ID ?? "",
  clientSecret: c.env.OIDC_CLIENT_SECRET ?? "",
  ...
});
```

では、

```text
CloudflareのBindings
```

を、

```text
アプリケーション内部で使うConfig
```

へ変換しています。

```text
c.env.APP_ORIGIN
c.env.OIDC_CLIENT_ID
c.env.OIDC_TOKEN_URL
        ↓
      app.ts
        ↓
      Config
        ↓
c.get("config")
```

ルート側では、

```ts
const config = c.get("config");

config.origin;
config.clientId;
config.tokenUrl;
```

のように利用できます。

---

# 22. `repositories` が作られる流れ

```ts
c.set("repositories", createRepositories(c.env.DB));
```

では、まず

```ts
c.env.DB
```

からCloudflare D1を取得します。

それを、

```ts
createRepositories(c.env.DB)
```

へ渡します。

概念的には、

```ts
{
  oauth: new CloudflareOAuthRepository(...),
  sessions: new CloudflareSessionRepository(...)
}
```

のような値が作られます。

その値を、

```ts
c.set("repositories", ...)
```

でContextへ保存します。

ルート側では、

```ts
const repositories = c.get("repositories");
```

として取得できます。

---

# 23. `new Hono<AppEnv>()`

OAuthルーターでは、次のようにHonoのインスタンスを作っています。

```ts
const router = new Hono<AppEnv>();
```

`<AppEnv>` はTypeScriptの**ジェネリクス**です。

これは、

```text
このHonoではAppEnvで定義したContextの型を使用する
```

とTypeScriptへ伝えています。

そのため、

```ts
router.get("/login", async (c) => {
  const config = c.get("config");
  const repositories = c.get("repositories");
});
```

と書いたとき、

```text
config: Config
repositories: Repositories
```

として扱われます。

---

# 24. `app` と `router` の両方で `Hono<AppEnv>` を使う理由

親のアプリでは、

```ts
const app = new Hono<AppEnv>();
```

とします。

OAuthルーターでは、

```ts
const router = new Hono<AppEnv>();
```

とします。

どちらにも同じ `AppEnv` を指定することで、

```text
同じBindings
同じVariables
```

を持つContextとして型付けできます。

そのため、OAuthルーターでも、

```ts
c.get("config");
c.get("repositories");
```

を型安全に利用できます。

---

# 25. `router` では `c.set()` していないのになぜ使えるのか

OAuthルーターでは、

```ts
const config = c.get("config");
```

としていますが、

```ts
c.set("config", ...)
```

はOAuthルーター内にはありません。

設定しているのは親の `app.ts` です。

```ts
app.use("*", async (c, next) => {
  c.set("config", ...);
  c.set("repositories", ...);

  await next();
});
```

このミドルウェアが先に実行されます。

処理の流れは、

```text
リクエスト
    ↓
app.use("*")
    ↓
configを設定
repositoriesを設定
    ↓
next()
    ↓
OAuth router
    ↓
c.get("config")
c.get("repositories")
```

となります。

---

# 26. `next()` とは

```ts
app.use("*", async (c, next) => {
  c.set("config", ...);
  c.set("repositories", ...);

  await next();
});
```

の `next()` は、

```text
次のミドルウェアやルート処理へ進む
```

という意味です。

そのため、

```text
1. configを設定
2. repositoriesを設定
3. next()
4. OAuthルートなどを実行
```

という順番になります。

---

# 27. OAuthルーターの登録

OAuthルーターは、

```ts
export function createOAuthRouter() {
  const router = new Hono<AppEnv>();

  router.get("/login", async (c) => {
    // ...
  });

  router.get("/callback", async (c) => {
    // ...
  });

  return router;
}
```

のように作られています。

それを、

```ts
app.route("/auth", createOAuthRouter());
```

として親のHonoアプリへ登録します。

そのため、

| Router内 | 実際のURL |
| --- | --- |
| `/login` | `/auth/login` |
| `/callback` | `/auth/callback` |
| `/logout` | `/auth/logout` |

となります。

---

# 28. リクエスト全体の流れ

例えば、

```text
GET /auth/login
```

へアクセスした場合は、概念的に次のように処理されます。

```text
ブラウザ
   │
   │ GET /auth/login
   ↓
Hono app
   │
   ↓
app.use("*")
   │
   ├─ c.env.APP_ORIGINを読む
   ├─ c.env.DBを読む
   ├─ c.set("config", ...)
   └─ c.set("repositories", ...)
   │
   ↓
await next()
   │
   ↓
app.route("/auth", ...)
   │
   ↓
OAuth router
   │
   ↓
router.get("/login")
   │
   ├─ c.get("config")
   └─ c.get("repositories")
```

---

# 29. 型の流れ

型の観点では次のようになります。

```text
Bindings
   │
   └─ c.envの型
         ↑
      AppEnv
         ↓
   Hono<AppEnv>
         ↓
     Context c
         ↓
   ┌───────────────┐
   │               │
 c.env           c.get()
   │               │
Bindings        Variables
                   │
          ┌────────┴────────┐
          │                 │
       Config          Repositories
```

つまり、

```ts
new Hono<AppEnv>()
```

によって、HonoのContext全体に型情報を渡しています。

---

# 30. ジェネリクスとは

次の関数を考えます。

```ts
function identity<T>(value: T): T {
  return value;
}
```

ここで使われている、

```ts
<T>
```

がジェネリクスです。

`T` は、

```text
後から具体的な型が決まる型
```

を表します。

例えば、

```ts
identity<string>("hello");
```

とすると、

```text
T = string
```

になります。

そのため、この呼び出しでは概念的に、

```ts
function identity(value: string): string
```

のように扱われます。

---

# 31. 型パラメーターと型引数

ジェネリクスを定義する側と利用する側では、山括弧の中身の呼び方が異なります。

```ts
function identity<T>(value: T): T {
  return value;
}

identity<string>("hello");
```

関数を定義するときの `<T>` の `T` は、**型パラメーター**と呼びます。

```ts
function identity<T>(value: T): T
                  ^
                  型パラメーター
```

型パラメーターは、

```text
この型は関数を利用するときに決まります
```

という意味を持つ、型の変数のようなものです。

この時点では `T` が `string` なのか `number` なのかは決まっていません。

一方、

```ts
identity<string>("hello");
```

の `string` は、**型引数**と呼びます。

```ts
identity<string>("hello");
         ^^^^^^
         型引数
```

ここでは、

```text
T = string
```

と指定しています。

---

# 32. 通常の引数と型引数

```ts
identity<string>("hello");
```

では、

```text
<string>
    ↓
型引数

"hello"
    ↓
通常の引数
```

という違いがあります。

つまり、

```text
T に string という型を渡す

value に "hello" という値を渡す
```

という2つのことをしています。

---

# 33. `T` を指定すると、その型を使っている場所も決まる

関数定義は、

```ts
function identity<T>(value: T): T
```

となっています。

ここで、

```ts
identity<string>("hello");
```

とすると、

```text
T = string
```

なので、

```text
value: T
↓
value: string

返り値: T
↓
返り値: string
```

となります。

利用側が、

```text
引数の型をstringにする
返り値の型をstringにする
```

と個別に指定しているわけではありません。

あくまで、

```text
T = string
```

と指定した結果、`T` が使われている場所がすべて `string` になります。

---

# 34. 型引数は省略できる場合もある

TypeScriptでは、型引数を明示的に指定しなくても、引数から推論できる場合があります。

```ts
identity("hello");
```

この場合、TypeScriptは、

```text
"hello" は string
        ↓
T = string
```

と推論します。

そのため、

```ts
identity<string>("hello");
```

と

```ts
identity("hello");
```

は、この例ではほぼ同じ型になります。

---

# 35. Honoでも同じ仕組みを使っている

```ts
const router = new Hono<AppEnv>();
```

も同じジェネリクスです。

Hono側が概念的に、

```ts
class Hono<E> {
  // Eを使う
}
```

のように型パラメーターを持っていると考えます。

そこへ、

```ts
new Hono<AppEnv>();
```

と書くことで、

```text
E = AppEnv
```

と指定しています。

つまり、

```ts
identity<string>("hello");
```

と、

```ts
new Hono<AppEnv>();
```

は、ジェネリクスの基本的な仕組みとしては同じです。

---

# 36. `api<T>` のジェネリクス

次の関数を考えます。

```ts
export async function api<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(path, init);

  if (!response.ok) {
    const result = await response.json().catch(() => null);

    throw new Error(
      result?.error ?? "通信に失敗しました。再度お試しください。",
    );
  }

  return response.status === 204
    ? (undefined as T)
    : response.json();
}
```

ここでも、

```ts
<T>
```

は型パラメーターです。

例えば、

```ts
api<MeResponse>("/api/me");
```

と呼び出すと、

```text
T = MeResponse
```

になります。

そのため、

```ts
Promise<T>
```

は、

```ts
Promise<MeResponse>
```

になります。

---

# 37. `Promise<T>` とは

`Promise<T>` は、

```text
最終的にT型の値が得られる非同期処理
```

という意味です。

例えば、

```ts
async function getName(): Promise<string> {
  return "Alice";
}
```

では、

```text
Promise<string>
```

を返します。

これは、

```text
今すぐstringを返す
```

という意味ではありません。

```text
非同期処理が完了したらstringが得られる
```

という意味です。

---

# 38. `Promise<string>` と `string`

普通の関数なら、

```ts
function getName(): string {
  return "Alice";
}
```

なので、

```text
getName()
↓
string
```

です。

一方、

```ts
async function getName(): Promise<string> {
  return "Alice";
}
```

なら、

```text
getName()
↓
Promise<string>
```

になります。

つまり、

```text
string
→ stringそのもの

Promise<string>
→ 後でstringが得られる非同期処理
```

です。

---

# 39. `await` すると `Promise<T>` から `T` が得られる

例えば、

```ts
const result = api<MeResponse>("/api/me");
```

とすると、

```ts
result
```

の型は、

```ts
Promise<MeResponse>
```

です。

一方、

```ts
const result = await api<MeResponse>("/api/me");
```

とすると、

```ts
result
```

は、

```ts
MeResponse
```

になります。

つまり、

```text
api<MeResponse>()
        ↓
Promise<MeResponse>
        ↓ await
MeResponse
```

という関係です。

---

# 40. `api<T>` の引数と型引数

```ts
api<MeResponse>("/api/me", {
  method: "GET",
});
```

では、それぞれ次の意味があります。

```text
MeResponse
    ↓
型引数

"/api/me"
    ↓
pathに渡す通常の引数

{ method: "GET" }
    ↓
initに渡す通常の引数
```

関数定義は、

```ts
export async function api<T>(
  path: string,
  init?: RequestInit,
): Promise<T>
```

なので、

```text
path
→ string型

init
→ RequestInit型

T
→ 利用側で指定する型

Promise<T>
→ T型の値が最終的に得られる非同期処理
```

となっています。

---

# 41. `api<MeResponse>()` の場合

例えば、

```ts
const user = await api<MeResponse>("/api/me");
```

とすると、

```text
T = MeResponse
```

になります。

そのため関数の型は概念的に、

```ts
async function api(
  path: string,
  init?: RequestInit,
): Promise<MeResponse>
```

のように考えられます。

さらに `await` しているため、

```ts
user
```

の型は、

```ts
MeResponse
```

になります。

```text
api<MeResponse>()
        ↓
Promise<MeResponse>
        ↓
await
        ↓
MeResponse
```

です。

---

# 42. `api<void>()` の場合

返すデータがないAPIでは、

```ts
await api<void>("/auth/logout", {
  method: "POST",
});
```

のようにできます。

この場合、

```text
T = void
```

なので、

```text
Promise<T>
↓
Promise<void>
```

になります。

つまり、

```text
非同期処理は行うが、
完了後に利用する値はない
```

という意味です。

---

# 43. `T` はエンドポイントが自動的に決めるわけではない

ここは重要です。

```ts
api<MeResponse>("/api/me");
```

と書いたとき、

```text
/api/me
```

というサーバー側のエンドポイントが、TypeScriptの `T` を自動的に決めているわけではありません。

`T` を指定しているのは呼び出し側です。

```text
呼び出し側
    ↓
api<MeResponse>()
    ↓
T = MeResponse
    ↓
Promise<MeResponse>
```

です。

つまり、

```ts
api<MeResponse>("/api/me");
```

は、

```text
このAPIはMeResponse型のデータを返すはず
```

とTypeScriptへ伝えていることになります。

---

# 44. 実際のレスポンスの型が検証されるわけではない

例えば、

```ts
api<MeResponse>("/api/me");
```

と書いたとしても、TypeScriptがサーバーから返ってきたJSONを確認して、

```text
本当にMeResponse型か？
```

を実行時に検証してくれるわけではありません。

仮にサーバーが、

```json
{
  "foo": 123
}
```

を返していても、

```ts
api<MeResponse>("/api/me");
```

と指定すれば、TypeScript上では `MeResponse` として扱われます。

そのため `T` は、

```text
このAPIからこの型のデータが返ってくるはず
```

という、呼び出し側の型情報です。

実際のレスポンスまで安全に確認したい場合は、ValibotやZodなどを使って実行時のバリデーションを行う必要があります。

---

# 45. 全体のまとめ

今回の構成を大きくまとめると、次のようになります。

```text
Cloudflare Workers
       │
       ├─ DB
       ├─ APP_ORIGIN
       └─ OIDC_...
       │
       ↓
     c.env
       │
       ↓
     app.ts
       │
       ├─ c.set("config", ...)
       │
       └─ c.set("repositories", ...)
       │
       ↓
      next()
       │
       ↓
     routes
       │
       ├─ c.get("config")
       └─ c.get("repositories")
               │
               ↓
          Repository
               │
               ↓
     Infrastructure Repository
               │
               ↓
        Cloudflare D1
```

型の関係は、

```text
AppEnv
├── Bindings
│     ↓
│   c.env
│
└── Variables
      ↓
   c.set / c.get
      │
      ├─ Config
      └─ Repositories
```

となります。

さらに、ジェネリクスでは、

```text
定義する側

<T>
↓
型パラメーター
```

```text
利用する側

<string>
<MeResponse>
<AppEnv>
↓
型引数
```

という関係があります。

例えば、

```ts
function identity<T>(value: T): T
```

に、

```ts
identity<string>("hello");
```

とすると、

```text
T = string
```

になります。

同じように、

```ts
api<MeResponse>("/api/me");
```

なら、

```text
T = MeResponse
Promise<T>
↓
Promise<MeResponse>
```

となり、

```ts
const result = await api<MeResponse>("/api/me");
```

とすると、

```text
result: MeResponse
```

になります。

そして、

```ts
new Hono<AppEnv>();
```

では、

```text
Hono側の型パラメーター
        ↓
     AppEnvを指定
        ↓
c.envやc.get()の型が決まる
```

という仕組みになっています。