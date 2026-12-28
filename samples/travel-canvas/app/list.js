function createList(store, render) {
  const groups = [
    ['随身','证件','手机','钥匙','充电线'],
    ['衣物','外套','袜子','睡衣','帽子'],
    ['洗护','牙刷','毛巾','纸巾','防晒霜']
  ];
  const rain = '雨伞';
  const allowed = name => !store.presetsOnly || name===rain || groups.some(g=>g.slice(1).includes(name));
  const state = {items:[], groups, rain, done:0, loaded:false, message:'读取中…'};
  let writable = false, pending = null, writing = false, last = 0;
  const bounded = request => Promise.race([request,new Promise((_,reject)=>setTimeout(reject,4000))]);
  async function load() {
    try {
      const raw = await bounded(store.read());
      const data = JSON.parse(raw===null?'[]':raw);
      const names = new Set();
      if (!Array.isArray(data) || !data.every(item=>item && typeof item.name==='string' &&
        item.name.trim() && item.name===item.name.trim() && item.name.length<=40 &&
        allowed(item.name) && !names.has(item.name) && names.add(item.name) &&
        typeof item.done==='boolean')) throw Error();
      state.items = data.map(({name,done})=>({name,done}));
      writable = true;
      state.message = '';
    } catch {
      state.message = '无法读取，修改仅本次有效';
    }
    state.loaded = true;
    refresh();
  }
  async function flush() {
    if (writing) return;
    writing = true;
    while (pending!==null && writable) {
      const delay = last + (store.interval || 0) - Date.now();
      if (delay>0) await new Promise(resolve=>setTimeout(resolve,delay));
      const value = pending;
      pending = null;
      last = Date.now();
      try {
        await bounded(store.write(value));
        if (pending===null) state.message = store.message;
      } catch {
        writable = false;
        state.message = '保存未确认，修改仅本次有效';
      }
      render();
    }
    writing = false;
  }
  function refresh(save) {
    state.done = state.items.filter(item=>item.done).length;
    if (save && writable) {
      pending = JSON.stringify(state.items);
      state.message = '保存中…';
      void flush();
    }
    render();
  }
  function has(name) { return state.items.some(item=>item.name===name); }
  return {state,load,has,
    add(value) {
      const name = value.trim();
      if (!state.loaded || !name || name.length>40 || !allowed(name) || has(name)) return;
      state.items.push({name,done:false});
      refresh(true);
    },
    toggle(item) {
      if (!state.items.includes(item)) return;
      item.done = !item.done;
      refresh(true);
    },
    remove(item) {
      const i = state.items.indexOf(item);
      if (i<0) return;
      state.items.splice(i,1);
      refresh(true);
    },
    clear() {
      if (!state.items.length) return;
      state.items = [];
      refresh(true);
    }
  };
}
