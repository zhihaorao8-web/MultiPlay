"""Render a local static evidence sheet for an explicit successful reader batch."""
import json
from pathlib import Path
import re
import sys

from reader_zip import sha, require

rid = sys.argv[1]
require(re.fullmatch('[0-9a-f]{32}',rid),'INVALID_RUN')
root = Path('.local/phase5/runs')/rid

def read(path):
    return json.loads(path.read_bytes())

def newest(pattern):
    return max(root.glob(pattern),key=lambda item:item.stat().st_mtime_ns)

def rel(path):
    value = path.relative_to(root).as_posix()
    require(re.fullmatch('[A-Za-z0-9_/.-]+',value) and path.is_file(),'FILE_MISSING')
    return value

def gallery(images):
    html = '<div class="gallery">'
    for title,image in images:
        ref = rel(image)
        html += f'<figure><figcaption>{title}</figcaption><a href="{ref}"><img src="{ref}" alt="{title}"></a></figure>'
    return html+'</div>'

source = read(root/'manifest.json')['sourceDigest']
require(re.fullmatch('[a-f0-9]{64}',source),'SOURCE_DIGEST')
browser = newest('browser/*/verified.json')
require(read(browser)['sourceDigest']==source and read(browser)['runId']==rid,'BROWSER_RUN')
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>阅读示例 · 候选包审核</title><style>
*{box-sizing:border-box}body{margin:auto;max-width:1160px;padding:42px 5%;background:#101a2a;color:#edf3ff;font:16px/1.65 system-ui}
h1,h2,p{margin:0 0 12px}h1{font-size:clamp(26px,4vw,40px)}small,figcaption,a{color:#87e6db}
code{color:#b6c9dc;word-break:break-all}small{letter-spacing:2px}section{border-top:1px solid #395069;padding:26px 0}
a{text-underline-offset:4px}a+ a{margin-left:22px}figure{margin:0}img{width:100%;border-radius:10px}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:22px}
figcaption{padding-bottom:9px}.wide .gallery{grid-template-columns:1fr 1fr}.note{color:#f7d295}
@media(max-width:700px){.gallery,.wide .gallery{grid-template-columns:1fr}img{max-height:76vh;object-fit:contain}}
</style><small>MULTIPLAY　 /　 05　 /　 本机审核</small><h1>阅读示例 · 双端候选包</h1>
<p class="note">基于阶段 4 已审独立副本。原工程后续变化未纳入。模拟器结果仅供参考，真机效果待验证。未上传。</p>"""
html += f'<p>批次　<code>{rid}</code><br>源码　<code>{source}</code></p>'
for target,title in [('douyin','抖音小站'),('xhs','小红书小工具')]:
    base = root/target
    report = read(base/'report.json')
    archive = base/'package.zip'
    digest = sha(archive.read_bytes())
    receipt = newest(target+'/evidence/*/result.json')
    info = read(receipt)
    require(report['status']==info['status']=='ok' and digest==report['artifactDigest']==info['previewDigest']
            and source==report['sourceDigest'],'EVIDENCE_MISMATCH')
    ev = receipt.parent
    wide = 'wide' if target=='xhs' else ''
    html += f"""<section class="{wide}"><h2>{title}</h2>
    <p>{archive.stat().st_size:,} 字节　 /　 {report['entries']} 项<br>SHA-256　<code>{digest}</code></p>
    <p><a href="{rel(archive)}">查看候选 ZIP</a> <a href="{rel(base/'report.json')}">校验报告</a>
    <a href="{rel(receipt)}">模拟器回执</a></p>"""
    if target=='douyin':
        html += '<p>DPR 1 和 2 均完成试读、进入详情、返回、再进入。独立详情冷启动覆盖 DPR 1。</p>'
        html += gallery([('试读首屏',ev/'touch/dpr-1-feed-first-screen.png'),
                         ('进入详情',next((ev/'touch').glob('dpr-1-detail-*.png'))),
                         ('返回试读',next((ev/'touch').glob('dpr-1-feed-return-*.png')))])
    else:
        html += '<p>官方工作台从校验后的 ZIP 解压件启动，触摸首个选项后核对分支对白。</p>'
        html += gallery([('首个选择',ev/'choice.png'),('选择反馈',ev/'after.png')])
    html += '</section>'
html += '<section><h2>本机浏览器 · 模拟宿主</h2><p>抖音使用同批转换输入，小红书使用原包解压件。四条路径各 45 个节点，检查窄屏、前后台、回看和存档恢复。</p>'
html += gallery([('抖音窄屏',browser.parent/'douyin-narrow.png'),('小红书窄屏',browser.parent/'xhs-narrow.png'),
                 ('关闭脚本的首屏',browser.parent/'xhs-static.png')])
(root/'index.html').write_text(html+'</section></html>',encoding='utf8')
