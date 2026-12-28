(() => {
  const canvas = dy.createCanvas();
  const ctx = canvas.getContext('2d');
  const ready = dy.deferFeedReady();
  const view = {group:0,page:0};
  let scene = null, visible = false, started = false, entering = false, failed = false;
  let detail = null, loading = false, area = dy.getSafeArea();
  let hits = [], press = null, width, height;
  const model = createList({
    presetsOnly:true,interval:3000,message:'已保存',
    async read() {
      const r = await dy.loadArchive();
      if (r.ok!==true || typeof r.exist!=='boolean' || (r.exist && typeof r.archive!=='string')) throw Error();
      return r.exist?r.archive:null;
    },
    async write(value) {
      if ((await dy.saveArchive(value)).ok!==true) throw Error();
    }
  },draw);

  function safeBox() {
    const s = area && area.safeArea || {left:0,top:20,right:width,bottom:height-8};
    const blocks = [...(area && area.avoidAreas || [])];
    // The detail avatar can reappear without a matching avoidArea on re-entry.
    // Keep the header strip clear. Wide screens can also use a centered column.
    if (scene==='detail') {
      blocks.push({left:0,top:0,right:Math.min(width,152),bottom:106},
        {left:width-152,top:0,right:width,bottom:106});
    }
    const cx = width/2;
    let best = null;
    // Find the widest centered column for each usable vertical interval.
    for (const top of [s.top,...blocks.map(b=>b.bottom+6)]) {
      for (const bottom of [s.bottom,...blocks.map(b=>b.top-6)]) {
        if (top<s.top || bottom>s.bottom || bottom-top<(scene==='feed'?212:309)) continue;
        let margin = Math.max(20,s.left+8,width-s.right+8,cx-236);
        for (const b of blocks) {
          if (b.bottom<=top || b.top>=bottom) continue;
          margin = Math.max(margin,Math.min(b.right,width-b.left)+8);
        }
        const w = width-2*margin, h = bottom-top-12;
        if (w<(scene==='feed'?186:236)) continue;
        if (!best || w*h>best.w*best.h) best = {x:margin,y:top+6,w,h};
      }
    }
    return best;
  }
  function fill(x,y,w,h,color,r=0) {
    ctx.fillStyle = color;
    if (!r) return ctx.fillRect(x,y,w,h);
    ctx.beginPath();
    ctx.roundRect(x,y,w,h,r);
    ctx.fill();
  }
  function text(value,x,y,size,color='#49665f',align='left',bold=false) {
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = (bold?'bold ':'')+size+'px sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(value,x,y);
  }
  function button(value,x,y,w,h,action,style) {
    const bg = {primary:'#15594d',light:'#d4e9e3',white:'#ffffff'}[style];
    if (bg) fill(x,y,w,h,bg,11);
    const color = style==='primary'?'#fff':!action?'#718b84':style==='danger'?'#963b2e':'#15594d';
    text(value,x+w/2,y+h/2,w<80?14:16,color,'center');
    if (action) hits.push({x,y,w,h,action});
  }
  function draw() {
    if (!visible || !scene) return;
    hits = [];
    press = null;
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio||1,2);
    const w = Math.round(width*dpr), h = Math.round(height*dpr);
    if (canvas.width!==w) canvas.width = w;
    if (canvas.height!==h) canvas.height = h;
    ctx.setTransform(w/width,0,0,h/height,0,0);
    fill(0,0,width,height,'#e6f3f2');
    const box = safeBox();
    if (!box) {
      text('请扩大可用区域',width/2,height/2,14,'#49665f','center');
      return;
    }
    const ui = {...box,text,fill,button};
    if (scene==='feed') drawFeed(ui,enter,entering,failed);
    else if (detail) detail(ui,model,view,draw);
    else {
      button(loading?'加载中…':'重新加载详情',box.x,box.y,156,48,loading?null:loadDetail,'primary');
      return;
    }
    if (!started) {
      started = true;
      ready();
      void model.load();
    }
  }
  async function enter() {
    if (entering || scene!=='feed') return;
    entering = true;
    failed = false;
    draw();
    try { await dy.enterDetail(); }
    catch { entering = false; failed = true; draw(); }
  }
  async function loadDetail() {
    if (detail || loading) return;
    loading = true;
    draw();
    try { detail = (await import('./scenes/detail.js')).drawDetail; }
    catch { detail = null; }
    loading = false;
    draw();
  }
  function point(touch) {
    return {id:touch.identifier,x:touch.clientX,y:touch.clientY};
  }
  function hit(p) {
    return hits.find(b=>p.x>=b.x && p.y>=b.y && p.x<b.x+b.w && p.y<b.y+b.h);
  }
  dy.onTouchStart(e=>{
    press = visible && e.touches.length===1 ? point(e.touches[0]) : null;
  });
  function moved(p) {
    return p.id!==press.id || Math.hypot(p.x-press.x,p.y-press.y)>10;
  }
  dy.onTouchMove(e=>{
    if (press && (e.touches.length!==1 || moved(point(e.touches[0])))) press = null;
  });
  dy.onTouchCancel(()=>{ press = null; });
  dy.onTouchEnd(e=>{
    const end = e.changedTouches.length===1 && point(e.changedTouches[0]);
    const target = press && visible && !e.touches.length && end && !moved(end) && hit(press);
    press = null;
    if (target && hit(end)===target) target.action();
  });
  dy.watchSafeArea(value=>{ area = value; draw(); });
  window.addEventListener('resize',()=>{ area = dy.refreshSafeArea(); draw(); });
  dy.onLifecycleChange(state=>{
    visible = state.visible;
    press = null;
    if (scene!==state.scene) { entering = false; failed = false; }
    scene = state.scene;
    area = dy.getSafeArea();
    if (scene==='detail' && visible) void loadDetail();
    draw();
  });
})();
