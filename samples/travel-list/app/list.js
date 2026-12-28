(() => {
  const key = 'travel-list.v1';
  const form = document.querySelector('form');
  const input = form.querySelector('input');
  const list = document.querySelector('ul');
  const progress = document.querySelector('progress');
  const status = document.querySelector('[role=status]');
  let items = [];
  let writable = true;
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(data) || !data.every(item => item && typeof item.name === 'string' &&
        item.name.trim() && item.name.length <= 40 && typeof item.done === 'boolean')) throw Error();
    items = data;
  } catch {
    writable = false;
    status.textContent = '无法读取原清单，本次修改仅在当前页面有效。';
  }

  function refresh(save) {
    if (save && writable) {
      try {
        localStorage.setItem(key, JSON.stringify(items));
        status.textContent = '已保存在此浏览器';
      } catch {
        status.textContent = '保存失败，刷新后可能丢失本次修改。';
      }
    }
    const done = items.filter(item => item.done).length;
    document.querySelector('#count').textContent = '已装好 ' + done + ' / ' + items.length;
    document.querySelector('#empty').hidden = items.length > 0;
    progress.max = items.length || 1;
    progress.value = done;
  }

  function append(item) {
    const row = document.createElement('li');
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = item.done;
    check.onchange = () => {
      item.done = check.checked;
      refresh(true);
    };
    const text = document.createElement('span');
    text.textContent = item.name;
    label.append(check, text);
    const remove = document.createElement('button');
    remove.textContent = '删除';
    remove.setAttribute('aria-label', '删除' + item.name);
    remove.onclick = () => {
      items.splice(items.indexOf(item), 1);
      row.remove();
      refresh(true);
    };
    row.append(label, remove);
    list.append(row);
  }

  form.onsubmit = event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    const item = { name, done: false };
    items.push(item);
    append(item);
    input.value = '';
    refresh(true);
  };
  items.forEach(append);
  refresh(false);
})();
