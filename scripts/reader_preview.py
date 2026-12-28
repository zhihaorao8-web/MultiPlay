"""Short-lived simulator sessions. Each preview gets its own immutable evidence directory."""
import json
import os
import re
import subprocess
import threading
import uuid
from pathlib import Path

from reader_zip import Blocked, require, sha
from reader_build import ROOT, DEV, NODE, RED, HOME, dy, dy_gate, red_env, read_json, write, run, when

def douyin(package,folder,digest):
    dy_gate()
    actions = DEV/'original/tests/reader-demo/actions.json'
    steps = read_json(actions)['steps']
    require([s['scene'] for s in steps]==['feed','feed-return'] and
            all(s['gesture']=={'type':'tap'} and s['expect']=={'scene':'detail'} for s in steps),'ACTION_MISMATCH')
    common = ['preview',package,'--no-open','--port','0','--selftest-browser','auto']
    for name,args in [('interactions',['--actions',actions,'--evidence',folder/'touch']),
                      ('cold',['--scene','detail','--evidence',folder/'detail'])]:
        receipt = dy(*common,*args,code='DY_PREVIEW_'+name.upper())
        selftest,report = receipt['selftest'],receipt['report']
        require(receipt.get('ok') and not report.get('errors') and not selftest.get('error')
                and report['build']['source_hash']==digest and selftest['cli_version']=='1.3.1'
                and selftest['startup']=='passed' and selftest['stability']=='passed','PREVIEW_INCOMPLETE')
        if name=='interactions':
            runs = selftest['pixel_ratio_runs']
            require({r['device_pixel_ratio'] for r in runs}=={1,2} and
                    all(r['round_trip']==r['actions']=='passed' and len(r['steps'])==2 and
                        all(s['dispatch']=='sent' and s['sent_events']>=2 and s['status']=='passed'
                            and s['observed']['scene_after']=='detail' for s in r['steps']) for r in runs),
                    'TOUCH_NOT_COVERED')
        write(folder/(name+'.json'),{k:selftest.get(k) for k in
              ('cli_version','startup','stability','round_trip','actions','device_pixel_ratio')} |
              dict(digest=digest,firstFrame=report.get('first_frame_ms'),painted=report.get('screen_painted')))
    return dict(simulator='douyin-1.3.1',touchDpr=[1,2],detailColdDpr=1,roundTrip=True,device=False)

def xhs_browser(url,folder):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(has_touch=True,viewport=dict(width=1280,height=900))
        page.set_default_timeout(15000)
        # Observe drawing calls, without modifying any packaged JS or application state.
        page.add_init_script("""(() => {
          const proto = CanvasRenderingContext2D.prototype, draw = proto.fillText;
          const lines = window.__readerLines = [];
          window.__taps = [];
          document.addEventListener('pointerup', e=>window.__taps.push([e.clientX,e.clientY]),true);
          proto.fillText = function(s,...args) {
            if(String(s).includes('不怕掀桌')) {
              const transform = this.getTransform();
              window.__choice = (transform.d*args[1]+transform.f)/this.canvas.height;
            }
            lines.push(String(s)); if (lines.length>4000) lines.splice(0,2000);
            return draw.call(this,s,...args);
          };
        })()""")
        page.goto(url,wait_until='domcontentloaded')
        frame = None
        for _ in range(120):
            frame = next((f for f in page.frames if not f.is_detached() and f.locator('canvas').count()),None)
            if frame:
                break
            page.wait_for_timeout(250)
        require(frame and frame.url.startswith('https://miniapp-sandbox.xiaohongshu.com/'),'XHS_RUNTIME_NOT_READY')
        frame.wait_for_function("document.getElementById('opening')?.hidden && window.__readerLines.length>0")
        page.wait_for_timeout(1500)
        page.screenshot(path=folder/'start.png')
        canvas = frame.locator('canvas').first
        def tap(y,correct=False):
            box = canvas.bounding_box()
            require(box,'CANVAS_MISSING')
            x_scale = y_scale = 1
            if correct:
                # Nested device frames may scale the canvas at a different ratio than its reported box.
                w,h,(x0,y0) = frame.evaluate('[innerWidth,innerHeight,window.__taps[0]]')
                x_scale,y_scale = w*.5/x0,h*.44/y0
                require(.4<x_scale<1.5 and .4<y_scale<1.5,'TOUCH_SCALE')
            page.touchscreen.tap(box['x']+box['width']*.5*x_scale,box['y']+box['height']*y*y_scale)
            page.wait_for_timeout(1100)
        def visible(text):
            return frame.evaluate("s=>window.__readerLines.join('').includes(s)",text)
        for _ in range(7):
            if visible('不怕掀桌'):
                break
            tap(.44)
        page.screenshot(path=folder/'choice.png')
        require(visible('不怕掀桌'),'XHS_CHOICE_NOT_DRAWN')
        choice = frame.evaluate('window.__choice')
        require(choice and 0<choice<1,'CHOICE_GEOMETRY')
        tap(choice,True)
        write(folder/'geometry.json',dict(box=canvas.bounding_box(),choice=choice,
            observed=frame.evaluate('[innerWidth,innerHeight,window.__taps]')))
        page.wait_for_timeout(900)
        page.screenshot(path=folder/'after.png')
        require(visible('我就知道'),'XHS_BRANCH_NOT_CONFIRMED')
        browser.close()
    return dict(simulator='redapp-dev-0.2.0',firstChoice='firstA',device=False)

def xhs(files,folder):
    require(os.getenv('MULTIPLAY_XHS_SIMULATOR')=='1','XHS_SIMULATOR_CONSENT_REQUIRED')
    env = red_env()
    cache = HOME/'redapp/simulator/0.2.0/node_modules/@skillbuilder/miniapp-simulator/package.json'
    require(cache.is_file() and read_json(cache)['version']=='0.2.0','SIMULATOR_INSTALL_REQUIRED')
    root = folder/'static'
    for name,b in files.items():
        dest = root/name
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(b)
    process = subprocess.Popen([NODE,RED/'cli/redapp/index.mjs','dev','--dir',root,'--no-open','--agent'],
                               stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                               encoding='utf8',errors='replace',env=env,cwd=ROOT)
    limit = threading.Timer(100,process.terminate)
    limit.start()
    try:
        for line in process.stdout:
            if not line.startswith('RESULT_JSON:'):
                continue
            result = json.loads(line[12:])
            require(result['status']=='ready','XHS_SERVICE_FAILED')
            data = result['data']
            require(re.fullmatch(r'http://127\.0\.0\.1:\d+/',data['url']) and
                    data['simulatorVersion']=='0.2.0' and Path(data['rootDir']).resolve()==root,'XHS_SERVICE_MISMATCH')
            result = xhs_browser(data['url'],folder)
            require(all((root/k).read_bytes()==b for k,b in files.items()),'PREVIEW_CHANGED')
            return result
        raise Blocked('XHS_SERVICE_FAILED')
    finally:
        limit.cancel()
        if process.poll() is None:
            process.terminate()
        process.wait(timeout=8)

def preview(folder,target,files,digest):
    evidence = folder/'evidence'/uuid.uuid4().hex
    evidence.mkdir(parents=True)
    info = dict(previewDigest=digest,at=when(),ref=evidence.relative_to(ROOT).as_posix())
    try:
        info.update(douyin(folder/'package.zip',evidence,digest) if target=='douyin' else xhs(files,evidence))
        write(evidence/'result.json',dict(status='ok',**info))
        return info
    except Exception as e:
        code = str(e) if isinstance(e,Blocked) else 'PREVIEW_'+type(e).__name__.upper()
        write(evidence/'result.json',dict(status='blocked',code=code,**info))
        raise Blocked(code) from e
