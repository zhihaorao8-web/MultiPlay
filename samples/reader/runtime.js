import { createStory } from './story.js';
import { chapters, artwork } from './content.js';
import { createIllustrations } from './illustrations.js';
import { createLayerCache } from './layer-cache.js';
import { pointerToCanvasUV } from './pointer-coordinates.js';
import { centeredBand, drawFittedText, isPointInteractive, placeCenteredHitbox,
  resolveSafeRegions, safeBox } from './safe-layout.js';
import { progress } from './progress.js';

const W = 720, H = 1560, MIN_HIT = 88;
const bounds = { left: 0, top: 0, right: W, bottom: H };

export function startReader(host) {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  let scale, ox, oy, dpr, regions, box, snapshot = null;
  let wanted = host.initial, scene, active, pending = false, failed = false;
  let paused = true, frameId = null, last = 0, ready = false, entering = false;
  let font = 'sans-serif', pulse = -Infinity, message = '', until = 0;
  const loaded = { [wanted]: host.first };
  const illustrations = createIllustrations(artwork, invalidate);
  const store = createStory(chapters, () => { archive.changed(); invalidate(); });
  const archive = progress(store, host.storage, notice);

  function notice(text) {
    if (text) {
      message = text;
      until = performance.now() + 3000;
      setTimeout(invalidate, 3010);
    }
    invalidate();
  }
  function rect(r) {
    return { left:(r.left*dpr-ox)/scale, top:(r.top*dpr-oy)/scale,
      right:(r.right*dpr-ox)/scale, bottom:(r.bottom*dpr-oy)/scale };
  }
  function layout(next) {
    snapshot = next;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1,Math.round(window.innerWidth*dpr)), h = Math.max(1,Math.round(window.innerHeight*dpr));
    const resized = canvas.width !== w || canvas.height !== h;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    scale = Math.min(w/W,h/H);
    ox = (w-W*scale)/2;
    oy = (h-H*scale)/2;
    const options = { transformRect:rect, fallbackBounds:bounds };
    regions = resolveSafeRegions(rect({ left:0,top:0,right:w/dpr,bottom:h/dpr }), snapshot, wanted, options);
    box = safeBox(regions, snapshot, wanted, { ...options,minWidth:MIN_HIT*2,minHeight:MIN_HIT*3 });
    scene?.cancelPress();
    scene?.onLayout(resized);
    invalidate();
  }
  layout(null);
  const ctx = canvas.getContext('2d');
  const app = {
    title:'阅读示例', W, H, canvas, store, image:illustrations.get, hitboxes:{},
    selfDrawnDetail:!!host.enter, createLayerCache, drawFittedText, invalidate,
    get dpr() { return dpr; }, get font() { return font; },
    get box() { return box; }, get safe() { return regions.safe; },
    centeredBand:(top,bottom) => centeredBand(top,bottom,regions),
    placeCenteredHitbox:spec => placeCenteredHitbox({ minHeight:MIN_HIT,...spec,
      hardMinWidth:spec.hardMinWidth ?? spec.minWidth ?? MIN_HIT }, regions),
    isPointInteractive:(point,options) => isPointInteractive(point,regions,snapshot,wanted,options),
    applyDesignTransform(target) { target.setTransform(scale,0,0,scale,ox,oy); },
    vibrate() {
      const now = performance.now();
      if (now-pulse < 70) return;
      pulse = now;
      void host.vibrate().catch(() => {});
    },
  };

  function draw() {
    if (scene) {
      illustrations.focus(store.view().node.art,active==='detail');
      scene.render(ctx);
    } else {
      ctx.setTransform(1,0,0,1,0,0);
      ctx.fillStyle = '#101218';
      ctx.fillRect(0,0,canvas.width,canvas.height);
    }
    if (!box) return;
    if (!scene || performance.now() < until) {
      ctx.save();
      app.applyDesignTransform(ctx);
      const y = scene ? box.top + 94 : box.bottom - MIN_HIT;
      const width = box.right - box.left;
      ctx.fillStyle = '#101828';
      ctx.fillRect(box.left,y,width,64);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '23px sans-serif';
      const text = scene ? message : failed ? '详情加载失败，点此重试' : '正在加载详情…';
      ctx.fillText(text,(box.left+box.right)/2,y+32,width-10);
      ctx.restore();
    }
    if (ready || !scene || !illustrations.ready()) return;
    ready = true;
    host.ready();
    setTimeout(() => {
      void archive.start();
      host.font().then(family => {
        if (family) { font = JSON.stringify(family)+', sans-serif'; invalidate(); }
      }).catch(() => notice('字体不可用，已切换系统字体'));
      if (active==='feed') void host.detail().catch(() => {});
    },0);
  }
  function invalidate() {
    if (paused || frameId !== null) return;
    last = performance.now();
    frameId = requestAnimationFrame(frame);
  }
  function frame(now) {
    frameId = null;
    if (paused) return;
    const animate = scene && scene.update(Math.min(.05,Math.max(0,(now-last)/1000))) !== false;
    last = now;
    draw();
    if (animate && frameId === null) frameId = requestAnimationFrame(frame);
  }

  async function switchTo(name) {
    if (name !== wanted) {
      wanted = name;
      failed = false;
      scene?.unmount();
      scene = active = null;
      layout(snapshot);
    }
    if (paused || active === wanted || failed) return;
    if (loaded[name]) {
      scene = loaded[name]();
      active = name;
      scene.mount(app);
      invalidate();
    } else if (!pending) {
      pending = true;
      try {
        const mod = await host.detail();
        await mod.prepareScene?.();
        loaded.detail = mod.createScene;
      } catch { failed = wanted === name; }
      pending = false;
      invalidate();
      if (!failed) void switchTo(wanted);
    }
  }

  function input(type,e) {
    if (paused) return;
    const uv = pointerToCanvasUV(e,canvas);
    if (!uv) return;
    const p = { x:(uv.x*canvas.width-ox)/scale,y:(uv.y*canvas.height-oy)/scale };
    if (failed && box && type==='pointerup' && p.x>=box.left && p.x<=box.right &&
        p.y>=box.bottom-MIN_HIT && p.y<=box.bottom) {
      failed = false;
      void switchTo(wanted);
    } else if (scene && active===wanted) {
      const action = scene.onPointer(type,p,e);
      if (active==='feed' && action==='enter-detail' && host.enter && !entering) {
        entering = true;
        host.enter().catch(() => notice('未能进入详情，请重试')).then(() => { entering=false; });
      }
    }
    if (type!=='pointermove') invalidate();
  }
  for (const name of ['down','move','up','cancel']) {
    const type = 'pointer'+name;
    canvas.addEventListener(type,e => input(type,e));
  }
  host.start(layout, state => {
    paused = !state.visible;
    if (paused) {
      scene?.cancelPress();
      if (frameId!==null) cancelAnimationFrame(frameId);
      frameId = null;
      return;
    }
    if (ready && state.type==='show') void archive.start();
    void switchTo(state.scene || host.initial);
    invalidate();
  },canvas,input);
}
