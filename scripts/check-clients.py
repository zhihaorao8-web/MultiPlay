"""Exercise the installed Python MCP client and a separate Codex app-server on local fixtures."""
import asyncio
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which('node')
assert NODE and (ROOT/'dist/mcp.js').is_file(), 'Build MultiPlay first'


def run(env, *args):
    result = subprocess.run([NODE, *args], env=env, cwd=ROOT, capture_output=True,
                            encoding='utf8', errors='replace', timeout=120)
    if result.returncode:
        raise RuntimeError(result.stderr[-900:])
    return result.stdout


async def check(home):
    shared = home/'共享目录 A'
    private = home/'隔离目录 B'
    shared.mkdir()
    private.mkdir()
    env = {k: os.environ[k] for k in ('PATH','SystemRoot','TEMP','TMP','APPDATA','PATHEXT',
           'COMSPEC','ProgramFiles','ProgramData') if k in os.environ}
    codex = Path(env['APPDATA'])/'npm/node_modules/@openai/codex/bin/codex.js'
    env.update(LOCALAPPDATA=str(shared), APPDATA=str(home), USERPROFILE=str(home), MULTIPLAY_CHECK_SIMULATION='1')
    log = await asyncio.to_thread(run, env, 'scripts/check-codex.mjs', codex, ROOT)
    assert 'Codex release simulation = CLI: 2 jobs' in log
    print('Codex app-server discovered tools and created the synthetic batch')
    def cli(*args):
        return json.loads(run(env, 'dist/cli.js', *args, '--json'))
    release_id = next(s.split()[-1] for s in log.splitlines() if s.startswith('Synthetic releaseId '))
    batch = cli('release','status','--release',release_id)
    assert batch['releaseId']==release_id
    release = dict(releaseId=batch['releaseId'])
    job = dict(jobId=batch['jobs'][0]['jobId'])
    cli('release','control','--job',job['jobId'],'--action','pause')
    work = home/'仅本机测试的工程'
    work.mkdir()
    shutil.copyfile(ROOT/'templates/packing-list/index.html',work/'index.html')
    cli('project','register','--project','demo','--name','示例','--path',str(work),'--version','1.0.0')
    plan_id = None
    for folder in (shared, private, shared):
        params = StdioServerParameters(command=NODE, args=[str(ROOT/'dist/mcp.js')],
            cwd=folder,env=dict(env, LOCALAPPDATA=str(folder)))
        async with stdio_client(params) as streams, ClientSession(*streams) as client:
            await client.initialize()
            names = {tool.name for tool in (await client.list_tools()).tools}
            assert {'release_track','platform_recover','release_status','release_resume','release_page','project_register','project_update','project_status'} <= names
            async def call(name, args, error=False):
                ret = await client.call_tool(name, args)
                assert bool(ret.is_error) == error, name
                assert str(work) not in str(ret.structured_content) and str(home) not in str(ret.content)
                return ret.structured_content
            if folder == private:
                await call('release_status',release,True)
                await call('project_status',dict(projectId='demo'),True)
                print('Separate profile cannot recall the project or batch')
                continue
            state = await call('release_status',release)
            assert state == cli('release','status','--release',release['releaseId'])
            info = await call('project_status',dict(projectId='demo'))
            assert info['data']['projectId']=='demo'
            if plan_id is None:
                plan = await call('release_plan',dict(projectId='demo',sourceDigest=info['data']['sourceDigest']))
                plan_id = plan['data']['taskId']
                assert plan['data']['state']=='blocked'
                assert all('BUILD_REQUIRED' in t['gaps'] for t in plan['data']['targets'])
            else:
                recall = await call('release_status',dict(taskId=plan_id))
                assert not recall['data']['stale'] and recall['data']['taskId']==plan_id
            blocked = await call('release_page',dict(mode='fixture',jobId=job['jobId'],projectId='demo',platform='xhs',version='1.0.0'),True)
            assert blocked['error']['code']=='PAGE_AUTH_REQUIRED'
            await call('release_status',dict(**job, accountRef='other'),True)
            await call('release_resume',dict(**job, path=str(work)),True)
            if state['jobs'][0]['control']=='paused':
                resumed = await call('release_resume',job)
                assert resumed['jobs'][0]['control']=='active'
                plan = await call('release_upload',job)
                assert plan['confirmation']=='required'
                cli('simulate','event','--job',job['jobId'],'--event','account')
                stale = await call('release_upload',dict(**job,confirm=plan['reviewCode']))
                assert stale['confirmation']=='invalid'
            else:
                assert state['jobs'][0]['changedFields'] and state['jobs'][0]['state']=='blocked'
            assert not any(sum(j['received'].values()) for j in (await call('release_status',release))['jobs'])
            print('Python MCP', len(names), 'tools, shared state, local-only recovery, no implicit approval')
    assert cli('release','status','--job',job['jobId'])['jobs'][0]['next']=='replan'


if __name__=='__main__':
    (ROOT/'.local').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='跨客户端 ',dir=ROOT/'.local') as directory:
        asyncio.run(check(Path(directory)))
