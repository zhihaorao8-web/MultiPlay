// Playwright test function. Drive the actual pointer handlers using the current visible hitboxes.
async ({ first, route, feed }) => {
  const canvas = document.querySelector('canvas');
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const current = () => reader.store.view();
  const nodes = [];
  async function press(key) {
    const k = Math.min(innerWidth/720,innerHeight/1560);
    let x = innerWidth/2, y = innerHeight*.44;
    if (key) {
      for (let n=0; n<45 && !reader.hitboxes[key]; n++) await frame();
      const b = reader.hitboxes[key];
      if (!b) throw Error(current().node.id+' missing '+key);
      x += (b.x+b.width/2-360)*k;
      y = innerHeight/2+(b.y+b.height/2-780)*k;
      if (x<0 || x>innerWidth || y<0 || y>innerHeight) throw Error(key+' outside viewport');
    }
    for (const type of ['pointerdown','pointerup']) {
      canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,clientX:x,clientY:y,pointerType:'touch'}));
    }
    await frame();
  }
  if (feed) {
    await press('detail');
    for (let n=0;n<90 && (reader.hitboxes.detail || !reader.store.view());n++) await frame();
    await frame();
    await frame();
  }
  for (let i=0; i<75; i++) {
    const node = current().node;
    nodes.push(node.id);
    if (node.ending) {
      const ending = node.ending.key;
      const flags = [...current().flags];
      await press();
      await press('retry');
      if (current().node.id!=='s38') throw Error('retry');
      await press();
      await press('choice'+route);
      for (let j=0; j<20 && !current().node.ending;j++) await press();
      if (current().node.ending?.key!==ending) throw Error('replay');
      await press();
      await press('restart');
      if (current().node.id!=='s01' || !current().seen.includes(ending)) throw Error('restart');
      return {nodes,ending,flags};
    }
    await press();
    if (current().node===node) {
      if (node.choices) await press('choice'+(node.id==='s04'?first:route));
      else await press();
    }
    if (current().node===node) throw Error('stuck '+node.id);
  }
  throw Error('no ending');
}
