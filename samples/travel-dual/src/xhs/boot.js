(() => {
  document.body.dataset.host = 'xhs';
  if (!window.xhs) return;
  const api = window.xhs.miniTool;
  const launch = window.xhs.launchOptions;
  const version = Math.floor(Number(launch && launch.miniToolEnv && launch.miniToolEnv.buildVersion)/1000);
  const key = 'travel_dual_v1';
  async function call(name, options, minimum) {
    if (!Number.isSafeInteger(version) || version < minimum || !api || typeof api[name] !== 'function') throw Error();
    const result = await api[name](options);
    if (result.errMsg !== name + ':ok') throw Error();
    return result;
  }
  window.tripStore = {
    message:'已保存到小红书容器',
    async read() {
      const {data} = await call('getStorage',{key},9460);
      if (data !== null && typeof data !== 'string') throw Error();
      return data || null;
    },
    async write(data) { await call('setStorage',{key,data},9460); }
  };
  async function layout() {
    try {
      const info = await call('getWindowInfo',undefined,9490);
      const bottom = Object.values(info.menuButtons || {}).map(b=>b.bottom+8);
      document.body.style.setProperty('--top',Math.max(32,info.safeArea.top+12,...bottom)+'px');
    } catch { document.body.style.removeProperty('--top'); }
  }
  window.addEventListener('resize',layout);
  document.addEventListener('visibilitychange',layout);
  layout();
})();
