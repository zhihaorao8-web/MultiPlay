"""Reader-specific offline ZIP checks. No unvalidated entry is extracted."""
import hashlib
import io
import json
import posixpath
import re
import stat
import subprocess
import zipfile
from html.parser import HTMLParser

MIB = 1024*1024
ART = ['assets/r1.jpg'] + ['detail/assets/'+n+'.jpg' for n in ('baby','endA','endB','gpt','lab')]
H5 = set(ART + ['index.html','reader.css','boot.js','reader.js','fonts/reader.woff'])
DY = set(ART + ['game.js','game.json','project.config.json','detail/game.js','dy-build-meta.json',
                'dy-web-env.js','dy-web-game.js','dy-web-chunks/index.js',
                'fonts/NotoSansSC-Subset.ttf','fonts/OFL-NotoSansSC.txt'])

class Blocked(Exception):
    pass

def require(ok, code):
    if not ok:
        raise Blocked(code)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def canonical(obj):
    return json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()

def pack_h5(folder, dest):
    files = sorted(f for f in folder.rglob('*') if f.is_file())
    with zipfile.ZipFile(dest,'x') as archive:
        for file in files:
            require(not file.is_symlink() and file.resolve().is_relative_to(folder.resolve()),'LINK')
            entry = zipfile.ZipInfo(file.relative_to(folder).as_posix(),(1980,1,1,0,0,0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry,file.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)

def ref(name,base,names):
    require(name and not re.search(r'[:\\?#%]|^/',name),'UNSAFE_REFERENCE')
    resolved = posixpath.normpath(posixpath.join(posixpath.dirname(base),name))
    require(resolved in names,'REFERENCE_MISSING')

class Entry(HTMLParser):
    def __init__(self,names):
        super().__init__()
        self.names,self.scripts,self.inside,self.screen,self.viewport = names,[],False,False,False

    def handle_starttag(self,tag,attrs):
        a = dict(attrs)
        require(tag not in {'base','iframe','object','embed'} and not any(k.startswith('on') for k in a),'HTML_UNSAFE')
        if tag=='meta' and a.get('name')=='viewport':
            self.viewport = 'width=device-width' in a.get('content','')
        if tag=='main' and a.get('id')=='opening':
            self.screen = True
        if tag=='script':
            require(a.get('type','') in ('','text/javascript') and 'defer' in a and a.get('src'),'SCRIPT_EXTERNAL')
            self.inside = True
            self.scripts.append(a['src'])
        for key in ('src','href','poster'):
            if key in a:
                ref(a[key],'index.html',self.names)

    def handle_data(self,data):
        require(not self.inside or not data.strip(),'INLINE_SCRIPT')

    def handle_endtag(self,tag):
        if tag=='script':
            self.inside = False

def inspect_zip(file,target,node):
    xhs = target=='xhs'
    require(0<file.stat().st_size<=(10 if xhs else 64)*MIB,'ZIP_SIZE')
    blob = file.read_bytes()
    data = {}
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        entries = z.infolist()
        require(0<len(entries)<=2000,'ENTRY_LIMIT')
        total = sum(f.file_size for f in entries)
        require(total <= (30 if xhs else 128)*MIB,'UNPACKED_LIMIT')
        for f in entries:
            name = f.filename
            require(f.orig_filename==name and re.fullmatch(r'[A-Za-z0-9_.\-/]+',name)
                    and all(t and not t.startswith('.') for t in name.split('/'))
                    and not stat.S_ISLNK(f.external_attr>>16) and not f.flag_bits&1,'UNSAFE_ENTRY')
            require(name not in data and f.file_size>0,'DUPLICATE_OR_EMPTY')
            allowed = name in H5 if xhs else name in DY or re.fullmatch(
                r'(detail/)?dy-web-chunks/[a-zA-Z0-9_-]+\.js',name)
            require(allowed,'UNEXPECTED_FILE')
            data[name] = z.read(f)
    require((H5 if xhs else DY).issubset(data),'MISSING_FILE')
    for name in ART:
        require(data[name].startswith(b'\xff\xd8') and data[name].endswith(b'\xff\xd9'),'BAD_IMAGE')
    if xhs:
        parser = Entry(data)
        parser.feed(data['index.html'].decode())
        parser.close()
        require(parser.screen and parser.viewport and parser.scripts==['./boot.js','./reader.js'],'HTML_ENTRY')
        font = data['fonts/reader.woff']
        require(font[:4]==b'wOFF' and int.from_bytes(font[8:12],'big')==len(font),'FONT_FORMAT')
    else:
        meta = json.loads(data['dy-build-meta.json'])
        require(meta.get('cli_version')=='1.3.1' and meta.get('sdk_version')=='3.0.0'
                and meta.get('engine')=='h5-canvas','VERSION_CHANGED')
        require(json.loads(data['game.json'])['subPackages'][0]['root']=='detail/','DETAIL_ENTRY')
        require(json.loads(data['project.config.json'])['xBusinessConfig']['customDetailEntryButton']['enabled'] is True,
                'FEED_ENTRY')
    scripts = {}
    for name,b in data.items():
        if not name.endswith(('.css','.html','.js','.json')):
            continue
        text = b.decode()
        require(not re.search(r'BEGIN [A-Z ]*PRIVATE KEY|github_pat_|ghp_[\w]{25,}|[A-Za-z]:[\\/]Users[\\/]'
                              r'|(?:access_token|refresh_token|client_secret|password)["\s]*[:=]\s*["\'][^"\']{5,}',text,re.I),
                'SENSITIVE_CONTENT')
        if name.endswith('.js'):
            scripts[name] = text
            if xhs:
                require(not re.search(r'\?\.|\?\?|\b(?:import|export)\s*[({]|\beval\s*\(|new\s+Function\s*\('
                                      r'|\.trim(?:Start|End)\(|https?://',text),'SCRIPT_COMPAT')
            elif name!='game.js':
                for path in re.findall(r"""\brequire\(\s*['"](\.[^'"]+)['"]\s*\)""",text):
                    ref(path,name,data)
        if xhs:
            for path in re.findall(r"""url\(\s*['"]?([^'")\s]+)""",text):
                ref(path,name,data)
            for path in re.findall(r"""['"]([^'"\s]+\.(?:jpe?g|webp|svg|gif|png|woff2?))['"]""",text):
                ref(path,name,data)
    verify = """const vm=require('node:vm');
      for(const s of Object.values(JSON.parse(require('node:fs').readFileSync(0,'utf8'))))new vm.Script(s);"""
    proc = subprocess.run([node,'-e',verify],input=canonical(scripts),capture_output=True,timeout=12)
    require(proc.returncode==0,'SCRIPT_SYNTAX')
    normalized = dict(data)
    if not xhs:
        normalized['dy-build-meta.json'] = canonical({k:v for k,v in meta.items() if k!='built_at'})
    return dict(artifactDigest=sha(blob),bytes=len(blob),unpackedBytes=total,entries=len(data),
                contentDigest=sha(canonical({k:sha(v) for k,v in normalized.items()})),
                files={k:dict(bytes=len(v),digest=sha(v)) for k,v in data.items()}),data
