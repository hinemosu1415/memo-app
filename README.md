# memo-app

React、Hono、Drizzle ORM、Cloudflare D1で作った小さなメモアプリです。React Routerは使っていません。clientはCloudflare Vite plugin、serverはCloudflare Workersで動作します。

## 起動

Node.js 22.13以上とpnpmが必要です。ルートで依存関係をインストールし、ローカルD1へマイグレーションを適用してからclientとserverを起動します。ローカル開発にはCloudflareアカウントは不要です。

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

ブラウザで <http://localhost:5173> を開いてください。Viteが画面を配信し、開発時の`/api`をWranglerで起動したHono Worker（ポート3001）へ転送します。データは`workspaces/server/.wrangler/state/`内のローカルD1に保存されます。

## ワークスペース

pnpmのワークスペースで、`@memo-app/client`と`@memo-app/server`を別パッケージとして管理します。各パッケージは自身の依存関係、設定、コマンドを持ちます。ルートのコマンドは対応するパッケージのコマンドを呼び出します。

```bash
pnpm dev:client   # clientだけ起動
pnpm dev:server   # serverだけ起動
pnpm check        # 両パッケージを型チェック
pnpm build        # clientをビルド
```

## データベース

テーブル定義を変更したら、Drizzle Kitでマイグレーションを生成し、生成されたSQLを確認してからWranglerでローカルD1へ適用してください。

```bash
pnpm db:generate
pnpm db:migrate
```

`pnpm db:migrate`は`wrangler d1 migrations apply DB --local`を実行します。server起動時に自動適用はしません。旧版の`workspaces/server/data/app.sqlite`は削除せず残してありますが、現行serverは読み込みません。既存のメモを別の環境でも使う場合は、D1へデータを移す必要があります。

## Cloudflareへの配置前に必要な設定

serverの`wrangler.json`にある`"database_id": "dev"`はローカル開発用です。リモートD1を作成したら、実際のデータベースIDへ置き換え、リモートにもマイグレーションを適用してください。clientとserverを別のWorkerとして配置するため、clientのビルド時に`VITE_API_BASE_URL`へserverの公開URLを設定します。serverの`CLIENT_ORIGIN`にはclientの公開オリジンを設定します。これらの値は配置先が決まってから設定してください。

## 構成

- `pnpm-workspace.yaml`: パッケージの登録。
- `workspaces/client/tsconfig.json`、`workspaces/server/tsconfig.json`: パッケージごとのTypeScript設定。
- `workspaces/client/package.json`、`workspaces/server/package.json`: パッケージごとの依存関係とコマンド。
- `workspaces/client/index.html`、`workspaces/client/vite.config.ts`、`workspaces/client/wrangler.json`: clientの入口、Cloudflare Vite plugin、静的アセットのWorker設定。
- `workspaces/client/main.tsx`: Reactの画面。
- `workspaces/client/use-memos.ts`: メモの状態管理とAPI通信を行うカスタムフック。
- `workspaces/server/index.ts`: Repositoryの具体実装を生成・注入し、APIを登録したHonoアプリをWorkerとして公開します。
- `workspaces/server/factory.ts`: Honoのcontextに注入するRepositoryのinterfaceを型で定義します。
- `workspaces/server/routes/memo.ts`: APIのルーティング、入力の検証、レスポンスを担当します。
- `workspaces/server/repository/memo.ts`: メモの型とRepositoryのinterfaceを定義します。
- `workspaces/server/infrastructure/repository/d1/memo.ts`: D1用Drizzle ORMを使ったRepositoryの具体実装です。
- `workspaces/server/db/schema.ts`: Drizzleのテーブル定義。
- `workspaces/server/db/index.ts`: リクエストのD1 bindingからDrizzleのクライアントを生成。
- `workspaces/server/drizzle.config.ts`、`workspaces/server/drizzle/`: マイグレーション生成の設定とSQL。
- `workspaces/server/wrangler.json`: Worker、D1 binding、ローカル開発の設定。
- `workspaces/server/data/app.sqlite`: 旧版のSQLiteファイル。現行serverは使用しません。

APIは`IMemoRepository`にだけ依存し、`index.ts`がリクエストごとに`D1MemoRepository`をHonoのcontextに渡します。DB操作はRepositoryの具体実装に集約しています。

