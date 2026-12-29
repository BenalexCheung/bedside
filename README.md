# 睡前读书（Bedside）

用 GitHub Discussions 做数据库的个人在线阅读站。

这是一个纯静态站点，部署在 GitHub Pages 上。提供书架、目录、阅读器、划线、想法、回复、点赞和阅读进度，交互参考微信读书。

## 架构

```
┌──────────────┐  build 时  ┌─────────────────────────┐
│ books/*.txt  │ ─────────▶ │ public/data/books/...   │  正文：静态 JSON，按章切分
└──────────────┘            └─────────────────────────┘
┌──────────────┐  build 时  ┌─────────────────────────┐
│ Discussions  │ ─────────▶ │ public/data/notes/...   │  想法快照：游客读这里
│ (想法/回复/赞)│ ◀───────── │ 浏览器（已登录）          │  登录用户实时读写 GraphQL
└──────────────┘            └─────────────────────────┘
┌──────────────┐
│ localStorage │  划线、阅读进度、阅读设置（私有数据）
└──────────────┘
┌──────────────┐
│ CF Worker    │  只做 OAuth code → token 交换，持有 client_secret
└──────────────┘
```

| 数据 | 存在哪里 | 原因 |
|---|---|---|
| 书籍正文 | 构建产物中的静态 JSON | 量大、只读，放进 Issue 或 Discussion 不合适 |
| 想法、回复、点赞 | GitHub Discussions（一章一帖，一条想法一个 comment，点赞用 👍 reaction） | 公开、可回复、有反应，在 GitHub 上也能直接阅读和管理 |
| 划线、进度、设置 | localStorage | 私有数据，不该公开到 Discussions |

**为什么选 Discussions 而不是 Issues**：Discussions 支持多级回复（comment 下可以有 reply），可以按分类隔离，不会挤占仓库的 Issue 列表，还有 giscus 等成熟的先例。缺点是它只有 GraphQL API，并且没有 token 就无法读取，所以本项目在构建时生成一份快照给游客看。

一条想法在 Discussion 里的格式如下（见 [src/lib/noteFormat.ts](src/lib/noteFormat.ts)）：

```md
> 被划线的原文

用户的想法

<!-- reader:{"v":1,"p":12,"s":5,"e":30} -->
```

## 目录

```
books/<id>/                        随仓库公开的书（只放公有领域作品，如示例书《吶喊》）
library/<id>/                      私有书库：独立的私有 git 仓库，已被本仓库忽略
scripts/build-books.ts             txt/epub → 按章切分的 JSON（含封面、插图）
scripts/fetch-discussions.ts       Discussions → 想法快照 JSON
src/lib/noteFormat.ts              想法的存储格式（前端与脚本共用）
src/lib/thoughts.ts                想法读写：实时 / 快照 / 本地三种来源
src/lib/auth.ts, github.ts         GitHub 登录与 GraphQL 客户端
src/lib/local.ts                   划线、进度、设置
src/lib/search.ts                  全文搜索（简繁互通，纯前端）
src/pages/Reader.tsx               阅读器：选区 → 锚点、标注渲染、进度
worker/oauth.ts                    Cloudflare Worker（OAuth 代理）
.github/workflows/deploy.yml       push 或 discussion 事件时 → 快照 + 构建 + 部署到 Pages
```

## 本地开发

```bash
pnpm install
pnpm dev          # 自动先运行 pnpm books
```

不配置 `.env.local` 时站点处于本地模式：所有功能都能用，想法只保存在本机。

## 接入 GitHub

想法存在 `VITE_GH_REPO` 仓库的 Discussions 里。仓库 ID 和分类 ID 会在登录后自动查询，不需要手动配置。

1. **开启 Discussions**：在仓库的 Settings → Features 中勾选 Discussions，并新建分类 `Reading Notes`，格式选 Open-ended。
2. **创建 GitHub App**：运行 `node scripts/setup-github-app.ts <owner/repo> <站点地址>`，然后打开 http://localhost:4567，在 GitHub 上点 Create。凭据会自动保存到 `worker/.app-credentials.json`（该文件已被 gitignore）。之后把 App 安装到想法仓库。
3. **部署 Worker**：
   ```bash
   cd worker
   npx wrangler login
   node -e 'process.stdout.write(require("./.app-credentials.json").client_secret)' | npx wrangler secret put GH_CLIENT_SECRET
   npx wrangler deploy
   ```
   `wrangler.toml` 里需要填写 `GH_CLIENT_ID` 和 `ALLOWED_ORIGINS`。
4. **配置变量**：本地写入 `.env.local`，CI 写入仓库的 Settings → Secrets and variables → Actions → **Variables**：

   | 变量 | 说明 |
   |---|---|
   | `VITE_GH_REPO` | 想法仓库，如 `BenalexCheung/bedside` |
   | `VITE_GH_CLIENT_ID` | GitHub App 的 Client ID |
   | `VITE_OAUTH_PROXY` | Worker 地址 |
   | `VITE_GH_CATEGORY` | 可选，分类名，默认为 `Reading Notes` |

   如果想法仓库不是部署站点的那个仓库，还需要加一个 secret `NOTES_TOKEN`（只读 Discussions 的 fine-grained PAT），供构建时导出快照。

公开到 Discussions 的划线原文最多保留 150 字（见 `MAX_PUBLIC_QUOTE`）。

## 全文搜索

构建时每本书会生成一份 `search.json`（纯文本段落），外加一张全站共用的逐字繁→简映射表 `search-map.json`（由 OpenCC 生成）。浏览器在第一次搜索时才下载语料，然后逐段匹配。

- 简繁互通，英文不分大小写；多个关键词用空格分隔，要求出现在同一段落
- 书架顶部可搜全部书籍；阅读器里按 `/` 或 `⌘K` 搜当前书，也可以勾选「全部书籍」
- 点击结果会跳到 `…/read/ch-xxx?p=段落&s=起&e=止`，并高亮命中的文字

## 书籍存放

| 目录 | 内容 | 是否进入本仓库 |
|---|---|---|
| `books/` | 公有领域作品，例如示例书《吶喊》 | 是 |
| `library/` | 你自己的书（受版权保护） | 否。它是一个独立的**私有**仓库，克隆到这个位置即可 |

本地构建会读取 `books/` 和存在的 `library/`。Deploy 工作流还会将私有仓库 `BenalexCheung/bedside-books` 检出到 `library/`，两处书籍都会进入部署产物。

**部署前请先为站点设置访问保护。** 私有仓库的权限不会保护发布后的正文、插图和搜索数据。在主仓库的 Actions Secrets 中添加 `BOOKS_TOKEN`，使用仅对 `bedside-books` 授予 Contents 只读权限的 fine-grained PAT。缺少令牌或读取失败时，工作流会停止部署。

## 添加书籍

在 `library/`（受版权保护的书）或 `books/`（公有领域）下新建一个目录，放入 `book.txt` 或 `book.epub`，再写一个 `meta.json`：

```json
{
  "id": "url-slug",
  "title": "书名",
  "author": "作者",
  "source": "book.epub",
  "order": 4,
  "coverColor": "#335",
  "tags": ["分类"],
  "strip": ["某水印网站\\.com"],
  "skip": ["版权信息"],
  "builtinHeadings": true
}
```

- **txt**：自动识别「第X部分」「第X章」「前言/自序/后记…」作为标题。缩进的目录项会被跳过。`strip` 里的正则用于删除水印行。
- **epub**：按 spine 顺序切章，标题取自 toc.ncx 或 nav，并自动提取封面和插图。`skip` 用来跳过版权页之类的章节。
  - 如果 epub 引用了远程图片，运行 `node scripts/fetch-images.ts <bookId>` 把它们下载到 `books/<id>/img/`，并生成映射表 `remote-images.json`。之后切书时会改用本地副本，避免外链失效。
- **需要预处理的书**（比如扫描 OCR 文本）：在书的目录里放一个 `prepare.ts`，把原文 `source.txt` 清理成 `book.txt`。例子见私有书库中的 `library/bokai-fuyun/prepare.ts`，它还会从同源的 epub 里取出插图，按上下文插回 txt。txt 里可以用 `![图说](img/001.jpg)` 引用书目录下的图片，用 `meta.json` 的 `cover` 指定封面。`meta.json` 里可以用 `partPattern` / `chapterPattern` 补充卷、章标题的正则。
- 根目录是放新书的「收件箱」，已加入 `.gitignore`。整理进 `books/` 之后，书才会进入版本库。
- 运行 `pnpm books` 后查看输出的章数和字数是否合理。重新生成时段落下标要保持稳定，否则已有的划线会错位（阅读器会按原文做一次模糊重定位兜底）。

## 免责声明

1. **本项目是阅读器软件，不提供任何书籍内容。** 源代码采用开源方式发布；书籍内容由使用者自行导入（放入 `books/` 目录），本项目不负责获取、分发或审核这些内容。
2. **书籍版权归原作者及出版方所有。** 使用者应确保自己有权阅读所导入的内容（例如自行购买的电子书），并仅供个人阅读使用。
3. **请勿公开分发受版权保护的书籍。** 书籍正文会被打包进构建产物，任何能访问到你的仓库或部署站点的人都能读到它们。对于受版权保护的书籍，请将其存放在私有位置，并为部署站点设置访问保护，或只在本地运行。
4. **用户发表的想法属于用户本人。** 想法会公开发布在 GitHub Discussions 中，并附带不超过 150 字的划线原文，作为评论性的引用。请勿通过想法大段转载原文。
5. **本项目按「现状」提供，不附带任何形式的担保。** 因使用本项目导入、存储或分发内容而产生的任何法律责任，由使用者自行承担。

## 后续可做

- 划线和进度同步到用户自己的 secret Gist（多端同步）
- “我的笔记”页：汇总全书的划线和想法，导出为 Markdown
- 热门划线：统计快照中各段落的想法数（`notes/<book>/index.json` 已经生成）
- PWA 离线阅读、翻页模式
