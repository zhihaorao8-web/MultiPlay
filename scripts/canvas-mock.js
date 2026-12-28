/* Review only. Stored outside both candidate packages. */
(() => {
  const canvas = document.querySelector('canvas');
  const key = 'offline-travel-v12';
  const listeners = {};
  let lifecycle, update;
  let scene = location.hash==='#detail'?'detail':'feed';
  const safe = () => ({
    safeArea:{left:8,top:36,right:innerWidth-8,bottom:innerHeight-18},
    avoidAreas:scene==='feed'?[{left:innerWidth-56,top:125,right:innerWidth,bottom:innerHeight-18}]:
      [{left:innerWidth-60,top:0,right:innerWidth,bottom:48}]
  });
  function show(type,visible=true) {
    if (update) update(safe());
    if (lifecycle) lifecycle({type,scene,visible});
  }
  function change() {
    scene = location.hash==='#detail'?'detail':'feed';
    show('scene');
  }
  addEventListener('hashchange',change);
  document.addEventListener('visibilitychange',()=>show(document.hidden?'hide':'show',!document.hidden));
  const api = window.dy = {
    createCanvas:()=>canvas,
    deferFeedReady:()=>()=>{canvas.dataset.ready='true';},
    getSafeArea:safe,refreshSafeArea:safe,
    watchSafeArea(fn){update=fn; fn(safe());},
    onLifecycleChange(fn){lifecycle=fn; show('init');},
    async enterDetail(){location.hash='detail';},
    async loadArchive(){
      const archive = localStorage.getItem(key);
      return {ok:true,exist:archive!==null,archive};
    },
    async saveArchive(value){
      localStorage.setItem(key,value);
      return {ok:true};
    }
  };
  for (const name of ['Start','Move','End','Cancel']) {
    api['onTouch'+name] = fn=>{listeners[name]=fn;};
    canvas.addEventListener('touch'+name.toLowerCase(),e=>{
      e.preventDefault();
      listeners[name](e);
    },{passive:false});
  }
  for (const [event,name] of [['pointerdown','Start'],['pointerup','End'],['pointermove','Move'],['pointercancel','Cancel']]) {
    canvas.addEventListener(event,e=>{
      if (e.pointerType!=='mouse') return;
      const touch = {identifier:e.pointerId,clientX:e.clientX,clientY:e.clientY};
      listeners[name]({touches:name==='End'?[]:[touch],changedTouches:[touch]});
    });
  }
})();
