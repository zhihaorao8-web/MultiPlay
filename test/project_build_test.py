"""Substitute the process boundary. No installed platform executable is used."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import sys
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import project_build as builder
from project_build import official, sha, Blocked

with TemporaryDirectory() as temp:
    folder = Path(temp).resolve()
    package = folder/'package.zip'
    package.write_bytes(b'candidate')
    exe = folder/'stub.exe'
    exe.touch()
    red = folder/'red'
    (red/'cli/redapp').mkdir(parents=True)
    (red/'cli/redapp/index.mjs').touch()
    (red/'package.json').write_text('{"version":"1.0.7"}')
    calls = []

    def run(args,code,env=None,timeout=None):
        calls.append(code)
        if code=='XHS_PREFLIGHT':
            assert '--permission' in args and '--dry-run' in args and '--agent' in args
            assert '--confirm' not in args and env['SKILLHUB_UPLOAD_HOME']==str(folder/'empty-profile')
            return 'RESULT_JSON:'+json.dumps(dict(status='dry_run',plan=dict(payload=dict(
                sha256=sha(package.read_bytes()),size=package.stat().st_size))))
        assert args[0]==exe and args[-1]=='--json'
        if code=='DY_ACCESS_REQUIRED':
            return '{"access_granted":true,"logged_in":true}'
        if code=='DY_VERSION':
            return '{"version":"1.3.1"}'
        assert args[2]==folder/'conversion'
        if code=='DY_CHECK':
            return '{"ok":true}'
        assert code=='DY_PACK'
        out = args[2]/'.douyin-interact-bridge-cli/douyin-interact-content.zip'
        out.parent.mkdir()
        with zipfile.ZipFile(out,'w') as z:
            for name in ['game.js','game.json','project.config.json']:
                z.writestr(name,'{}')
            z.writestr('dy-build-meta.json','{"cli_version":"1.3.1","sdk_version":"3.0.0"}')
        return json.dumps(dict(ok=True,zip=str(out),sha256=sha(out.read_bytes())))

    with patch.object(official,'run',run),patch.object(official,'DY_CLI',exe),patch.object(official,'RED',red), \
            patch.dict(official.os.environ,{'MULTIPLAY_DOUYIN_LOCAL':'1'}):
        builder.preflight('xhs',folder,{},package,sha(package.read_bytes()))
        builder.preflight('douyin',folder,{'index.html':b'<canvas>', 'openplay.json':b'{}'},package,'')
        assert calls==['XHS_PREFLIGHT','DY_ACCESS_REQUIRED','DY_VERSION','DY_CHECK','DY_PACK']
        try:
            builder.preflight('xhs',folder,{},package,'wrong')
            raise AssertionError()
        except Blocked as exc:
            assert str(exc)=='PREFLIGHT_MISMATCH'
        try:
            builder.validate({'index.html':b'<img src="../../outside.png">'},'xhs')
            raise AssertionError()
        except Blocked:
            pass
