/// <reference path="./.dy/dy.d.ts" />
import { startReader } from './runtime.js';
import { createScene } from './scenes/feed.js';

function start() {
  if (typeof dy === 'undefined' || !dy || typeof dy.onLifecycleChange !== 'function' || typeof dy.deferFeedReady !== 'function') {
    const screen = document.createElement('canvas');
    screen.width = window.innerWidth;
    screen.height = window.innerHeight;
    document.body.appendChild(screen);
    const context = screen.getContext('2d');
    context.fillStyle = '#fff';
    context.font = '16px sans-serif';
    context.textAlign = 'center';
    context.fillText('未连接抖音小站，无法进入阅读。',screen.width/2,screen.height/2);
    return;
  }
  const ready = dy.deferFeedReady();
  startReader({
    initial:'feed', first:createScene, ready() { ready(); },
    detail:() => import('./scenes/detail.js'),
    // Only the lifecycle callback can switch scenes. A resolved request is not a scene change.
    enter:async () => dy.enterDetail(),
    vibrate:async () => dy.vibrateShort({ fail() {} }),
    async font() {
      const path = 'fonts/NotoSansSC-Subset.ttf';
      const name = dy.loadFont?.(path);
      if (name) return name;
      const face = await new FontFace('GameFont','url('+path+')').load();
      document.fonts.add(face);
      return face.family;
    },
    storage:{
      interval:3000,
      async read() {
        const result = await dy.loadArchive();
        if (result?.ok !== true || typeof result.exist !== 'boolean') throw Error();
        if (result.exist && typeof result.archive !== 'string') throw Error();
        return result.exist ? result.archive : null;
      },
      async write(text) { return (await dy.saveArchive(text))?.ok === true; },
    },
    start(layout,show) {
      dy.setPreferredFramesPerSecond?.(30);
      let area = null;
      const sub = dy.watchSafeArea?.(value => { area = value; layout(area); });
      window.addEventListener('resize',() => {
        if (!sub?.supportsChanges) area = dy.refreshSafeArea?.() || null;
        layout(area);
      });
      window.addEventListener('pagehide', event => { if (!event.persisted) sub?.unsubscribe(); });
      dy.onLifecycleChange(show);
    },
  });
}
start();
