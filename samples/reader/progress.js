// A rejected or malformed read must never become permission to overwrite the slot.
export function progress(store, storage, notify) {
  let loaded = false, reading = false, writing = false, dirty = false, warned = false;
  let last = null, retryAt = 0, timer = null, next = 0, failures = 0;
  const interval = storage.interval;
  function schedule() {
    if (!loaded || !dirty || writing || timer !== null) return;
    timer = setTimeout(write, Math.max(0, next - performance.now()));
  }
  async function write() {
    timer = null;
    const text = store.serialize();
    if (text === last) { dirty = false; return; }
    writing = true;
    try {
      if (await storage.write(text) !== true) throw Error();
      last = text;
      dirty = store.serialize() !== text;
      failures = 0;
      next = performance.now() + interval;
    } catch {
      if (!failures) notify('未能保存进度，请勿关闭页面');
      next = performance.now() + Math.min(60000, Math.max(interval, 3000) * 2 ** failures++);
    } finally {
      writing = false;
      if (failures < 3) schedule();
    }
  }
  async function start() {
    if (loaded) { schedule(); return; }
    if (reading || performance.now() < retryAt) return;
    reading = true;
    try {
      const text = await storage.read();
      if (text !== null && (typeof text !== 'string' || !store.restore(text, store.view().revision > 0))) {
        if (!warned) notify('存档异常，本次仅在页面内保留进度');
        warned = true;
        return;
      }
      last = text;
      loaded = true;
      notify(null);
      schedule();
    } catch {
      if (!warned) notify('存档不可用，本次仅在页面内保留进度');
      warned = true;
    } finally {
      retryAt = performance.now() + Math.max(3000, interval);
      reading = false;
    }
  }
  return { start, changed() { dirty = true; if (loaded) schedule(); else void start(); } };
}
