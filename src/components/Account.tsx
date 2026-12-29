import { loginEnabled } from '../config.ts';
import { login, logout } from '../lib/auth.ts';
import { useViewer } from '../lib/useAuth.ts';

export function Account() {
  const viewer = useViewer();
  if (!loginEnabled) return <span className="muted small" title="配置 .env.local 后可用 GitHub 登录">本地模式</span>;
  if (!viewer)
    return (
      <button className="btn" onClick={login}>
        使用 GitHub 登录
      </button>
    );
  return (
    <span className="account">
      <img src={viewer.avatarUrl} alt="" />
      <span>{viewer.login}</span>
      <button className="link" onClick={logout}>
        退出
      </button>
    </span>
  );
}
