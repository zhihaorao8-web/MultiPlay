import { z } from 'zod';
import { event,fail,id,json,type Item,type Receipt } from './contracts.js';
import type { Target,Upload } from '../delivery-protocol.js';
import { hash } from '../registry/files.js';

export type Outcome='unsubmitted'|'submitted'|'reviewing'|'rejected'|'approved'|'online'|'unknown';

// The processing stage and the cover/style review are never publication evidence.
export function publication(t:Target,u:Upload,row:Item,receipt:Receipt):Outcome {
  if(row.version!==t.version) fail('TARGET_MISMATCH');
  if(t.platform==='douyin') {
    const body=json(receipt.stdout);
    const task=z.record(z.string(),z.unknown()).parse(body.task);
    for(const k of ['task_id','version','title','publish_status_text','stage_text','package_sha256']) {
      if(body[k]!==undefined && task[k]!==undefined && body[k]!==task[k]) fail('TARGET_MISMATCH');
    }
    const data={...body,...task};
    if(id(data.task_id)!==u.ref || data.title!==t.title ||
      (data.package_sha256!==undefined && data.package_sha256!==u.digest)) fail('TARGET_MISMATCH');
    if(body.ok!==true || task.ok===false || task.success===false || task.error || row.status!=='处理成功' ||
      [body.user_id,task.user_id].some(v=>v!==undefined && hash(id(v))!==t.ownerDigest)) return 'unknown';
    switch(data.publish_status_text) {
      case '待提交': case '未投稿': return 'unsubmitted';
      case '已投稿': return 'submitted';
      case '审核中': return 'reviewing';
      case '审核驳回': return 'rejected';
      case '审核通过': return 'approved';
      case '已上线': return 'online';
      default: return 'unknown';
    }
  }
  const body=event(receipt,'RESULT_JSON');
  const data=z.record(z.string(),z.unknown()).parse(body.data);
  if(body.error || data.error || data.success===false ||
    (data.openId!==undefined && hash(id(data.openId))!==t.ownerDigest) ||
    (data.name!==undefined && data.name!==t.title)) return 'unknown';
  if((data.appName??data.name)!==t.title || (data.pkgFileId!==undefined && data.pkgFileId!==u.ref) ||
    (data.md5!==undefined && data.md5!==u.md5) || (!t.binding && data.pkgFileId!==u.ref))
    fail('TARGET_MISMATCH');
  // Require compatible version-level evidence. A published older version cannot
  // establish the outcome of a new version undergoing review.
  if(row.status==='已发布' && row.audit==='审核通过') return 'online';
  if(row.status==='未发布' && row.audit==='审核通过') return 'approved';
  if(row.status==='未通过' && row.audit==='审核驳回') return 'rejected';
  if(row.status==='审核中' && row.audit==='审核中') return 'reviewing';
  return 'unknown';
}
