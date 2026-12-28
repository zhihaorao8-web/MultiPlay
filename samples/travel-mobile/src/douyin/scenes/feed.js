function drawFeed(ui, enter, busy, failed) {
  const {x,y,w,h,text,button} = ui;
  const top = y + Math.min(28,(h-192)/2);
  text('行前准备 · 出发前',x,top+12,14);
  text('出行清单',x,top+52,32,'#183d36','left',true);
  text(failed?'暂时无法打开，请重试':'检查行李，别忘了带伞。',x,top+96,15);
  button(busy?'打开中…':'打开清单',x,top+124,Math.min(148,w),60,busy?null:enter,'primary');
}
