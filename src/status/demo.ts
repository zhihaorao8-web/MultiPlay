import { type Run, type Target } from './contracts.js';

// A reproducible offline example. Uses the live parsers and pagination logic.
export function demo(q: Target): { access: unknown; run: Run } {
  const common = {
    account: 'demo-user', expiresAt: '2099-01-01T00:00:00Z',
    ...(q.bindingRef && { binding: 'demo-1' }),
  };
  const dy = q.platform === 'douyin';
  const access = dy ? { ...common, platform: q.platform, allowAutoUpdate: true } : {
    ...common, platform: q.platform, allowTelemetry: true, source: 'demo',
    gate: 'CLI_VERSION_JSON:' + JSON.stringify({
      command: 'redapp', env: q.environment, status: 'current', version: '1.0.7', tag: 'latest',
    }),
  };
  const run: Run = async args => {
    const command = args[0];
    const receipt = (obj: unknown) => ({ exit: 0, stderr: '', stdout: (dy ? '' : 'RESULT_JSON:') + JSON.stringify(obj) });
    if (dy) {
      const task = { task_id: 'demo-1', version: 1, stage_text: '处理成功', publish_status_text: '未投稿' };
      switch (command) {
        case 'version': return receipt({ version: '1.3.1', channel: 'release' });
        case '--help-json': return receipt({ version: '1.3.1', commands: [
          { path: ['auth', 'status'], flags: [{ name: '--require-access' }] },
          { path: ['status'], flags: [{ name: '--task' }] }, { path: ['list'] },
        ].map(c => ({ ...c, writes: false, implemented: true })) });
        case 'auth': return receipt({ logged_in: true, access_granted: true, user_id: common.account });
        case 'list': return receipt({ tasks: [task] });
        case 'status': return receipt({ task });
      }
    }
    const ok = (data: unknown) => receipt({ status: 'ok', command, data });
    const app = { appId: 'demo-1', status: 2, auditStatus: 2, version: '1.0.0' };
    switch (command) {
      case 'whoami': return receipt({ status: 'ok', command,
        credentials: { loggedIn: true, openId: common.account, expireTimeMs: Date.now() + 3600000 } });
      case 'status': return ok(app);
      case 'history': return ok({ versions: [app, { ...app, status: 3, auditStatus: 3, version: '1.0.1' }] });
      case 'list': {
        const second = args[args.indexOf('--page-num') + 1] === '2';
        const middle = { appId: 'demo-2', status: 1 };
        return ok({ apps: second ? [middle, { appId: 'demo-3', status: 0 }] : [app, middle], total: 3 });
      }
      default: throw new Error('Unexpected simulation command');
    }
  };
  return { access, run };
}
