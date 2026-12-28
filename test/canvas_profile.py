from pathlib import Path
import json
import os
import sys
import tempfile
import zipfile
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'scripts'))
import canvas_build as adapter

adapter.base.official.NODE = sys.argv[1]
sdk = b'/* offline fixture */'
adapter.SDK_HASH = adapter.sha(sdk)
folder = root/'samples/travel-canvas-v2'
prefix = 'alternate/'
data = {'app/list.js':(folder/'app/list.js').read_bytes()}
for file in (folder/'src/douyin').rglob('*'):
    if file.is_file():
        name = file.relative_to(folder/'src/douyin').as_posix()
        data[name if name in ('index.html','openplay.json') else prefix+name] = file.read_bytes()
valid = adapter.prepare(data,prefix,sdk)
assert valid['scenes/detail.js']==data[prefix+'scenes/detail.js']
assert valid[adapter.SDK]==sdk
assert adapter.MODULE in valid['index.html']
classic = data['index.html'].replace(adapter.MODULE,adapter.CLASSIC)
assert adapter.LEGACY.encode() in adapter.prepare(data|{'index.html':classic},prefix,sdk,True)['index.html']
for changes,binary in [
    ({'index.html':classic},sdk),
    ({'index.html':classic.replace(b'defer src="main.js"',b"defer src='main.js'")+b'<!--'+adapter.MODULE+b'-->'},sdk),
    ({prefix+'hook.js':b'canvas.getBoundingClientRect()'},sdk),
    ({},b'changed'),
    ({prefix+'main.js':data[prefix+'main.js'].replace(b'./scenes/detail.js',b'../outside.js')},sdk),
    ({'openplay.json':b'{"command":"run"}'},sdk),
    ({prefix+'hook.js':b'localStorage.clear()'},sdk),
    ({prefix+'hook.js':b'fetch("https://example.invalid")'},sdk),
    ({prefix+'hook.js':b'const password="fictional";'},sdk),
    ({prefix+'hook.js':b'import("./other.js")'},sdk),
    ({prefix+adapter.SDK:b'not a real SDK'},sdk)
]:
    try:
        adapter.prepare(data|changes,prefix,binary)
        raise AssertionError('invalid input accepted')
    except adapter.base.Blocked:
        pass

# Exercise the full gated path without an installed CLI or SDK.
with tempfile.TemporaryDirectory() as tmp:
    home = Path(tmp).resolve()
    cache = home/'.local/runtime/douyin/3.0.0'/adapter.SDK
    cache.parent.mkdir(parents=True)
    cache.write_bytes(sdk)
    (home/'scripts').mkdir()
    for name in ('project_build.py','reader_zip.py','reader_build.py'):
        (home/'scripts'/name).write_bytes(b'fixture')
    package = home/'node_modules/typescript/package.json'
    package.parent.mkdir(parents=True)
    package.write_text('{"version":"fixture"}')
    files = [[p.relative_to(folder).as_posix(),adapter.sha(p.read_bytes())] for p in folder.rglob('*') if p.is_file()]
    source = dict(dir=str(folder),entry='index.html',files=files,digest='a'*64,
                  config=dict(directories=dict(shared='app',assets='assets',douyin='src/douyin',xhs='src/xhs')))
    req = dict(source=source,output=str(home/'artifacts/demo'),projectId='demo',version='1.0.0',
               operation='build',allowed=['douyin'],targets=['douyin'])
    def dy(command,work,code):
        if command=='check':
            return dict(ok=True)
        assert command=='pack'
        out = work/'.douyin-interact-bridge-cli/douyin-interact-content.zip'
        out.parent.mkdir()
        with zipfile.ZipFile(out,'x') as archive:
            for name in ('game.js','detail/game.js','game.json','project.config.json'):
                archive.writestr(name,'{}')
            archive.writestr('dy-build-meta.json',json.dumps(dict(engine='h5-canvas',cli_version='1.3.1',
                sdk_version='3.0.0',sdk_sha256=adapter.SDK_HASH[:12],h5_adapter_version='fixture')))
        return dict(ok=True,zip=str(out),sha256=adapter.sha(out.read_bytes()))
    with patch.object(adapter.base,'ROOT',home), patch.object(adapter.base.official,'dy_gate') as gate, \
            patch.object(adapter.base.official,'dy',dy), patch.dict(os.environ,{'MULTIPLAY_OFFICIAL_BUILD':'demo:douyin:'+source['digest']}):
        result = adapter.run(req)[0]
        assert result['status']=='ok',result
        req['operation']='check'
        assert adapter.run(req)[0]==result
        evidence = home/result['official']['evidenceRef']
        saved = evidence.read_bytes()
        evidence.write_bytes(b'{}')
        assert adapter.run(req)[0]['code']=='OFFICIAL_CHANGED'
        evidence.write_bytes(saved)
        (home/result['official']['packageRef']).write_bytes(b'changed')
        assert adapter.run(req)[0]['code']=='OFFICIAL_CHANGED'
        gate.assert_called_once()
