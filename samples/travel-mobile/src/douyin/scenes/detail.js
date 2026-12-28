export function drawDetail(ui, model, view, draw) {
  const {items,groups,rain,done,message,loaded} = model.state;
  const {x,y,w,h,text,button,fill} = ui;
  const compact = h<430;
  const right = x+w;
  const title = compact?22:31;
  if (!compact) text('行前准备',x,y+12,14);
  text('出行清单',x,y+(compact?16:52),title,'#183d36','left',true);
  text('已装好 '+done+' / '+items.length,right,y+(compact?16:12),14,'#49665f','right');
  const top = y+(compact?36:82);
  fill(x,top,w,5,'#c7dad5',2);
  if (done) fill(x,top,w*done/items.length,5,'#15705d',2);
  const row = compact?46:54;
  const start = top+(compact?9:18);
  const columns = (n,i)=>[x+i*(w+6)/n,(w+6)/n-6];
  groups.forEach((group,i)=>{
    const [left,width] = columns(groups.length,i);
    button(group[0],left,start,width,44,()=>{view.group=i; draw();},i===view.group?'primary':'light');
  });
  groups[view.group].slice(1).forEach((name,i)=>{
    const [left,width] = columns(4,i);
    button(name,left,start+row,width,44,loaded&&!model.has(name)?()=>model.add(name):null,'white');
  });
  button('＋ '+rain,x,start+row*2,90,44,loaded&&!model.has(rain)?()=>model.add(rain):null,'light');
  button('全部清空',right-88,start+row*2,88,44,items.length?model.clear:null,'danger');
  const first = start+row*3;
  fill(0,first-4,window.innerWidth,window.innerHeight-first+4,'#ffffff');
  const available = y+h-first-24;
  const count = Math.max(1,Math.floor((available-46)/row));
  const pages = Math.ceil(items.length/count);
  view.page = Math.max(0,Math.min(view.page,pages-1));
  if (!items.length && loaded) text('清单还是空的，先选一件物品吧。',x,first+22,14);
  items.slice(view.page*count,(view.page+1)*count).forEach((item,i)=>{
    const line = first+i*row;
    const color = item.done?'#61756f':'#183d36';
    button('',x,line,w-64,44,()=>model.toggle(item),'plain');
    fill(x,line+11,22,22,item.done?'#15705d':'#61756f',4);
    if (!item.done) fill(x+2,line+13,18,18,'#fff',2);
    if (item.done) text('✓',x+11,line+22,18,'#fff','center');
    text(item.name,x+34,line+22,16,color);
    if (item.done) fill(x+34,line+22,item.name.length*16,1,color);
    button('删除',right-60,line,60,44,()=>model.remove(item),'danger');
    fill(x,line+44,w,1,'#c8ddd8');
  });
  if (pages>1) {
    const line = first+count*row;
    button('上一页',x,line,74,44,view.page?()=>{view.page--; draw();}:null,'plain');
    text((view.page+1)+' / '+pages,x+w/2,line+22,14,'#49665f','center');
    button('下一页',right-74,line,74,44,view.page+1<pages?()=>{view.page++; draw();}:null,'plain');
  }
  text(message,x,y+h-11,13);
}
