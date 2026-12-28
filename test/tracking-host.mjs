import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { attachTrackingFixture } from '../dist/tracking.js';
import { demo } from '../dist/status/demo.js';

const {FAULT:f,TEST_PAGE_VERSION:version,TEST_PLATFORM:platform,MULTIPLAY_REGISTRY_BASE:base}=process.env;
const dy=platform==='douyin';
const subject=f==='identity'?'wrong':'private-subject';
const key=f==='binding'?'999999':'987654';
const common={version:f==='version'?'1.2.9':version,reason:'private-text'};
attachTrackingFixture(async args=>{
  const command=args[0];
  appendFileSync(path.join(base,'reads'),JSON.stringify(command)+'\n');
  const reply=data=>({exit:0,stderr:'',stdout:(dy?'':'RESULT_JSON:')+JSON.stringify(data)});
  if(command==='--help-json'||command==='version') return demo({platform}).run(args);
  if(command==='auth') return reply({logged_in:true,access_granted:f!=='denied',user_id:subject});
  if(command==='whoami') return reply({status:'ok',command,credentials:{loggedIn:true,openId:subject,
    expireTimeMs:f==='denied'?0:Date.now()+900000}});
  if(command!=='status') throw Error('unexpected');
  if(f==='revoke') appendFileSync(path.join(base,'MultiPlay','delivery-fixture',process.env.TEST_JOB+'.track.json'),' ');
  if(dy) return reply({ok:true,...(f==='conflict'?{publish_status_text:'审核驳回'}:{}),
    task:{...common,task_id:key,title:'虚构样本',stage_text:'处理成功',
      publish_status_text:({waiting:'未投稿',submitted:'已投稿',reviewing:'审核中',approved:'审核通过',
        rejected:'审核驳回',online:'已上线',conflict:'已上线'})[f]??'处理成功'}});
  const [status,auditStatus]=({reviewing:[1,1],approved:[0,2],rejected:[3,3],online:[2,2],conflict:[2,3]})[f]??[0,0];
  return reply({status:'ok',command,data:{...common,appId:key,appName:'虚构样本',status,auditStatus}});
});
