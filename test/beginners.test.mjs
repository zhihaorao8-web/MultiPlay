import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('first use, local revision and second MCP window keep reports separate from permissions',async t=>{
  const base = mkdtempSync(path.join(tmpdir(),'新手 样本 '));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const root = path.join(base,'copies');
  const env = {USERPROFILE:base,APPDATA:base,LOCALAPPDATA:base,PATH:'',
    MULTIPLAY_REGISTRY_BASE:base,MULTIPLAY_PROJECTS:root,SystemRoot:process.env.SystemRoot};
  async function open(name) {
    const client = new Client({name,version:'1'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('dist/mcp.js')],
      cwd:base,env,stderr:'pipe'}));
    const call = async (name,args={}) => {
      const r = await client.callTool({name,arguments:args});
      assert(!r.isError,r.content[0].text);
      return r.structuredContent.data ?? r.structuredContent;
    };
    return {client,call};
  }
  const first = await open('author');
  const alias = {accountRef:'practice'};
  let plan;
  try {
    const report = await first.call('platform_onboarding');
    assert(report.results.every(r=>!r.authorized && r.installation.state==='missing'));
    for (const [platform,reported] of [['douyin','unavailable'],['xhs','notified']]) {
      const result = await first.call('platform_onboarding',{...alias,platform,reported});
      assert.equal(result.results[0].authorized,false);
    }
    for (const [projectId,name,scope] of [['pocket','一页月账','h5'],['tide','潮汐邮局','canvas2d']]) {
      cpSync(path.resolve('samples',projectId),path.join(root,projectId),{recursive:true});
      const requirements = await first.call('dev_requirements',{scope});
      assert.equal(requirements.results.length,2);
      const args = {projectId,name,version:'1.0.0'};
      const review = await first.call('project_register',args);
      assert.equal(review.state,'review');
      assert((await first.call('project_register',{...args,confirm:review.reviewCode})).created);
    }
    plan = await first.call('release_plan',{projectId:'pocket'});
    assert.equal(plan.state,'blocked');
    assert.equal(plan.targets.length,2);
    assert(plan.targets.every(t=>t.gaps.includes('BUILD_REQUIRED')));
  } finally { await first.client.close(); }

  const second = await open('editor');
  try {
    const {call} = second;
    assert.equal((await call('project_list')).projects.length,2);
    const state = await call('platform_onboarding',alias);
    assert.deepEqual(state.results.map(r=>r.report.state),['unavailable','notified']);
    const expired = await call('platform_onboarding',{...alias,platform:'xhs',reported:'expired'});
    assert.equal(expired.results[0].authorized,false);
    const args = {projectId:'pocket',version:'1.0.1'};
    appendFileSync(path.join(root,'pocket/app/style.css'),'\n#save{min-height:52px}\n');
    const review = await call('project_update',args);
    assert.equal(review.diff.changed,1);
    await call('project_update',{...args,confirm:review.reviewCode});
    assert((await call('release_status',{taskId:plan.taskId})).stale);
    const current = await call('project_status',{projectId:'pocket'});
    assert.deepEqual(current.versions.map(v=>v.version),['1.0.1','1.0.0']);
    assert(current.platforms.every(p=>p.issues.includes('MISSING_BINDING')));
  } finally { await second.client.close(); }
});
