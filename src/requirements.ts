import { z } from 'zod';
import { inspectInput, platforms } from './contracts.js';

// A dated contract for the reader. Do not execute discovery or refresh tools on behalf of a caller.
const rules = {
  douyin: {
    platform: 'douyin',
    skills: { 'douyin-interact-bridge-skill':'1.3.1' },
    reference: '样本 SDK 3.0.0，CLI 当前版本另核',
    topics: ['container.md','dy.md','sdk.md'],
    checks: [
      '保留竖屏 Feed 独立点按、首次选择后的试读停顿，以及自绘详情入口。',
      '用宿主生命周期确认切页，按安全区和避让区重排。详情页内支持上一句、重选和重读。',
      '首帧可交互后通知就绪。字体使用本地 TTF，缺振动时继续阅读。',
      '同一 ZIP 验证 DPR 1、2 的触摸与业务结果，点按只生效一次。双场景另验返回和详情冷启动。',
      '验收包、实传包、平台版本分别记录。核对首屏截图与封面，超时先查原任务。',
      '云档先读后写，同类操作至少间隔 3 秒，写入期间保留新变化。',
    ],
  },
  xhs: {
    platform: 'xhs',
    skills: { 'minitool-cli':'0.0.2', 'minitool-h5-builder':'0.0.2' },
    reference: 'redminitool 0.2.2 · prod · 目录 fb90fca2f1f3',
    topics: ['h5.rewrite','h5.compat','resource-rules','perf.startup','api.call','api.client-version',
      'api.local-storage','api.vibration','api.window','interaction','storage'],
    checks: [
      '根入口保留静态首屏，经典外置脚本按 Chrome 61 处理，包内用 WOFF 或 WOFF2。',
      '直接完整阅读，上一句仅回退剧情。退出由宿主管理，阅读页不添加发布底栏。',
      '先判客户端版本再查方法和回执。存储从 9.46、窗口信息从 9.49、振动从 9.50 开始检查。',
      '避开手势区和顶部按钮。存储失败保留本局并提示，不写浏览器缓存。',
    ],
  },
};

export const requirementsInput = inspectInput.extend({
  scope:z.enum(['h5','canvas2d','creation','threejs','reader']).default('h5'),
  needs:z.array(z.enum(['cross_save','native_plugin','export','webgl','network','free_text'])).max(6)
    .describe('自定义名称、备注、自由作答等业务文字录入请声明 free_text。预设选项点选无需声明。').optional(),
});

export function requirements(input: unknown) {
  const { targets,scope,needs=[] } = requirementsInput.parse(input);
  if (scope !== 'reader' || needs.length) {
    const priority = scope === 'creation' ? 'P1' : scope === 'threejs' ? 'P2' : 'P0';
    const selected = platforms.filter(p=>!targets || targets.includes(p));
    const shared = needs.filter(n=>n!=='free_text');
    const sharedBlocks = shared.filter(n=>n==='cross_save'||n==='native_plugin');
    const freeText = needs.includes('free_text');
    const results = selected.map(p=>{
      const dy = p==='douyin';
      const blockers:string[] = [...new Set(sharedBlocks)];
      if (dy && freeText) blockers.push('free_text');
      const checks = dy
        ? ['先核对抖音 Skill 和容器文档。区分 Feed 与详情，验证入口、避让区、冷启动及返回。',
           '抖音小站 Feed 和详情均禁止业务自由文本输入，包括系统输入法、粘贴、网页或引擎输入框和自绘键盘。']
        : ['先核对小红书开发文档。验证容器、客户端版本与 API 可用性，存储失败保留本局并提示。'];
      if (freeText) checks.push(dy
        ? '暂停抖音端的自由录入需求。可改为分类点选或预设选项，须先征得用户同意。'
        : '小红书独立评估自定义输入，核对容器规范、软键盘遮挡、焦点和保存恢复，尚未验证。');
      return {...rules[p],status:blockers.length?'blocked':'review',blockedNeeds:blockers,checks,
        topics:dy?[...rules[p].topics,'convert.md','canvas2d/canvas2d-recipes.md']:rules[p].topics};
    });
    const count = results.filter(r=>r.status==='blocked').length;
    const status = count===0?'review':count===results.length?'blocked':'partial';
    const checks = {
      cross_save:'不支持跨平台存档互通。改为两端独立存档，先征得同意。',
      native_plugin:'不支持任意原生插件。先确认能否改用宿主公开 API 或删除依赖。',
      export:'先核对导出权限、创作底栏和拒绝后的替代路径。',
      webgl:'先验证渲染能力、显存和上下文恢复，准备静态或 2D 降级。',
      network:'先核对域名、权限、断网体验和数据用途，未核实不承诺联网。',
    };
    const scenarios = {
      h5:'核对表单、列表触摸和刷新恢复。',
      canvas2d:'检查画布缩放、DPR、坐标换算、触摸去重和恢复。',
      creation:checks.export,threejs:checks.webgl,reader:'按阅读路径复查分支、回看和恢复。',
    };
    return {
      schemaVersion:1,operation:'dev_requirements',status,source:'snapshot',
      asOf:'2026-12-27',scope,priority,refreshRequired:true,
      guidance:priority+' · '+scope+' · '+(status==='partial'?'仅抖音端自由文本受阻，小红书独立评估。':
        status==='blocked'?'所选平台存在不兼容需求，先与用户确认调整。':'先核对官方规范并告知差异。')+
        '仅为开发建议，通用双端构建和真机效果待验。',
      common:[...new Set([scenarios[scope],...shared.map(n=>checks[n])]),
        '独立副本共用业务与数据结构，分别验证安全区、横竖屏、存档失败和前后台恢复。',
        '仅登记本机版本。正式发布另获授权后仅打开页面，由本人提交。'],
      results,
    };
  }
  return {
    schemaVersion:1, operation:'dev_requirements', status:'ok', source:'snapshot',
    asOf:'2026-12-26', scope:'reader', refreshRequired:true,
    guidance:'本机阅读样本规范快照。每次新开发先核对官方 Skill 和文档修订，按目标重读相关章节。',
    common:['正式发布只打开官方页面，用户本人点击发布或送审。不得代交，打开页面不代表已经提交。',
      '只改用户指定的独立副本。剧情、选择、插画和结局共用，两端各自存档。',
      '用相同选择序列复查结局、回看和恢复。宿主模拟与真机验收分开记录。'],
    results:platforms.filter(p => !targets || targets.includes(p)).map(p => rules[p]),
  };
}

export function describeRequirements(data: ReturnType<typeof requirements>) {
  return [data.asOf+' · '+data.guidance,...data.common,...data.results.flatMap(r =>
    [r.platform+' · '+r.reference, ...r.checks,'核对专题  '+r.topics.join('、')])].join('\n');
}
