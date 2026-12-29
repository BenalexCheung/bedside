/**
 * Cloudflare Worker：用 code / refresh_token 向 GitHub 换取 access_token。
 * 这是整个系统唯一的“后端”，只做这一件事，不存任何数据。
 *
 * 部署：
 *   cd worker
 *   npx wrangler secret put GH_CLIENT_SECRET
 *   npx wrangler deploy
 */
interface Env {
  GH_CLIENT_ID: string;
  GH_CLIENT_SECRET: string;
  ALLOWED_ORIGINS: string; // 逗号分隔，如 "https://yourname.github.io,http://localhost:5173"
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin') ?? '';
    const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
    const cors: Record<string, string> = allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
      : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST' || !cors['Access-Control-Allow-Origin']) return new Response('Forbidden', { status: 403 });

    const { code, refresh_token } = (await req.json()) as { code?: string; refresh_token?: string };
    const params = new URLSearchParams({ client_id: env.GH_CLIENT_ID, client_secret: env.GH_CLIENT_SECRET });
    if (code) params.set('code', code);
    else if (refresh_token) {
      params.set('grant_type', 'refresh_token');
      params.set('refresh_token', refresh_token);
    } else return new Response(JSON.stringify({ error: 'missing code' }), { status: 400, headers: cors });

    const gh = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });
    return new Response(await gh.text(), { status: gh.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};
