import { appendFileSync,readFileSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { attachDeliveryHost } from '../dist/delivery.js';
import { selectPacket } from '../dist/delivery-protocol.js';
import { hash } from '../dist/registry/files.js';
import { officialTransport } from '../dist/delivery-process.js';
import { fakeRun } from './delivery-runner.mjs';

const base=process.env.MULTIPLAY_REGISTRY_BASE;
const file=name=>path.join(base,name);
const read=name=>JSON.parse(readFileSync(file(name),'utf8'));
const reply=stdout=>({stdout,stderr:'',exit:0});
const xhs=data=>reply('UPLOAD_PROGRESS:100\nRESULT_JSON:'+JSON.stringify(data));
const qr=Buffer.from('89504e470d0a1a0a66616b65','hex');
const transport={
  mode:'fixture',
  async inspect(t) { return read(t.platform+'.json'); },
  async prepare(cmd,p,t) {
    if(t.platform==='douyin') return reply(JSON.stringify({ok:true,sha256:process.env.FAULT==='repack'?'changed':hash(p.bytes)}));
    if(!cmd.args.includes('--dry-run')) throw Error();
    return xhs({command:cmd.args[0],status:'dry_run',plan:{account:'private-subject',planHash:hash(JSON.stringify(cmd)),
      environment:'prod',apiBase:'https://edith.xiaohongshu.com',command:cmd.args[0],
      payload:cmd.body?{...cmd.body,source:'thirdAgent'}:{sha256:hash(p.bytes),md5:p.md5,size:p.bytes.length+(process.env.FAULT==='size'?1:0)}}});
  },
  async send(plan,packet,attempt) {
    const {command,action,planHash,target:t}=plan;
    appendFileSync(file('writes'),JSON.stringify(command)+'\n');
    if(process.env.FAULT==='crash') process.exit(9);
    if(process.env.FAULT==='timeout') throw Error('private-error');
    const dy=t.platform==='douyin';
    const upload=action==='upload';
    const data=dy?{ok:true,task_id:t.binding??'12345678',title:t.title,version:t.version,
      package_sha256:hash(packet.bytes),qr_path:'secret-qr'}:
      {status:'ok',command:action,data:upload?{fileId:'secret-id',md5:createHash('md5').update(packet.bytes).digest('hex'),
        size:packet.bytes.length,sha256:hash(packet.bytes)}:{previewUrl:'https://example.invalid/private',qrCodePath:'secret-qr'}};
    const response={attempt,planHash,reply:dy?reply(JSON.stringify(data)):xhs(data)};
    if(upload) response.archive=packet.bytes;
    else response.qr=qr;
    if(process.env.FAULT==='lost') {
      writeFileSync(file(attempt),JSON.stringify(response));
      throw Error('secret');
    }
    if(process.env.FAULT==='bad') response.archive=Buffer.from('unexpected');
    if(process.env.FAULT==='wrong') response.attempt='unrelated';
    if(process.env.FAULT==='noqr') delete response.qr;
    return response;
  },
  async lookup(plan,attempt) {
    const r=read(attempt);
    for(const k of ['archive','qr']) if(r[k]) r[k]=Buffer.from(r[k].data);
    return r;
  },
};
attachDeliveryHost({mode:'fixture',transport:process.env.TEST_PROCESS==='yes'?
  (g,guard)=>officialTransport(g,guard,fakeRun):transport,...(process.env.CHECK_LOCAL==='yes'?{}:
  {packet:async t=>selectPacket(t,read(t.platform+'-row.json'))})});
