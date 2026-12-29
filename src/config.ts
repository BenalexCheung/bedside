/**
 * 所有 GitHub 相关配置都从环境变量读取，见 .env.example。
 * 不配置时站点仍可阅读，想法功能退化为“仅本地”。
 */
export const config = {
  /** 存放想法的仓库，如 "yourname/bedside"（必须开启 Discussions） */
  repo: import.meta.env.VITE_GH_REPO as string | undefined,
  /** 存放想法的 Discussion 分类名称，需在仓库里手动创建 */
  category: (import.meta.env.VITE_GH_CATEGORY as string | undefined) || 'Reading Notes',
  /** GitHub App 的 client id */
  oauthClientId: import.meta.env.VITE_GH_CLIENT_ID as string | undefined,
  /** 交换 access token 的 Cloudflare Worker 地址，见 worker/oauth.ts */
  oauthProxy: import.meta.env.VITE_OAUTH_PROXY as string | undefined,
};

/** 公开到 Discussions 的引用原文最多保留的字数 */
export const MAX_PUBLIC_QUOTE = 150;

/** 站点名称：改这里即可（同时改 index.html 的 <title> 和 package.json 的 name） */
export const SITE_NAME = '睡前读书';
export const SITE_NAME_EN = 'Bedside';

export const githubEnabled = Boolean(config.repo);
export const loginEnabled = Boolean(githubEnabled && config.oauthClientId && config.oauthProxy);

export const dataUrl = (path: string) => `${import.meta.env.BASE_URL}data/${path}`;
