# モノレポとpnpm Workspace

## 1. モノレポとは

**モノレポ（Monorepo）**とは、複数のプロジェクトやパッケージを1つのGitリポジトリで管理する構成です。

memo-appの変更前と変更後の構成を比較してみましょう（主要なファイルのみ記載）。

### 1.1 単一パッケージ構成(変更前)

```text
memo-app/
├── package.json
├── pnpm-lock.yaml
├── pnpm-workspace.yaml
├── tsconfig.json
├── vite.config.ts
├── drizzle.config.ts
└── workspaces/
    ├── client/
    │   └── main.tsx
    └── server/
        └── index.ts
```

clientとserverのディレクトリは分かれていますが、依存関係やscriptsはルートの`package.json`で管理しています。

### 1.2 モノレポ構成(変更後)

```text
memo-app/
├── package.json
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
└── workspaces/
    ├── client/
    │   ├── package.json
    │   ├── tsconfig.json
    │   ├── vite.config.ts
    │   ├── wrangler.json
    │   └── main.tsx
    └── server/
        ├── package.json
        ├── tsconfig.json
        ├── drizzle.config.ts
        ├── wrangler.json
        └── index.ts
```

clientとserverがそれぞれ`package.json`を持つことで、独立したパッケージとして依存関係やscriptsを管理できます。

TypeScriptやVite、Drizzleの設定も、それぞれ使用するパッケージに配置しています。

## 2. pnpm Workspace

**pnpm Workspace**は、複数のパッケージを1つのリポジトリ内でまとめて管理する機能です。

`pnpm-workspace.yaml`

```yaml
packages:
  - "workspaces/*"

allowBuilds:
  esbuild: true
  workerd: true

minimumReleaseAgeExclude:
  - "@cloudflare/workers-utils@0.67.1"
  - miniflare@5.20261217.1
  - wrangler@4.176.2
```

- `packages`：`workspaces/*`で直下のパッケージを対象に指定します。今回の構成ではclient・serverとルート自身がWorkspaceに含まれます。
- `allowBuilds`：指定した依存パッケージのインストール時のビルドスクリプトを許可します。サプライチェーン攻撃（悪意ある postinstall による任意コード実行）を抑えるためのセキュリティ設定です。インストールしたパッケージがスクリプトを走らせようとしたとき、明示的に許可されたものだけ実行する仕組みです。

また、`pnpm-lock.yaml`はルートに1つだけ置かれています。各パッケージで使用するライブラリのバージョンや依存関係は、このファイルにまとめて記録されます。

## 3. 各パッケージの `package.json`

各`package.json`は、パッケージの名前、依存関係、実行コマンドを定義しています。

| ファイル | パッケージ名（name） | 役割 |
| --- | --- | --- |
| `package.json` | `memo-app` | アプリ全体の起動やコマンドの振り分け |
| `workspaces/client/package.json` | `@memo-app/client` | Reactの開発・ビルド |
| `workspaces/server/package.json` | `@memo-app/server` | Hono API・データベース操作 |

### 3.1 serverの `package.json` を読んでみよう

`workspaces/server/package.json` から、型チェックに関係する設定と冒頭の3項目を抜粋します。

```json
{
  "name": "@memo-app/server",
  "private": true,
  "type": "module",
  "scripts": {
    "check": "tsc --noEmit"
  }
}
```

| 項目 | 今回の設定の意味 |
| --- | --- |
| `name` | パッケージの名前です。`@memo-app` の部分を **スコープ** と呼びます。clientとserverには同じスコープを付けています。 |
| `private` | `true` にすると、npmがこのパッケージの公開（`npm publish`）を拒否します。GitHubの公開範囲やAPIへのアクセスには影響しません。 |
| `type` | `"module"` を指定すると、Node.jsはこのパッケージの `.js` ファイルを、`import` や `export` を使うESモジュールとして扱います。 |
| `scripts` | コマンドに名前を付けて登録します。ここでは `check` という名前で、ファイルを出力せずに型チェックを行う `tsc --noEmit` を実行できます。 |

なお、`type` はモジュール形式の指定です。今回のserverでは、ローカルのWorker実行には `wrangler` を、型チェックには `tsc` を使います。

例えば、依存関係をインストールした後、ルートで次のコマンドを実行すると、serverだけを型チェックできます。

```bash
pnpm --filter @memo-app/server run check
```

`--filter` の後ろにある `@memo-app/server` は **どのパッケージで実行するか** を、`run` の後ろにある `check` は **どのスクリプトを実行するか** を指定しています。

では、`tsc` はどこに入っているのでしょうか？

### 3.2 依存関係の管理

`tsc` は `typescript` パッケージに含まれるコマンドです。serverでは型チェックに使うため、`typescript` を `devDependencies` に記載しています。

- **dependencies** には、Honoなどアプリケーションの動作に必要なライブラリを記載します。
- **devDependencies** には、開発・ビルド・型チェックなどに使うツールを記載します。

今回のmemo-appでは、それぞれ次のように分かれています（一部抜粋）。

| パッケージ | dependencies | devDependencies |
| --- | --- | --- |
| ルート | なし | concurrently |
| client | react、react-dom | vite、@cloudflare/vite-plugin、wrangler、typescript |
| server | hono、drizzle-orm、valibot | drizzle-kit、wrangler、@cloudflare/workers-types、typescript |

**どのパッケージがどのライブラリに依存しているのかが明確になる**ことが、パッケージを分けるメリットです。

モノレポでは共通の型定義などを別パッケージにして共有することもできます。現在のmemo-appは従来どおりHTTP APIで通信し、clientとserverは互いのパッケージを依存関係として宣言していません。

## 4. pnpmコマンドの実行

### 4.1 依存関係のインストール

リポジトリのルートで次のコマンドを実行します。

```bash
pnpm install
```

今回のWorkspace構成では、ルート・client・serverの依存関係をまとめてインストールできます。

### 4.2 パッケージを指定した実行

3.1で使った `--filter` に指定するパッケージ名を変えてみましょう。

```bash
pnpm --filter @memo-app/client run check
pnpm --filter @memo-app/server run check
```

どちらも `tsc --noEmit` を実行しますが、作業ディレクトリが異なるため、それぞれの `tsconfig.json` を使って型チェックします。

clientの開発サーバーを起動する場合は、実行するスクリプトを `dev` に変えます。

```bash
pnpm --filter @memo-app/client run dev
```

clientにライブラリを追加する場合も、同じように対象を指定できます。

```bash
pnpm --filter @memo-app/client add <ライブラリ名>
```

serverの場合は`@memo-app/server`を指定します。開発用の依存関係として追加する場合には`-D`を付けます。

### 4.3 ルートからのコマンド実行

ルートの`package.json`には、各パッケージを操作するコマンドをまとめています。

```bash
pnpm dev
```

clientとserverが次のように起動します。

```text
pnpm dev（ルート）
    │
    ├── dev:client
    │   └── clientのdev → Cloudflare Vite pluginを使うVite
    │
    └── dev:server
        └── serverのdev → Wrangler
```

```json
{
  "name": "memo-app",
  "private": true,
  "scripts": {
    "dev": "concurrently -k \"pnpm dev:server\" \"pnpm dev:client\"",
    "dev:server": "pnpm --filter @memo-app/server dev",
    "dev:client": "pnpm --filter @memo-app/client dev"
  }
}
```

`concurrently`で2つの起動処理を並行実行し、`--filter`で対象を選択しています。

| ルートから実行するコマンド | 処理 |
| --- | --- |
| `pnpm dev` | clientとserverを起動 |
| `pnpm dev:client` | clientのみ起動 |
| `pnpm dev:server` | serverのみ起動 |
| `pnpm build` | clientのビルド |
| `pnpm check` | clientとserverの型チェック |
| `pnpm db:generate` | serverのマイグレーション生成 |
| `pnpm db:migrate` | serverのローカルD1へマイグレーション適用 |

`--filter`で指定したパッケージのディレクトリが実行時の作業ディレクトリになるため、serverのDrizzle設定では`./db/schema.ts`のようにserverを基準とした相対パスを利用できます。

## 5. （補足）npxとは

`npx`はnpmパッケージの実行コマンドを利用する仕組みです。ローカルにないパッケージは必要に応じて取得して実行できます。

例えば、Viteのプロジェクト作成ツールを実行できます。

```bash
npx create-vite@latest
```

pnpmでは、用途に応じて次のコマンドを使います（対象パッケージのディレクトリで実行する例）。

| コマンド | 用途 |
| --- | --- |
| `pnpm run dev` | package.jsonに定義したscriptの実行 |
| `pnpm exec tsc --noEmit` | インストール済みのTypeScriptのコマンドを実行 |
| `pnpm dlx create-vite@latest` | ツールを一時的に取得して実行 |

外部のツールを取得して実行する際は、パッケージ名や配布元を確認してください。

## 6. (補足)リファクタリングとは

リファクタリング（Refactoring）とは、ソフトウェアの外部から見た振る舞い（仕様や機能）を変えずに、内部のコード構造を整理・改善することです。

commitメッセージには`refactor:`を使うと良いです
