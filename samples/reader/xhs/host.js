function version(options) {
  const value = options?.miniToolEnv?.buildVersion;
  if (!['string','number'].includes(typeof value) || !/^[1-9]\d{6,}$/.test(String(value))) return null;
  return Number.isSafeInteger(Number(value)) ? Math.floor(Number(value)/1000) : null;
}

async function bounded(request) {
  let timer;
  try {
    return await Promise.race([request,new Promise((_,reject) => { timer = setTimeout(reject,3500); })]);
  } finally { clearTimeout(timer); }
}

export function miniHost(xhs) {
  const api = xhs?.miniTool;
  const client = (async () => {
    const known = version(xhs?.launchOptions);
    if (known !== null || typeof api?.getLaunchOptions !== 'function') return known;
    try {
      const options = await bounded(api.getLaunchOptions());
      return options?.errMsg === 'getLaunchOptions:ok' ? version(options) : null;
    } catch { return null; }
  })();
  async function invoke(name,min,options) {
    const current = await client;
    if (current === null || current < min || typeof api?.[name] !== 'function') throw Error();
    const request = options ? api[name](options) : api[name]();
    const value = await bounded(request);
    if (value?.errMsg !== name + ':ok') throw Error();
    return value;
  }
  const key = 'reader_demo_progress_v1';
  return {
    storage:{
      interval:0,
      async read() {
        const { data } = await invoke('getStorage',9460,{ key });
        if (data === '' || data === null) return null;
        if (typeof data !== 'string') throw Error();
        return data;
      },
      async write(data) { await invoke('setStorage',9460,{ key,data }); return true; },
    },
    vibrate:() => invoke('vibrateShort',9500,{ type:'medium' }),
    windowInfo:() => invoke('getWindowInfo',9490),
  };
}

export function windowArea(width,height,style,info) {
  const valid = r => r && [r.left,r.top,r.right,r.bottom].every(Number.isFinite) &&
    r.right>r.left && r.bottom>r.top;
  const safe = valid(info?.safeArea) ? info.safeArea : { left:0,top:0,right:width,bottom:height };
  const buttons = Object.values(info?.menuButtons || {}).filter(valid);
  const gap = side => parseFloat(style['padding'+side]) || 0;
  const safeArea = {
    left:Math.max(12,gap('Left'),safe.left),
    right:Math.min(width-Math.max(12,gap('Right')),safe.right),
    top:Math.max(12,gap('Top'),safe.top, ...buttons.map(b => b.bottom+8),
      buttons.length ? 0 : 84),
    bottom:Math.min(height-Math.max(20,gap('Bottom')),safe.bottom),
  };
  if (!valid(safeArea)) return null;
  return { safeArea, avoidAreas:[...buttons,info?.gestureArea].filter(valid) };
}
