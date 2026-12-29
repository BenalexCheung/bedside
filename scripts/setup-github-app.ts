/**
 * 一次性：用 GitHub App Manifest 流程创建登录用的 GitHub App。
 *
 *   node scripts/setup-github-app.ts <owner/repo> [站点地址]
 *   例：node scripts/setup-github-app.ts BenalexCheung/bedside https://benalexcheung.github.io/bedside/
 *
 * 打开 http://localhost:4567 → 跳转 GitHub，点 “Create GitHub App” →
 * GitHub 回调本地，脚本换取凭据并保存到 worker/.app-credentials.json（已 gitignore）。
 * 全程不需要手动复制 client secret。
 */
import { createServer } from 'node:http';
import { writeFileSync, chmodSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 4567;
const [repo, site = ''] = process.argv.slice(2);
if (!repo?.includes('/')) {
  console.error('用法：node scripts/setup-github-app.ts <owner/repo> [站点地址]');
  process.exit(1);
}
const owner = repo.split('/')[0];
const state = randomUUID();

const manifest = {
  name: `Bedside Reader (${owner})`.slice(0, 34),
  url: `https://github.com/${repo}`,
  description: '睡前读书：登录后在 GitHub Discussions 发表读书想法',
  hook_attributes: { url: 'https://example.com/unused', active: false },
  redirect_url: `http://localhost:${PORT}/callback`,
  callback_urls: [site, 'http://localhost:5173/'].filter(Boolean),
  // 公开 App：其他 GitHub 用户才能用它登录来参与讨论（App 没有 webhook，不做任何额外的事）
  public: true,
  default_permissions: { discussions: 'write' },
  request_oauth_on_install: false,
};

const page = (body: string) =>
  `<!doctype html><meta charset="utf-8"><body style="font:16px/1.7 -apple-system,sans-serif;max-width:640px;margin:80px auto;padding:0 20px">${body}</body>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');

  if (url.pathname === '/') {
    const json = JSON.stringify(manifest).replace(/</g, '\\u003c').replace(/"/g, '&quot;');
    res.end(
      page(`<h2>创建 GitHub App</h2>
      <p>即将跳转到 GitHub，确认 App 名称后点击 <b>Create GitHub App</b>。</p>
      <form id="f" method="post" action="https://github.com/settings/apps/new?state=${state}">
        <input type="hidden" name="manifest" value="${json}"><button>继续</button>
      </form><script>document.getElementById('f').submit()</script>`),
    );
    return;
  }

  if (url.pathname === '/callback') {
    if (url.searchParams.get('state') !== state) {
      res.statusCode = 400;
      res.end(page('state 不匹配，请从 http://localhost:4567 重新开始。'));
      return;
    }
    const code = url.searchParams.get('code');
    const r = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
      method: 'POST',
      headers: { Accept: 'application/vnd.github+json' },
    });
    const app = await r.json();
    if (!r.ok) {
      res.statusCode = 500;
      res.end(page(`换取凭据失败：${app.message ?? r.status}`));
      console.error('✗ 换取凭据失败', app);
      return;
    }
    const file = join(ROOT, 'worker', '.app-credentials.json');
    writeFileSync(
      file,
      JSON.stringify({ id: app.id, slug: app.slug, client_id: app.client_id, client_secret: app.client_secret, pem: app.pem, html_url: app.html_url }, null, 2),
    );
    chmodSync(file, 0o600);
    const install = `${app.html_url}/installations/new`;
    res.end(
      page(`<h2>✓ 已创建 ${app.name}</h2>
      <p>凭据已保存到本地 <code>worker/.app-credentials.json</code>。</p>
      <p>最后一步：<a href="${install}">安装到 ${repo}</a>（选择 Only select repositories → ${repo}）。</p>`),
    );
    console.log(`✓ 已创建 GitHub App：${app.html_url}`);
    console.log(`  Client ID：${app.client_id}`);
    console.log(`  凭据已保存：${file}`);
    console.log(`  下一步安装：${install}`);
    setTimeout(() => process.exit(0), 500);
    return;
  }
  res.statusCode = 404;
  res.end('not found');
});

server.listen(PORT, () => console.log(`打开 http://localhost:${PORT} 开始创建 GitHub App`));
