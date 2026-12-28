"""Build a local-only Windows ZIP, install from the offline pnpm store and smoke test."""
from pathlib import Path
import hashlib
import json
import os
import posixpath
import re
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
PNPM = ROOT/'.local/toolchain/node_modules/pnpm/bin/pnpm.cjs'
OUT = ROOT/'.local/distribution'
OUT.mkdir(parents=True,exist_ok=True)
pkg = json.loads((ROOT/'package.json').read_bytes())
pkg['scripts'] = {k:pkg['scripts'][k] for k in ('multiplay','mcp')}
files = ['pnpm-lock.yaml','pnpm-workspace.yaml','multiplay.ps1','docs/local-install.md','skills/multiplay/start.md',
         'templates/packing-list/index.html','samples/travel-list/index.html','samples/travel-list/multiplay.json',
         'samples/travel-list/app/list.js','samples/travel-list/app/style.css','skills/multiplay/agents/openai.yaml']
files.append('docs/quick-start.md')
for sample, script in [('pocket','book'),('tide','tide')]:
    files += [f'samples/{sample}/'+name for name in ('index.html','multiplay.json','app/style.css',
              f'app/{script}.js','src/douyin/boot.js','src/xhs/boot.js')]
files += ['skills/'+name+'/SKILL.md' for name in ('multiplay','multiplay-doctor','multiplay-reader')]
files += ['scripts/'+name for name in ('reader-sample.mjs','reader_build.py','reader_preview.py','reader_zip.py','project_build.py','canvas_build.py')]
files += ['samples/reader/'+name for name in ('progress.js','runtime.js','douyin/main.js',
          'xhs/boot.js','xhs/host.js','xhs/index.html','xhs/main.js','xhs/reader.css')]


# Review changes to the runtime inventory explicitly. No recursive source copies.
runtime = {
    '': '''archive artifacts cli contracts delivery-live delivery-origin delivery-process delivery-proof
           delivery-protocol delivery inspect installations mcp mobile-candidate mobile-dialog mobile-live
           mobile onboarding page-live page-materials page recover requirements simulation-child simulation
           tracking-live tracking''',
    'registry/': 'cli contracts database files mcp plans projects reader service',
    'rehearsal/': 'adapters api model platform runner service store worker',
    'status/': 'contracts demo douyin runtime service tracking xhs',
}


def node(*args, cwd=ROOT, env=None):
    result=subprocess.run(['node',*args],cwd=cwd,env=env,capture_output=True,timeout=120,
                          encoding='utf8',errors='replace')
    if result.returncode:
        raise RuntimeError((result.stdout+result.stderr)[-1200:])
    return result.stdout


def build(folder):
    dist=folder/'build'
    node(ROOT/'node_modules/typescript/bin/tsc','-p','tsconfig.json','--outDir',dist)
    data={'package.json':(json.dumps(pkg,indent=2)+'\n').encode()}
    for name in files:
        p=ROOT/name
        if p.resolve()!=p.absolute(): raise ValueError(name)
        data[name]=p.read_bytes()
    for file in dist.rglob('*.js'):
        name=file.relative_to(dist).as_posix()
        if not re.fullmatch(r'(?:(?:status|registry|rehearsal)/)?[a-z-]+\.js',name):
            raise ValueError(name)
        data['dist/'+name]=file.read_bytes()
    expected={'dist/'+prefix+item+'.js' for prefix,names in runtime.items() for item in names.split()}
    if set(data)!=set(files)|expected|{'package.json'}:
        raise ValueError('Review changed package inventory')
    for name,raw in data.items():
        text=raw.decode('utf8')
        if name=='skills/multiplay/SKILL.md':
            # Development reports are intentionally not shipped.
            text=re.sub(r'\[([^]]+)\]\(../../docs/phase-11[a-e]\.md\)',r'\1（开发仓库详见阶段报告）',text)
            data[name]=text.encode()
        if name.endswith('.md'):
            for link in re.findall(r'\]\(([^)]+)\)',text):
                if link.startswith(('https://','#')):
                    continue
                if posixpath.normpath(posixpath.join(posixpath.dirname(name),link)) not in data:
                    raise ValueError('Missing documentation target in '+name)
        if (str(ROOT).lower() in text.lower() or re.search(
            r'(?i)[a-z]:[\\/](?:users|douyin)[\\/]|-----BEGIN [A-Z ]*PRIVATE KEY|xhsdiscover://|'
            r'(?:accessToken|refreshToken|password|cookie)"\s*:\s*"[^"]+"',text)):
            raise ValueError('Personal data detected: '+name)
    target=folder/'bundle.zip'
    with ZipFile(target,'x') as archive:
        for name,raw in sorted(data.items()):
            info=ZipInfo(name)
            info.external_attr=0o100644<<16
            archive.writestr(info,raw,compress_type=ZIP_DEFLATED)
    with ZipFile(target) as archive:
        assert archive.testzip() is None and set(archive.namelist())==set(data)
    return target


def verify(target,folder):
    home=folder/'private'
    home.mkdir()
    (home/'source').mkdir()
    (home/'source/index.html').write_bytes(b'example')
    untouched=[home/'work.html',home/'mock-credentials',home/'evidence.png']
    for p in untouched: p.write_bytes(b'KEEP')
    env={k:v for k,v in os.environ.items() if k.upper() in
         ('SYSTEMROOT','WINDIR','COMSPEC','TEMP','TMP','PATHEXT','PROGRAMFILES','PROGRAMDATA','PATH')}
    env.update(LOCALAPPDATA=str(home),APPDATA=str(home),USERPROFILE=str(home),HOME=str(home),
               MULTIPLAY_REGISTRY_BASE=str(home),npm_config_offline='true',CI='true')
    store=Path(node(PNPM,'store','path').strip()).parent
    def install(package, directory):
        with ZipFile(package) as archive:
            archive.extractall(directory)
        node(PNPM,'install','--offline','--frozen-lockfile','--ignore-scripts','--ignore-workspace',
             '--store-dir',store,cwd=directory,env=env)
    legacy=OUT/'multiplay-0.2.0-e595cd744070.zip'
    prior=folder/'previous'
    if legacy.is_file():
        assert hashlib.sha256(legacy.read_bytes()).hexdigest()=='e595cd744070178aaab30b4be5f72af8e7c2048e9db5a9cc06f4a788302bf8d9'
        install(legacy,prior)
        def old(*args):
            return json.loads(node('dist/cli.js',*args,'--json',cwd=prior,env=env))
        old('project','register','--project','local-check','--name','Local','--path',str(home/'source'),
            '--version','1.0.0')
        backup=old('registry','backup')['data']['backupId']
    else:
        print('SKIPPED old ZIP migration and rollback: exact phase 8 bundle unavailable')
    with tempfile.TemporaryDirectory(prefix='MultiPlay 安装 ') as tmp:
        install(target,tmp)
        codex=Path(os.environ['APPDATA'])/'npm/node_modules/@openai/codex/bin/codex.js'
        if codex.is_file():
            discovery=node(ROOT/'scripts/check-codex.mjs',codex,tmp,cwd=tmp,env=env)
            assert 'Codex skills/list:' in discovery and 'release_track' in discovery
            print('Codex discovered installed skills and MCP tools')
        else:
            print('SKIPPED Codex discovery: CLI unavailable')
        assert 'release page' in node('dist/cli.js','--help',cwd=tmp,env=env)
        def cli(*args):return json.loads(node('dist/cli.js',*args,'--json',cwd=tmp,env=env))
        if not prior.exists():
            cli('project','register','--project','local-check','--name','Local','--path',str(home/'source'),
                '--version','1.0.0')
        else:
            restore=('registry','restore','--backup',backup)
            assert cli(*restore)['data']['state']=='review'
            assert cli(*restore,'--confirm',backup)['data']['state']=='restored'
        assert cli('project','list')['data']['projects'][0]['projectId']=='local-check'
        batch=cli('release','simulate','--fixture','clean-install')
        assert len(batch['jobs'])==2
        current=home/'MultiPlay'
        before={p.relative_to(current):hashlib.sha256(p.read_bytes()).digest()
                for p in current.rglob('*') if p.is_file()}
        assert '26 tools' in node('--input-type=module','-e',"""
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const c=new Client({name:'install-check',version:'1'});
await c.connect(new StdioClientTransport({command:process.execPath,args:['dist/mcp.js'],
  env:{LOCALAPPDATA:process.env.LOCALAPPDATA}}));
try {
  const {tools}=await c.listTools();
  for (const name of ['release_page','release_track','platform_recover','platform_onboarding'])
    if(!tools.some(t=>t.name===name)) throw Error('Missing '+name);
  const r=await c.callTool({name:'project_list',arguments:{}});
  if(r.structuredContent.data.projects[0].projectId!=='local-check') throw Error('Registry mismatch');
  console.log(tools.length+' tools');
} finally {await c.close();}
""",cwd=tmp,env=env)
    assert before and all(hashlib.sha256((current/name).read_bytes()).digest()==digest
                          for name,digest in before.items())
    if prior.exists():
        assert old('release','status','--release',batch['releaseId'])['releaseId']==batch['releaseId']
        assert old('project','list')['data']['projects'][0]['projectId']=='local-check'
        print('Verified phase 8 backup, candidate restore and rollback to old CLI')
    assert not Path(tmp).exists() and all(p.read_bytes()==b'KEEP' for p in untouched)
    assert (home/'source/index.html').read_bytes()==b'example'
    assert (home/'MultiPlay/registry.sqlite').is_file()


if __name__=='__main__':
    if not __debug__:
        raise RuntimeError('Package checks require assertions')
    with tempfile.TemporaryDirectory(prefix='pkg-',dir=OUT) as folder:
        folder=Path(folder)
        target=build(folder)
        again=folder/'repeat'
        again.mkdir()
        if build(again).read_bytes()!=target.read_bytes():
            raise ValueError('Non-reproducible package')
        with ZipFile(target) as archive:
            print('Reproducible ZIP,',len(archive.namelist()),'entries')
        verify(target,folder)
        sha=hashlib.sha256(target.read_bytes()).hexdigest()
        final=OUT/('multiplay-'+pkg['version']+'-'+sha[:12]+'.zip')
        if final.exists():
            assert final.read_bytes()==target.read_bytes()
        else:
            target.rename(final)
        print(final.name,final.stat().st_size,'bytes',sha)
        print('Clean install, registry, CLI, MCP and uninstall isolation OK')
