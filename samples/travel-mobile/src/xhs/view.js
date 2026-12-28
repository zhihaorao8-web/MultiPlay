(() => {
  const key = 'travel-canvas.v1.xhs';
  const store = window.tripStore || {
    read: () => localStorage.getItem(key),
    write: value => localStorage.setItem(key,value),
    message: '已保存在此浏览器'
  };
  const form = document.querySelector('form');
  const input = form.querySelector('input');
  const list = document.querySelector('ul');
  const progress = document.querySelector('progress');
  const clear = document.querySelector('#clear');
  const rain = document.querySelector('#rain');
  const model = createList(store,refresh);
  function refresh() {
    const {items,done,message,loaded} = model.state;
    clear.disabled = !items.length;
    rain.disabled = model.has(model.state.rain);
    document.querySelector('[role=status]').textContent = message;
    document.querySelector('#count').textContent = '已装好 ' + done + ' / ' + items.length;
    document.querySelector('#empty').hidden = items.length > 0;
    progress.max = items.length || 1;
    progress.value = done;
    list.textContent = '';
    items.forEach(append);
    form.closest('main').inert = !loaded;
  }
  function append(item) {
    const row = document.createElement('li');
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = item.done;
    check.onchange = () => model.toggle(item);
    const text = document.createElement('span');
    text.textContent = item.name;
    label.append(check,text);
    const remove = document.createElement('button');
    remove.textContent = '删除';
    remove.setAttribute('aria-label','删除'+item.name);
    remove.onclick = () => model.remove(item);
    row.append(label,remove);
    list.append(row);
  }
  form.onsubmit = event => {
    event.preventDefault();
    model.add(input.value);
    input.value = '';
  };
  rain.onclick = () => model.add(model.state.rain);
  clear.onclick = model.clear;
  void model.load();
})();
