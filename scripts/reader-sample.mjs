// A local source fixture for development. No SDK/CLI invocation or release packaging.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import ts from 'typescript';

const home = fileURLToPath(new URL('../.local/phase4/',import.meta.url));
const source = fileURLToPath(new URL('../samples/reader/',import.meta.url));
const sample = 'games/reader-demo';
const original = path.join(home,'original',sample);
const shared = path.join(home,'shared');
const common = ['story.js','content.js','layer-cache.js','pointer-coordinates.js','safe-layout.js',
  'illustrations.js','scenes/novel-ui.js','scenes/detail.js','assets/r1.jpg',
  ...['baby','endA','endB','gpt','lab'].map(s => 'detail/assets/'+s+'.jpg')];
const font = 'fonts/NotoSansSC-Subset.ttf';
const license = 'fonts/OFL-NotoSansSC.txt';
const dyFiles = ['scenes/feed.js','index.html','openplay.json','douyin-interact-bridge-sdk.js','.dy/dy.d.ts',font,license];
const tests = ['actions.json','art-review.mjs','batch.json','build.mjs','kit.py','offline.mjs',
  'playtest.py','review.mjs','simulator.py','story.test.mjs'];
const read = (base,name) => readFileSync(path.join(base,name));
const digest = b => createHash('sha256').update(b).digest('hex');

function put(base,name,bytes,keep=false) {
  const dest = path.join(base,name);
  mkdirSync(path.dirname(dest),{recursive:true});
  if (keep && existsSync(dest)) return;
  writeFileSync(dest,bytes);
}

function snapshot(base) {
  const {gameDigest,testDigest}=JSON.parse(read(home,'reader-baseline.json'));
  const groups = [
    [sample,[...common,...dyFiles,'.gitignore','main.js','cloud-progress.js'],
      gameDigest],
    ['tests/reader-demo',tests,testDigest],
  ];
  for (const [relative,names,sum] of groups) {
    const dir = path.join(base,relative);
    const manifest = names.sort().map(name => {
      const file = path.join(dir,name);
      assert(lstatSync(file).isFile());
      return [name,digest(readFileSync(file))];
    });
    assert.equal(digest(JSON.stringify(manifest)),sum,'Baseline changed, review before adapting');
    for (const [name,value] of manifest) {
      const dest = path.join(home,'original',relative,name);
      mkdirSync(path.dirname(dest),{recursive:true});
      if (!existsSync(dest)) copyFileSync(path.join(dir,name),dest,constants.COPYFILE_EXCL);
      assert.equal(digest(readFileSync(dest)),value);
    }
  }
  for (const name of common) put(shared,name,read(original,name),true);
}

// Lossless WOFF 1 container for this single-face TrueType subset. Keep all original tables.
export function woff(ttf) {
  assert.equal(ttf.readUInt32BE(0),0x10000);
  const count = ttf.readUInt16BE(4);
  const header = Buffer.alloc(44+count*20);
  header.write('wOFF');
  header.writeUInt32BE(0x10000,4);
  header.writeUInt16BE(count,12);
  header.writeUInt16BE(1,20);
  const chunks = [header];
  let length = header.length, sfnt = 12+count*16;
  for (let i=0;i<count;i++) {
    const from = 12+i*16, to = 44+i*20;
    const offset = ttf.readUInt32BE(from+8), size = ttf.readUInt32BE(from+12);
    assert(size && offset+size<=ttf.length);
    const raw = ttf.subarray(offset,offset+size);
    const compressed = deflateSync(raw);
    const table = compressed.length<raw.length ? compressed : raw;
    ttf.copy(header,to,from,from+4);
    header.writeUInt32BE(length,to+4);
    header.writeUInt32BE(table.length,to+8);
    header.writeUInt32BE(size,to+12);
    header.writeUInt32BE(ttf.readUInt32BE(from+4),to+16);
    const pad = (4-table.length%4)%4;
    chunks.push(table,Buffer.alloc(pad));
    length += table.length+pad;
    sfnt += Math.ceil(size/4)*4;
  }
  header.writeUInt32BE(length,8);
  header.writeUInt32BE(sfnt,16);
  return Buffer.concat(chunks);
}

// Each sample module is scoped, with a closed table of relative imports. No dynamic code evaluation.
export function classic(modules) {
  const blocks = [];
  for (const [id,code] of modules) {
    const specifiers = ts.preProcessFile(code,true,true).importedFiles;
    const deps = {};
    for (const {fileName} of specifiers) {
      const resolved = path.posix.join(path.posix.dirname(id),fileName);
      assert(fileName.startsWith('./') && modules.has(resolved),'Not a reader module: '+fileName);
      deps[fileName] = resolved;
    }
    const result = ts.transpileModule(code,{fileName:id,reportDiagnostics:true,compilerOptions:{
      target:ts.ScriptTarget.ES2017,module:ts.ModuleKind.CommonJS,allowJs:true,removeComments:true,
    }});
    assert.equal(result.diagnostics?.length,0);
    blocks.push(JSON.stringify(id)+':[function(exports,require){\n'+result.outputText+'\n},'+JSON.stringify(deps)+']');
  }
  return '(function(){\n"use strict";\nconst modules={'+blocks.join(',\n')+`};
    const cache = Object.create(null);
    function load(id) {
      if (cache[id]) return cache[id];
      const [run,names] = modules[id];
      cache[id] = {};
      run(cache[id],name=>load(names[name]));
      return cache[id];
    }
    load('main.js');
  })();`;
}

function prepare(variant, frozen, target) {
  if (!frozen) snapshot(path.join(home,'original'));
  const dir = frozen ? path.join(frozen,'work') : variant ? path.join(home,'probe') : home;
  const inputs = frozen ? path.join(frozen,'inputs') : null;
  const assets = inputs ? path.join(inputs,'original') : original;
  const content = inputs ? path.join(inputs,'shared') : shared;
  const adapters = inputs ? path.join(inputs,'reader') : source;
  const dy = path.join(dir,'douyin'), xhs = path.join(dir,'xhs');
  const modules = new Map();
  for (const name of common) {
    let bytes = read(content,name);
    if (variant && name==='content.js') {
      const text = bytes.toString();
      const {probeText}=JSON.parse(read(home,'reader-baseline.json'));
      assert(typeof probeText==='string' && probeText.length>0 && text.split(probeText).length===2);
      const changed = text.replace(probeText,'试读文本');
      assert.notEqual(changed,text,'Probe line has changed');
      bytes = Buffer.from(changed);
      put(dir,'single-change.js',bytes);
    }
    if (target!=='xhs') put(dy,name,bytes);
    if (name.endsWith('.js')) {
      let script = bytes.toString();
      if (name==='safe-layout.js' || name==='scenes/novel-ui.js') {
        script = script.replaceAll('.trimEnd()',".replace(/\\s+$/,'')")
          .replaceAll('.trimStart()',".replace(/^\\s+/,'')");
      }
      modules.set(name,script);
    }
    else if (target!=='douyin') put(xhs,name,bytes);
  }
  for (const name of ['runtime.js','progress.js']) {
    const bytes = read(adapters,name);
    if (target!=='xhs') put(dy,name,bytes);
    modules.set(name,bytes.toString());
  }
  if (target!=='xhs') {
    for (const name of dyFiles) put(dy,name,read(assets,name));
    put(dy,'main.js',read(adapters,'douyin/main.js'));
  }
  if (target==='douyin') return;
  for (const name of ['host.js','main.js']) modules.set(name,read(adapters,'xhs/'+name).toString());
  for (const name of ['reader.css','boot.js']) put(xhs,name,read(adapters,'xhs/'+name));
  put(xhs,'fonts/reader.woff',woff(read(assets,font)));
  put(xhs,'reader.js',classic(modules));
  // Keep the license alongside the development copies and in the H5 source distribution.
  const ofl = read(assets,license).toString().replaceAll('&','&amp;').replaceAll('<','&lt;');
  put(xhs,'index.html',read(adapters,'xhs/index.html').toString().replace('</body>',
    () => '<template id="font-license">'+ofl+'</template>\n</body>'));
  console.log(variant?'Temporary dialogue probe prepared':'Local development entries prepared');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action,base] = process.argv.slice(2);
  if (action==='snapshot' && base) snapshot(path.resolve(base));
  else if (action==='frozen' && /^[a-f0-9]{32}$/.test(base) && ['douyin','xhs'].includes(process.argv[4])) {
    prepare(false,path.join(home,'../phase5/runs',base),process.argv[4]);
  }
  else if (action==='prepare' || action==='probe') prepare(action==='probe');
  else throw Error('Use snapshot <original repository>, prepare or probe');
}
