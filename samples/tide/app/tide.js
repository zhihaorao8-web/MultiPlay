(() => {
  const scenes = {
    pier:['末班潮','潮水把一封信推到你脚边。收件人一栏只画着一盏熄灭的灯。',[['沿堤去灯塔','tower'],['问问摆渡人','boat']]],
    tower:['玻璃房','灯罩里停着一只纸船。信纸上的针孔恰好拼成一幅星图。',[['把信纸放在灯前','stars'],['把信折成另一只船','fleet']]],
    boat:['无桨的船','摆渡人摊开手心，躺着半枚邮戳。你手里的信补上了另一半。',[['把信交给摆渡人','fleet'],['带他去看灯塔','tower']]],
    stars:['回信落在海上','满海的渔船依次亮灯。你终于看懂，寄信的人想把整座夜空送给海。',[]],
    fleet:['纸船归港','小船载着信穿过雾。天亮时，每家门口都有一只折好的白帆。',[]]
  };
  const $ = s => document.querySelector(s);
  const key = 'tide.v1.' + (document.documentElement.dataset.target || 'local');
  let current = 'pier', writable = true;
  function warn() {
    writable = false;
    $('[role=status]').textContent = '无法读写存档，保留原记录。本次旅程仅在当前页面有效。';
  }
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) {
      if (!Object.hasOwn(scenes,saved)) throw Error();
      current = saved;
    }
  } catch { warn(); }
  const canvas = $('canvas');
  function draw() {
    const scale = Math.min(3,window.devicePixelRatio || 1);
    canvas.width = 360*scale;
    canvas.height = 215*scale;
    const g = canvas.getContext('2d');
    g.scale(scale,scale);
    const dawn = current === 'fleet', lit = current === 'stars';
    function shape(color,...points) {
      g.fillStyle = color;
      g.beginPath();
      for (const [x,y] of points) g.lineTo(x,y);
      g.fill();
    }
    const sky = g.createLinearGradient(0,0,0,145);
    sky.addColorStop(0,dawn ? '#98769b' : '#18294c');
    sky.addColorStop(1,dawn ? '#ffca91' : '#599099');
    g.fillStyle = sky;
    g.fillRect(0,0,360,155);
    g.fillStyle = '#ffdc95';
    g.beginPath();
    g.arc(127,dawn ? 137 : 54,22,0,Math.PI*2);
    g.fill();
    for (let i=0;i<42;i++) g.fillRect(i*67%360,i*31%120,1.4,1.4);
    if (lit) shape('#ffdc9566',[260,55],[0,80],[0,145]);
    shape('#fff1cc',[236,158],[248,60],[268,60],[280,158]);
    shape('#ad524a',[246,80],[270,88],[272,109],[243,101]);
    shape('#142941',[236,48],[258,30],[280,48]);
    g.fillStyle = lit ? '#ffdc95' : '#20354d';
    g.fillRect(247,48,22,13);
    shape('#1e4054',[180,157],[254,135],[360,150],[360,175]);
    g.fillStyle = dawn ? '#477d87' : '#195369';
    g.fillRect(0,155,360,60);
    for (let i=0;i<35;i++) {
      g.fillStyle = lit ? '#ffdc95' : '#72adb0';
      g.fillRect(i*89%360,156+i*23%58,4+i%12,1.7);
    }
    const count = dawn ? 6 : current === 'boat' ? 1 : 0;
    for (let i=0;i<count;i++) {
      const x = 60+i*47, y = 185-i%2*16;
      shape('#ffdbab',[x-20,y],[x+20,y],[x+10,y+10],[x-12,y+10]);
      shape('#fff8e1',[x-12,y-2],[x+4,y-28],[x+4,y-2]);
    }
    if (current === 'pier') {
      g.fillStyle = '#162637';
      g.fillRect(0,177,133,38);
      g.fillStyle = '#df7152';
      g.fillRect(50,110,44,67);
      g.fillStyle = '#172735';
      g.fillRect(57,120,30,6);
    }
    if (current === 'tower') {
      shape('#fff3cf',[40,92],[155,75],[165,143],[50,160]);
      shape('#e3b787',[40,92],[155,75],[106,126]);
    }
  }
  function render() {
    const [title,body,choices] = scenes[current];
    draw();
    $('h1').textContent = title;
    $('p').textContent = body;
    $('#step').textContent = choices.length ? '本机旅程' : '终章';
    $('nav').replaceChildren();
    for (const [label,next] of choices.length ? choices : [['再寄一次','pier']]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => {
        current = next;
        if (writable) {
          try { localStorage.setItem(key,current); } catch { warn(); }
        }
        render();
      };
      $('nav').append(button);
    }
  }
  render();
})();
