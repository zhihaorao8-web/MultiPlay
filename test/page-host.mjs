import { appendFileSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { attachPageFixture } from '../dist/page.js';
import { fakeRun } from './delivery-runner.mjs';

const base=process.env.MULTIPLAY_REGISTRY_BASE;
const fault=process.env.FAULT;
const log=(name,line)=>appendFileSync(path.join(base,name),JSON.stringify(line)+'\n');
attachPageFixture({
  dialog(raw) {
    const {challenge,images,decision,text}=JSON.parse(raw);
    log('dialogs',{count:images?.length,decision,text});
    if(fault==='expireDialog') {
      const clock=Date.now();
      Date.now=()=>clock+120001;
    }
    if(fault==='swap') writeFileSync(path.join(base,'MultiPlay','artifacts','fiction','current-xhs.json'),'{}');
    return fault==='decline'?'':challenge;
  },
  async runner(program,args,cwd,signal) {
    if(args[0]==='publish'||args[0].startsWith('https:')) {
      log('opens',{program,args});
      if(fault==='crash') process.exit(9);
      return {exit:fault==='unknown'?1:args[0]==='publish'?7:0,stderr:'',
        stdout:JSON.stringify({url:'https://creator.douyin.com/test'})};
    }
    if(fault==='denied' && args[0]==='auth') return {exit:0,stdout:'{"ok":true,"logged_in":true,"access_granted":false,"user_id":"private-subject"}',stderr:''};
    return fakeRun(program,args,cwd,signal);
  },
});
