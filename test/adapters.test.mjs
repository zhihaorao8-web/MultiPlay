import test from 'node:test';
import assert from 'node:assert/strict';
import { readTarget } from '../dist/status/service.js';
import { statusInput } from '../dist/status/contracts.js';
import { demo } from '../dist/status/demo.js';
import { checkGate } from '../dist/status/xhs.js';
import { permits } from '../dist/status/runtime.js';

const secret = 'private-synthetic-value';
const target = (platform, fields = {}) =>
  statusInput.parse({ platform, source: 'live', accountRef: 'test', ...fields });
const dy = target('douyin');
const xhs = target('xhs');
const bound = { scope: 'bound', bindingRef: 'example' };
const error = code => e => e.code === code && !e.message.includes(secret);
const receipt = (obj, exit = 0) => ({ stdout: JSON.stringify(obj), stderr: '', exit });
const result = (command, data) => ({ stdout: 'RESULT_JSON:' + JSON.stringify({ command, status: 'ok', data }), stderr: '', exit: 0 });
const account = fields => ({
  stdout: 'RESULT_JSON:' + JSON.stringify({ command: 'whoami', status: 'ok', credentials: {
    loggedIn: true, expireTimeMs: String(Date.now() + 3600000), openId: 'demo-user', ...fields,
  } }), stderr: '', exit: 0,
});

function harness(query, overrides = {}, access = {}) {
  const sample = demo(query);
  const calls = [];
  const run = async args => {
    calls.push(args);
    const reply = overrides[args[0]];
    if (typeof reply === 'function') return reply(args, sample.run);
    return reply ?? sample.run(args);
  };
  return { calls, read: () => readTarget(query, { ...sample.access, ...access }, run) };
}

test('Douyin invitation requirement is distinct from missing evidence and generic denial', async () => {
  for (const status_code of [40380,'40380']) {
    const h = harness(dy,{auth:receipt({logged_in:true,status_code},1)});
    await assert.rejects(h.read(),error('NOT_ENABLED'));
    assert.ok(!h.calls.some(a=>a[0]==='list'));
  }
  await assert.rejects(harness(dy,{auth:receipt({logged_in:true})}).read(),error('INVALID_RECEIPT'));
});

test('authorization and gate checks stop before any executable starts', async () => {
  for (const [q, grant, code] of [
    [dy, { expiresAt: '2001-01-01T00:00:00Z' }, 'AUTHORIZATION_REQUIRED'],
    [dy, { allowAutoUpdate: false }, 'UPDATE_CONSENT_REQUIRED'],
    [xhs, { allowTelemetry: false }, 'TELEMETRY_CONSENT_REQUIRED'],
    [xhs, { source: '--api-base' }, 'AUTHORIZATION_REQUIRED'],
    [xhs, { command: 'submit' }, 'AUTHORIZATION_REQUIRED'],
    [xhs, { gate: 'invalid' }, 'VERSION_GATE'],
    [target('xhs', bound), { binding: '../escape' }, 'AUTHORIZATION_REQUIRED'],
  ]) {
    const h = harness(q, {}, grant);
    await assert.rejects(h.read(), error(code));
    assert.equal(h.calls.length, 0);
  }
});

test('execution boundary rejects write verbs, login, environment switches and scope expansion', async () => {
  for (const q of [dy, xhs, target('douyin', bound), target('xhs', bound),
      target('xhs', { ...bound, scope: 'history', environment: 'beta' })]) {
    const h = harness(q);
    await h.read();
    const { access } = demo(q);
    for (const args of h.calls) {
      assert(permits(q, access, args));
      assert(!permits(q, access, [...args, '--env', 'beta']));
    }
    for (const args of [['upload'], ['submit'], ['login'], ['upgrade'], ['logout'], ['status', '--task', 'other', '--json'],
        ['list', '--source', 'demo', '--page-num', '51', '--page-size', '20', '--agent']]) {
      assert(!permits(q, access, args));
    }
  }
});

test('Douyin matching account ID and eligibility still require explicit boolean login success', async () => {
  const matched = {user_id:'demo-user', access_granted:true};
  for (const q of [target('douyin',{scope:'account'}),dy,target('douyin',bound)]) {
    for (const [fields,code] of [
      [{},'INVALID_RECEIPT'],[{logged_in:null},'INVALID_RECEIPT'],[{logged_in:'true'},'INVALID_RECEIPT'],
      [{logged_in:1},'INVALID_RECEIPT'],[{logged_in:false},'NOT_LOGGED_IN'],
      [{logged_in:true,access_granted:false,status_code:'40380'},'NOT_ENABLED'],
      [{logged_in:true,access_granted:false},'PERMISSION_DENIED'],
    ]) {
      const h = harness(q,{auth:receipt({...matched,...fields})});
      await assert.rejects(h.read(),error(code));
      assert.deepEqual(h.calls.map(a=>a[0]),['version','--help-json','auth']);
    }
    const ok = harness(q);
    await ok.read();
    assert.equal(ok.calls.at(-1)[0],q.scope === 'account' ? 'auth' : q.scope === 'bound' ? 'status' : 'list');
  }
});

test('Douyin reads current session only when explicitly selected, list scope stays limited', async () => {
  const overrides = { auth: receipt({ ok: true, logged_in: true, access_granted: true }), list: receipt({ ok: true, tasks: [] }) };
  const named = harness(dy, overrides);
  await assert.rejects(named.read(), error('IDENTITY_UNVERIFIED'));
  assert(!named.calls.some(a => a[0] === 'list'));
  const h = harness(target('douyin', { accountRef: 'current' }), overrides, { account: 'current' });
  const data = await h.read();
  assert.deepEqual(h.calls, [['version', '--json'], ['--help-json'], ['auth', 'status', '--require-access', '--json'], ['list', '--json']]);
  assert.equal(data.coverage, 'unknown');
  assert.deepEqual(data.issues, ['COVERAGE_UNKNOWN']);
  assert.deepEqual(data.items, []);
});

test('Douyin bound receipt keeps processing and submission independent, never infers approval', async () => {
  const q = target('douyin', bound);
  const response = { ok: true, task_id: 'demo-1', version: 3, task: { stage_text: '处理成功' },
    publish_status_text: '已投稿', url: secret, fail_reason: secret };
  const h = harness(q, { status: receipt(response) });
  const data = await h.read();
  assert.deepEqual(h.calls.at(-1), ['status', '--task', 'demo-1', '--json']);
  assert.equal(data.items[0].status, '处理成功');
  assert.equal(data.items[0].submission, '已投稿');
  assert.equal(data.items[0].audit, '未知');
  assert(!JSON.stringify(data).includes(secret));
  await assert.rejects(harness(q, { status: receipt({ ...response, task_id: 'other' }) }).read(), error('TARGET_MISMATCH'));
});

test('Douyin help refuses unsupported versions, commands marked as writes, and missing flags', async () => {
  const notAllowed = [
    { version: receipt({ version: '0.1.0' }) },
    { '--help-json': receipt({ version: '1.3.1', commands: [] }) },
    { '--help-json': receipt({ version: '1.3.1', commands: [
      { path: ['auth', 'status'], writes: false, flags: [{ name: '--require-access' }], implemented: true },
      { path: ['list'], writes: true, implemented: true },
    ] }) },
  ];
  for (const overrides of notAllowed) {
    const h = harness(dy, overrides);
    await assert.rejects(h.read(), e => ['UNSUPPORTED', 'VERSION_GATE'].includes(e.code));
    assert(!h.calls.some(a => ['auth', 'list'].includes(a[0])));
  }
});

test('Douyin exit codes and qualification failures never start login or query', async () => {
  for (const [exit, code] of [[2,'UNSUPPORTED'],[3,'VERSION_GATE'],[4,'NOT_LOGGED_IN'],
    [5,'QUERY_FAILED'],[6,'QUERY_FAILED'],[7,'INTERACTION_REQUIRED'],[0,'PERMISSION_DENIED']]) {
    const h = harness(dy, { auth: receipt(exit ? { error: secret } : { access_granted: false }, exit) });
    await assert.rejects(h.read(), error(code));
    assert.equal(h.calls.at(-1)[0], 'auth');
  }
});

test('redapp version gate validates environment, release line, status and exact installed version', () => {
  const make = extra => 'CLI_VERSION_JSON:' + JSON.stringify({
    version: '1.0.7', tag: 'latest', command: 'redapp', env: 'prod', status: 'current', ...extra,
  });
  for (const fields of [{ env: 'beta' }, { version: '0.2.2' }, { status: 'error' }, { tag: 'beta' }, { command: undefined }]) {
    assert.throws(() => checkGate(make(fields), 'prod'), error('VERSION_GATE'));
  }
  for (const status of ['current','installed','updated']) checkGate(make({ env: 'beta', status }), 'beta');
});

test('redapp prod handles string expiry, unknown fields, overlapping pages and explicit empty', async () => {
  const h = harness(xhs, { whoami: account({}) });
  const data = await h.read();
  assert.equal(data.items.length, 3);
  assert.equal(data.coverage, 'complete');
  assert.equal(data.nextPage, null);
  assert.deepEqual(h.calls.filter(a => a[0] === 'list'), [1,2].map(n =>
    ['list','--source','demo','--page-num',String(n),'--page-size','20','--agent']));
  const empty = await harness(xhs, { list: result('list', { apps: [], total: 0 }) }).read();
  assert.deepEqual(empty, { items: [], coverage:'complete', nextPage:null, issues:[] });
});

test('redapp beta account and bound/history queries use only approved inputs and filter identity fields', async () => {
  const q = target('xhs', { ...bound, environment: 'beta' });
  const h = harness(q, { status: result('status', { appId: 'demo-1', status: 2, auditStatus: 3, url: secret, userId: secret }) });
  const data = await h.read();
  assert(h.calls.every(a => a.slice(-3).join(' ') === '--env beta --agent'));
  assert.deepEqual(h.calls[1].slice(0, 5), ['status', '--source','demo','--app-id','demo-1']);
  assert.equal(data.items[0].status, '已发布');
  assert.equal(data.items[0].audit, '审核驳回');
  assert(!JSON.stringify(data).includes(secret));
  const history = await harness({ ...q, scope: 'history' }).read();
  assert.deepEqual(history.items.map(i => i.audit), ['审核通过', '审核驳回']);
  await assert.rejects(harness(q, { status: result('status', { appId:'other' }) }).read(), error('TARGET_MISMATCH'));
});

test('missing, expired or wrong account prevents any redapp business query', async () => {
  for (const fields of [{ loggedIn:false }, { expireTimeMs: Date.now() + 350000 }, { expireTimeMs:null },
    { expireTimeMs:'tomorrow' }, { openId: 'other' }]) {
    const h = harness(xhs, { whoami: account(fields) });
    await assert.rejects(h.read(), error(fields.openId ? 'IDENTITY_UNVERIFIED' : 'NOT_LOGGED_IN'));
    assert.deepEqual(h.calls, [['whoami','--agent']]);
  }
});

test('account change discards even earlier page results', async () => {
  let calls = 0;
  const h = harness(xhs, { whoami: () => account(++calls === 4 ? { openId:'changed' } : {}) });
  await assert.rejects(h.read(), error('IDENTITY_UNVERIFIED'));
});

test('duplicate, malformed, changing and failed pages preserve earlier records with next page', async () => {
  const page = (ids, total = 3) => result('list', { apps: ids.map(appId => ({ appId })), total });
  for (const second of [page(['a','b']), page([]), page(['c'],4), page(['c',null]), page(['c','d']),
    { stdout:'', stderr:'RESULT_JSON:{"status":"error","code":"REQUEST_FAILED"}', exit:1 }]) {
    let n = 0;
    const data = await harness(xhs, { list: () => ++n === 1 ? page(['a','b']) : second }).read();
    assert.equal(n, 2);
    assert.equal(data.coverage, 'partial');
    assert.equal(data.items.length, 2);
    assert.equal(data.nextPage, 2);
  }
});

test('non-JSON, stderr business failure, interactive and ambiguous receipts do not leak or report empty', async () => {
  const ok = result('list', { apps: [], total: 0 }).stdout;
  for (const [stdout, stderr, code] of [
    ['UPLOAD_PROGRESS:100', '', 'INVALID_RECEIPT'], [secret, '', 'INVALID_RECEIPT'],
    [ok, 'PROMPT:' + secret, 'INTERACTION_REQUIRED'], [ok, ok, 'INVALID_RECEIPT'],
    ['', 'RESULT_JSON:{"status":"error","code":"AUTH_REQUIRED","message":"HTTP 403"}', 'PERMISSION_DENIED'],
    ['', 'RESULT_JSON:{"status":"error","code":"AUTH_REQUIRED","message":"HTTP 401"}', 'NOT_LOGGED_IN'],
    ['', 'RESULT_JSON:{"status":"error","code":"API_REJECTED"}', 'QUERY_FAILED'],
    [result('status', {}).stdout, '', 'INVALID_RECEIPT'],
  ]) {
    await assert.rejects(harness(xhs, { list: { exit:0, stdout, stderr } }).read(), error(code));
  }
});
