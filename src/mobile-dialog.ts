import { spawnSync } from 'node:child_process';
import type { OwnerPrompt } from './mobile.js';
import { ensure } from './rehearsal/model.js';

const labels={
  launch:'启动',layoutSafeArea:'布局和安全区',touch:'触摸',business:'业务功能',restore:'存档恢复',
  lifecycle:'前后台切换',platformInteraction:'平台专属交互',exception:'异常处理',permissionDenied:'拒绝权限',
};
const decisions={
  scan:'我已亲自在这台手机上扫码打开此版本',
  feedback:'我核对过以下各项，保存本次反馈',
  confirm:'我已亲自体验此版本并确认九项均通过',
};

// Only data crosses stdin. Neither client input nor feedback becomes executable script.
export const formProgram=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$data=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
$form=New-Object Windows.Forms.Form
$form.Text=if ($data.caption) { $data.caption } else { 'MultiPlay · 本人手机验收' }
$form.StartPosition='CenterScreen'
$form.ClientSize=New-Object Drawing.Size(710,555)
$form.MinimumSize=New-Object Drawing.Size(540,410)
$form.Font=New-Object Drawing.Font('Microsoft YaHei UI',10)
$summary=New-Object Windows.Forms.TextBox
$summary.Multiline=$true
$summary.ReadOnly=$true
$summary.ScrollBars='Vertical'
$summary.SetBounds(16,16,678,424)
$summary.Anchor='Top,Bottom,Left,Right'
$summary.Text=$data.text
$summary.SelectionStart=0
$summary.SelectionLength=0
$agree=New-Object Windows.Forms.CheckBox
$agree.SetBounds(16,444,678,42)
$agree.Anchor='Bottom,Left,Right'
$agree.Text=$data.decision
$yes=New-Object Windows.Forms.Button
$yes.SetBounds(384,494,148,42)
$yes.Anchor='Bottom,Right'
$yes.Text='确认本次操作'
$yes.Enabled=$false
$yes.DialogResult='OK'
$agree.Add_CheckedChanged({$yes.Enabled=$agree.Checked})
$no=New-Object Windows.Forms.Button
$no.SetBounds(546,494,148,42)
$no.Anchor='Bottom,Right'
$no.Text='拒绝并关闭'
$no.DialogResult='Cancel'
$form.CancelButton=$no
$form.Controls.AddRange(@($summary,$agree,$yes,$no))
if ($data.images) {
  $summary.Width=448
  $y=16
  foreach ($encoded in $data.images) {
    $box=New-Object Windows.Forms.PictureBox
    $box.SizeMode='Zoom'
    $box.SetBounds(474,$y,220,205)
    $box.Anchor='Top,Right'
    $stream=[IO.MemoryStream]::new([Convert]::FromBase64String($encoded))
    $box.Image=[Drawing.Image]::FromStream($stream)
    $form.Controls.Add($box)
    $y+=214
  }
  $form.MinimumSize=$form.Size
}
$form.ActiveControl=$no
$result=$form.ShowDialog()
if ($result -eq 'OK' -and $agree.Checked) { [Console]::Write($data.challenge) }
$form.Dispose()
`;

export function nativeDialog(data:string) {
  ensure(process.platform==='win32','OWNER_UI_UNAVAILABLE');
  const child=spawnSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoLogo','-NoProfile','-NonInteractive','-STA','-EncodedCommand',Buffer.from(formProgram,'utf16le').toString('base64')],
    {windowsHide:true,timeout:120000,maxBuffer:4096,encoding:'utf8',input:Buffer.from(data).toString('base64')});
  ensure(!child.error && child.status===0,'OWNER_UI_UNAVAILABLE');
  return child.stdout;
}
export function ownerDialog(event:OwnerPrompt,run=nativeDialog) {
  const decision=decisions[event.action];
  const lines=[
    (event.platform==='douyin'?'抖音':'小红书')+'  ·  '+event.version+'  ·  '+(event.os==='ios'?'iOS':'Android'),
    '项目 '+event.projectId+'    账号别名 '+event.accountRef,
    '本次操作　'+decision,
    '仅记录本机验收，绝不会上传或发布。若内容不符请拒绝。',
    '任务 '+event.jobId,'当前批次 '+event.runId,'实传包 SHA-256 '+event.uploadedDigest,'',
  ];
  for(const [key,label] of Object.entries(labels)) {
    const item=event.sheet[key]!;
    const result=item.result==='pass'?'通过':item.result==='fail'?'失败':'未测';
    lines.push((event.changed.includes(key)?'本次填写 · ':'')+label+'　'+result+(item.reason?'　说明「'+item.reason+'」':''));
  }
  lines.push('','请在两分钟内决定。拒绝、关闭或超时均不会保存本次操作。');
  const answer=run(JSON.stringify({decision,text:lines.join('\r\n'),challenge:event.challenge}));
  ensure(answer,'OWNER_DECLINED');
  return answer;
}
