import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewXhs } from '../dist/status/xhs.js';
import { permits } from '../dist/status/runtime.js';
import { statusInput } from '../dist/status/contracts.js';

const q={platform:'xhs',environment:'prod',accountRef:'current',source:'live',scope:'list'};
const access={platform:'xhs',account:'current',source:'test',
  gate:'CLI_VERSION_JSON:{"status":"current","version":"1.0.7","tag":"latest","command":"redapp","env":"prod"}'};
const config={categories:[{code:'reading',name:'阅读'}],authorizations:[{code:'apiCloudStore'}],
  configs:{canSetPaid:'false'},debug:'private-debug'};
function fixture({pages=[{apps:[],total:0}],identity=()=>({}),settings=config}={}) {
  const calls=[];
  let count=0;
  function mock(target) {
    return async args=>{
      assert(permits(target,access,args));
      const command=args[0];
      calls.push(command);
      const fields=command==='whoami'?{credentials:{loggedIn:true,openId:'private-user',
        expireTimeMs:Date.now()+3_600_000,...identity(++count)}}:
        {data:command==='list'?pages[Number(args[4])-1]:settings};
      return {stdout:'RESULT_JSON:'+JSON.stringify({status:'ok',command,...fields}),stderr:'',exit:0};
    };
  }
  return {calls,review:()=>reviewXhs(q,access,mock(q),mock({...q,scope:'config'}),'阅读示例')};
}

test('only config scope permits the exact config command and is not public platform_status input',()=>{
  const configTarget={...q,scope:'config'};
  const cmd=['config','--source','test','--agent'];
  assert(!statusInput.safeParse(configTarget).success);
  assert(!permits(q,access,cmd));
  assert(permits(configTarget,access,cmd));
  for (const unexpected of [['upload','--agent'],[...cmd,'--confirm','x'],['config','--source','other','--agent'],
    ['list','--source','test','--page-num','1','--page-size','20','--agent']]) {
    assert(!permits(configTarget,access,unexpected));
  }
});
test('review preserves different IDs with similar titles, de-duplicates pages and exposes no raw identity',async ()=>{
  const a={appId:'private-a',appName:'阅读示例',version:'1.0.0'};
  const b={appId:'private-b',name:'《阅读 示例》',version:'1.0.1'};
  const c={appId:'private-c',appName:'private-name'};
  const f=fixture({pages:[{apps:[a,b],total:3},{apps:[b,c],total:3}]});
  const data=await f.review();
  assert.equal(data.total,3);
  assert.deepEqual(data.matches.map(m=>m.version),['1.0.0','1.0.1']);
  assert.notEqual(data.matches[0].ref,data.matches[1].ref);
  assert(!JSON.stringify(data).includes('private-'));
  assert.equal(data.paid,false);
  assert.equal(data.reward,null);
  assert.deepEqual(f.calls,['whoami','list','whoami','whoami','list','whoami','whoami','config','whoami']);
});
test('empty account is a complete result and config options do not grant permissions or select a version',async ()=>{
  const f=fixture({settings:{
    categories:[{code:'casual_game',name:'休闲玩法'}],
    authorizations:[{code:'apiCloudStore',name:'用户头像和昵称'}],
    advancedAbilityOptions:[{code:'ai_chat',name:'AI 对话能力'},{code:'apiCloudStore',name:'排行榜'}],
    configs:{canSetPaid:'true',canSetReward:'true'},
  }});
  const result=await f.review();
  assert.deepEqual(f.calls,['whoami','list','whoami','whoami','config','whoami']);
  assert.equal(result.coverage,'complete');
  assert.equal(result.total,0);
  assert.deepEqual(result.matches,[]);
  assert.equal(result.categories[0].label,'休闲玩法');
  assert.equal(result.authorizations[0].label,'用户头像和昵称');
  assert.equal(result.advanced[1].label,'排行榜');
  assert.equal(result.paid,true);
  assert.equal(result.reward,true);
  for(const field of ['appId','version','selectedPermissions','binding','confirm']) assert(!Object.hasOwn(result,field));
});
test('invalid login or near expiry stops before list and config, changed identity discards results',async ()=>{
  for (const login of [{loggedIn:false},{expireTimeMs:Date.now()+355000},{expireTimeMs:'n/a'}]) {
    const f=fixture({identity:()=>login});
    await assert.rejects(f.review(),/NOT_LOGGED_IN/);
    assert.deepEqual(f.calls,['whoami']);
  }
  for(const change of [2,3,4]) {
    const f=fixture({identity:n=>n===change?{openId:'different'}:{}});
    await assert.rejects(f.review(),/IDENTITY_UNVERIFIED/);
    assert.equal(f.calls.includes('config'),change===4);
  }
});
test('partial pages, missing names or inconsistent app titles never certify a clean target',async ()=>{
  const a={appId:'a',appName:'阅读示例'};
  for (const apps of [[a],[{appId:'a'}],[a,{...a,appName:'不同'}]]) {
    const f=fixture({pages:[{apps,total:2},{apps,total:2}]});
    await assert.rejects(f.review(),/INVALID_RECEIPT|PAGE_INCOMPLETE/);
    assert(!f.calls.includes('config'));
  }
  const incomplete=fixture({settings:{categories:[]}});
  await assert.rejects(incomplete.review(),/INVALID_RECEIPT/);
});
