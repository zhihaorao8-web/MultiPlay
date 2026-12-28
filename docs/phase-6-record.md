# 阶段 6 双端模拟记录

由 `node scripts/rehearse.mjs` 在全新模拟库生成。每行是一端的操作后状态。次数为平台累计接收的上传、预览、投稿请求。抖音的投稿请求只产生网页交接。记录不含原始回执、路径或账号。

| 场景与步骤 | 平台 | 状态 | 下一步 | 审核 | 接收次数 | 最近事件 |
|---|---|---|---|---|---|---|
| 建立批次 | douyin | ready | upload | none | 0/0/0 | planned |
| 建立批次 | xhs | ready | upload | none | 0/0/0 | planned |
| 并发上传，单端丢回执 | douyin | ready | preview | none | 1/0/0 | acknowledged |
| 并发上传，单端丢回执 | xhs | needs_reconciliation | reconcile | none | 1/0/0 | unknown |
| 核对时仍不可见 | douyin | ready | preview | none | 1/0/0 | acknowledged |
| 核对时仍不可见 | xhs | needs_reconciliation | reconcile | none | 1/0/0 | unknown |
| 仅恢复小红书 | xhs | ready | preview | none | 1/0/0 | reconciled |
| 并发申请预览 | douyin | waiting_user | scan | none | 1/1/0 | acknowledged |
| 并发申请预览 | xhs | waiting_user | scan | none | 1/1/0 | acknowledged |
| 模拟扫码 | douyin | waiting_user | feedback | none | 1/1/0 | simulation:scan |
| 模拟扫码 | xhs | waiting_user | feedback | none | 1/1/0 | simulation:scan |
| 确认预览通过 | douyin | ready | submit | none | 1/1/0 | simulation:pass |
| 确认预览通过 | xhs | ready | submit | none | 1/1/0 | simulation:pass |
| 并发发起投稿 | douyin | waiting_user | web-posted | none | 1/1/1 | acknowledged |
| 并发发起投稿 | xhs | completed | track_review | submitted | 1/1/1 | acknowledged |
| 模拟人工投稿 | douyin | completed | track_review | submitted | 1/1/1 | simulation:web-posted |
| 审核中 | douyin | completed | track_review | reviewing | 1/1/1 | simulation:reviewing |
| 审核中 | xhs | completed | track_review | reviewing | 1/1/1 | simulation:reviewing |
| 驳回 | douyin | failed | revise | rejected | 1/1/1 | simulation:reject |
| 通过 | xhs | completed | track_review | approved | 1/1/1 | simulation:approve |
| 上线 | xhs | completed | none | live | 1/1/1 | simulation:live |
| 再次恢复 | douyin | failed | revise | rejected | 1/1/1 | simulation:reject |
| 再次恢复 | xhs | completed | none | live | 1/1/1 | simulation:live |
| 改包后提交旧确认 | douyin | blocked | replan | none | 0/0/0 | simulation:package |
| 换账号后提交旧确认 | douyin | blocked | replan | none | 0/0/0 | simulation:account |
| 撤销权限后提交旧确认 | douyin | blocked | permission_revoked | none | 0/0/0 | simulation:revoke |
| 受理前拒绝 | douyin | ready | preview | none | 1/0/0 | acknowledged |
| 受理前拒绝 | xhs | failed | resume | none | 0/0/0 | refused_before_accept |
| 恢复失败端 | douyin | ready | preview | none | 1/0/0 | acknowledged |
| 恢复失败端 | xhs | ready | preview | none | 1/0/0 | acknowledged |
