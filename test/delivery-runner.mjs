import { readFileSync,writeFileSync,appendFileSync,unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { hash } from '../dist/registry/files.js';

let lists=0;
export async function fakeRun(program,argv,cwd) {
  const base=process.env.MULTIPLAY_REGISTRY_BASE;
  const fault=process.env.FAULT;
  const dy=program!==process.execPath;
  const args=dy?argv:argv.slice(argv.findIndex(a=>a.endsWith('index.mjs'))+1);
  const [command]=args;
  const opt=flag=>args[args.indexOf(flag)+1];
  const log=(name,obj)=>appendFileSync(path.join(base,name),JSON.stringify(obj)+'\n');
  log('process-log',{program,argv,cwd,args});
  const raw=data=>({exit:0,stderr:'',stdout:JSON.stringify(data)});
  const result=extra=>({exit:0,stderr:'',stdout:'RESULT_JSON:'+JSON.stringify({command,status:'ok',...extra})});
  const subject='private-subject';
  if(dy) {
    if(command==='version') return raw({ok:true,channel:'release',version:'1.3.1'});
    if(command==='auth') return raw({ok:true,logged_in:true,access_granted:true,user_id:subject});
    if(command==='status') return raw({ok:true,task:{task_id:opt('--task'),version:process.env.TEST_PAGE_VERSION||'1.2.1',title:'虚构样本',
      stage_text:'处理成功',publish_status_text:fault==='posted'?'已投稿':'未投稿'}});
    if(command!=='real-device-preview') throw Error();
    log('writes',{args});
    const qr_path=path.join(cwd,'test.png');
    writeFileSync(qr_path,Buffer.from('89504e470d0a1a0a66616b65','hex'));
    return raw({ok:true,task_id:args[1],version:'1.2.1',qr_path});
  }
  if(command==='whoami') return result({credentials:{loggedIn:true,openId:fault==='other'?'other':subject,expireTimeMs:Date.now()+900000}});
  const app={appId:'987654',appName:'虚构样本',version:process.env.TEST_PAGE_VERSION==='1.2.2'?'1.2.1':'1.2.0',status:2};
  if(command==='list') {
    if(++lists===2 && ['expire','revoke','change'].includes(fault)) {
      const file=path.join(base,'MultiPlay','delivery-fixture',process.env.MULTIPLAY_FIXTURE_GRANT+'.access.json');
      const g=JSON.parse(readFileSync(file));
      if(fault==='revoke') unlinkSync(file);
      else {
        if(fault==='expire') g.expiresAt=new Date(0).toISOString();
        else g.target.title='替换作品';
        writeFileSync(file,JSON.stringify(g));
      }
    }
    const apps=JSON.parse(readFileSync(path.join(base,'xhs.json'))).linked?[app]:[];
    return result({data:{apps,total:apps.length}});
  }
  if(command==='status') return result({data:app});
  if(command==='history') return result({data:{appId:app.appId,versions:[{version:'1.1.0',auditStatus:2}]}});
  const bytes=readFileSync(opt('--file'));
  const pkg={sha256:hash(bytes),md5:createHash('md5').update(bytes).digest('hex'),size:bytes.length};
  if(args.includes('--dry-run')) return result({status:'dry_run',plan:{command,account:subject,environment:'prod',
    apiBase:fault==='gateway'?'https://example.invalid':'https://edith.xiaohongshu.com',
    ...(command==='preview'?{source:'thirdAgent'}:{}),payload:command==='preview'?JSON.parse(bytes):pkg,
    planHash:hash(bytes)}});
  if(!args.includes('--confirm') || opt('--confirm')!==hash(bytes)) throw Error();
  log('writes',{args});
  if(fault==='lost') throw Error('private-error');
  if(fault==='after') unlinkSync(path.join(base,'MultiPlay','delivery-fixture',process.env.MULTIPLAY_FIXTURE_GRANT+'.access.json'));
  if(fault==='progress') return {exit:0,stdout:'UPLOAD_PROGRESS:100',stderr:''};
  if(command==='upload') return result({data:{...pkg,fileId:'secret-id'}});
  const qrCodePath=opt('--qr-out');
  writeFileSync(qrCodePath,Buffer.from('89504e470d0a1a0a66616b65','hex'));
  return result({data:{qrCodePath:fault==='outside'?path.join(base,'test.png'):qrCodePath,previewUrl:'https://example.invalid/private'}});
}
