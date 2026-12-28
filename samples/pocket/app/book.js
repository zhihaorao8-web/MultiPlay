(() => {
  const $ = s => document.querySelector(s);
  const key = 'pocket.v1.' + (document.documentElement.dataset.target || 'local');
  const groups = {支出:['餐饮','交通','居家','其他'], 收入:['工资','兼职','其他']};
  const now = new Date();
  let month = now.getFullYear()*12 + now.getMonth();
  let rows = [], editing = -1, input = '', writable = true;
  function fail() {
    writable = false;
    $('[role=status]').textContent = '存储不可用或记录异常，保留原数据。本次更改仅在当前页面有效。';
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(saved) || !saved.every(r => Number.isInteger(r.month) &&
        r.month >= 12 && r.month < 120000 && Number.isInteger(r.cents) &&
        r.cents > 0 && r.cents <= 99999999 && Object.hasOwn(groups,r.kind) &&
        groups[r.kind].includes(r.category))) throw Error();
    rows = saved;
  } catch { fail(); }
  function changeGroups() {
    $('#category').replaceChildren(...groups[$('#kind').value].map(name => new Option(name)));
  }
  $('#kind').onchange = changeGroups;
  changeGroups();
  function amount(value) {
    input = value;
    $('output').textContent = (input || '0') + ' 元';
    $('#save').disabled = !Number(input);
  }
  function button(label, action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = action;
    return b;
  }
  // Fixed amounts only. No free text or custom keyboard.
  for (const cents of [10,50,100,500,1000,5000,10000,50000]) {
    $('#keys').append(button('+' + cents/100 + ' 元', () => {
      const next = Math.round(Number(input)*100) + cents;
      if (next <= 99999999) amount((next/100).toFixed(2));
    }));
  }
  $('#keys').append(button('清零', () => amount('')));
  function clear() {
    editing = -1;
    amount('');
    $('#cancel').hidden = true;
    $('#save').textContent = '记一笔';
  }
  function commit() {
    if (writable) {
      try { localStorage.setItem(key,JSON.stringify(rows)); } catch { fail(); }
    }
    render();
  }
  $('form').onsubmit = e => {
    e.preventDefault();
    if (!Number(input)) return;
    rows[editing < 0 ? rows.length : editing] = {
      month, cents:Math.round(Number(input)*100), kind:$('#kind').value, category:$('#category').value
    };
    commit();
  };
  $('#cancel').onclick = clear;
  $('#prev').onclick = () => { month--; render(); };
  $('#next').onclick = () => { month++; render(); };
  const money = cents => (cents/100).toFixed(2);
  function render() {
    clear();
    $('#month').textContent = Math.floor(month/12)+' 年 '+(month%12+1)+' 月';
    $('#prev').disabled = month === 12;
    $('#next').disabled = month === 119999;
    $('ul').replaceChildren();
    const totals = {收入:0,支出:0}, byGroup = {};
    rows.forEach((r,i) => {
      if (r.month !== month) return;
      totals[r.kind] += r.cents;
      const label = r.kind+' · '+r.category;
      byGroup[label] = (byGroup[label] ?? 0) + r.cents;
      const item = document.createElement('li'), text = document.createElement('span');
      text.textContent = label+' '+money(r.cents);
      item.append(text,button('修改',() => {
        editing = i;
        $('#kind').value = r.kind;
        changeGroups();
        $('#category').value = r.category;
        amount(money(r.cents));
        $('#save').textContent = '保存修改';
        $('#cancel').hidden = false;
        $('form').scrollIntoView();
      }),button('删除',() => { rows.splice(i,1); commit(); }));
      $('ul').prepend(item);
    });
    $('#balance').textContent = money(totals.收入-totals.支出)+' 元';
    $('#total').textContent = '收入 '+money(totals.收入)+'　支出 '+money(totals.支出);
    $('#summary').textContent = Object.entries(byGroup).map(([k,v]) => k+' '+money(v)).join(' / ') || '暂无记录';
  }
  render();
})();
