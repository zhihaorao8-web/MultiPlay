import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { setup } from './delivery-setup.mjs';
import { mobileCall } from '../dist/mobile.js';

function reader(k) {
  const {req,env,put,data,done}=k;
  const request={...req,accountRef:'owner',environment:'prod'};
  const access={platform:req.platform,account:'private-subject',binding:'987654',expiresAt:data.expiresAt,
    ...(req.platform==='douyin'?{allowAutoUpdate:true}:{source:'thirdAgent',allowTelemetry:true,gate:data.gate})};
  const authorize=(patch={},override={})=>put('MultiPlay/delivery-fixture/'+req.jobId+'.track.json',
    JSON.stringify({...request,action:'release_track',targetDigest:done.targetDigest,uploadReceipt:done.uploadReceipt,
      access:{...access,...patch},...override}));
  const preload=['--import','./test/tracking-host.mjs'];
  const vars=FAULT=>({...env,FAULT,TEST_PLATFORM:req.platform,TEST_JOB:req.jobId});
  const cli=(fault='',patch={},enabled=true)=>{
    const result=spawnSync(process.execPath,[...(enabled?preload:[]),'dist/cli.js','release','track',
      JSON.stringify({...request,...patch})],{env:vars(fault),windowsHide:true,encoding:'utf8'});
    assert.ok(result.stdout,result.stderr);
    assert.doesNotMatch(result.stdout,/private-|secret-|987654|虚构样本|交付 替身/);
    return JSON.parse(result.stdout);
  };
  const mcp=async fault=>{
    const client=new Client({name:'track',version:'1'});
    await client.connect(new StdioClientTransport({command:process.execPath,args:[...preload,'dist/mcp.js'],env:vars(fault)}));
    try {return (await client.callTool({name:'release_track',arguments:request})).structuredContent;}
    finally {await client.close();}
  };
  return {authorize,cli,mcp};
}

export function trackingTests(kit) {
  for(const p of ['douyin','xhs']) {
    test(p+' tracking requires independent scoped permission and fails closed',t=>{
      const k=kit(t,p);
      const {authorize,cli}=reader(k);
      assert.equal(cli().state,'unknown');
      authorize();
      assert.equal(cli('',{},false).error.code,'TRACK_DISABLED');
      for(const patch of [{version:'1.2.9'},{platform:p==='xhs'?'douyin':'xhs'},{accountRef:'current'},
        {projectId:'other'},{mode:'live'},{action:'submit'},{environment:'beta'}]) assert.ok(cli('online',patch).error);
      for(const patch of [{account:'current'},{binding:'111'},{expiresAt:new Date(0).toISOString()},
        p==='douyin'?{allowAutoUpdate:false}:{allowTelemetry:false}]) {
        authorize(patch);assert.ok(cli('online').error);
      }
      authorize({},{uploadReceipt:'0'.repeat(64)});assert.ok(cli('online').error);
      assert.deepEqual(k.log('reads'),[]);
      authorize();
      for(const fault of ['identity','binding','version','denied','conflict','revoke','opaque'])
        assert.equal(cli(fault).state,'unknown',fault);
      for(const state of ['reviewing','approved','online']) {
        const result=cli(state);
        assert.equal(result.state,state,JSON.stringify(result));
        assert.equal(result.facts.online,state==='online');
        assert.equal(result.facts.approved,state==='approved');
        assert.equal(result.facts.ownerSubmitted,false);
      }
      assert.ok(k.log('reads').every(c=>['version','--help-json','auth','whoami','status'].includes(c)));
      assert.deepEqual(k.log('opens'),[]);
    });
    test(p+' rejected version remains queryable after corrected build, new acceptance and new page',async t=>{
      const context=setup(t);
      const k=kit(t,p,context);
      const track=reader(k);
      track.authorize();
      k.accept('android');k.accept('ios');
      const revision=k.phone('ios').revision;
      const code=k.cli().reviewCode;
      assert.equal(k.cli(code).state,'fixture_waiting_user');
      await k.mcp({witness:'opened'});
      if(p==='douyin') assert.equal(track.cli('waiting').facts.waitingOwner,true);
      await k.mcp({witness:'submitted'});
      if(p==='douyin') assert.equal(track.cli('waiting').state,'unknown');
      const prior=track.cli('rejected');
      assert.equal(prior.state,'rejected',JSON.stringify(prior));
      assert.equal(prior.simulated,true);
      assert.equal(prior.facts.ownerSubmitted,true);
      assert.deepEqual(prior.timeline.map(e=>e.event),['upload','preview','requested','opened','submitted','rejected']);
      assert.deepEqual((await track.mcp('rejected')).facts,prior.facts);
      const fresh=kit(t,p,context,'修改遮挡标题');
      assert.notEqual(k.done.uploadedDigest,fresh.done.uploadedDigest);
      assert.equal(fresh.cli().error.code,'PAGE_PHONE_REQUIRED');
      const {projectId,...phone}=fresh.req;
      assert.match(JSON.stringify(mobileCall({...phone,os:'ios',action:'confirm',revision,
        uploadedDigest:fresh.done.uploadedDigest})),/REVISION_CHANGED/);
      fresh.accept('android');
      assert.equal(fresh.cli().error.code,'PAGE_PHONE_REQUIRED');
      fresh.accept('ios');
      assert.equal(fresh.cli(code).error.code,'PAGE_CONFIRM_INVALID');
      const plan=fresh.cli();
      assert.equal(fresh.cli(plan.reviewCode).state,'fixture_waiting_user');
      assert.equal(fresh.cli('status').evidence.submittedAt,null);
      assert.equal(fresh.log('opens').length,2);
      const later=track.cli('rejected');
      assert.deepEqual(later.timeline.slice(0,-1),prior.timeline.slice(0,-1));
      assert.equal(later.timeline.at(-1).proof,prior.timeline.at(-1).proof);
    });
  }
}
