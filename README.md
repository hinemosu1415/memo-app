# memo-app

React、Hono、Drizzle ORM、SQLiteで作った小さなメモアプリです。React Routerは使っていません。

## 起動

Node.js 22.13以上とpnpmが必要です。ルートで依存関係をインストールし、clientとserverをまとめて起動します。SQLiteファイルは`workspaces/server/data/app.sqlite`に保存します。サーバー起動時に未適用のDrizzleマイグレーションが実行されます。既存の`memos`テーブルとデータもそのまま利用できます。

```bash
pnpm install
pnpm dev
```

ブラウザで <http://localhost:5173> を開いてください。Viteが画面を配信し、`/api` をHono（ポート3001）へ転送します。

## ワークスペース

pnpmのワークスペースで、`@memo-app/client`と`@memo-app/server`を別パッケージとして管理します。各パッケージは自身の依存関係、設定、コマンドを持ちます。ルートのコマンドは対応するパッケージのコマンドを呼び出します。

```bash
pnpm dev:client   # clientだけ起動
pnpm dev:server   # serverだけ起動
pnpm check        # 両パッケージを型チェック
pnpm build        # clientをビルド
```

## データベース

テーブル定義を変更したら、次のコマンドでマイグレーションを生成します。生成されたSQLを確認してから起動してください。

```bash
pnpm db:generate
pnpm dev
```

サーバーを起動せずにマイグレーションだけ適用する場合は `pnpm db:migrate` を使います。別のSQLiteファイルで試す場合は `MEMO_DB_PATH=/tmp/memo-app.sqlite pnpm db:migrate` のように指定できます。

## 構成

- `pnpm-workspace.yaml`: パッケージの登録。
- `workspaces/client/tsconfig.json`、`workspaces/server/tsconfig.json`: パッケージごとのTypeScript設定。
- `workspaces/client/package.json`、`workspaces/server/package.json`: パッケージごとの依存関係とコマンド。
- `workspaces/client/index.html`、`workspaces/client/vite.config.ts`: clientの入口とVite設定。
- `workspaces/client/main.tsx`: Reactの画面。
- `workspaces/client/use-memos.ts`: メモの状態管理とAPI通信を行うカスタムフック。
- `workspaces/server/index.ts`: Repositoryの具体実装を生成・注入し、APIを登録してサーバーを起動します。
- `workspaces/server/factory.ts`: Honoのcontextに注入するRepositoryのinterfaceを型で定義します。
- `workspaces/server/routes/memo.ts`: APIのルーティング、入力の検証、レスポンスを担当します。
- `workspaces/server/repository/memo.ts`: メモの型とRepositoryのinterfaceを定義します。
- `workspaces/server/infrastructure/repository/sqlite/memo.ts`: Drizzle ORMを使ったRepositoryの具体実装です。
- `workspaces/server/db/schema.ts`: Drizzleのテーブル定義。
- `workspaces/server/db/index.ts`: SQLite接続とマイグレーションの実行。
- `workspaces/server/drizzle.config.ts`、`workspaces/server/drizzle/`: マイグレーションの設定とSQL。
- `workspaces/server/data/app.sqlite`: SQLiteファイル。

APIは`IMemoRepository`にだけ依存し、`index.ts`が`SqliteMemoRepository`をHonoのcontextに渡します。DB操作はRepositoryの具体実装に集約しています。

