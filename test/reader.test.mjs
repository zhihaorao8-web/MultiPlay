import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { inflateSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import { miniHost, windowArea } from '../samples/reader/xhs/host.js';
import { progress } from '../samples/reader/progress.js';
import { classic, woff } from '../scripts/reader-sample.mjs';

const options = buildVersion => ({ miniToolEnv:{ buildVersion } });
const api = (build,miniTool) => miniHost({launchOptions:options(build),miniTool});

test('unknown, invalid, old and missing storage capability never open an alternate store',async () => {
  let calls = 0;
  for (const build of [null,undefined,'9460',9459999,'9460000x',Infinity]) {
    const host = api(build,{getStorage(){ calls++; }});
    await assert.rejects(host.storage.read());
    await assert.rejects(host.storage.write('x'));
  }
  await assert.rejects(api(9550000,{}).storage.read());
  assert.equal(calls,0);
});

test('client gates exclude build suffix and use launch options fallback',async () => {
  const log = [];
  const miniTool = {
    getLaunchOptions:async () => ({errMsg:'getLaunchOptions:ok',...options('9460001')}),
    getStorage:async ({key}) => { log.push(key); return {errMsg:'getStorage:ok',data:''}; },
    setStorage:async ({key,data}) => { log.push(key,data);return {errMsg:'setStorage:ok'}; },
    vibrateShort:async () => ({errMsg:'vibrateShort:ok'}),
    getWindowInfo:async () => ({errMsg:'getWindowInfo:ok'}),
  };
  const host = api(null,miniTool);
  assert.equal(await host.storage.read(),null);
  assert(await host.storage.write('{"v":1}'));
  assert.deepEqual(log,['reader_demo_progress_v1','reader_demo_progress_v1','{"v":1}']);
  await assert.rejects(api(9489999,miniTool).windowInfo());
  await api(9490000,miniTool).windowInfo();
  await assert.rejects(api(9499999,miniTool).vibrate());
  await api(9500000,miniTool).vibrate();
});

test('XHS distinguishes absent data, malformed receipts, denial and a valid save',async () => {
  for (const data of [null,'','story']) {
    const host = api(9550000,{getStorage:async () => ({errMsg:'getStorage:ok',data})});
    assert.equal(await host.storage.read(),data || null);
  }
  for (const reply of [{},{errMsg:'getStorage:ok'},{data:'x',errMsg:'getStorage:fail permission'}]) {
    const host = api(9550000,{getStorage:async () => reply,setStorage:async () => reply});
    await assert.rejects(host.storage.read());
    await assert.rejects(host.storage.write('x'));
  }
});

test('capsule, gesture bar, CSS insets and fallback use viewport coordinates',() => {
  const gestureArea = {left:0,right:16,top:0,bottom:750};
  const capsule = {left:266,right:368,top:44,bottom:80};
  const result = windowArea(375,750,{paddingBottom:'34px'},{
    safeArea:{left:0,top:40,right:375,bottom:733},
    gestureArea,menuButtons:{back:null,capsule},
  });
  assert.deepEqual(result.safeArea,{left:12,top:88,right:363,bottom:716});
  assert.deepEqual(result.avoidAreas,[capsule,gestureArea]);
  assert.equal(windowArea(375,750,{},null).safeArea.top,84);
  assert.equal(windowArea(10,10,{},null),null);
});

test('a rejected or corrupt read cannot overwrite existing progress',async () => {
  for (const read of [async () => { throw Error(); },async () => 'malformed']) {
    const notices = [];
    let writes = 0;
    const slot = progress({view:()=>({revision:0}),restore:()=>false,serialize:()=> 'new'},
      {interval:0,read,write:async () => {writes++;return true;}},s=>notices.push(s));
    await slot.start();
    slot.changed();
    await sleep(15);
    assert.equal(writes,0);
    assert.equal(notices.length,1);
    assert.match(notices[0],/仅在页面内/);
  }
});

test('a late read preserves the first tap and an in-flight save cannot acknowledge later taps',async () => {
  let resolveRead,resolveWrite,revision = 0;
  const writes = [],restores = [];
  const storage = {interval:0,read:()=>new Promise(r=>{resolveRead=r;}),
    write:async text => {
      writes.push(text);
      if (writes.length===1) return new Promise(r=>{resolveWrite=r;});
      return true;
    }};
  const store = {view:()=>({revision}),serialize:()=>String(revision),
    restore:(text,keep)=>{restores.push([text,keep]);return true;}};
  const slot = progress(store,storage,()=>{});
  const start = slot.start();
  revision++;
  slot.changed();
  resolveRead('old');
  await start;
  await sleep(15);
  assert.deepEqual(restores,[['old',true]]);
  revision++;
  slot.changed();
  resolveWrite(true);
  await sleep(15);
  assert.deepEqual(writes,['1','2']);
});

test('classic reader is externally executable without a module loader or dynamic evaluation',() => {
  const modules = new Map([
    ['story.js','export const story = { title:"test" };'],
    ['main.js','import {story} from "./story.js"; window.name = ({...story})?.title ?? "no";'],
  ]);
  const sandbox = {window:{}};
  const code = classic(modules);
  assert.doesNotMatch(code,/\?\.|\?\?|\.\.\./);
  runInNewContext(code,sandbox,{ contextCodeGeneration:{strings:false,wasm:false} });
  assert.equal(sandbox.window.name,'test');
  modules.delete('story.js');
  assert.throws(()=>classic(modules),/Not a reader module/);
});

test('WOFF conversion preserves TrueType table data and alignment',() => {
  const ttf = Buffer.alloc(44+256+4);
  ttf.writeUInt32BE(65536);
  ttf.writeUInt16BE(2,4);
  ttf.write('AAAA',12); ttf.write('BBBB',28);
  ttf.writeUInt32BE(44,20); ttf.writeUInt32BE(256,24);
  ttf.writeUInt32BE(300,36); ttf.writeUInt32BE(3,40);
  ttf.write('end',300);
  const result = woff(ttf);
  assert.equal(result.toString('ascii',0,4),'wOFF');
  assert.equal(result.readUInt32BE(8),result.length);
  assert.equal(result.readUInt32BE(16),ttf.length);
  for (const i of [0,1]) {
    const entry = 44+20*i, offset = result.readUInt32BE(entry+4);
    const size = result.readUInt32BE(entry+8), raw = result.readUInt32BE(entry+12);
    const data = result.subarray(offset,offset+size);
    assert.equal(offset%4,0);
    const start = ttf.readUInt32BE(20+16*i);
    assert.deepEqual(raw===size?data:inflateSync(data),ttf.subarray(start,start+raw));
  }
});
