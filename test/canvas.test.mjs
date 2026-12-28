import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { scan } from '../dist/registry/files.js';

const source = readFileSync('samples/travel-canvas-v2/app/list.js','utf8');
assert.equal(source,readFileSync('samples/travel-canvas/app/list.js','utf8'));
const create = vm.runInNewContext(source+'\ncreateList',{setTimeout:(fn,ms)=>setTimeout(fn,ms).unref()});
const tick = ()=>new Promise(resolve=>setImmediate(resolve));

test('shared list applies identical rules, preset scope, idempotent removal and clear',async()=>{
  for (const presetsOnly of [true,false]) {
    let saved = null;
    const m = create({presetsOnly,read:()=>null,write:value=>{ saved=value; }},()=>{});
    m.add('雨伞');
    assert.equal(m.state.items.length,0);
    await m.load();
    for (const name of ['','  ','雨伞',' 雨伞 ','证件','自定义']) m.add(name);
    assert.equal(m.state.items.length,presetsOnly?2:3);
    const item = m.state.items[0];
    m.toggle(item);
    assert.equal(m.state.done,1);
    m.remove(item);
    m.remove(item);
    assert.equal(m.state.items.length,presetsOnly?1:2);
    m.clear();
    await tick();
    assert.equal(saved,'[]');
  }
});

test('failed reads, invalid presets and ambiguous writes never overwrite an existing archive',async()=>{
  for (const read of [()=>Promise.reject(),()=>'{',()=>'[{"name":"未知","done":false}]']) {
    let writes = 0;
    const m = create({presetsOnly:true,read,write:()=>writes++},()=>{});
    await m.load();
    m.add('雨伞');
    assert.equal(writes,0);
    assert.match(m.state.message,/仅本次/);
  }
  let count = 0;
  const m = create({read:()=>null,write:()=>{count++; throw Error();}},()=>{});
  await m.load();
  m.add('雨伞');
  m.clear();
  await tick();
  assert.equal(count,1);
  assert.match(m.state.message,/保存未确认/);
});

test('pending archive writes collapse to the latest snapshot',async()=>{
  let finish;
  const saved = [];
  const m = create({read:()=>null,write:value=>{
    saved.push(value);
    if (saved.length===1) return new Promise(resolve=>{finish=resolve;});
  }},()=>{});
  await m.load();
  m.add('证件');
  m.add('充电线');
  m.clear();
  finish();
  await tick();
  assert.equal(saved.length,2);
  assert.equal(saved[1],'[]');
});

test('Canvas adapter guards SDK, literal scene and host boundaries without a real tool',()=>{
  assert.equal(scan('samples/travel-dual').digest,'47d513d259968c94d2c90fe354cf1648f22ec942bd3fe5502e37dfb3837c5ac7');
  const proc = spawnSync('python',['-I','-B','test/canvas_profile.py',process.execPath],
    {windowsHide:true,encoding:'utf8',timeout:20000});
  assert.equal(proc.status,0,proc.stderr);
});
