import { getToken, refreshToken, logout } from './auth.ts';

export class GitHubError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

/** 极简 GraphQL 客户端。Discussions 只有 GraphQL API，且即使只读也需要 token。 */
export async function graphql<T>(query: string, variables: Record<string, unknown> = {}, retry = true): Promise<T> {
  const token = getToken();
  if (!token) throw new GitHubError('未登录', 401);
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) {
    if (retry && (await refreshToken())) return graphql<T>(query, variables, false);
    logout();
    throw new GitHubError('登录已过期，请重新登录', 401);
  }
  const json = await res.json();
  if (json.errors?.length) throw new GitHubError(json.errors.map((e: { message: string }) => e.message).join('; '), res.status);
  return json.data as T;
}
