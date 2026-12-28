"""Configured static H5 copies only. No shell, project hooks or browser execution."""
import io
import json
import os
import platform
import re
import subprocess
import sys
import uuid
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import reader_build as official
from reader_zip import Blocked, Entry, MIB, canonical, pack_h5, require, sha

SECRET = re.compile(r'BEGIN [A-Z ]*PRIVATE KEY|github_pat_|ghp_\w{25,}|AKIA[A-Z0-9]{16}|[a-z]:[\\/]Users[\\/]'
                    r'|(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|authorization|cookie|secret|token)["\s]*[:=]\s*["\x27]?[^\s"\x27,;}]{4,}', re.I)


def safe(file):
    require(file.resolve() == file.absolute() and not file.is_symlink() and not file.is_junction(), 'LINK')
    return file


def read(file, limit=64*MIB):
    info = safe(file).stat()
    require(file.is_file() and info.st_nlink == 1 and 0 < info.st_size <= limit, 'FILE_LIMIT_OR_LINK')
    return file.read_bytes()


def materialize(folder, data):
    safe(folder).mkdir(parents=True, exist_ok=False)
    for name, raw in data.items():
        dest = safe(folder/name)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open('xb') as stream:
            stream.write(raw)


def reference(value, base, data):
    require(value and not re.search(r'[:\\?#%]|^/', value), 'UNSAFE_REFERENCE')
    parts = list(PurePosixPath(base).parent.parts)
    for part in value.split('/'):
        if part == '..':
            require(parts, 'UNSAFE_REFERENCE')
            parts.pop()
        elif part != '.':
            parts.append(part)
    require('/'.join(parts) in data, 'REFERENCE_MISSING')


class Page(Entry):
    def handle_starttag(self, tag, attrs):
        require(tag not in ('style','frame','svg') and
                not any(k in ('style','srcset','action','formaction','http-equiv','ping','srcdoc') for k,_ in attrs),
                'HTML_UNSAFE')
        super().handle_starttag(tag, attrs)


def validate(data, target):
    require(0 < len(data) <= 2000, 'ENTRY_LIMIT')
    require(sum(map(len, data.values())) <= (30 if target=='xhs' else 128)*MIB, 'UNPACKED_LIMIT')
    page = Page(data)
    page.feed(data['index.html'].decode('utf8'))
    page.close()
    require(page.viewport and page.scripts and not page.inside, 'HTML_ENTRY')
    scripts = {}
    for name, raw in data.items():
        ext = PurePosixPath(name).suffix
        require(ext in ('.html','.css','.js','.json','.png','.jpg','.jpeg','.gif','.webp','.woff','.woff2','.ttf','.mp3','.wav'),
                'UNSUPPORTED_FILE')
        if ext not in ('.html','.js','.css','.json'):
            require(not SECRET.search(raw.decode('latin1')), 'SENSITIVE_CONTENT')
            continue
        text = raw.decode('utf8')
        require(not SECRET.search(text), 'SENSITIVE_CONTENT')
        require(not re.search(r'https?://|@import|javascript:|(?:\beval|new\s+Function|\bimport|\brequire|\bfetch)\s*\(',text,re.I),
                'EXTERNAL_OR_DYNAMIC')
        if ext == '.json':
            require(not re.search(r'(^|/)package(?:-lock)?\.json$',name,re.I),'UNSUPPORTED_FILE')
            json.loads(text)
        if ext == '.js':
            scripts[name] = text
            if target=='xhs':
                require(not re.search(r'\?\.|\?\?|\.trim(?:Start|End)\(',text), 'SCRIPT_COMPAT')
        for link in re.findall(r"""url\(\s*['"]?([^'")\s]+)""",text,re.I):
            reference(link,name,data)
        if ext in ('.js','.json'):
            for link in re.findall(r"""['"]([^'"\s]+\.(?:jpe?g|webp|gif|png|svg|woff2?|ttf|mp3|wav))['"]""",text,re.I):
                reference(link,'index.html',data)
    check = "for(const s of Object.values(JSON.parse(require('fs').readFileSync(0,'utf8'))))new(require('vm').Script)(s)"
    proc = subprocess.run([official.NODE,'-e',check],input=canonical(scripts),capture_output=True,timeout=12)
    require(proc.returncode == 0, 'SCRIPT_SYNTAX')


def downlevel(data):
    # Fixed compiler options only. Never load project tsconfig, plugins or modules.
    inputs = {k:v.decode() for k,v in data.items() if k.endswith('.js') and (b'??' in v or b'?.' in v)}
    if not inputs:
        return
    script = """
      const ts = require('./node_modules/typescript');
      const scripts = JSON.parse(require('fs').readFileSync(0,'utf8'));
      for (const [name,text] of Object.entries(scripts)) {
        new (require('vm').Script)(text);
        const result = ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2019},
          reportDiagnostics:true,fileName:'input.js'});
        if (result.diagnostics.length) throw Error();
        scripts[name]=result.outputText;
      }
      process.stdout.write(JSON.stringify(scripts));
    """
    proc = subprocess.run([official.NODE,'-e',script],cwd=ROOT,input=canonical(inputs),capture_output=True,timeout=20)
    require(proc.returncode==0,'SCRIPT_COMPAT')
    data.update({k:v.encode() for k,v in json.loads(proc.stdout).items()})


def select(source, target):
    dirs = source['config']['directories']
    manifest = dict(source['files'])
    prefix = dirs[target]+'/'
    entry = prefix+'index.html' if prefix+'index.html' in manifest else source['entry']
    require(entry.endswith('.html') and ('/' not in entry or entry.startswith((prefix,dirs['shared']+'/'))),
            'UNSUPPORTED_ENTRY')
    data = {}
    names = set()
    for name, digest in manifest.items():
        if name != entry and not name.startswith((prefix,dirs['shared']+'/',dirs['assets']+'/')):
            continue
        if name == source['entry'] and name != entry:
            continue
        out = 'index.html' if name==entry else name
        if name == prefix+'openplay.json' and target=='douyin':
            out = 'openplay.json'
        require(all(re.fullmatch(r'[\w.-]+',p) and not p.startswith('.') for p in out.split('/'))
                and out.casefold() not in names and (out=='index.html' or not out.endswith('.html')), 'UNSAFE_ENTRY')
        names.add(out.casefold())
        raw = read(Path(source['dir'])/name)
        require(sha(raw)==digest, 'SOURCE_CHANGED')
        data[out] = raw
    boot = prefix+'boot.js'
    if boot in data:
        require(b'</head>' in data['index.html'] and boot.encode() not in data['index.html'],'BOOT_CONFLICT')
        # First deferred script installs the host before application scripts.
        tag = ('<script defer src="'+boot+'"></script>').encode()
        data['index.html'] = data['index.html'].replace(b'<head>',b'<head>'+tag,1)
        require(tag in data['index.html'],'HTML_ENTRY')
    if target=='xhs':
        downlevel(data)
    validate(data,target)
    return data


def preflight(target, folder, data, package, digest):
    """Never replace the offline candidate with a platform output."""
    if target=='xhs':
        require(official.RED.is_absolute() and safe(official.RED/'cli/redapp/index.mjs').is_file(),'RED_MISSING')
        official.dry_run(package,digest)
        require(sha(read(package))==digest,'ARTIFACT_CHANGED')
        return dict(redapp='1.0.7',check='dry-run')
    require('openplay.json' in data and b'<canvas' in data['index.html'], 'CANVAS_INPUT_REQUIRED')
    config = json.loads(data['openplay.json'])
    require(isinstance(config,dict) and set(config)<= {'detailEntry','customDetailEntryButton'} and
            isinstance(config.get('customDetailEntryButton',False),bool),'UNSUPPORTED_CONFIG')
    if 'detailEntry' in config:
        entry = config['detailEntry']
        require(isinstance(entry,str) and entry.endswith('.js') and entry in data,'UNSUPPORTED_CONFIG')
    work = folder/'conversion'
    materialize(work,data)
    official.dy_gate()
    check = official.dy('check',work,code='DY_CHECK')
    require(check.get('ok') is True and not check.get('errors'),'DY_CHECK')
    receipt = official.dy('pack',work,code='DY_PACK')
    output = work/'.douyin-interact-bridge-cli/douyin-interact-content.zip'
    require(receipt.get('ok') is True and Path(receipt['zip']).resolve()==output,'PACK_MISMATCH')
    raw = read(output)
    require(receipt['sha256']==sha(raw),'PACK_MISMATCH')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        require({'game.js','game.json','project.config.json','dy-build-meta.json'} <= set(archive.namelist())
                and sum(f.file_size for f in archive.infolist())<=128*MIB,'OFFICIAL_STRUCTURE')
        meta = json.loads(archive.read('dy-build-meta.json'))
        require(meta['cli_version']=='1.3.1' and meta['sdk_version']=='3.0.0','VERSION_CHANGED')
    return dict(cli='1.3.1',sdk='3.0.0',check='check-pack',unverifiedOutputDigest=sha(raw))


def operate(req):
    source, project = req['source'], req['projectId']
    home = safe(Path(req['output']))
    building = req['operation']=='build'
    batch = uuid.uuid4().hex
    versions = dict(python=platform.python_version(),node=official.run([official.NODE,'--version'],'NODE_VERSION').strip(),
                    typescript=official.read_json(ROOT/'node_modules/typescript/package.json')['version'],
                    builder=sha(b''.join(read(ROOT/'scripts'/f) for f in ('project_build.py','reader_zip.py','reader_build.py'))))
    for target in req['targets']:
        result = dict(target=target,status='blocked')
        folder = None
        try:
            require(target in req['allowed'],'TARGET_DISABLED')
            marker = safe(home/('current-'+target+'.json'))
            if building:
                rid = batch
                official.write(marker,dict(runId=rid))
            else:
                require(marker.is_file(),'BUILD_REQUIRED')
                current = json.loads(read(marker,512))
                rid = current['runId']
                require(re.fullmatch('[0-9a-f]{32}',rid) and req.get('runId',rid)==rid,'SUPERSEDED')
            result['runId'] = rid
            folder = safe(home/'runs'/rid/target)
            package = safe(folder/'package.zip')
            report = safe(folder/'report.json')
            if building:
                folder.mkdir(parents=True,exist_ok=False)
            else:
                body = read(report,4*MIB)
                require(sha(body)==read(folder/'report.sha256',64).decode(),'REPORT_CHANGED')
                previous = json.loads(body)
                require(previous.get('status')=='ok','BUILD_REQUIRED')
                require(previous['sourceDigest']==source['digest'] and previous['version']==req['version'],'SOURCE_CHANGED')
            data = select(source,target)
            if building:
                materialize(folder/'input',data)
                pack_h5(folder/'input',package)
            else:
                require(all(read(folder/'input'/name)==raw for name,raw in data.items()),'SNAPSHOT_CHANGED')
            require(package.stat().st_size <= (10 if target=='xhs' else 64)*MIB,'ZIP_SIZE')
            raw = read(package)
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                require(sorted(z.namelist())==sorted(data),'ARTIFACT_CHANGED')
                require(all(
                    f.file_size==len(data[f.filename]) and z.read(f)==data[f.filename] for f in z.infolist()),'ARTIFACT_CHANGED')
            record = dict(projectId=project,version=req['version'],target=target,runId=rid,status='ok',
                          kind='h5-offline' if target=='xhs' else 'pre-conversion-offline',uploadable=False,
                          sourceDigest=source['digest'],manifest=source['files'],toolVersions=versions,
                          files={k:sha(v) for k,v in data.items()},artifactDigest=sha(raw),bytes=len(raw))
            if building:
                grant = project+':'+target+':'+source['digest']
                if os.getenv('MULTIPLAY_OFFICIAL_BUILD')==grant:
                    record['official'] = preflight(target,folder,data,package,sha(raw))
                official.write(report,record)
                (folder/'report.sha256').write_bytes(sha(canonical(record)).encode())
            else:
                if 'official' in previous:
                    record['official'] = previous['official']
                require(record==previous,'REPORT_OR_PACKAGE_CHANGED')
            prefix = folder.relative_to(home.parent.parent).as_posix()+'/'
            if req['operation']=='preview':
                name = 'preview-'+uuid.uuid4().hex
                materialize(folder/name,data)
                result['evidence'] = dict(ref=prefix+name+'/index.html',mode='offline-entry')
            require(json.loads(read(marker,512))==dict(runId=rid),'SUPERSEDED')
            result.update({k:v for k,v in record.items() if k not in ('files','manifest')})
            result.update(reportRef=prefix+'report.json',packageRef=prefix+'package.zip')
        except Exception as exc:
            result['code'] = str(exc) if isinstance(exc,Blocked) else 'VALIDATION_FAILED'
            if building and folder is not None and not (folder/'report.json').exists():
                official.write(safe(folder/'report.json'),result)
        yield result


if __name__=='__main__':
    official.NODE = sys.argv[1]
    print(json.dumps(list(operate(json.load(sys.stdin.buffer)))))
