import { startReader } from './runtime.js';
import { createScene } from './scenes/detail.js';
import { miniHost,windowArea } from './host.js';

const host = miniHost(window.xhs);
startReader({
  initial:'detail', first:createScene,
  storage:host.storage, vibrate:host.vibrate,
  ready() { document.getElementById('opening').hidden = true; },
  async font() {
    const face = await new FontFace('GameFont','url(fonts/reader.woff)').load();
    document.fonts.add(face);
    return face.family;
  },
  start(layout,show,canvas,input) {
    let generation = 0;
    function resize() {
      const token = ++generation;
      const apply = info => {
        if (generation !== token) return;
        layout(windowArea(innerWidth,innerHeight,getComputedStyle(document.getElementById('insets')),info));
      };
      apply(null);
      host.windowInfo().then(apply,() => {});
    }
    function visible() {
      if (!document.hidden) resize();
      show({ visible:!document.hidden, scene:'detail', type:document.hidden?'hide':'show' });
    }
    window.addEventListener('resize',resize);
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('pagehide',() => show({visible:false}));
    window.addEventListener('pageshow',e => { if (e.persisted) visible(); });
    if (!window.PointerEvent) {
      for (const [touch,pointer] of Object.entries({start:'down',move:'move',end:'up',cancel:'cancel'})) {
        canvas.addEventListener('touch'+touch,e => {
          for (const t of Array.from(e.changedTouches)) {
            input('pointer'+pointer,{ clientX:t.clientX,clientY:t.clientY,pointerId:t.identifier,timeStamp:e.timeStamp });
          }
        });
      }
    }
    visible();
  },
});
