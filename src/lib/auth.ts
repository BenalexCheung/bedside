/**
 * GitHub 登录（推荐 GitHub App 的 user-to-server 授权，权限只限 Discussions 读写、只安装在笔记仓库）。
 *
 * 浏览器 → github.com/login/oauth/authorize → 回到本站 ?code=xxx
 *        → POST 到 Cloudflare Worker（持有 client_secret）换 access_token → 存 localStorage
 *
 * 纯前端无法安全持有 client_secret，GitHub 的 token 接口也不支持 CORS，所以必须有这一层很薄的代理。
 */
import { config } from '../config.ts';

const TOKEN_KEY = 'gh:token';
const REFRESH_KEY = 'gh:refresh';
const VIEWER_KEY = 'gh:viewer';
const STATE_KEY = 'gh:state';
const RETURN_KEY = 'gh:return';

export interface Viewer {
  login: string;
  avatarUrl: string;
}

type Listener = (v: Viewer | null) => void;
const listeners = new Set<Listener>();
export function onAuthChange(fn: Listener) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const emit = () => listeners.forEach((fn) => fn(getViewer()));

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export function getViewer(): Viewer | null {
  const raw = localStorage.getItem(VIEWER_KEY);
  return raw ? JSON.parse(raw) : null;
}

const redirectUri = () => location.origin + location.pathname;

export function login() {
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  sessionStorage.setItem(RETURN_KEY, location.hash);
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', config.oauthClientId!);
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('state', state);
  location.href = url.toString();
}

export function logout() {
  [TOKEN_KEY, REFRESH_KEY, VIEWER_KEY].forEach((k) => localStorage.removeItem(k));
  emit();
}

async function exchange(payload: { code: string } | { refresh_token: string }) {
  const res = await fetch(config.oauthProxy!, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  if (!res.ok || !json.access_token) throw new Error(json.error_description || json.error || '换取 token 失败');
  localStorage.setItem(TOKEN_KEY, json.access_token);
  if (json.refresh_token) localStorage.setItem(REFRESH_KEY, json.refresh_token);
}

let refreshing: Promise<boolean> | null = null;
export function refreshToken(): Promise<boolean> {
  const rt = localStorage.getItem(REFRESH_KEY);
  if (!rt || !config.oauthProxy) return Promise.resolve(false);
  refreshing ??= exchange({ refresh_token: rt })
    .then(() => true, () => false)
    .finally(() => (refreshing = null));
  return refreshing;
}

async function loadViewer() {
  const res = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('获取用户信息失败');
  const u = await res.json();
  localStorage.setItem(VIEWER_KEY, JSON.stringify({ login: u.login, avatarUrl: u.avatar_url }));
}

/** 应用启动时调用：处理 OAuth 回调 */
export async function handleOAuthCallback() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  if (!code) return;
  const ok = params.get('state') === sessionStorage.getItem(STATE_KEY);
  const back = sessionStorage.getItem(RETURN_KEY) || '';
  sessionStorage.removeItem(STATE_KEY);
  history.replaceState(null, '', location.pathname + back);
  if (!ok) return;
  try {
    await exchange({ code });
    await loadViewer();
  } catch (e) {
    console.error(e);
    alert(`登录失败：${(e as Error).message}`);
  }
  emit();
}
