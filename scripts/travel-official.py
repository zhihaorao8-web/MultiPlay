"""Prepare a fresh local conversion copy from the reviewed ZIP. No CLI or network."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile
import json

root = Path(__file__).resolve().parents[1]
run = root/'.local/phase10-canvas/MultiPlay/artifacts/travel-canvas/runs/6d360b64898c45dba1c22c0261d34d1a'
approved = run/'douyin/package.zip'
from io import BytesIO
blob = approved.read_bytes()
if sha256(blob).hexdigest()!='6e5ce3faaf727314cfe8ff6a735c9aad1f78c8bdd3e7fc5ab37fc5998b21319d':
    raise ValueError('Review input changed')
with ZipFile(BytesIO(blob)) as package:
    files = {n:package.read(n) for n in package.namelist()}


def edit(path,old,new):
    text = files[path].decode()
    if text.count(old)!=1:
        raise ValueError(path)
    files[path] = text.replace(old,new).encode()


edit('index.html','<script defer src="main.js">','<script type="module" src="main.js">')
edit('main.js',"""    const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() :
      {left:0,top:0,width,height};
    return {id:touch.identifier,x:(touch.clientX-rect.left)*width/rect.width,
      y:(touch.clientY-rect.top)*height/rect.height};""",
     '    return {id:touch.identifier,x:touch.clientX,y:touch.clientY};')
edit('scenes/detail.js','  const available =',
     "  fill(0,first-4,window.innerWidth,window.innerHeight-first+4,'#ffffff');\n  const available =")
edit('scenes/detail.js',"    fill(x,line+11,22,22,item.done?'#15705d':'#fff',4);",
     """    fill(x,line+11,22,22,item.done?'#15705d':'#61756f',4);
    if (!item.done) fill(x+2,line+13,18,18,'#fff',2);""")

if __name__=='__main__':
    folder = root/'.local/phase10-official/review'
    if folder.resolve()!=folder:
        raise ValueError('Linked directory')
    folder.mkdir(parents=True,exist_ok=False)
    manifest = {}
    for name,data in files.items():
        dest = folder/name
        if not dest.resolve().is_relative_to(folder):
            raise ValueError(name)
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(data)
        manifest[name] = sha256(data).hexdigest()
    raw = json.dumps(manifest,sort_keys=True,separators=(',',':')).encode()
    (folder.parent/'review-manifest.json').write_bytes(raw)
    print(sha256(raw).hexdigest())
