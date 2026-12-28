"""Run-scoped, reader-only local builds. Inputs and executable paths never come from MCP."""
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import uuid
from pathlib import Path
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'scripts'))
from reader_zip import ART, Blocked, canonical, inspect_zip, pack_h5, require, sha

HOME = ROOT/'.local/phase5'
DEV = ROOT/'.local/phase4'
NODE = sys.argv[1] if __name__=='__main__' else shutil.which('node')
LOCAL = Path(os.environ.get('LOCALAPPDATA',''))
DY_CLI = LOCAL/'Programs/douyin-interact-bridge-cli/douyin-interact-bridge-cli.exe'
RED = LOCAL/'redapp-cli/npm/node_modules/redskillhub-upload'
SHARED = ART+['story.js','content.js','layer-cache.js','pointer-coordinates.js','safe-layout.js',
              'illustrations.js','scenes/novel-ui.js','scenes/detail.js']
ORIGINAL = ['index.html','openplay.json','scenes/feed.js','douyin-interact-bridge-sdk.js','.dy/dy.d.ts',
            'fonts/NotoSansSC-Subset.ttf','fonts/OFL-NotoSansSC.txt']
ADAPTERS = ['douyin/main.js','progress.js','runtime.js','xhs/boot.js','xhs/host.js','xhs/main.js',
            'xhs/index.html','xhs/reader.css']
TOOLS = ['scripts/reader-sample.mjs','scripts/reader_build.py','scripts/reader_zip.py','pnpm-lock.yaml']
RUN_ID = r'[a-f0-9]{32}'

def read_json(path):
    return json.loads(path.read_bytes())

def write(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp = path.with_name(uuid.uuid4().hex+'.tmp')
    tmp.write_bytes(canonical(data))
    tmp.replace(path)

def when():
    return datetime.now(timezone.utc).isoformat()

def frozen_inputs(dest=None):
    groups = [('original',DEV/'original/games/reader-demo',ORIGINAL),('shared',DEV/'shared',SHARED),
              ('reader',ROOT/'samples/reader',ADAPTERS),('tools',ROOT,TOOLS)]
    hashes = {}
    for group,base,paths in groups:
        for name in paths:
            file = base/name
            key = group+'/'+name
            if not file.is_file() and ((group=='reader' and '/' in name)
                                      or (group=='original' and not name.startswith('fonts/'))):
                hashes[key] = None
                continue
            require(file.resolve()==file.absolute() and file.is_file(),'INPUT_MISSING_OR_LINKED')
            require(file.stat().st_size<32*1024**2,'INPUT_LIMIT')
            raw = file.read_bytes()
            hashes[key] = sha(raw)
            if dest:
                copy = dest/key
                copy.parent.mkdir(parents=True,exist_ok=True)
                copy.write_bytes(raw)
    return hashes

def versions():
    ts = read_json(ROOT/'node_modules/typescript/package.json')['version']
    node = run([NODE,'--version'],'NODE_VERSION').strip()
    require(ts=='5.9.3','TYPESCRIPT_CHANGED')
    return dict(node=node,typescript=ts,python=platform.python_version())

def run(args,code,env=None,timeout=80):
    proc = subprocess.run(args,stdin=subprocess.DEVNULL,capture_output=True,timeout=timeout,
                          cwd=ROOT,env=env,encoding='utf8',errors='replace')
    require(proc.returncode==0,code)
    return proc.stdout

def dy(*args,code):
    require(os.getenv('MULTIPLAY_DOUYIN_LOCAL')=='1','DY_CONSENT_REQUIRED')
    require(DY_CLI.is_file() and DY_CLI.resolve()==DY_CLI,'DY_CLI_MISSING')
    return json.loads(run([DY_CLI,*args,'--json'],code,timeout=150))

def dy_gate():
    auth = dy('auth','status','--require-access',code='DY_ACCESS_REQUIRED')
    require(auth.get('access_granted') is True and auth.get('logged_in') is True,'DY_ACCESS_REQUIRED')
    version = dy('version',code='DY_VERSION')
    require(version.get('version')=='1.3.1','VERSION_CHANGED')

def red_env():
    require(read_json(RED/'package.json')['version']=='1.0.7','VERSION_CHANGED')
    env = os.environ.copy()
    env['SKILLHUB_UPLOAD_HOME'] = str(HOME/'redapp')
    env['npm_config_cache'] = str(HOME/'npm-cache')
    env['npm_config_prefix'] = str(LOCAL/'redapp-cli/npm')
    return env

def dry_run(package,digest):
    env = red_env()
    env['SKILLHUB_UPLOAD_HOME'] = str(package.parent/'empty-profile')
    text = run([NODE,'--permission','--allow-fs-read=*',RED/'cli/redapp/index.mjs',
                'upload','--file',package,'--type','pkg','--dry-run','--agent'],'XHS_PREFLIGHT',env)
    receipt = json.loads(next(s[12:] for s in text.splitlines() if s.startswith('RESULT_JSON:')))
    plan = receipt['plan']
    require(receipt.get('status')=='dry_run' and not plan.get('account') and plan['payload']['sha256']==digest
            and plan['payload']['size']==package.stat().st_size,'PREFLIGHT_MISMATCH')

def build(directory,target):
    work = directory/'work'/target
    pending = directory/target/'pending.zip'
    pending.parent.mkdir(parents=True,exist_ok=False)
    require((directory/'inputs/reader'/target/'main.js').is_file(),'TARGET_INPUT_MISSING')
    run([NODE,'scripts/reader-sample.mjs','frozen',directory.name,target],'SOURCE_GENERATION')
    warnings = []
    if target=='xhs':
        pack_h5(work,pending)
        tools = dict(redapp='1.0.7',rules='h5-zip/b3869a4b1996',resources='60fc4f2241b0')
    else:
        dy_gate()
        check = dy('check',work,code='DY_CHECK')
        require(check.get('ok') is True and not check.get('errors'),'DY_CHECK')
        response = dy('pack',work,code='DY_PACK')
        out = work/'.douyin-interact-bridge-cli/douyin-interact-content.zip'
        require(response.get('ok') is True and Path(response['zip']).resolve()==out and
                sha(out.read_bytes())==response['sha256'],'PACK_MISMATCH')
        warnings = sorted(set(w['rule'] for w in (check.get('warnings') or [])+(response.get('warnings') or [])
                              if re.fullmatch(r'[a-z0-9_.-]+',w.get('rule',''))))
        shutil.copyfile(out,pending)
        tools = dict(cli='1.3.1',sdk='3.0.0')
    details,files = inspect_zip(pending,target,NODE)
    for name in ART:
        require(files[name]==(directory/'inputs/shared'/name).read_bytes(),'ART_MISMATCH')
    if target=='xhs':
        dry_run(pending,details['artifactDigest'])
    else:
        meta = json.loads(files['dy-build-meta.json'])
        tools.update(adapter=meta['h5_adapter_version'],rules=meta['check_rules_version'],commit=meta['cli_commit'])
    return dict(**details,warnings=warnings,adapter=tools,checks=['layout','references','scripts','size','sensitive',
                'assets','official-dry-run' if target=='xhs' else 'official-check-pack'])

def current(target):
    return HOME/('current-'+target+'.json')

def latest(target):
    marker = current(target)
    if not marker.is_file():
        raise Blocked('NO_BUILD')
    value = read_json(marker)
    require(re.fullmatch(RUN_ID,value['runId']),'INVALID_RUN')
    return value['runId']

def check(directory,target,source):
    report = read_json(directory/target/'report.json')
    require(report['status']=='ok','BUILD_BLOCKED')
    require(report['runId']==directory.name and report['target']==target,'INVALID_RUN')
    require(report['sourceDigest']==source,'STALE_SOURCE')
    manifest = read_json(directory/'manifest.json')
    require(manifest['toolVersions']==report['toolVersions'] and
            all(sha((directory/'inputs'/k).read_bytes())==v for k,v in manifest['files'].items() if v),
            'SNAPSHOT_CHANGED')
    archive = directory/target/'package.zip'
    require(archive.is_file() and archive.resolve()==archive,'PACKAGE_MISSING')
    details,data = inspect_zip(archive,target,NODE)
    require(all(report[k]==v for k,v in details.items()),'ARTIFACT_CHANGED')
    return report, data

def operate(op,targets,expected=None,run_id=None):
    building = op=='build'
    require(op in ('build','check','preview') and targets and set(targets)<=set(('xhs','douyin')),'INVALID_INPUT')
    require(not run_id or (not building and re.fullmatch(RUN_ID,run_id)),'INVALID_RUN')
    require(HOME.resolve()==HOME and (HOME/'runs').resolve()==HOME/'runs','LINK')
    if building:
        run_id = uuid.uuid4().hex
        new = HOME/'runs'/run_id
        new.mkdir(parents=True)
    results = []
    try:
        hashes = frozen_inputs(new/'inputs' if building else None)
        source = sha(canonical(hashes))
        require(not expected or expected==source,'STALE_SOURCE')
        if building:
            tools = versions()
            write(new/'manifest.json',dict(sourceDigest=source,files=hashes,toolVersions=tools,createdAt=when()))
            for target in targets:
                if target!='douyin' or os.getenv('MULTIPLAY_DOUYIN_LOCAL')=='1':
                    write(current(target),dict(runId=run_id))
    except Exception as exc:
        code = str(exc) if isinstance(exc,Blocked) else 'SOURCE_UNAVAILABLE'
        if building:
            write(new/'failure.json',dict(code=code,targets=targets))
        return [dict(target=t,status='blocked',code=code,runId=run_id) for t in targets]
    for target in targets:
        result = dict(target=target,status='blocked',sourceDigest=source)
        try:
            if building and target=='douyin':
                require(os.getenv('MULTIPLAY_DOUYIN_LOCAL')=='1','DY_CONSENT_REQUIRED')
            rid = run_id or latest(target)
            result['runId'] = rid
            require(latest(target)==rid,'SUPERSEDED')
            directory = HOME/'runs'/rid
            folder = directory/target
            require(folder.resolve()==folder,'LINK')
            manifest = read_json(directory/'manifest.json')
            require(manifest['files']==hashes and manifest['sourceDigest']==source,'STALE_SOURCE')
            if building:
                details = build(directory,target)
                require(hashes==frozen_inputs() and all(sha((new/'inputs'/k).read_bytes())==v for k,v in hashes.items() if v),
                        'SOURCE_CHANGED')
                require(latest(target)==rid,'SUPERSEDED')
                (folder/'pending.zip').rename(folder/'package.zip')
                report = dict(**details,runId=rid,sourceDigest=source,toolVersions=tools,target=target,
                              status='ok',checkedAt=when(),coverDigest=None)
                write(folder/'report.json',report)
            else:
                report,files = check(directory,target,source)
                if op=='preview':
                    from reader_preview import preview
                    result['evidence'] = preview(folder,target,files,report['artifactDigest'])
                    require(sha((folder/'package.zip').read_bytes())==report['artifactDigest'],'ARTIFACT_CHANGED')
            require(latest(target)==rid and hashes==frozen_inputs(),'SUPERSEDED')
            result.update({k:v for k,v in report.items() if k not in ('files',)})
            result['reportRef'] = (folder/'report.json').relative_to(ROOT).as_posix()
            result['packageRef'] = (folder/'package.zip').relative_to(ROOT).as_posix()
        except Exception as exc:
            code = str(exc) if isinstance(exc,Blocked) else (
                'TIMEOUT' if isinstance(exc,subprocess.TimeoutExpired) else 'VALIDATION_FAILED')
            result.update(status='blocked',code=code)
            if building:
                write(new/target/'report.json',result)
        results.append(result)
    return results

if __name__=='__main__':
    payload = json.load(sys.stdin)
    print(json.dumps(operate(payload['operation'],payload['targets'],payload.get('sourceDigest'),payload.get('runId'))))
