"""Static Canvas profile for mapped openplay sources. One isolated process per request."""
import json
import io
import zipfile
from pathlib import Path
import re
import subprocess
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
import project_build as base
from project_build import read, require, sha

SDK = 'douyin-interact-bridge-sdk.js'
SDK_HASH = '4df1d1d96708a069f57de1859e65ae2edf246e578d80f8c83714c85d659e17b2'
validate_static = base.validate
preflight_static = base.preflight
LEGACY = '395ac9744fce5a2014339c9d3112b7c630d92036bdded9bbaf7a4e3480dea536'
MODULE = b'<script type="module" src="main.js"></script>'
CLASSIC = b'<script defer src="main.js"></script>'


class CanvasPage(base.Page):
    def handle_starttag(self, tag, attrs):
        if tag=='script' and dict(attrs).get('src')=='main.js':
            require(self.get_starttag_text().encode()==MODULE.split(b'</')[0],'CANVAS_MODULE_REQUIRED')
            attrs = [('defer',None),('src','main.js')]
        super().handle_starttag(tag,attrs)


def prepare(data, prefix, sdk, historical=False):
    # Platform files are rooted in the conversion directory. Shared paths stay mapped.
    result = {}
    names = set()
    for name,raw in data.items():
        dest = name.removeprefix(prefix)
        require(dest.casefold() not in names and dest.casefold()!=SDK,'UNSAFE_ENTRY')
        names.add(dest.casefold())
        result[dest] = raw
    require(sha(sdk)==SDK_HASH,'SDK_CHANGED')
    require({'main.js','scenes/feed.js','scenes/detail.js','openplay.json','index.html'}<=result.keys(),'CANVAS_ENTRY')
    config = json.loads(result['openplay.json'])
    require(config==dict(detailEntry='scenes/detail.js',customDetailEntryButton=True) and
            config['customDetailEntryButton'] is True,'UNSUPPORTED_CONFIG')
    html = result['index.html']
    require(b'<canvas>' in html and b'<head>' in html and not re.search(br'<(?:input|textarea|form)\b',html,re.I),
            'CANVAS_INPUT_REQUIRED')
    # The classic profile is read-only for checking historical snapshots.
    legacy = historical and CLASSIC in html and MODULE not in html
    require(legacy or (html.count(MODULE)==1 and CLASSIC not in html),'CANVAS_MODULE_REQUIRED')
    marker = LEGACY if legacy else sha(read(Path(__file__)))
    tag = b'<meta name="multiplay-canvas" content="'+marker.encode()+b'">'
    result['index.html'] = html.replace(b'<head>',b'<head>'+tag,1)
    page = (base.Page if legacy else CanvasPage)(set(result)|{SDK})
    # Only project the module to a deferred script for the shared H5 validator.
    projection = result['index.html'].replace(MODULE,CLASSIC)
    page.feed(result['index.html'].decode())
    page.close()
    require(page.scripts and page.scripts[0]==SDK and page.scripts[-1]=='main.js' and 'scenes/feed.js' in page.scripts and
            'scenes/detail.js' not in page.scripts and len(set(page.scripts))==len(page.scripts),'CANVAS_ENTRY')
    for name,raw in result.items():
        if name.endswith('.js'):
            require(legacy or not re.search(br'\bgetBoundingClientRect\b',raw),'CANVAS_UNSUPPORTED_API')
            require(not re.search(br'\b(?:localStorage|sessionStorage|indexedDB|document|XMLHttpRequest|WebSocket|'
                                  br'showKeyboard|navigator|fetch|dy\s*\.\s*request)\b',raw),'CANVAS_HOST_ONLY')
    # Allow exactly one literal import of the declared detail entry. Check the actual module
    # separately and pass a classic-script projection to the existing static validator.
    literal = b"import('./scenes/detail.js')"
    require(result['main.js'].count(literal)==1 and b'dy.createCanvas()' in result['main.js'],'CANVAS_ENTRY')
    projected = dict(result)
    projected['index.html'] = projection
    projected['main.js'] = projected['main.js'].replace(literal,b'Promise.resolve({})')
    detail = result['scenes/detail.js']
    require(detail.startswith(b'export function '),'DETAIL_ENTRY')
    projected['scenes/detail.js'] = detail.removeprefix(b'export ')
    for script in ('main.js','scenes/detail.js'):
        proc = subprocess.run([base.official.NODE,'--input-type=module','--check'],input=result[script],
                              capture_output=True,timeout=10)
        require(proc.returncode==0,'SCRIPT_SYNTAX')
    projected[SDK] = b'/* pinned SDK */'
    validate_static(projected,'douyin')
    require(sum(map(len,result.values()))+len(sdk)<=128*base.MIB,'UNPACKED_LIMIT')
    result[SDK] = sdk
    return result


def inspect_pack(raw, folder, home, digest, req):
    files = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        require(0<len(entries)<=2000 and sum(f.file_size for f in entries)<=128*base.MIB,'OFFICIAL_STRUCTURE')
        seen = set()
        for f in entries:
            name = f.filename
            require(name==f.orig_filename and name.casefold() not in seen and
                    all(re.fullmatch(r'[\w.-]+',p) and not p.startswith('.') for p in name.split('/'))
                    and (f.external_attr>>16)&0o170000 in (0,0o100000),'OFFICIAL_STRUCTURE')
            seen.add(name.casefold())
            files[name] = sha(archive.read(f))
        require({'game.js','game.json','project.config.json','dy-build-meta.json','detail/game.js'}<=files.keys(),
                'OFFICIAL_STRUCTURE')
        meta = json.loads(archive.read('dy-build-meta.json'))
        require(meta['engine']=='h5-canvas' and meta['cli_version']=='1.3.1' and meta['sdk_version']=='3.0.0'
                and meta['sdk_sha256']==SDK_HASH[:12],'VERSION_CHANGED')
    prefix = folder.relative_to(home.parent.parent).as_posix()+'/'
    return dict(kind='official-local',check='check-pack',cli=meta['cli_version'],sdk=meta['sdk_version'],
                adapter=meta['h5_adapter_version'],projectId=req['projectId'],version=req['version'],
                sourceDigest=req['source']['digest'],runId=folder.parent.name,inputDigest=digest,
                artifactDigest=sha(raw),bytes=len(raw),packageRef=prefix+'official.zip',
                evidenceRef=prefix+'official.json',files=files)


def run(req):
    prefix = req['source']['config']['directories']['douyin']+'/'
    home = base.safe(Path(req['output']))

    def preflight(target,folder,data,package,digest):
        receipt = preflight_static(target,folder,data,package,digest)
        if target!='douyin':
            return receipt
        work = folder/'conversion'
        raw = read(work/'.douyin-interact-bridge-cli/douyin-interact-content.zip')
        require(sha(raw)==receipt['unverifiedOutputDigest'] and sha(read(package))==digest and
                all(read(work/k)==v for k,v in data.items()),'PACK_MISMATCH')
        evidence = inspect_pack(raw,folder,home,digest,req)
        with base.safe(folder/'official.zip').open('xb') as stream:
            stream.write(raw)
        with base.safe(folder/'official.json').open('xb') as stream:
            stream.write(base.canonical(evidence))
        return {k:v for k,v in evidence.items() if k!='files'}

    def finalize(data,target):
        if target!='douyin':
            return validate_static(data,target)
        cache = base.ROOT/'.local/runtime/douyin/3.0.0'/SDK
        require(cache.is_file(),'SDK_MISSING')
        converted = prepare(data,prefix,read(cache),historical=req['operation']!='build')
        data.clear()
        data.update(converted)
    # Keep the original runner byte-identical for historical batch verification.
    base.validate = finalize
    base.preflight = preflight
    try:
        results = list(base.operate(req))
        for result in results:
            if result['target']!='douyin' or result['status']!='ok':
                continue
            folder = base.safe(home/'runs'/result['runId']/'douyin')
            try:
                if 'official' in result or (folder/'official.zip').exists() or (folder/'official.json').exists():
                    evidence = inspect_pack(read(folder/'official.zip'),folder,home,result['artifactDigest'],req)
                    require(read(folder/'official.json')==base.canonical(evidence) and
                            result['official']=={k:v for k,v in evidence.items() if k!='files'},'OFFICIAL_CHANGED')
            except Exception:
                result.clear()
                result.update(target='douyin',status='blocked',code='OFFICIAL_CHANGED')
        return results
    finally:
        base.validate = validate_static
        base.preflight = preflight_static


if __name__=='__main__':
    base.official.NODE = sys.argv[1]
    print(json.dumps(run(json.load(sys.stdin.buffer))))
