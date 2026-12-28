(() => {
  document.body.dataset.host = 'dy';
  const detail = document.querySelector('main');
  const feed = document.createElement('main');
  feed.innerHTML = '<header>行前准备 · 出发前</header><h1>出行清单</h1><p>检查行李，别忘了带伞。</p><button>打开清单</button>';
  document.body.prepend(feed);
  const host = window.dy;
  function show(state) {
    feed.hidden = !state.visible || state.scene !== 'feed';
    detail.hidden = !state.visible || state.scene !== 'detail';
  }
  show({visible:true,scene:'feed'});
  if (!host) {
    feed.querySelector('button').onclick = () => show({visible:true,scene:'detail'});
    return;
  }
  const ready = host.deferFeedReady();
  host.onLifecycleChange(show);
  if (host.watchSafeArea) host.watchSafeArea(({safeArea})=>{
    document.body.style.setProperty('--top',Math.max(52,safeArea.top+12)+'px');
  });
  feed.querySelector('button').onclick = async () => {
    try { await host.enterDetail(); }
    catch { feed.querySelector('p').textContent = '无法进入详情，请重试。'; }
  };
  let last = 0;
  window.tripStore = {
    message:'已保存到抖音存档',
    async read() {
      const result = await host.loadArchive();
      if (result.ok !== true || typeof result.exist !== 'boolean' ||
          result.exist && typeof result.archive !== 'string') throw Error();
      return result.exist ? result.archive : null;
    },
    async write(value) {
      const wait = last + 3000 - Date.now();
      if (wait>0) await new Promise(resolve=>setTimeout(resolve,wait));
      last = Date.now();
      if ((await host.saveArchive(value)).ok !== true) throw Error();
    }
  };
  ready();
})();
