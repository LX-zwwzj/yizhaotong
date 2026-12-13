'use strict';
/**
 * 亿招通（原「招乎」的 clean-room 复刻）本地服务
 * 零依赖：只用 Node 内置模块。数据存在 data/db.json。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { AsyncLocalStorage } = require('async_hooks');

const ROOT = __dirname;
const WEB = path.join(ROOT, 'web');
// 本地默认使用项目数据目录；云端启动脚本用 DATA_DIR 指向可写临时目录
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
// 静态资源的版本号：每次启动换一个，避免浏览器拿旧的 app.js / app.css
const BUILD_V = String(Date.now());

// 本地只留最近的聊天 / 跟进记录，更早的按月归档到 data/archive/*.jsonl（不然 db.json 会无限长大）
const MSG_KEEP = 200;
const FU_KEEP = 80;
const ARCHIVE_DIR = path.join(DATA_DIR, 'archive');
const PORT = Number(process.env.PORT || 8799);
// 绑定地址提到模块级：请求入口的 Host 校验（防 DNS rebinding）也要用
const BIND_HOST = process.env.HOST || '127.0.0.1';
// 版本号写死在代码里：这个复刻没有发布流水线，版本号就是「这份代码是哪一版」的记号。
const APP_VERSION = '2.25.169';
const APP_BUILT = '2026-11-29';
const STARTED_AT = Date.now();

/* 团队版开关：设置了 DATABASE_URL 就进入团队共享模式
   —— 数据走 PostgreSQL、强制登录、多用户角色；未设置时保持现有本地 JSON + 可选单机密码的行为。 */
const TEAM_MODE = !!process.env.DATABASE_URL;
// 三类角色：管理员（全权）/ 招聘成员（可读写业务数据）/ 只读成员（只能看）
const ROLE_ADMIN = 'admin';
const ROLE_RECRUITER = 'recruiter';
const ROLE_VIEWER = 'viewer';
const ROLES = [ROLE_ADMIN, ROLE_RECRUITER, ROLE_VIEWER];
// 请求上下文：把当前登录人带进整条调用链（包括 await 之后），老代码用 actorName() 取署名
const requestScope = new AsyncLocalStorage();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* ------------------------------------------------------------------ */
/* 数据                                                                */
/* ------------------------------------------------------------------ */

function nowISO() { return new Date().toISOString(); }
function pad(n) { return String(n).padStart(2, '0'); }
function hhmm(d) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dayOffsetKey(offsetDays = 0, d = new Date()) {
  const x = new Date(d.getTime() + offsetDays * 86400000);
  return dayKey(x);
}
function noteAppend(cand, text) {
  if (!cand) return;
  const prev = (cand.note || '').trim();
  const stamp = new Date().toLocaleString('zh-CN', { hour12: false });
  const line = `[${stamp}] ${String(text).slice(0, 300)}`;
  cand.note = prev ? (line + '\n' + prev).slice(0, 1900) : line;
}
function agoISO(hours) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}


function hostingSeed() {
  return {
  hosting: {
    cap: 5,
    greetLine: 60,
    items: {
      p1: {
        on: true, since: '2026-11-18T01:10:00.000Z', mode: 'smart',
        greetPerDay: 35, replyOn: true, used: 28, state: 'running',
        plan: { windows: [] }, // 空 = 用「聊天设置 → 上班时段」
      },
    },
  },
  // 一键开启的最近记录（新的在前）
  oneClick: [
    {
      id: 'oc1', at: '2026-11-18T01:10:00.000Z', mode: 'smart',
      picked: ['p1', 'p2', 'p3'],
      opened: ['p1'],
      skipped: [
        { positionId: 'p2', reason: 'quota', text: '托管名额已满（最多 1 个），没开' },
        { positionId: 'p3', reason: 'archived', text: '岗位已暂停，先恢复招聘再开' },
      ],
      cap: 1,
    },
  ],
  // 招聘模板
  templates: [
    {
      id: 't1', name: '白班门店', scope: 'company', author: '李英', applications: 6,
      createdAt: '2026-11-11T02:00:00.000Z',
      payload: { mode: 'smart', greetPerDay: 30, replyOn: true, greeting: '你好，看到你在找工作，我们这边白班门店在招，坐着干活有空调，要不要了解一下？' },
    },
    {
      id: 't2', name: '两班倒流水线', scope: 'company', author: '汪君杰', applications: 11,
      createdAt: '2026-11-08T07:30:00.000Z',
      payload: { mode: 'advanced', greetPerDay: 40, replyOn: true, greeting: '你好看一下，我们两班倒在招，半个月换一次班，夜班每天补 8 元，工资月结。' },
    },
    {
      id: 't3', name: '我只用的小话术', scope: 'personal', author: 'yibaijia001', applications: 3,
      createdAt: '2026-11-17T09:20:00.000Z',
      payload: { mode: 'smart', greetPerDay: 25, replyOn: false, greeting: '你好，我是亿佰佳的招聘，先问一句：你现在是想找长期还是先干一个月？' },
    },
  ],
  };
}

function seed() {
  const today = dayKey();
  const positions = [
    {
      id: 'p1',
      title: '月薪6500包装员 无重活 带薪培训',
      customer: '龙华·富泰华工业园',
      city: '深圳·龙华',
      salary: '6500–8000 元/月',
      pay: '19 元/小时 + 全勤 300',
      headcount: 120,
      onboarded: 38,
      interviewing: 11,
      status: '招聘中',
      platforms: ['boss', '58'],
      owner: 'yibaijia001',
      publishedAt: '2026-11-02',
      requirements: [
        '年龄 18–38 岁，男女不限',
        '主要生产手机壳、电脑壳，空调车间，普通工衣',
        '削皮、打毛边，工作轻松，部分车间可以带手机上班',
        '企业提供饭卡（400 元），先吃后扣，公寓式宿舍，水电费平摊',
        '11 月起打卡 3 天纯工价 20 元/小时',
      ],
      questions: [
        { q: '要不要体检', a: '入职当天厂里统一体检，费用 45 元自理。' },
        { q: '女生多不多', a: '目前女生占三成，包装和削皮岗位女生多。' },
        { q: '有没有夜班', a: '两班倒，半个月一换，夜班补贴 8 元/天。' },
      ],
    },
    {
      id: 'p2',
      title: '龙华20一个小时+坐班有空调+可带手机',
      customer: '龙华·清湖工业区',
      city: '深圳·龙华',
      salary: '5500–6800 元/月',
      pay: '20 元/小时，包住',
      headcount: 60,
      onboarded: 21,
      interviewing: 6,
      status: '招聘中',
      platforms: ['boss', 'liepin'],
      owner: '李英',
      publishedAt: '2026-11-06',
      requirements: [
        '年龄 18–40 岁，男女不限',
        '坐班作业，车间有空调，可以带手机',
        '每月 15 号发工资，做满 7 天可借支',
      ],
      questions: [
        { q: '要不要上夜班', a: '长白班，早八晚八，中间休息两小时。' },
        { q: '住宿远不远', a: '宿舍在厂区里，走路 5 分钟。' },
      ],
    },
    {
      id: 'p3',
      title: '观澜电子厂长白班 17 元/小时 免体检',
      customer: '观澜·大和工业区',
      city: '深圳·观澜',
      salary: '4800–5600 元/月',
      pay: '17 元/小时',
      headcount: 40,
      onboarded: 14,
      interviewing: 3,
      status: '暂停',
      platforms: ['58'],
      owner: '汪君杰',
      publishedAt: '2026-10-21',
      requirements: ['年龄 16–45 岁', '长白班，不体检，当天安排宿舍'],
      questions: [{ q: '什么时候要人', a: '暂停了，下周一再看。' }],
    },
  ];

  const candidates = [
    {
      id: 'c1', name: '万新', gender: '男', age: 26, phone: '13828479965',
      wechat: 'wx_wanxin26', platform: 'boss', positionId: 'p1',
      stage: '平台线索', intent: '加微信', source: '平台线索',
      owner: 'yibaijia001', createdAt: '2026-11-18T04:12:00.000Z',
      lastContactAt: '2026-11-18T05:47:00.000Z', unread: 1,
      note: '问住宿几个人一间',
    },
    {
      id: 'c2', name: '梁晓莹', gender: '女', age: 24, phone: '15602993117',
      wechat: 'liangxiaoying24', platform: 'boss', positionId: 'p1',
      stage: '平台线索', intent: '打电话', source: '平台线索',
      owner: '李英', createdAt: '2026-11-18T03:58:00.000Z',
      lastContactAt: '2026-11-18T05:59:00.000Z', unread: 2,
      note: '在老家，问 25 号能不能到岗',
    },
    {
      id: 'c3', name: '黄竹兰', gender: '女', age: 31, phone: '13751120034',
      wechat: 'hzl_0755', platform: 'boss', positionId: 'p1',
      stage: '平台线索', intent: '加微信', source: '平台线索',
      owner: 'yibaijia001', createdAt: '2026-11-18T05:20:00.000Z',
      lastContactAt: '2026-11-18T06:01:00.000Z', unread: 0,
      note: '',
    },
    {
      id: 'c4', name: '张秀川', gender: '男', age: 28, phone: '19967554339',
      wechat: '', platform: 'boss', positionId: 'p2',
      stage: '平台线索', intent: '打电话', source: '平台线索',
      owner: '汪君杰', createdAt: '2026-11-18T05:30:00.000Z',
      lastContactAt: '2026-11-18T06:00:00.000Z', unread: 0,
      note: '',
    },
    {
      id: 'c5', name: '陈志强', gender: '男', age: 33, phone: '13928445571',
      wechat: 'czq139', platform: '58', positionId: 'p1',
      stage: '跟进中', intent: '', source: '岗位投递',
      owner: 'yibaijia001', createdAt: '2026-11-15T02:10:00.000Z',
      lastContactAt: '2026-11-17T08:30:00.000Z', unread: 0, note: '约了 20 号面试',
    },
    {
      id: 'c6', name: '李海燕', gender: '女', age: 22, phone: '18823390017',
      wechat: 'lhy_188', platform: 'boss', positionId: 'p2',
      stage: '已邀约', intent: '', source: '平台线索',
      owner: '龙章鑫', createdAt: '2026-11-14T06:00:00.000Z',
      lastContactAt: '2026-11-17T09:10:00.000Z', unread: 0,
      note: '11-19 上午 10:00 到厂门口，已发定位',
      interviewAt: '2026-11-19T10:00:00+08:00',
    },
    {
      id: 'c7', name: '吴德明', gender: '男', age: 35, phone: '13537778820',
      wechat: 'wdm8802', platform: 'liepin', positionId: 'p2',
      stage: '已到面', intent: '', source: '岗位投递',
      owner: '李英', createdAt: '2026-11-12T01:00:00.000Z',
      lastContactAt: '2026-11-16T02:00:00.000Z', unread: 0,
      note: '面完等通知，体检报告已交',
      interviewAt: '2026-11-16T09:30:00+08:00',
    },
    {
      id: 'c8', name: '周小敏', gender: '女', age: 27, phone: '15012889006',
      wechat: 'zxm1501', platform: 'boss', positionId: 'p1',
      stage: '待入职', intent: '', source: '平台线索',
      owner: 'yibaijia001', createdAt: '2026-11-10T03:00:00.000Z',
      lastContactAt: '2026-11-17T07:00:00.000Z', unread: 0,
      note: '11-20 报到，已发入职须知',
      onboardAt: '2026-11-20T00:30:00.000Z',
    },
    {
      id: 'c9', name: '郑大喜', gender: '男', age: 29, phone: '18688770012',
      wechat: '', platform: '58', positionId: 'p1',
      stage: '已入职', intent: '', source: '岗位投递',
      owner: 'yibaijia001', createdAt: '2026-11-05T02:00:00.000Z',
      lastContactAt: '2026-11-12T01:00:00.000Z', unread: 0,
      note: '已进车间，工号 F2381',
      onboardAt: '2026-11-12T00:30:00.000Z',
    },
    {
      id: 'c10', name: '罗小凤', gender: '女', age: 39, phone: '13322991188',
      wechat: '', platform: 'boss', positionId: 'p1',
      stage: '跟进中', intent: '', source: '平台线索',
      owner: '李英', createdAt: '2026-11-16T04:00:00.000Z',
      lastContactAt: '2026-11-17T03:20:00.000Z', unread: 0,
      note: '年龄卡边，问能不能放宽到 40',
    },
    {
      id: 'c11', name: '刘海波', gender: '男', age: 41, phone: '13715220043',
      wechat: '', platform: '58', positionId: 'p3',
      stage: '不合适', intent: '', source: '岗位投递',
      owner: 'yibaijia001', createdAt: '2026-11-08T02:00:00.000Z',
      lastContactAt: '2026-11-09T02:00:00.000Z', unread: 0,
      note: '超过 40 岁，岗位不收',
      lostReason: '年龄不合适', lostAt: '2026-11-09T02:00:00.000Z',
    },
    {
      id: 'c12', name: '孙立成', gender: '男', age: 24, phone: '19128446670',
      wechat: 'slc_1912', platform: 'liepin', positionId: 'p2',
      stage: '人才库', intent: '', source: '简历库',
      owner: '汪君杰', createdAt: '2026-11-01T02:00:00.000Z',
      lastContactAt: '2026-11-01T02:00:00.000Z', unread: 0,
      note: '之前做过 SMT，留着下一批用',
    },
  ];

  // 今日跟进队列（顺序即界面顺序）
  const tasks = [
    { id: 't1', candidateId: 'c1', positionId: 'p1', kind: 'wechat', group: '平台线索', bucket: '有微信的', handled: false, createdAt: nowISO() },
    { id: 't2', candidateId: 'c2', positionId: 'p1', kind: 'call', group: '平台线索', bucket: '有微信的', handled: false, createdAt: nowISO() },
    { id: 't3', candidateId: 'c3', positionId: 'p1', kind: 'wechat', group: '平台线索', bucket: '有微信的', handled: false, createdAt: agoISO(2 * 24) },
    { id: 't4', candidateId: 'c4', positionId: 'p2', kind: 'call', group: '平台线索', bucket: '有电话的', handled: false, createdAt: nowISO() },
    { id: 't5', candidateId: 'c2', positionId: 'p1', kind: 'call', group: '平台线索', bucket: '有电话的', handled: false, createdAt: nowISO() },
  ];

  // 近 30 天离开漏斗的候选人（这些人已经不在在库列表里，所以流失原因只能单独记一条流水）
  const lostLog = [
    { id: 'l1', name: '韦国强', positionId: 'p1', reason: '年龄不合适', at: agoISO(1 * 24 + 3) },
    { id: 'l2', name: '覃美玲', positionId: 'p2', reason: '嫌工资低', at: agoISO(2 * 24 + 5) },
    { id: 'l3', name: '蒙志远', positionId: 'p1', reason: '已找到工作', at: agoISO(3 * 24 + 1) },
    { id: 'l4', name: '农小燕', positionId: 'p3', reason: '要求包吃包住', at: agoISO(4 * 24 + 7) },
    { id: 'l5', name: '黄德海', positionId: 'p1', reason: '距离太远', at: agoISO(5 * 24 + 2) },
    { id: 'l6', name: '陆金凤', positionId: 'p2', reason: '年龄不合适', at: agoISO(6 * 24 + 9) },
    { id: 'l7', name: '韦志强', positionId: 'p1', reason: '嫌工资低', at: agoISO(8 * 24 + 4) },
    { id: 'l8', name: '蓝秀英', positionId: 'p3', reason: '已找到工作', at: agoISO(9 * 24 + 6) },
    { id: 'l9', name: '莫文斌', positionId: 'p1', reason: '年龄不合适', at: agoISO(11 * 24 + 2) },
    { id: 'l10', name: '罗建华', positionId: 'p2', reason: '嫌工资低', at: agoISO(13 * 24 + 8) },
    { id: 'l11', name: '杨彩凤', positionId: 'p1', reason: '距离太远', at: agoISO(16 * 24 + 3) },
    { id: 'l12', name: '梁德胜', positionId: 'p3', reason: '要求包吃包住', at: agoISO(19 * 24 + 5) },
    { id: 'l13', name: '韦丽萍', positionId: 'p1', reason: '已找到工作', at: agoISO(23 * 24 + 1) },
    { id: 'l14', name: '覃建军', positionId: 'p2', reason: '年龄不合适', at: agoISO(27 * 24 + 6) },
  ];

  const messages = [
    { id: 'm1', candidateId: 'c4', role: 'ai', text: '身上有纹身或者明显疤痕吗？', at: `${today}T05:47:00.000Z`, corrected: false },
    { id: 'm2', candidateId: 'c4', role: 'candidate', text: '没', at: `${today}T05:59:00.000Z` },
    {
      id: 'm3', candidateId: 'c4', role: 'ai', at: `${today}T06:00:00.000Z`, corrected: false,
      text: '主要生产手机壳，电脑壳，空调车间，普通工衣\n【主要岗位】\n削皮，打毛边，工作轻松，部分车间可以带手机上班。\n【招聘要求】\n年龄18至38岁，男女不限\n【吃饭住宿】\n企业提供饭卡（400元），先吃后扣，公寓式宿舍，水电费平摊。\n【员工薪资模式】\n11月起打卡3天纯工价20元/小时',
    },
    { id: 'm4', candidateId: 'c4', role: 'ai', text: '上面是我们薪资待遇情况，你看还有什么需要了解的吗？', at: `${today}T06:00:30.000Z`, corrected: false },
    { id: 'm5', candidateId: 'c1', role: 'ai', text: '你好，看到你在找工作，我们龙华这边包装员在招，月薪 6500 左右，无重活，有带薪培训，考虑吗？', at: `${today}T04:12:00.000Z`, corrected: false },
    { id: 'm6', candidateId: 'c1', role: 'candidate', text: '住宿几个人一间？', at: `${today}T05:40:00.000Z` },
    { id: 'm7', candidateId: 'c2', role: 'ai', text: '你大概几号能到岗？我们这边随时可以安排。', at: `${today}T05:58:00.000Z`, corrected: false },
    { id: 'm8', candidateId: 'c2', role: 'candidate', text: '25 号左右', at: `${today}T05:59:00.000Z` },
    { id: 'm9', candidateId: 'c3', role: 'ai', text: '方便加个微信吗？岗位细节我发你看看。', at: `${today}T06:01:00.000Z`, corrected: false },
    { id: 'm10', candidateId: 'c5', role: 'ai', text: '已经帮你约了 20 号上午 10 点面试，到厂门口打我电话。', at: '2026-11-17T08:30:00.000Z', corrected: false },
  ];

  const followups = [
    { id: 'f1', candidateId: 'c5', at: '2026-11-17T08:30:00.000Z', by: 'yibaijia001', text: '电话沟通，约 20 号上午面试' },
    { id: 'f2', candidateId: 'c6', at: '2026-11-17T09:10:00.000Z', by: 'yibaijia001', text: '加了微信，发了定位' },
    // 手写的跟进记录：seed 里留两条，新建库也能看到这个功能长什么样
    { id: 'f3', candidateId: 'c1', at: `${today}T05:41:00.000Z`, by: 'yibaijia001', text: '打过电话，没接通，明天上午再打', manual: true },
    { id: 'f4', candidateId: 'c3', at: `${today}T06:02:00.000Z`, by: 'yibaijia001', text: '已经加上微信，发了定位', manual: true },
  ];

  const members = [
    { id: 'u1', name: 'yibaijia001', role: '招聘主管', online: true },
    { id: 'u2', name: '李英', role: '驻厂组长', online: true },
    { id: 'u3', name: '汪君杰', role: '驻厂主管', online: false },
    { id: 'u4', name: '龙章鑫', role: '赣州驻厂', online: true },
  ];

  const runlog = [
    { at: nowISO(), level: 'info', text: '[ah:cycle] 上一轮收工，托管队列已清空' },
    { at: nowISO(), level: 'info', text: '[heartbeat] 浏览器在线 · 扩展 0.5.26 · 微信 1 个号在线' },
    { at: nowISO(), level: 'info', text: '[wb-queue] 从 BOSS 拉回 4 条平台线索，已排进今日跟进' },
    { at: nowISO(), level: 'warn', text: '[chat-unread] 未读数刷新失败，下一轮重试' },
  ];

  const settings = {
    persona: {
      name: '小招',
      tone: '亲和、简短、像真人',
      address: '你',
      forbid: ['不要承诺没写过的待遇', '不要说“包过”“百分百录用”', '不要催候选人马上决定'],
      intro: '我们是亿佰佳人力，专做龙华、观澜这边的电子厂招聘，工厂直招，不收取任何费用。',
    },
    script: {
      greet: '你好，看到你在找工作，我们这边{岗位}在招，{薪资}，{亮点}，考虑吗？',
      askAge: '方便说下年龄吗？这个岗位要求 {年龄}。',
      askStart: '你大概几号能到岗？我们这边随时可以安排。',
      wechat: '方便加个微信吗？岗位细节我发你看看。',
      offline: '好的，那我晚点再联系你，你决定好了随时找我。',
    },
    work: {
      startMinute: 540,
      endMinute: 1290,
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      replyDelaySec: [8, 25],
      // §77 V1：原版「人工回复后暂停」默认 5 分钟，复刻照它把默认改回 5（可在这台机器的设置里改）
      humanYieldMinute: 5,
    },
    caps: {
      bossGreetPerDay: 120,
      wgGreetPerDay: 100,
      callPerDay: 30,
      wechatPerDay: 20,
      wechatIntervalMinute: 8,
      wechatWindow: [9, 20],
      fallbackFirst: '你好，我是亿佰佳的招聘专员，看到你之前在看我们这边的岗位。你想找什么工作？',
      fallbackDefaultPos: '',
    },
    auto: {
      hosting: true,
      reply: true,
      wechatAdd: false,
      fallbackOn: false,
    },
    // 微信聊天助手：候选人都加微信后由此助手接待，可建多个、按岗位绑定
    assistants: [],
    asstTemplates: [],
    // 微信号（号线）：加微信节奏按号分别控频。perDay / intervalMinute / window 留空（null）表示沿用 caps 里的默认值
    lines: [
      { id: 'ln-main', name: '主号线', wechatId: '', enabled: true, perDay: null, intervalMinute: null, window: null, fallbackFirst: '', note: '' },
    ],
    display: { theme: 'default', language: 'zh-CN' },
    // §73 R4：静默时长三档（登录失效 / 窗口最小化 / 平台长期事实），设备卡上可调
    ackHours: { login: 1, min: 4, plat: 12 },
  };

  return {
    version: 1,
    brand: 'zhaohu',
    user: { name: 'yibaijia001', displayName: '亿佰佳 · 招聘', company: '深圳市亿佰佳人力资源有限公司', role: '招聘主管', wechatSlot: '未分配微信号' , id: '9533952' + String(Date.now()).slice(-7), email: '', phone: '' },
    day: today,
    positions,
    candidates,
    lostLog,
    tasks,
    messages,
    followups,
    members,
    runlog,
    auditLog: [],
    settings,
    stats: {
      // 近 14 天：打招呼 / 联系方式 / 入职
      // 近 16 天：打招呼 / 联系方式 / 入职（d 用完整日期，方便按周/月求和；最后一天是今天，运行时覆盖）
      trend: (() => {
        const raw = [
          [41, 9, 1], [47, 11, 2], [38, 8, 1], [33, 7, 1], [21, 4, 0], [18, 3, 0],
          [52, 13, 2], [56, 14, 3], [49, 11, 2], [58, 15, 2], [54, 12, 1], [45, 10, 2],
          [57, 14, 3], [60, 16, 2], [51, 12, 1], [0, 0, 0],
        ];
        const out = [];
        for (let i = 0; i < raw.length; i++) {
          const d = new Date(Date.now() - (raw.length - 1 - i) * 86400000);
          out.push({ d: dayKey(d), g: raw[i][0], c: raw[i][1], o: raw[i][2] });
        }
        return out;
      })(),
      // 平台 / 漏斗 / 流失原因都改成从候选人、托管、lostLog 实时算（见 computeStats），
      // 这里以前那三组写死的数字已经没人读了，留着只会误导后来改代码的人。
    },
    knowledge: {
      sites: [
        {
          id: 's1', name: '龙华富泰华站点', city: '深圳', district: '龙华区',
          address: '东环二路 168 号 富泰华工业园 B 栋 3 楼', interviewAddr: '富泰华西门招聘中心（带身份证原件）',
          owner: '王建国', phone: '13802584126', headcount: 120, salary: '6500-8000 元/月',
          shift: '两班倒 10h', age: '18-38 岁', dorm: '有（8 人间）', hiring: true,
          note: '月底搬新址，面试照常在西门', confirmedAt: '2026-11-17T09:12:00.000Z',
        },
        {
          id: 's2', name: '观澜电子厂站点', city: '深圳', district: '龙华区',
          address: '观澜街道 大和路 12 号 厂房 2 栋', interviewAddr: '厂门口保安亭登记后进 2 栋 1 楼',
          owner: '李英', phone: '13510239847', headcount: 40, salary: '4800-5600 元/月',
          shift: '长白班 8h', age: '18-45 岁', dorm: '有（6 人间）', hiring: true,
          note: '免体检，当天可入住', confirmedAt: '2026-11-16T14:30:00.000Z',
        },
        {
          id: 's3', name: '清湖包装站点', city: '深圳', district: '龙华区',
          address: '清湖科技园 C 区 5 号楼 2 层', interviewAddr: '清湖地铁站 D 口出来右转 200 米',
          owner: '汪君杰', phone: '13927456610', headcount: 60, salary: '5500-6800 元/月',
          shift: '坐班 10h', age: '18-40 岁', dorm: '有（4 人间，水电平摊）', hiring: true,
          note: '车间有空调，可以带手机', confirmedAt: '2026-11-18T08:05:00.000Z',
        },
        {
          id: 's4', name: '平湖智造站点', city: '深圳', district: '龙岗区',
          address: '平湖街道 平新北路 33 号 A 栋', interviewAddr: '平湖汽车站坐 M 线到厂区南门',
          owner: '龙章鑫', phone: '13689561230', headcount: 25, salary: '6000-7200 元/月',
          shift: '两班倒 11h', age: '20-42 岁', dorm: '无（补 200 元/月）', hiring: false,
          note: '暂停招聘，11 月底再看', confirmedAt: '2026-11-11T10:20:00.000Z',
        },
        {
          id: 's5', name: '坂田仓储站点', city: '深圳', district: '龙岗区',
          address: '坂田 雪岗北路 8 号 物流园 3 号库', interviewAddr: '物流园正门招聘室',
          owner: '陈志强', phone: '13715238842', headcount: 80, salary: '5200-6500 元/月',
          shift: '白班 9h', age: '18-45 岁', dorm: '有（6 人间）', hiring: true,
          note: '要能搬 25 斤以内', confirmedAt: '2026-11-15T16:40:00.000Z',
        },
      ],
      qa: [
        { id: 'k1', q: '包吃吗？', a: '企业提供饭卡（400 元），先吃后扣，食堂三餐：早餐 3 元，午餐晚餐各 8 元。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0 },
        { id: 'k2', q: '每小时多少钱？', a: '11 月起打卡 3 天纯工价 20 元/小时，之前 19 元/小时，全勤另外加 300 元。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0 },
        { id: 'k3', q: '在哪上班？', a: '深圳龙华富泰华工业园，东环二路 168 号，坐班车间有空调，普通工衣。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0 },
        { id: 'k4', q: '在哪面试？', a: '富泰华西门招聘中心，带身份证原件，周一到周六 9:00-16:00 都可以。', source: '站长王建国 · 2026-11-17', enabled: true, hits: 0 },
        { id: 'k5', q: '住宿怎么安排？', a: '公寓式宿舍，8 人间，水电费平摊，当天面试通过就能入住。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0 },
        { id: 'k6', q: '年龄有要求吗？', a: '18-38 岁，男女不限；超过 40 岁要提前问组长能不能收。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0 },
        { id: 'k7', q: '身上有纹身或者明显疤痕可以吗？', a: '手臂小面积可以，明显纹身和疤痕要提前报备厂方，能不能进要看当天体检。', source: '聊天记录整理 · 2026-11-18', enabled: true, hits: 0 },
        { id: 'k8', q: '工资由谁发？', a: '由亿佰佳代发，每月 15 号打卡，工资条在企业微信群发。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0 },
        { id: 'k9', q: '要会什么技能？', a: '不需要技能，识字、能听指挥就行，入职有 2 天带薪培训。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0, layer: 'company' },
        { id: 'k10', q: '是流水线工作吗？', a: '主要做削皮、打毛边，工作轻松，部分车间可以带手机上班。', source: '龙华富泰华岗位资料 · 2026-11-02', enabled: true, hits: 0, layer: 'company' },
        { id: 'k11', q: '周末休息吗？', a: '月休 2-4 天，具体看订单，周末上班算加班单价。', source: '待核对：资料来源没说清是双休还是轮休', enabled: false, hits: 0, layer: 'team' },
        { id: 'k12', q: '什么时候能住宿？', a: '当天面试通过、签完入职资料就可以安排住宿，入职前也能先住，按天算 15 元。', source: '站长王建国 · 2026-11-17', enabled: true, hits: 0, layer: 'team' },
      ],
    },
    ...hostingSeed(),
    resumes: {
      c1: {
        title: '普工求职简历', updatedAt: '2026-11-18T05:40:00.000Z',
        basic: { name: '万新', gender: '男', age: 26, phone: '13828479965', hometown: '广西贵港', education: '初中', marital: '未婚' },
        intent: { position: '包装员 / 普工', city: '深圳·龙华', salary: '6500 元/月以上', onboard: '随时到岗' },
        exp: [
          { from: '2023-03', to: '2026-09', company: '东莞长安电子厂', role: '组装工', note: '做手机中框组装，两班倒，月薪 6200 左右' },
          { from: '2021-06', to: '2023-01', company: '佛山顺德家电厂', role: '包装工', note: '纸箱包装、封箱，长白班' },
        ],
        skills: ['识字，会看工序单', '能站班 10 小时', '无纹身、无伤疤'],
        self: '在电子厂做过 4 年，主要是组装和包装，能吃苦不想跑远，想找龙华附近包住的厂。',
        attach: { file: '万新-简历.pdf', pages: 2, size: '118 KB', at: '2026-11-18T05:41:00.000Z' },
      },
      c4: {
        title: '普工求职简历', updatedAt: '2026-11-18T06:10:00.000Z',
        basic: { name: '张秀川', gender: '男', age: 28, phone: '19967554339', hometown: '湖南衡阳', education: '高中', marital: '已婚' },
        intent: { position: '包装员 / 普工', city: '深圳·龙华', salary: '6000 元/月以上，包住', onboard: '一周内到岗' },
        exp: [
          { from: '2022-08', to: '2026-10', company: '深圳观澜五金厂', role: '冲压辅助', note: '上下料、去毛边，能带手机进车间' },
          { from: '2019-04', to: '2022-06', company: '惠州仲恺塑胶厂', role: '注塑操作', note: '看机台、剪水口，两班倒' },
        ],
        skills: ['会开叉车（有证）', '能上夜班', '有一年带班经验'],
        self: '想找龙华或观澜坐班的活，能带手机最好，加班多也行。',
        attach: { file: '张秀川-简历.pdf', pages: 2, size: '124 KB', at: '2026-11-18T06:12:00.000Z' },
      },
    },
  };
}

/* ------------------------------------------------------------------ */
/* 存储抽象层：本地文件 / PostgreSQL 两套实现，对外只暴露 load/save      */
/* 业务代码始终操作内存里的 db 对象，saveDB() 时按后端落盘；两种后端     */
/* 保持完全相同的数据结构，前端接口响应不变。                            */
/* ------------------------------------------------------------------ */
let store = null;
let _saveRunning = false;
let _saveQueued = false;

// 本地 JSON 文件后端（零依赖，保证不装任何包也能跑）
function createFileStore(dbFile) {
  return {
    isSync: true,
    load() {
      // 读取失败与「文件不存在」必须分开：任何失败都返回 null 会让 loadDB 用种子覆盖真实库
      let raw = null;
      let lastErr = null;
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try { raw = fs.readFileSync(dbFile, 'utf8'); lastErr = null; break; }
        catch (e) {
          if (e && e.code === 'ENOENT') return null; // 真没有数据文件：正常走种子初始化
          lastErr = e; // 被杀毒/备份短暂锁住等：短间隔重试
          if (attempt < 3) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); // 短间隔 200ms 后重试（load 是同步接口）
        }
      }
      // 重试仍读不到：抛错让启动流程报错退出，绝不 seed 覆盖
      if (lastErr) throw new Error('数据文件读取失败（已重试 3 次），拒绝用种子数据覆盖：' + dbFile + ' · ' + (lastErr.message || lastErr));
      try { return JSON.parse(raw); }
      catch (e) {
        // 文件存在但内容损坏：先复制留底并大声告警，才允许上层用种子初始化
        const backup = dbFile + '.corrupt-' + new Date().toISOString().replace(/[:.]/g, '-');
        try {
          fs.copyFileSync(dbFile, backup);
          console.error('[store] 数据文件 JSON 解析失败，原件已留底：' + backup + '（原文件未改动，将用种子数据初始化）');
        } catch (e2) {
          throw new Error('数据文件损坏且留底失败，拒绝用种子数据覆盖：' + dbFile + ' · ' + (e2.message || e2));
        }
        return null;
      }
    },
    save(obj) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = dbFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmp, dbFile);
    },
  };
}

// PostgreSQL 后端：每个顶层集合存成一行 jsonb，整体读写在一个事务里，
// 保留现有 db 的全部字段与嵌套结构，不做关系化拆分以避免破坏前端接口。

/* 并发写合并（三路合并）：base 是上次读到的内容，remote 是库里现在的内容，local 是本实例内存里的内容。
   目的：两个实例同时改同一集合时，不让后写的一方用整份旧快照把对方的新增覆盖掉。
   规则：本地改过的字段本地优先；只有远端改过的字段用远端；本地删除在远端没动过时生效。
   注意：所有值都来自 JSON 存储，这里可以直接用 JSON 克隆。 */
function cloneJson(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}
function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function mergeById(baseArr, remoteArr, localArr) {
  const keyed = (arr) => arr.every((x) => x && typeof x === 'object' && !Array.isArray(x)
    && x.id !== undefined && x.id !== null && String(x.id) !== '');
  // 只要有一边不是「每条都有唯一 id」，就退回整份本地值，避免误合并非实体数组
  if (!keyed(baseArr) || !keyed(remoteArr) || !keyed(localArr)) return cloneJson(localArr);
  const toMap = (arr) => new Map(arr.map((x) => [String(x.id), x]));
  const base = toMap(baseArr);
  const remote = toMap(remoteArr);
  const local = toMap(localArr);
  if (base.size !== baseArr.length || remote.size !== remoteArr.length || local.size !== localArr.length) {
    return cloneJson(localArr);
  }
  const ids = [...local.keys()];
  for (const id of remote.keys()) if (!local.has(id)) ids.push(id);
  const out = [];
  for (const id of ids) {
    const b = base.get(id);
    const r = remote.get(id);
    const l = local.get(id);
    let keep;
    if (l !== undefined) {
      if (r !== undefined) {
        if (b === undefined) keep = l; // 两边都新增同一条：本地优先
        else if (!sameJson(l, b)) keep = l; // 本地改过：本地优先
        else if (!sameJson(r, b)) keep = r; // 只有远端改过：用远端
        else keep = l;
      } else if (b === undefined) {
        keep = l; // 本地新增
      } else if (sameJson(l, b)) {
        keep = undefined; // 本地没改、远端删了：跟随删除
      } else {
        keep = l; // 本地改过、远端删了：保留本地，避免丢数据
      }
    } else if (b !== undefined && r !== undefined && sameJson(r, b)) {
      keep = undefined; // 本地删除生效
    } else if (r !== undefined) {
      keep = r; // 远端新增或远端改过：保留远端
    }
    if (keep !== undefined) out.push(cloneJson(keep));
  }
  return out;
}
function merge3(base, remote, local) {
  if (remote === undefined || base === undefined) return cloneJson(local);
  if (Array.isArray(base) && Array.isArray(remote) && Array.isArray(local)) {
    return mergeById(base, remote, local);
  }
  if (isPlainObject(base) && isPlainObject(remote) && isPlainObject(local)) {
    const out = {};
    const keys = new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)]);
    for (const k of keys) {
      const inL = Object.prototype.hasOwnProperty.call(local, k);
      const inR = Object.prototype.hasOwnProperty.call(remote, k);
      const inB = Object.prototype.hasOwnProperty.call(base, k);
      const b = base[k];
      const r = remote[k];
      const l = local[k];
      if (!inL) {
        if (!inR) continue;
        if (inB && sameJson(r, b)) continue; // 本地删了、远端没动：删除生效
        out[k] = cloneJson(r); // 远端改过：保留远端
        continue;
      }
      if (!inR) {
        if (inB && sameJson(l, b)) continue; // 远端删了、本地没动：跟随删除
        out[k] = cloneJson(l);
        continue;
      }
      out[k] = merge3(inB ? b : undefined, r, l);
    }
    return out;
  }
  return sameJson(local, base) ? cloneJson(remote) : cloneJson(local);
}

async function createPgStore(databaseUrl) {
  let pg;
  try { pg = require('pg'); }
  catch (e) {
    throw new Error('设置了 DATABASE_URL 但缺少 pg 依赖，请先在项目目录执行：npm install pg');
  }
  const { Pool } = pg;
  const cryptoMod = require('crypto');
  // 云厂商常要求 SSL；本地自建可能不要。PGSSLMODE 可显式覆盖，默认 disable 避免本地自签证书报错。
  const sslMode = process.env.PGSSLMODE || (process.env.PG_SSL === '1' ? 'require' : 'disable');
  const pool = new Pool({ connectionString: databaseUrl, ssl: sslMode === 'disable' ? false : { rejectUnauthorized: false } });
  await pool.query(`CREATE TABLE IF NOT EXISTS collections (
    name text PRIMARY KEY,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  // 每个集合上次落库时的内容指纹：只提交真正变化的集合。
  const fingerprints = new Map();
  // 每个集合上次与库对齐时的内容：并发写入时用它判断「谁改了什么」。
  const baseline = new Map();
  const fingerprintOf = (value) => cryptoMod.createHash('sha1').update(JSON.stringify(value)).digest('hex');
  return {
    isSync: false,
    pool,
    async load() {
      const { rows } = await pool.query('SELECT name, data FROM collections');
      fingerprints.clear();
      baseline.clear();
      if (!rows.length) return null;
      const out = {};
      for (const r of rows) {
        out[r.name] = r.data;
        fingerprints.set(r.name, fingerprintOf(r.data));
        baseline.set(r.name, cloneJson(r.data));
      }
      return out;
    },
    async save(obj) {
      const pending = new Map();
      for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (val === undefined) continue;
        const fp = fingerprintOf(val);
        if (fingerprints.get(key) === fp) continue;
        pending.set(key, fp);
      }
      if (!pending.size) return;
      // 固定按名字排序加锁，避免两个实例以不同顺序锁集合造成死锁
      const keys = [...pending.keys()].sort();
      const synced = new Map();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const key of keys) {
          const { rows } = await client.query(
            'SELECT data FROM collections WHERE name = $1 FOR UPDATE', [key],
          );
          const remote = rows.length ? rows[0].data : undefined;
          const local = obj[key];
          const merged = remote === undefined
            ? cloneJson(local)
            : merge3(baseline.has(key) ? baseline.get(key) : undefined, remote, local);
          if (remote !== undefined && sameJson(merged, remote)) {
            synced.set(key, cloneJson(remote)); // 合并结果与库一致，不必再写
            continue;
          }
          await client.query(
            `INSERT INTO collections (name, data, updated_at) VALUES ($1, $2::jsonb, now())
             ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
            [key, JSON.stringify(merged)]
          );
          synced.set(key, cloneJson(merged));
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      // 提交成功后再推进指纹与基线，失败回滚时下次还能重试
      for (const [key, val] of synced) {
        obj[key] = val;
        baseline.set(key, cloneJson(val));
        fingerprints.set(key, fingerprintOf(val));
      }
    },
  };
}

async function initStore() {
  if (store) return store;
  if (TEAM_MODE) {
    store = await createPgStore(process.env.DATABASE_URL);
  } else {
    store = createFileStore(DB_FILE);
  }
  return store;
}

// 统一持久化入口：文件模式同步写；Postgres 模式异步串行队列，避免并发写互相覆盖
function saveDB() {
  if (!db || !store) return;
  if (store.isSync) {
    try { store.save(db); } catch (e) { console.error('[store] 写本地文件失败：' + (e && e.message)); }
    return;
  }
  if (_saveRunning) { _saveQueued = true; return; }
  _saveRunning = true;
  void (async () => {
    try { await store.save(db); }
    catch (e) { console.error('[store] 写 PostgreSQL 失败：' + (e && e.message)); }
    finally {
      _saveRunning = false;
      if (_saveQueued) { _saveQueued = false; saveDB(); }
    }
  })();
}

let db = null;


const LEGACY_WIN_SETS = [
  JSON.stringify([{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:30' }, { start: '19:00', end: '22:00' }]),
  JSON.stringify([{ start: '09:00', end: '12:00' }, { start: '14:00', end: '18:30' }]),
];

// 老数据里岗位自存了硬编码窗口，会和「聊天设置 → 上班时段」打架，启动时清掉一次
function migrateWindows(db) {
  let dirty = false;
  const items = (db.hosting && db.hosting.items) || {};
  for (const id of Object.keys(items)) {
    const plan = items[id] && items[id].plan;
    if (!plan || !Array.isArray(plan.windows) || !plan.windows.length) continue;
    if (LEGACY_WIN_SETS.includes(JSON.stringify(plan.windows))) {
      plan.windows = [];
      dirty = true;
    }
  }
  if (dirty) saveDB();
  return dirty;
}
async function loadDB() {
  await initStore();
  const raw = await store.load();
  if (!raw) {
    // 库里还没有数据：用种子初始化一份，再落盘（本地写文件 / 团队写 PostgreSQL）
    db = seed();
    saveDB();
    return db;
  }
  db = raw;
  // 老数据文件的迁移：补上后来加的集合
  let dirty = false;
  // §60 老任务补截止时间：面试/报到类取那一刻，其余取「排进来那天的 23:59」，逾期从此按截止时间算
  (db.tasks || []).forEach((t) => {
    if (t.dueAt) return;
    const c = (db.candidates || []).find((x) => x.id === t.candidateId);
    if (t.dueKind === 'overdue' && c && c.interviewAt) t.dueAt = c.interviewAt;
    else if (t.dueKind === 'interview' && c && c.interviewAt) t.dueAt = c.interviewAt;
    else if (t.dueKind === 'onboard' && c && c.onboardAt) t.dueAt = c.onboardAt;
    else {
      const d = t.createdAt ? new Date(t.createdAt) : new Date();
      t.dueAt = isNaN(d.getTime()) ? nowISO() : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).toISOString();
    }
    dirty = true;
  });
  if (!db.hosting) {
    const extra = hostingSeed();
    db.hosting = extra.hosting;
    if (!db.oneClick) db.oneClick = extra.oneClick;
    if (!db.templates) db.templates = extra.templates;
    dirty = true;
  }
  if (!Array.isArray(db.oneClick)) { db.oneClick = []; dirty = true; }
  if (!Array.isArray(db.templates)) { db.templates = []; dirty = true; }
  if (!Array.isArray(db.promises)) { db.promises = []; dirty = true; }
  // §60 组织架构：部门是个独立实体（[{id,name,members:[账号名]}]），成员的归属只存在这里，不往成员身上写死
  if (!Array.isArray(db.departments)) { db.departments = []; dirty = true; }
  // 团队版：成员名册（团队报表 / 归属用）、登录账号、一次性 setup token
  if (!Array.isArray(db.members)) { db.members = []; dirty = true; }
  if (!Array.isArray(db.users)) { db.users = []; dirty = true; }
  // 团队协作闭环：操作审计日志（新建集合，第一次部署会补空数组）
  if (!Array.isArray(db.auditLog)) { db.auditLog = []; dirty = true; }
  (db.users || []).forEach((u) => {
    if (!ROLES.includes(u.role)) { u.role = ROLE_RECRUITER; dirty = true; }
    if (!u.status) { u.status = 'active'; dirty = true; }
  });
  if (!db.setup || typeof db.setup !== 'object') { db.setup = { token: '', used: false, createdAt: '' }; dirty = true; }
  if (!db.knowledge) { db.knowledge = seed().knowledge; dirty = true; }
  // 招聘地点迁移：补分组（按客户/厂维护）与绑定岗位字段
  if (db.knowledge && Array.isArray(db.knowledge.sites)) {
    db.knowledge.sites.forEach((s) => {
      if (!s.group) { s.group = '未分组'; dirty = true; }
      if (!Array.isArray(s.posIds)) { s.posIds = []; dirty = true; }
    });
  }
  // 分组实体迁移：原来只有站点上的 group 字符串，现在分组是能整组绑岗位的独立实体
  if (db.knowledge && !Array.isArray(db.knowledge.groups)) {
    const names = [...new Set((db.knowledge.sites || []).map((s) => s.group || '未分组'))];
    if (!names.length) names.push('未分组');
    db.knowledge.groups = names.map((n, i) => ({ id: 'g' + (i + 1), name: n, customer: '', posIds: [], note: '' }));
    dirty = true;
  }
  // 知识库三层归属（公司 / 团队 / 我的）：原版问答分三层存，复刻原来只有一锅。
  // 老数据没有 layer 就按来源判：岗位资料/站长来的算「我的」，其余算「我的」；只为让页面有层可分组，不替人改归属。
  if (db.knowledge && Array.isArray(db.knowledge.qa)) {
    const LAYERS = ['company', 'team', 'mine'];
    db.knowledge.qa.forEach((x) => {
      if (!x.layer || !LAYERS.includes(x.layer)) { x.layer = 'mine'; dirty = true; }
    });
  }
  // 知识库「库」实体迁移（§57）：原版知识库按「库」组织（公司/团队/我的三层，每层下能建多个库），
  // 复刻原来只有三层标签、没有「库」这一层。这里给已经有问答的层补一个默认库并回填 libId，
  // 不动问答内容，人之后可以新建库、再把条目挪进去。
  if (db.knowledge && Array.isArray(db.knowledge.qa)) {
    if (!Array.isArray(db.knowledge.libs)) { db.knowledge.libs = []; dirty = true; }
    const defs = [
      { id: 'libc1', name: '公司通用问答', layer: 'company' },
      { id: 'libt1', name: '团队共用问答', layer: 'team' },
      { id: 'libm1', name: '我的问答', layer: 'mine' },
    ];
    defs.forEach((d) => {
      const has = db.knowledge.qa.some((x) => (x.layer || 'mine') === d.layer);
      const exists = db.knowledge.libs.some((l) => l.id === d.id);
      if (has && !exists) { db.knowledge.libs.push({ ...d, note: '', createdAt: nowISO() }); dirty = true; }
    });
    db.knowledge.qa.forEach((x) => {
      const layer = ['company', 'team', 'mine'].includes(x.layer) ? x.layer : 'mine';
      const ok = x.libId && db.knowledge.libs.some((l) => l.id === x.libId);
      if (!ok) {
        const lib = db.knowledge.libs.find((l) => l.layer === layer);
        if (lib) { x.libId = lib.id; dirty = true; }
      }
    });
  }
  if (!db.resumes) { db.resumes = seed().resumes; dirty = true; }
  if (!db.platformSnap) { db.platformSnap = platformSnapSeed(); dirty = true; }
  // 设置迁移：老数据文件补上后来加的设置项（种子默认值垫底，已保存的值不动）
  if (db.settings) {
    const merged = deepMerge(seed().settings, db.settings);
    if (JSON.stringify(merged) !== JSON.stringify(db.settings)) { db.settings = merged; dirty = true; }
  }
  // 走势图原来存的是「几号」这种数字，改成完整日期才能按周 / 月求和
  const tr = db.stats && db.stats.trend;
  if (Array.isArray(tr) && tr.length && typeof tr[0].d === 'number') {
    const n = tr.length;
    const fixed = tr.map((x, i) => ({ ...x, d: dayKey(new Date(Date.now() - (n - 1 - i) * 86400000)) }));
    db.stats.trend = fixed;
    dirty = true;
  }
  if (!Array.isArray(db.lostLog)) {
    // 老数据：用 seed 的历史流失流水 + 候选人身上已有的 lostReason 补一份
    db.lostLog = seed().lostLog.slice();
    (db.candidates || []).forEach((c, i) => {
      if (!c.lostReason) return;
      if (db.lostLog.some((x) => x.candidateId === c.id)) return;
      db.lostLog.unshift({ id: 'lx' + i, candidateId: c.id, name: c.name, positionId: c.positionId, reason: c.lostReason, at: c.lostAt || c.lastContactAt || nowISO() });
    });
    dirty = true;
  }
  if (migrateWindows(db)) dirty = true;
  // §24 老候选人补上筛选要用的三个字段（学历 / 在职状态 / 最后活跃 + 在线标记）。
  // 不确定的就按「最常见」的那一档补：学历初中、在职、活跃在最后联系那一刻——
  // 不编「本科」「在线」这种会让筛选结果变好看的值。
  (db.candidates || []).forEach((c, i) => {
    if (!c.education) { c.education = ['初中', '高中/中专', '中专', '大专', '本科'][i % 5]; dirty = true; }
    if (!c.employStatus) { c.employStatus = i % 10 < 4 ? '离职/离校' : '在职'; dirty = true; }
    if (!c.activeAt) { c.activeAt = c.lastContactAt || c.createdAt || nowISO(); dirty = true; }
    if (c.online === undefined) { c.online = i % 10 !== 0; dirty = true; }
  });
  // §26 老数据：加友状态机里「已添加」的那些人，当年只写了 contactAdded，没写 contactAt/contactVia。
  // 结果「今天换到几个联系方式」把他们都算成没换到，开口时机也把他们当成还该开口。
  // 按加友流水里真实 addedAt 回填一次，之后新加的由 contactTick 当场写。
  (db.contacts || []).forEach((ct) => {
    if (!ct || ct.stage !== 'added') return;
    const c = (db.candidates || []).find((x) => x.id === ct.candidateId);
    if (!c) return;
    c.contactAdded = true;
    if (!c.contactAt) { c.contactAt = ct.addedAt || ct.at || nowISO(); dirty = true; }
    if (!c.contactVia) { c.contactVia = 'wechat'; dirty = true; }
  });
  // 旧版种子里「命中 N 次」是写死的假数字。真实的命中一定带 lastHitAt，没带的清零。
  const wipeFakeHits = (list) => (Array.isArray(list) ? list : []).forEach((x) => {
    if (x && !x.lastHitAt && (x.hits || 0) > 0) { x.hits = 0; dirty = true; }
  });
  wipeFakeHits(db.knowledge && db.knowledge.qa);
  (db.positions || []).forEach((p) => wipeFakeHits(p.questions));
  if (trimHistory()) dirty = true;
  if (dirty) saveDB();
  return db;
}

// 每人只留最近 N 条：超出的从 db 里删掉，但把「删了几条、最早到哪天」记进 db.trimmed，
// 界面上就能老实说「还有 N 条更早的记录没在本地保留」，而不是假装没有。
// 把要裁掉的行按月追加进 data/archive/YYYY-MM.jsonl，删得掉正文、翻得回来
function archiveRows(kind, rows) {
  if (!rows.length) return 0;
  const byMonth = new Map();
  rows.forEach((r) => {
    const m = String(r.at || '').slice(0, 7) || 'unknown';
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push({ ...r, kind, archivedAt: nowISO() });
  });
  try {
    fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
    byMonth.forEach((list, m) => {
      const line = list.map((r) => JSON.stringify(r)).join('\n') + '\n';
      fs.appendFileSync(path.join(ARCHIVE_DIR, m + '.jsonl'), line);
    });
  } catch (e) {
    logline('[archive] 归档失败：' + e.message);
    return 0;
  }
  return rows.length;
}

function trimHistory() {
  let changed = false;
  const trimmed = (db.trimmed = db.trimmed || {});
  const note = (cid, field, rows, firstAt) => {
    if (!rows.length) return;
    const t = (trimmed[cid] = trimmed[cid] || { msgs: 0, followups: 0, msgFrom: null, fuFrom: null });
    const filed = archiveRows(field === 'msgs' ? 'messages' : 'followups', rows);
    if (field === 'msgs') {
      t.msgs += rows.length;
      t.archivedMsgs = (t.archivedMsgs || 0) + filed;
      if (!t.msgFrom || firstAt < t.msgFrom) t.msgFrom = firstAt;
    } else {
      t.followups += rows.length;
      t.archivedFollowups = (t.archivedFollowups || 0) + filed;
      if (!t.fuFrom || firstAt < t.fuFrom) t.fuFrom = firstAt;
    }
    changed = true;
  };
  const cut = (list, idKey, atKey, keep, field) => {
    const byId = new Map();
    list.forEach((row) => {
      if (!row) return;
      const k = row[idKey];
      if (!k) return;
      if (!byId.has(k)) byId.set(k, []);
      byId.get(k).push(row);
    });
    const drop = new Set();
    byId.forEach((rows, k) => {
      if (rows.length <= keep) return;
      const sorted = rows.slice().sort((a, b) => String(a[atKey]).localeCompare(String(b[atKey])));
      const gone = sorted.slice(0, sorted.length - keep);
      gone.forEach((r) => drop.add(r));
      note(k, field, gone, gone[0] ? gone[0][atKey] : null);
    });
    return list.filter((r) => !drop.has(r));
  };
  const msgs = db.messages || [];
  const msgs2 = cut(msgs, 'candidateId', 'at', MSG_KEEP, 'msgs');
  if (msgs2.length !== msgs.length) { db.messages = msgs2; changed = true; }
  const fus = db.followups || [];
  const fus2 = cut(fus, 'candidateId', 'at', FU_KEEP, 'followups');
  if (fus2.length !== fus.length) { db.followups = fus2; changed = true; }
  return changed;
}
// saveDB() 的实现在文件上方「存储抽象层」统一提供（本地文件 / PostgreSQL 共用入口）

/* ------------------------------------------------------------------ */
/* 业务视图                                                            */
/* ------------------------------------------------------------------ */

const PLATFORM_LABEL = { boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘', yupao: '鱼泡' };
// 托管状态的可读文案（对齐原版故障状态机的措辞习惯）
const STATE_LABEL = {
  off: '未启动', running: '等下一轮', sleeping: '休息中', capped: '额度已满',
  faulted: '已暂停', night: '深夜停手', risk: '已暂停', queued: '等下一轮',
};
const KIND_LABEL = { wechat: '加微信', call: '打电话', resume: '要简历', 'boss-greet': '打招呼', due: '待跟进' };

function candidateOf(id) { return db.candidates.find(c => c.id === id) || null; }
function positionOf(id) { return db.positions.find(p => p.id === id) || null; }
function positionSummary(id) {
  const p = positionOf(id);
  if (!p) return null;
  return {
    ...p,
    platformsLabel: (p.platforms || []).map((x) => PLATFORM_LABEL[x] || x),
    candidates: db.candidates.filter((c) => c.positionId === p.id).length,
    resumeOffer: posResumeStore()[p.id] || null,
    ...posWaitFields(p.id, posWait(), posPlat()),
  };
}

function decorateTask(t) {
  const c = candidateOf(t.candidateId) || {};
  const p = positionOf(t.positionId) || {};
  return {
    ...t,
    name: c.name, gender: c.gender, age: c.age, phone: c.phone, wechat: c.wechat,
    stage: c.stage,
    platform: c.platform, platformLabel: PLATFORM_LABEL[c.platform] || c.platform || c.source || '',
    positionTitle: p.title, positionId: p.id,
    kindLabel: KIND_LABEL[t.kind] || t.dueLabel || t.kind,
    note: c.note || '',
    // 跨天之后「明天再说」自动失效：标记只在推送当天算数，第二天照常回到队列
    pushedTo: t.pushedTo === '明天' ? (pushActive(t) ? '明天' : undefined) : t.pushedTo,
  };
}


// §60 逾期口径：任务有没有过它的截止时间。
// 截止时间优先取任务自己的 dueAt（面试、报到这类事就是那一刻）；没有就取「它被排进来的那天的 23:59」——
// 今天的活儿拖到明天才算逾期，跟原版「逾期=截止已过」的说法对得上，也不再拿「重试过」当逾期。
function endOfDayTs(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) return 0;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}
function taskDueAt(t) {
  if (!t) return 0;
  if (t.dueAt) { const x = new Date(t.dueAt).getTime(); if (isFinite(x)) return x; }
  return endOfDayTs(t.createdAt);
}
function taskIsOverdue(t, now) {
  if (!t || t.handled) return false;
  const due = taskDueAt(t);
  if (!due) return true; // 连排进来的时间都没有：按逾期算，别让它悄悄躺着
  return due < (now || Date.now());
}
// 「明天再说」只在标记当天生效：pushedOn 记下推送日期，到了第二天自动回到队列。
// pushedTo 是静态字符串，不做这个判断，任务推一次就再也不出现了。
function pushActive(t) {
  return !!t && t.pushedTo === '明天' && t.pushedOn === dayKey();
}
function todayQueue() {
  const list = db.tasks.filter(t => !t.handled && !pushActive(t)).map(decorateTask);
  // 今天推到明天的那批：从今日队列里拿掉，单独给前端列出来，供撤销
  const pushedTomorrow = db.tasks.filter(t => !t.handled && pushActive(t)).map(decorateTask);
  // 已处理：只算今天做完的，按时间倒序，给「今天干了什么」一张可回溯的清单
  const today = dayKey();
  const done = db.tasks
    .filter(t => t.handled && (!t.handledAt || localDay(t.handledAt) === today))
    .sort((a, b) => String(b.handledAt || '').localeCompare(String(a.handledAt || '')))
    .map(t => {
      const d = t.handledAt ? new Date(t.handledAt) : null;
      return {
        ...decorateTask(t),
        handledAt: t.handledAt,
        handledTime: d && !isNaN(d.getTime()) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '',
        outcome: t.outcome,
        outcomeLabel: OUTCOME_LABEL[t.outcome] || '',
        canReopen: !!t.handledAt,
      };
    });
  // distinct：同一个人只算一件（有微信优先），用于"今天还有 N 件"和各类计数
  const seen = new Set();
  const distinct = [];
  for (const t of list) {
    if (seen.has(t.candidateId)) continue;
    seen.add(t.candidateId);
    distinct.push(t);
  }
  return { queue: list, distinct, done, pushedTomorrow };
}

const OUTCOME_LABEL = {
  invalid: '空号 / 错号', no_answer: '没接通', unfit: '不合适',
  following: '跟进中', invited: '已邀约', arrived: '已到面',
  pending_onboard: '待入职', onboarded: '已入职', later: '明天再说', skip: '跳过',
  wechat_fail: '微信加不上', applied: '已发申请',
};

const TOTAL_EST_MIN = 2.5; // 每条预计 2.5 分钟

// 一句话日报：昨天做了什么、流失最多为什么、今天等着什么
// 面试时间：11-19 10:00（本地时区），用于句子里的「还没确认」
function mdhm(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  // 注意：本文件里 hhmm 被后面的分钟版覆盖了，不能拿来格式化时间
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 过了多久：说人话，别显示「已过 0 小时」
function lateWords(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `已过 ${m} 分钟`;
  const h = Math.round(m / 60);
  if (h < 24) return `已过 ${h} 小时`;
  return `已过 ${Math.round(h / 24)} 天`;
}

// 句子说「最多是「年龄不合适」N 人」——那句结论点不开，
// 所以把同一批人按原因分好组：谁、哪天走的、原来谁负责的、档案还在不在。
// 个人日报和团队日报都走这一个函数，两边点开的是同一张表。
function lostReasonRows(list) {
  const rowsIn = list || [];
  const cById = new Map((db.candidates || []).map((c) => [c.id, c]));
  const names = (db.members || []).map((m) => m.name);
  const groups = {};
  rowsIn.forEach((l) => {
    const key = l.reason || '没写原因';
    if (!groups[key]) groups[key] = [];
    groups[key].push(l);
  });
  return Object.keys(groups)
    .map((reason) => {
      const rows = groups[reason].slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
      return {
        reason,
        count: groups[reason].length,
        people: rows.slice(0, 30).map((l) => {
          const c = cById.get(l.candidateId);
          return {
            candidateId: l.candidateId || '',
            name: l.name || (c && c.name) || '（未知）',
            at: l.at || '',
            owner: c && names.includes(c.owner) ? c.owner : '',
            positionTitle: c ? (positionOf(c.positionId) || {}).title || '' : '',
            positionId: (c && c.positionId) || '', // 有了岗位 id，「原岗位」那一格才能点进岗位详情
            gone: !c,
          };
        }),
      };
    })
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

// 日报的时间口径：默认是「昨天」，但问「这周」「近 30 天」时数字必须跟着换，
// 不能嘴上换口径、字里还写昨天。week/month 复用 rangeWindow（历史不够时会说清楚）
const BRIEF_RANGE_LABEL = { today: '今天', day: '昨天', week: '近 7 天', month: '近 30 天' };

function briefWin(range) {
  const key = BRIEF_RANGE_LABEL[range] ? range : 'day';
  let win;
  let note = '';
  if (key === 'week' || key === 'month') {
    win = rangeWindow(key);
    const all = db.stats.trend || [];
    const earliest = all.length ? all[0].d : null;
    // 历史只存了十几天：窗口比数据还早时按实际有的天数算，并把这件事说出来
    if (earliest && win.from < earliest) {
      const covered = all.filter((x) => x.d <= win.to).length;
      win.from = earliest;
      note = `历史只留了 ${covered} 天数据，「${win.label}」按这 ${covered} 天算`;
    }
  } else {
    const k = dayKey(new Date(Date.now() - (key === 'today' ? 0 : 86400000)));
    win = { key, days: 1, from: k, to: k };
  }
  // 上一个同样长的区间：这一轮要把「和上一段比是多了还是少了」说出来。
  // 光算当期数字下不了结论——「这周 4 条」是好是坏，取决于上周是 1 条还是 11 条
  const days = win.days || 1;
  const prevTo = dayKey(new Date(new Date(win.from + 'T00:00:00+08:00').getTime() - 86400000));
  const prevFrom = dayKey(new Date(new Date(prevTo + 'T00:00:00+08:00').getTime() - (days - 1) * 86400000));
  const prevLabel = days === 1 ? '前一天' : `上一个 ${days} 天`;
  const prev = { from: prevFrom, to: prevTo, label: prevLabel, days };
  // 数据最早到哪天：比这更早的区间等于「没有记录」，不能拿 0 当「那会儿一条都没做」
  const earliest = stateEarliest();
  prev.covered = !!earliest && prevFrom >= earliest;
  return { key, label: BRIEF_RANGE_LABEL[key], days, from: win.from, to: win.to, note, prev };
}

// 库里最早的一条业务记录（跟进/流失/处理过的任务/日汇总），用来判断「上一个区间」有没有数据可比
// 流失的对比：单位是「人」，而且这是坏事——只报数字，不替人下判断
function lostBit(cur, prev, win) {
  if (!win.prev || !win.prev.covered) return '';
  const lbl = win.prev.label;
  if (prev === 0) return cur > 0 ? `（${lbl}没人走，这 ${cur} 个是新增的）` : '';
  const d = cur - prev;
  if (d === 0) return `（${lbl}也是 ${cur} 人）`;
  return `（${lbl} ${prev} 人，${d > 0 ? '多' : '少'}了 ${Math.abs(d)} 人）`;
}

// 入职的对比：和流失同一个窗口，但方向相反——流失多是人跑了，入职多才是人来了。
// 上一段一个人都没入职时说「没有入职」而不是「0 人」：0 读起来像没这个事。
function hireBit(cur, prev, win) {
  if (!win.prev || !win.prev.covered) return '';
  const lbl = win.prev.label;
  if (prev === 0) return `（${lbl}没有入职）`;
  const d = cur - prev;
  if (d === 0) return `（${lbl}也是 ${cur} 人）`;
  return `（${lbl} ${prev} 人，${d > 0 ? '多' : '少'}了 ${Math.abs(d)} 人）`;
}

// 到面率：约好面试的人里，有几个真的到了厂门口。
// 只算「时间已经过了」的面试——还没到点的不叫没到，那只是还没发生。
// 「到了」= 已到面 / 待入职 / 已入职（这三个阶段都已经跨过面试这一步）
const ARRIVED_STAGES = ['已到面', '待入职', '已入职'];
// 「约完就断线」：面试前两天之内没有任何接触（从没联系过的也算）。
// 这不是猜原因，只是一个可核对的事实：约完之后再也没有人跟他说过话。
const COLD_BEFORE_MS = 2 * 86400000;
function ivStats(list, win) {
  const now = Date.now();
  const lasts = lastTouchIndex();
  const inWin = (list || []).filter((c) => c.interviewAt && briefIn(c.interviewAt, win));
  const due = inWin.filter((c) => new Date(c.interviewAt).getTime() <= now);
  const arrived = due.filter((c) => ARRIVED_STAGES.includes(c.stage));
  const missed = due.filter((c) => c.stage === '已邀约');
  const isCold = (c) => {
    const iv = new Date(c.interviewAt).getTime();
    const last = lasts.get(c.id);
    return !last || last < iv - COLD_BEFORE_MS;
  };
  return {
    scheduled: inWin.length,
    due: due.length,
    arrived: arrived.length,
    missed: missed.length,
    cold: missed.filter(isCold).length,
    missedList: missed
      .slice()
      .sort((a, b) => new Date(a.interviewAt).getTime() - new Date(b.interviewAt).getTime())
      .map((c) => ({ candidateId: c.id, name: c.name, at: c.interviewAt || '', cold: isCold(c) })),
  };
}
function ivBit(st) {
  if (!st || !st.due) return '';
  if (!st.missed) return `该到的面试 ${st.due} 个，都到了`;
  // 两个括号挨着写很难读，所以「约完就没再联系过」并进同一个括号
  const inner = [`${st.missed} 个过了时间还没到`];
  if (st.cold) inner.push(`其中 ${st.cold} 个约完就没再联系过`);
  return `该到的面试 ${st.due} 个，到了 ${st.arrived} 个（${inner.join('，')}）`;
}

// 答应客户、还没做完的事。团队周报和「今日跟进」共用这一份，
// 免得同一条承诺在两个页面上一个说 3 天、一个说 4 天。
function openPromises() {
  return (db.promises || [])
    .filter((x) => x && !x.doneAt && String(x.text || '').trim())
    .map((x) => {
      const days = Math.max(0, Math.floor((Date.now() - new Date(x.at).getTime()) / 86400000));
      return { id: x.id, customer: x.customer || '', text: String(x.text).trim(), at: x.at, days, late: days >= 7 };
    })
    .sort((a, b) => (b.late ? 1 : 0) - (a.late ? 1 : 0) || b.days - a.days);
}

// 「卡住队列」：日报能说「他静了 3 天」，但说不出一件更闷的事——
// 这段对话卡在**我们这边**：他已经开口了，接不上的是我们。
// 只看两个真的能行动的情况，别的都算「正常在等」：
//   ① 他最后一句没人接：最后一条是他说的，过了 2 小时我们这里没有任何回复
//   ② 我们连发没回：最后连着 2 条以上都是我们说的，第一条到现在还过了 2 小时
// 刻意不做「阶段 N 天没变」——那个日报的「静了」已经列了，再列一遍是重复报数。
const STUCK_AFTER_MIN = 120;

function stuckQueue(limit = 8) {
  const now = Date.now();
  const byCand = new Map();
  for (const m of db.messages || []) {
    if (!m || !m.candidateId || !m.at) continue;
    if (!byCand.has(m.candidateId)) byCand.set(m.candidateId, []);
    byCand.get(m.candidateId).push(m);
  }
  const out = [];
  for (const [cid, list] of byCand) {
    const c = (db.candidates || []).find((x) => x.id === cid);
    if (!c) continue;
    if (LOST_STAGES.includes(c.stage) || c.stage === '已入职') continue;
    list.sort((a, b) => new Date(a.at) - new Date(b.at));
    const last = list[list.length - 1];
    const mins = Math.round((now - new Date(last.at).getTime()) / 60000);
    // 人工刚回完，AI 还在让位期里：这不是卡住，是正在聊
    const paused = c.aiPausedUntil && new Date(c.aiPausedUntil).getTime() > now;
    if (paused) continue;
    let kind = '';
    let tailN = 0;
    if (last.role === 'candidate') {
      if (mins < STUCK_AFTER_MIN) continue;
      kind = 'no-reply';
    } else if (last.role === 'ai') {
      for (let i = list.length - 1; i >= 0 && list[i].role === 'ai'; i--) tailN++;
      if (tailN < 2) continue;
      const firstAt = new Date(list[list.length - tailN].at).getTime();
      if ((now - firstAt) / 60000 < STUCK_AFTER_MIN) continue;
      kind = 'monologue';
    } else {
      continue;
    }
    const mine = last.role === 'ai';
    out.push({
      candidateId: c.id,
      name: c.name,
      stage: c.stage,
      positionTitle: positionOf(c.positionId).title,
      owner: c.owner || '',
      kind,
      tailN, // 连发了几条（no-reply 时为 0），前端直接显示，不用再猜
      hours: Math.floor(mins / 60),
      mins,
      // 说人话：多久、卡在哪
      why: kind === 'no-reply'
        ? `他最后一句${mins < 60 ? minText(mins) : ` ${Math.floor(mins / 60)} 小时`}前发的，一直没人接`
        : `我们连发 ${tailN} 条，${Math.floor(mins / 60)} 小时没回音`,
      lastText: String(last.text || '').replace(/\s+/g, ' ').slice(0, 42),
      lastRole: last.role,
      ago: last.at,
    });
  }
  // 先看「他等我们」的，再看「他还没回」的；同类里等得久的在前
  out.sort((a, b) => (a.kind === b.kind ? b.mins - a.mins : a.kind === 'no-reply' ? -1 : 1));
  return { total: out.length, list: out.slice(0, limit) };
}

// §68 岗位卡上的「优先处理消息」：这个岗位有没有真人回话在等人接。
// 原版岗位卡的 tag 只有三种词——等下一轮 / 优先处理消息 / 已停招；复刻之前只实现了前两种。
// 判据不新造：待处理 = 今日跟进队列里这个岗位的人（按人去重）；
// 真人回话没人接 = 卡住的对话里 kind=no-reply 的那批（对方最后一句、过了 STUCK_AFTER_MIN 还没回）。
function posWait() {
  const rows = {};
  const row = (pid) => {
    if (!pid) return null;
    return rows[pid] || (rows[pid] = { pending: 0, humanWait: 0, names: [], ids: [] });
  };
  const seen = new Set();
  for (const t of todayQueue().distinct || []) {
    if (!t.candidateId || seen.has(t.candidateId)) continue;
    seen.add(t.candidateId);
    const r = row(t.positionId);
    if (r) r.pending += 1;
  }
  const stuck = stuckQueue(9999);
  for (const s of stuck.list || []) {
    if (s.kind !== 'no-reply') continue;
    const c = candidateOf(s.candidateId) || {};
    const r = row(c.positionId);
    if (!r) continue;
    r.humanWait += 1;
    if (s.name && r.names.length < 6 && r.names.indexOf(s.name) < 0) r.names.push(s.name);
    if (s.candidateId && r.ids.length < 6) r.ids.push(s.candidateId);
  }
  return rows;
}

// §69 岗位卡上「平台侧要人动手」的那一半：原版在登录态失效 / 窗口被最小化时，三张卡也全标「优先处理消息」——
// 它不区分「有人在等」和「平台要你动手」，只告诉你「这个岗位现在要人」。
// 这一份只算平台侧的事：登录态、平台停招、窗口最小化、从没同步过、风控暂停。
// 和 posWait 分开算，是为了卡片上能说清是哪一种，而不是把两件事揉成一个数。
function posPlat() {
  const rows = {};
  const items = hostingStore().items || {};
  for (const p of db.positions || []) {
    const it = items[p.id];
    if (!it || !it.on) continue; // 没开托管的岗位，平台那边的事轮不到它
    const texts = [];
    if (p.platformStatus && String(p.platformStatus).indexOf('停招') >= 0) texts.push('平台侧已停招');
    if (!p.syncedAt) texts.push('还没同步过平台状态');
    if (it.state === 'risk') texts.push('风控暂停中');
    if (texts.length) rows[p.id] = { n: texts.length, texts: texts.slice(0, 4) };
  }
  return rows;
}

/* §72 Q3：平台登录态的真实状态位。
   以前「登录态没接上」只能靠「今天有没有那条失败日志」推；现在采集器能直接报状态：
   POST /api/platform-stats/ingest { login: { boss: false, "58": true, zhaopin: false } }
   存进 db.platLogin[id] = { ok, at, by }，账号级事件（acct-boss-login / login-plat-*）以它为准；
   没报过的平台退回原来的口径（BOSS 看当天有没有 login-boss，58/智联按「本地没接」）。 */
const PLAT_LOGIN_PFS = ['boss', '58', 'zhaopin', 'yupao'];
// §73 R1：报过「已登录」不等于一直在线——采集器停了、窗口被关掉都留不下痕迹。
// 超过这个小时数没再报，就把「已登录」降级成「上次报已登录 · N 小时前（可能过期）」，
// 账号卡上仍看得见、风险提示里也留一条，但不再是「硬故障」，静默键另开一个（stale-*）。
const PLAT_LOGIN_STALE_HOURS = 6;
function platLoginStore() { db.platLogin = db.platLogin || {}; return db.platLogin; }
function hoursSince(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, (Date.now() - t) / 3600000);
}
function ageTextH(h) {
  if (h == null) return '刚刚';
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' 分钟';
  if (h < 24) return Math.round(h) + ' 小时';
  return Math.floor(h / 24) + ' 天';
}
// §75 T3：静默时长 / 过期阈值记在「这台机器」那层（db.prefsDev[设备号]）——
// 同一个账号在两台电脑上，静默多久算够可以不一样。读的顺序：设备偏好 > 老版本全局 db.settings > 出厂缺省。
const ACK_PREF_KEY = { login: 'ackLogin', min: 'ackMin', plat: 'ackPlat' };
const STALE_PREF_KEY = { boss: 'staleBoss', '58': 'stale58', zhaopin: 'staleZhaopin', yupao: 'staleYupao' };
function devPrefsOf(dev) {
  const id = prefDevId(dev);
  if (!id) return {};
  prefsStores();
  const p = (db.prefsDev || {})[id];
  return p && typeof p === 'object' ? p : {};
}
function settingNumOf(pref, legacy, def, min, max) {
  const ok = (n) => Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null;
  const a = ok(Number(pref));
  if (a != null) return a;
  const b = ok(Number(legacy));
  if (b != null) return b;
  return def;
}
function settingSourceOf(pref, legacy, min, max) {
  const ok = (n) => Number.isFinite(n) && n >= min && n <= max;
  if (ok(Number(pref))) return 'device';
  if (ok(Number(legacy))) return 'settings';
  return 'default';
}
// §74 S1：过期阈值按平台可配——BOSS 五分钟一轮心跳，58/智联一天报一次很常见，同一个 6 小时对两边松紧不同。
// 默认：BOSS 6 小时、58 与智联 24 小时（一天报一次也不该算假绿灯）；可在「静默时长 / 过期阈值」里改，1–72 小时。
const LOGIN_STALE_DEFAULT = { boss: 6, '58': 24, zhaopin: 24, yupao: 24 };
function loginStaleOf(dev) {
  const d = (db.settings && db.settings.loginStaleHours) || {};
  const dp = devPrefsOf(dev);
  const out = {};
  PLAT_LOGIN_PFS.forEach((id) => {
    out[id] = settingNumOf(dp[STALE_PREF_KEY[id]], d[id], LOGIN_STALE_DEFAULT[id], 1, 72);
  });
  return out;
}
// §75 T2：每一次登录态上报都留一笔（谁、什么时候、报了什么、上一次是谁报的），出问题能对账
function platLoginStoreLog() { db.platLoginLog = Array.isArray(db.platLoginLog) ? db.platLoginLog : []; return db.platLoginLog; }
function platLoginLogPush(platform, ok, by, prev) {
  const log = platLoginStoreLog();
  log.unshift({ at: nowISO(), platform, ok: ok === null ? null : !!ok, by: String(by || ''),
    prevOk: prev && typeof prev.ok === 'boolean' ? prev.ok : null, prevBy: prev ? String(prev.by || '') : '' });
  db.platLoginLog = log.slice(0, 60);
};
function platLoginHistory(id, n) {
  return platLoginStoreLog().filter((x) => x.platform === id).slice(0, n || 5).map((x) => ({
    at: x.at || '', by: x.by || '', ok: x.ok === null ? null : !!x.ok,
    prevOk: typeof x.prevOk === 'boolean' ? x.prevOk : null, prevBy: x.prevBy || '',
  }));
};
function platLoginOf(id, dev) {
  const rec = platLoginStore()[id];
  const limit = loginStaleOf(dev)[id] || LOGIN_STALE_DEFAULT[id] || 6;
  if (!rec || typeof rec.ok !== 'boolean') return { known: false, ok: false, at: '', by: '', ageH: null, stale: false, ageText: '', staleHours: limit, manual: false, history: platLoginHistory(id, 5) };
  const ageH = rec.ok ? hoursSince(rec.at) : null;
  const stale = !!(rec.ok && ageH != null && ageH > limit);
  // §74 S2：上一次是谁报的、这次有没有把手动报的盖掉——页面要能说清「最后一位说的算」
  return {
    known: true, ok: rec.ok, at: rec.at || '', by: rec.by || '', ageH, stale, ageText: ageH == null ? '' : ageTextH(ageH),
    staleHours: limit, manual: String(rec.by || '') === 'manual',
    overrodeManualAt: rec.overrodeManualAt || '', overrodeManualOk: typeof rec.overrodeManualOk === 'boolean' ? rec.overrodeManualOk : null,
    history: platLoginHistory(id, 5),
  };
}

function platLoginState(dev) {
  const o = {};
  PLAT_LOGIN_PFS.forEach((id) => { o[id] = platLoginOf(id, dev); });
  return o;
}
// §79 V3：组件状态不再写死——账号那几行改读采集器/手动上报的登录态，没报过就老实说没报过
function loginBriefText(L) {
  if (!L || !L.known) return '还没报过登录态';
  if (!L.ok) return '采集器报掉线' + (L.at ? '（' + stampWhen(L.at) + '）' : '');
  if (L.stale) return '上次报已登录 · ' + L.ageText + '前（超过 ' + L.staleHours + ' 小时，可能过期）';
  return '已登录 · ' + (L.ageText ? L.ageText + '前报的' : '刚报的');
}

function platLoginSave(input, by) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'login 要是对象：{ boss: true|false, "58": true|false, zhaopin: true|false }' };
  const store = platLoginStore();
  const saved = [];
  for (const id of Object.keys(input)) {
    if (PLAT_LOGIN_PFS.indexOf(id) < 0) return { ok: false, error: 'login 只认 ' + PLAT_LOGIN_PFS.join(' / ') };
    const raw = input[id];
    const val = raw && typeof raw === 'object' ? raw.ok : raw;
    if (val === null || val === undefined) { const prev0 = store[id]; delete store[id]; platLoginLogPush(id, null, String(by || 'collector').slice(0, 40), prev0); saved.push({ platform: id, ok: null, cleared: true }); continue; }
    if (typeof val !== 'boolean') return { ok: false, error: 'login.' + id + ' 要 true / false（或 { ok: true|false }）' };
    const prev = store[id];
    const prevBy = prev ? String(prev.by || '') : '';
    const nowBy = String(by || 'collector').slice(0, 40);
    store[id] = { ok: val, at: nowISO(), by: nowBy };
    platLoginLogPush(id, val, nowBy, prev);
    // §74 S2：采集器把手动报的值盖掉时留痕（值不同才记一条动态，值一样就静默覆盖）
    if (prev && prevBy === 'manual' && nowBy !== 'manual') {
      store[id].overrodeManualAt = prev.at || '';
      store[id].overrodeManualOk = prev.ok;
      if (prev.ok !== val) {
        logline('[登录态] ' + (PLATFORM_LABEL[id] || id) + ' 采集器报' + (val ? '已登录' : '掉线') + '，覆盖了' + (prev.at ? ageTextH(hoursSince(prev.at)) + '前' : '刚才') + '手动报的' + (prev.ok ? '已登录' : '掉线') + '（同一个状态位，最后一位说的算）', 'warn', PLATFORM_LABEL[id] || '');
      }
    }
    if (!prev || prev.ok !== val) {
      logline('[登录态] ' + (PLATFORM_LABEL[id] || id) + (val ? ' 接上了' : ' 失效') + '（' + (String(by || '') === 'manual' ? '手动' : '采集器') + '上报）', val ? 'info' : 'warn', PLATFORM_LABEL[id] || '');
    }
    saved.push({ platform: id, ok: val, at: store[id].at });
  }
  return { ok: true, login: platLoginState(), saved };
}
// §70 O1 / §71 P1+P2：账号级的平台事件（登录态、窗口最小化）是全账号共用的，只在一处说——团队运行「设备运行」那张账号卡。
// 岗位卡只留岗位级的事（停招 / 没同步过 / 风控），否则几个托管岗位会各报一遍同一件事。
// §71 起每个事件带 kind：静默键就用它，和风险提示共用一套 db.riskAck——
// 「记静默」之后账号卡变灰写「已记静默 · HH:MM 再提醒」，风险提示里同 kind 那条也一起收起来，到点两边一起回来。
function acctEventList(dev) {
  const day = dayKey();
  const log = db.platLog || {};
  const today = (kind) => !!log[day + '|' + kind];
  const now = Date.now();
  const ack = db.riskAck || {};
  const out = [];
  // soft=true 的是「可能过期」这类软提醒：仍然占一行，但不算硬故障，措辞也换成「上次报…」
  const push = (kind, platform, title, detail, from, soft) => {
    const a = ack[kind];
    const live = !!(a && a.until && new Date(a.until).getTime() > now);
    out.push({ kind, platform, title, detail: detail || '', from: from || 'local', soft: !!soft,
      muted: live, until: live ? a.until : '', action: live ? a.action : '' });
  };
  const hsItems = hostingStore().items || {};
  const hosted = (db.positions || []).filter((p) => hsItems[p.id] && hsItems[p.id].on);
  const onPlat = (id) => hosted.some((p) => (p.platforms || []).indexOf(id) >= 0);
  const staleNote = (L) => ('采集器最后一次报已经是 ' + L.ageText + '前（' + stampWhen(L.at) + '），已经超过这个平台的过期阈值 ' + (L.staleHours || 6) + ' 小时——可能已经掉了，也可能是采集器自己停了。去平台窗口看一眼，或者点「我这边报一下」手动确认；确认还登录着就报一次已登录，这条会消失。');
  // ① BOSS：采集器报过状态就听它的；报过 ok 但太久没再报 → 降级成「可能过期」
  const bossL = platLoginOf('boss', dev);
  const bossBad = bossL.known ? !bossL.ok : today('login-boss');
  if (onPlat('boss') && bossBad) {
    push('acct-boss-login', 'boss', 'BOSS 登录态没接上',
      bossL.known
        ? ('采集器 ' + stampWhen(bossL.at) + ' 报的：BOSS 登录态失效——读不到新消息，招呼也发不出去。在平台窗口重新扫码后让采集器报一次 login.boss=true，这条会自己消失。')
        : 'BOSS 窗口里的登录态没了：读不到新消息，招呼也发不出去。到平台窗口重新扫码（或在采集器里报 login.boss=true），接上之后这条会自己消失。',
      bossL.known ? 'ingest' : 'local');
  } else if (onPlat('boss') && bossL.known && bossL.ok && bossL.stale) {
    push('stale-boss', 'boss', 'BOSS 上次报已登录 · ' + bossL.ageText + '前', staleNote(bossL), 'ingest', true);
  }
  if (onPlat('boss') && today('minimized')) {
    push('acct-boss-min', 'boss', '平台窗口被最小化，读不到新消息', '把 BOSS 窗口恢复显示就行，下一轮会自动重跑。', 'local');
  }
  // ② 58 / 智联：默认是「本地没接」；采集器报过 ok 就不再报这条（§72 Q3），报过但过期则降级（§73 R1）
  [['58', '58招聘'], ['zhaopin', '智联招聘']].forEach((pair) => {
    const id = pair[0];
    const label = pair[1];
    if (!onPlat(id)) return;
    const L = platLoginOf(id, dev);
    if (L.known && L.ok && !L.stale) return;
    if (L.known && !L.ok) {
      push('login-plat-' + id, id, label + ' 还没接登录态',
        ('采集器 ' + stampWhen(L.at) + ' 报的：' + label + ' 登录态失效——那边的招呼发不出去、消息也读不到。'),
        'ingest');
      return;
    }
    if (L.known && L.stale) {
      push('stale-' + id, id, label + ' 上次报已登录 · ' + L.ageText + '前', staleNote(L), 'ingest', true);
      return;
    }
    push('login-plat-' + id, id, label + ' 还没接登录态',
      ('本地版没接 ' + label + ' 的登录态：那边的招呼发不出去、消息也读不到。去 ' + label + ' 窗口扫码登录，或让采集器报 login.' + id + '。'),
      'local');
  });
  return out;
}
// 把上面两份聚合摊到岗位对象上：卡片直接拿 pending / humanWait / platWait 用
function posWaitFields(pid, rows, prows) {
  const r = (rows || {})[pid] || {};
  const q = (prows || {})[pid] || {};
  return {
    pending: r.pending || 0, humanWait: r.humanWait || 0, waitNames: r.names || [], waitIds: r.ids || [],
    platWait: q.n || 0, platTexts: q.texts || [],
  };
}

function minText(mins) {
  if (mins < 60) return `${mins} 分钟`;
  if (mins < 1440) return `${Math.floor(mins / 60)} 小时`;
  return `${Math.floor(mins / 1440)} 天`;
}

// 「先做哪件」：把队列里的事按该急的程度排一次，并且**每条都说出为什么**。
// 排序不是拍脑袋：基础分来自「这件事塌了会有多疼」，再按拖了多久加分。
// 只回答一个问题的排序：如果他今天只做一件，该做哪件。
// 「还有多久 / 已经过了多久」——只说到人能据此行动的程度：还有 3 小时、已经过了 2 天。
// 这个排序认钟点：同样是「下午 3 点的面试」，上午 10 点看是「还有 5 小时，先打电话」，
// 昨晚看是「明天再说」；一件事该排多前，取决于此刻离它多远。
function leftText(ms) {
  const h = ms / 3600000;
  if (h < 0) return '';
  if (h < 1) return `还有 ${Math.max(1, Math.round(h * 60))} 分钟`;
  if (h < 48) return `还有 ${Math.round(h)} 小时`;
  return `还有 ${Math.round(h / 24)} 天`;
}
function pastText(ms) {
  const h = Math.abs(ms) / 3600000;
  if (h < 1) return '刚过几分钟';
  if (h < 24) return `已经过了 ${Math.round(h)} 小时`;
  return `已经过了 ${Math.floor(h / 24)} 天`;
}
function clockOf(iso) {
  const d = new Date(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
function dayWord(iso) {
  const k = localDay(iso);
  if (k === dayKey()) return '今天';
  if (k === dayKey(new Date(Date.now() + 86400000))) return '明天';
  return '后天';
}

function agenda(limit = 5) {
  const now = Date.now();
  const touch = lastTouchIndex();
  const items = [];
  const push = (x) => { if (x) items.push(x); };

  (db.candidates || []).forEach((c) => {
    const pos = positionOf(c.positionId);
    const base = { candidateId: c.id, name: c.name, stage: c.stage, positionTitle: pos ? pos.title : '' };
    if ((c.stage === '已邀约' || c.stage === '已到面') && c.interviewAt) {
      const t = new Date(c.interviewAt).getTime();
      if (isNaN(t)) return;
      const hoursPast = (now - t) / 3600000;
      const hoursLeft = (t - now) / 3600000;
      if (t < now) {
        // 最硬的一条：不是「还没来」，而是「已经该有结果了」。每多一天更沉。
        // 每多一小时更沉；过了 3 天的（基本已经黄了）单独压一句更硬的
        const days = Math.floor(hoursPast / 24);
        push({ ...base, key: 'cand:' + c.id, kind: 'overdue', dueAt: c.interviewAt,
          score: 100 + Math.min(400, Math.max(0, hoursPast) * 1.25),
          why: `${stampWhen(c.interviewAt)} 的面试，${pastText(now - t)}，还挂着「${c.stage}」`
            + (days >= 3 ? '——这条基本凉了，要么约下一次，要么标清楚' : '') });
      } else if (hoursLeft <= 24) {
        // 3 小时之内陡增：再拖就来不及打电话了，这是唯一一类「过了点就没法补救」的事
        push({ ...base, key: 'cand:' + c.id, kind: 'interview', dueAt: c.interviewAt,
          score: 80 + (24 - hoursLeft) * 2 + (hoursLeft <= 3 ? 70 : 0),
          why: `${dayWord(c.interviewAt)} ${clockOf(c.interviewAt)} 的面试，${leftText(t - now)}，先打电话确认人会不会来` });
      } else if (hoursLeft <= 72) {
        push({ ...base, key: 'cand:' + c.id, kind: 'interview', dueAt: c.interviewAt,
          score: 30, why: `${dayWord(c.interviewAt)} ${clockOf(c.interviewAt)} 的面试，${leftText(t - now)}` });
      }
    } else if (c.stage === '已邀约') {
      push({ ...base, key: 'cand:' + c.id, kind: 'needtime', dueAt: '',
        score: 60, why: '已经答应了约面试，但时间还没定下来' });
    } else if (c.stage === '待入职') {
      const t = c.onboardAt ? new Date(c.onboardAt).getTime() : NaN;
      const leftDays = isNaN(t) ? null : Math.ceil((t - now) / 86400000);
      push({ ...base, key: 'cand:' + c.id, kind: 'onboard', dueAt: c.onboardAt || '',
        score: leftDays === null ? 45 : 55 + Math.max(0, 3 - leftDays) * 5,
        why: leftDays === null ? '说好要来报到，日期还没定'
          : (leftDays <= 0 ? `${clockOf(c.onboardAt || new Date().toISOString())} 该报到，今天到了没` : `${dayWord(c.onboardAt)} ${clockOf(c.onboardAt)} 报到，${leftText(t - now)}，把时间地点再核一遍`) });
    } else if (c.stage === '跟进中' || c.stage === '平台线索') {
      const last = touch.has(c.id) ? touch.get(c.id) : c.createdAt;
      const days = last ? Math.floor((now - new Date(last).getTime()) / 86400000) : 99;
      if (days >= 2) {
        push({ ...base, key: 'cand:' + c.id, kind: 'stale', dueAt: last ? new Date(last).toISOString() : '',
          score: 40 + Math.min(80, (days - 1) * 8),
          why: days >= 7 ? `${days} 天没联系了，再放基本就凉了` : `${days} 天没联系了` });
      }
    }
  });

  const list = items.sort((a, b) => b.score - a.score).slice(0, limit);
  const promise = openPromises();
  return {
    items: list,
    // 承诺不在这个队列里：它已经单独躺在最上面那条了，这里只提醒一句有几条
    promises: { count: promise.length, worstDays: promise.length ? promise[0].days : 0 },
    adopted: (db.agenda && db.agenda.order) ? { at: db.agenda.adoptedAt || '', keys: db.agenda.order } : null,
    at: new Date().toISOString(),
  };
}

function stateEarliest() {
  const days = [];
  (db.followups || []).forEach((f) => { const k = localDay(f.at); if (k) days.push(k); });
  (db.lostLog || []).forEach((l) => { const k = localDay(l.at); if (k) days.push(k); });
  (db.tasks || []).forEach((t) => { const k = localDay(t.handledAt); if (k) days.push(k); });
  ((db.stats && db.stats.trend) || []).forEach((x) => { if (x.d) days.push(x.d); });
  if (!days.length) return null;
  return days.sort()[0];
}

// 「比上一段多了还是少了」——只说事实，不给判断；上一段没数据覆盖时一个字都不说
function deltaBit(cur, prev, win) {
  if (!win.prev || !win.prev.covered) return '';
  const label = win.prev.label;
  if (prev === cur) return `（${label}也是 ${cur} 条）`;
  if (prev === 0) return `（${label}没有记录）`;
  const d = Math.abs(cur - prev);
  return `（${label} ${prev} 条，${cur > prev ? '多' : '少'}了 ${d} 条）`;
}

function briefIn(at, win) {
  if (!at) return false;
  const k = localDay(at);
  return !!k && k >= win.from && k <= win.to;
}

// 助手要先看懂问的是哪一段：「这周」和「近 7 天」是一句话，「这个月」是 30 天
function rangeOf(text) {
  const t = String(text || '');
  if (/近\s*30\s*天|30\s*天|这个月|本月|一个月/.test(t)) return 'month';
  if (/近\s*7\s*天|这周|本周|一周|七天|7\s*天/.test(t)) return 'week';
  if (/今天|今日/.test(t)) return 'today';
  return 'day';
}

function briefFor(range = 'day') {
  const win = briefWin(range);
  const yKey = win.to; // 兼容旧字段：区间的最后一天
  const yRows = (db.tasks || []).filter((t) => briefIn(t.handledAt, win));
  const pRows = win.prev ? (db.tasks || []).filter((t) => briefIn(t.handledAt, win.prev)) : [];
  const pLost = win.prev ? (db.lostLog || []).filter((l) => briefIn(l.at, win.prev)) : [];
  const hires = (db.candidates || [])
    .filter((c) => c.stage === '已入职' && briefIn(c.onboardAt, win))
    .map((c) => ({ candidateId: c.id, name: c.name, at: c.onboardAt || '' }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const pHires = win.prev ? (db.candidates || []).filter((c) => c.stage === '已入职' && briefIn(c.onboardAt, win.prev)) : [];
  const by = {};
  yRows.forEach((t) => { by[t.outcome || 'other'] = (by[t.outcome || 'other'] || 0) + 1; });
  const lostY = (db.lostLog || []).filter((l) => briefIn(l.at, win));
  const reasons = {};
  lostY.forEach((l) => { reasons[l.reason] = (reasons[l.reason] || 0) + 1; });
  const top = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0] || null;
  // 昨天走的人在库里待了多久：从建档到流失
  const cByIdBrief = new Map((db.candidates || []).map((c) => [c.id, c]));
  const yLostTenure = lostY.map((l) => {
    const c = cByIdBrief.get(l.candidateId);
    return { days: c ? daySpan(c.createdAt, l.at) : null };
  });

  const { distinct } = todayQueue();
  const now = Date.now();
  const cset = db.candidates || [];
  const interviews = cset.filter((c) => c.interviewAt && new Date(c.interviewAt).getTime() >= now && new Date(c.interviewAt).getTime() - now < 86400000);
  const overdue = cset.filter((c) => c.interviewAt && new Date(c.interviewAt).getTime() < now && !LOST_STAGES.includes(c.stage));
  // 面试时间过了还没确认的人：句子里只说个数，名单要能点开（页面上就能改期或确认结果）
  const late = overdue
    .slice()
    .sort((a, b) => new Date(a.interviewAt).getTime() - new Date(b.interviewAt).getTime())
    .slice(0, 20)
    .map((c) => ({
      candidateId: c.id,
      name: c.name,
      at: c.interviewAt || '',
      minutesLate: Math.max(0, Math.floor((now - new Date(c.interviewAt).getTime()) / 60000)),
    }));

  const parts = [];
  const acts = [
    ['invited', '邀约'], ['arrived', '到面'], ['pending_onboard', '待入职'], ['onboarded', '入职'],
    ['no_answer', '没接通'], ['invalid', '空号/错号'], ['following', '跟进中'],
  ];
  if (!yRows.length && !lostY.length) {
    parts.push(`${win.label}没有跟进记录`);
  } else {
    if (!yRows.length) parts.push(`${win.label}一条跟进都没做${deltaBit(0, pRows.length, win)}`);
    else {
      const done = acts.filter(([k]) => by[k]).map(([k, label]) => `${label} ${by[k]}`).join('、');
      parts.push(`${win.label}处理 ${yRows.length} 件${done ? '（' + done + '）' : ''}${deltaBit(yRows.length, pRows.length, win)}`);
    }
    if (lostY.length) parts.push(`流失 ${lostY.length} 人${lostBit(lostY.length, pLost.length, win)}${top ? `，最多是「${top[0]}」${top[1]} 人` : ''}${tenureBit(yLostTenure)}`);
    if (hires.length || pHires.length) parts.push(`入职 ${hires.length} 人${hireBit(hires.length, pHires.length, win)}`);
  }
  const todayBit = [];
  if (distinct.length) todayBit.push(`${distinct.length} 件待跟进`);
  if (interviews.length) todayBit.push(`${interviews.length} 个面试`);
  if (overdue.length) todayBit.push(`${overdue.length} 个面试时间已过还没确认`);
  parts.push(todayBit.length ? `今天 ${todayBit.join('、')}` : '今天没有待跟进');

  // 让这句话里的名字能点开：过时面试排前面，然后今天面试的
  const todo = []
    .concat(overdue.map((c) => ({ candidateId: c.id, name: c.name, kind: 'overdue', at: c.interviewAt || '' })))
    .concat(interviews.map((c) => ({ candidateId: c.id, name: c.name, kind: 'interview', at: c.interviewAt || '' })))
    .slice(0, 6);

  return {
    day: yKey,
    range: win.key,
    rangeLabel: win.label,
    note: win.note,
    text: parts.join('；') + '。',
    // 把这一句拆成几条，给「复制成周报」用——发到群里是要一条一行的，不是一大段
    lines: parts.slice(),
    from: win.from,
    to: win.to,
    scope: 'me',
    yesterday: { handled: yRows.length, prevHandled: pRows.length, prevCovered: !!(win.prev && win.prev.covered), by, lost: lostY.length, topReason: top ? top[0] : '', topCount: top ? top[1] : 0 },
    // 今日跟进页上原来那 5 块（§60.1 已从页面撤掉）里真正值钱的三类，收进这一条：
    // 面试逾期、今天该报到、对话卡住。助手页的「招乎停手等你」直接读这三个数，不再自己数。
    today: Object.assign(
      { remaining: distinct.length, interviews: interviews.length, overdue: overdue.length },
      (function () {
        const tk = dayKey();
        const onboardToday = (db.candidates || []).filter((c) => c.stage === '待入职' && c.onboardAt && dayKey(new Date(c.onboardAt)) === tk);
        const stuckQ = stuckQueue(500); // 返回 { total, list }，不是数组
        const stuckAll = stuckQ.list || [];
        return {
          onboard: onboardToday.length,
          onboardList: onboardToday.slice(0, 3).map((c) => ({ candidateId: c.id, name: c.name, at: c.onboardAt })),
          stuck: stuckQ.total || 0,
          stuckList: stuckAll.slice(0, 3).map((x) => ({ candidateId: x.candidateId, name: x.name, hours: x.hours, kind: x.kind })),
        };
      })(),
    ),
    late,
    todo,
    lostReasons: lostReasonRows(lostY),
    hires: hires.slice(0, 12),
    hirePrev: pHires.length,
    // 答应客户的事也要出现在「今天」这一页：它不在任务队列里，但它是最容易被忘的那类事
    promises: openPromises(),
  };
}

// 团队版日报：同一套口径推广到「成员集合」——昨天谁真的动过手，看跟进流水里的 by
function teamBriefFor(range = 'day') {
  const win = briefWin(range);
  const yKey = win.to; // 兼容旧字段：区间的最后一天
  const members = db.members || [];
  const names = members.map((m) => m.name);

  // 昨天：跟进流水按人计数（flow 记录自带 by，这是唯一能证明「谁动的手」的字段）
  const yFu = (db.followups || []).filter((f) => briefIn(f.at, win) && names.includes(f.by));
  const pFu = win.prev ? (db.followups || []).filter((f) => briefIn(f.at, win.prev) && names.includes(f.by)) : [];
  const pLost = win.prev ? (db.lostLog || []).filter((l) => briefIn(l.at, win.prev)) : [];
  const hires = (db.candidates || [])
    .filter((c) => c.stage === '已入职' && briefIn(c.onboardAt, win))
    .map((c) => ({ candidateId: c.id, name: c.name, at: c.onboardAt || '' }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const pHires = win.prev ? (db.candidates || []).filter((c) => c.stage === '已入职' && briefIn(c.onboardAt, win.prev)) : [];
  // 到面率：约了不等于到了。这一步漏掉最难发现——人没来，系统里还挂着「已邀约」
  const yIv = ivStats(db.candidates, win);
  const perMember = {};
  yFu.forEach((f) => { perMember[f.by] = (perMember[f.by] || 0) + 1; });
  const rank = Object.entries(perMember).sort((a, b) => b[1] - a[1]);
  const movers = rank.length;

  // 「少了 5 条」是谁少的：把上一个同长区间按人拆开，再和当期相减。
  // 只在上一区间确有数据（covered）时才算——否则那不是「谁少做了」，是那会儿还没系统
  const pPer = {};
  pFu.forEach((f) => { pPer[f.by] = (pPer[f.by] || 0) + 1; });
  const drops = (win.prev && win.prev.covered)
    ? members.map((m) => ({ name: m.name, cur: perMember[m.name] || 0, prev: pPer[m.name] || 0 }))
      .filter((x) => x.prev > x.cur)
      .sort((x, y) => (y.prev - y.cur) - (x.prev - x.cur))
    : [];
  // 一个人扛下大半降幅就只点他一个；两个人分摊才并列，不然「主要是 4 个人」等于没说
  const dropWho = (() => {
    const totalDrop = pFu.length - yFu.length;
    if (!drops.length || totalDrop <= 0) return '';
    const first = drops[0];
    const second = drops[1];
    const one = `${first.name}（${first.prev} 条 → ${first.cur} 条）`;
    if (second && (second.prev - second.cur) * 2 >= totalDrop) {
      return `，主要是${first.name}（${first.prev} 条 → ${first.cur} 条）和${second.name}（${second.prev} 条 → ${second.cur} 条）`;
    }
    // 只有一个人掉下来时说「就是」而不是「主要是」：就他一个，没什么主要次要
    return `${drops.length === 1 ? '，就是' : '，主要是'}${one}`;
  })();

  // 昨天流失：lostLog 上没记人，按候选人现在的负责人归到成员
  const cById = new Map((db.candidates || []).map((c) => [c.id, c]));
  const yLost = (db.lostLog || []).filter((l) => briefIn(l.at, win));
  // 按「客户 / 厂区」分开算一份：驻厂主管常同时管几个厂，发给客户或上级时要分开讲。
  // 用客户名而不是岗位标题——「月薪6500包装员 无重活 带薪培训」发到群里像广告。
  // 同一客户下可能挂两个岗位，这里按客户合并；没动静的客户不占行。
  const posOfCand = (cid) => {
    const c = cById.get(cid);
    return c && c.positionId ? c.positionId : '';
  };
  const gMap = new Map();
  const gTouch = (pid) => {
    if (!pid) return null;
    const p = positionOf(pid);
    if (!p) return null;
    const label = String(p.customer || '').trim() || p.title;
    if (!gMap.has(label)) gMap.set(label, { key: label, label, flow: 0, lost: 0, hires: 0, missed: 0 });
    return gMap.get(label);
  };
  yFu.forEach((f) => { const g = gTouch(posOfCand(f.candidateId)); if (g) g.flow += 1; });
  yLost.forEach((l) => { const g = gTouch(l.positionId || posOfCand(l.candidateId)); if (g) g.lost += 1; });
  hires.forEach((h) => { const g = gTouch(posOfCand(h.candidateId)); if (g) g.hires += 1; });
  yIv.missedList.forEach((m) => { const g = gTouch(posOfCand(m.candidateId)); if (g) g.missed += 1; });
  const groups = Array.from(gMap.values())
    .sort((a, b) => (b.flow + b.lost + b.hires + b.missed) - (a.flow + a.lost + a.hires + a.missed));

  // 对客户答应过、还没做的事：跟着客户走，下周的周报还会把它带出来。
  // 周报如果只写「这周发生了什么」，答应的事就会在换周时蒸发。
  const promises = openPromises();


  const reasons = {};
  yLost.forEach((l) => { reasons[l.reason] = (reasons[l.reason] || 0) + 1; });
  const top = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0] || null;
  const lostByMember = {};
  yLost.forEach((l) => {
    const c = cById.get(l.candidateId);
    const who = c && names.includes(c.owner) ? c.owner : '';
    if (who) lostByMember[who] = (lostByMember[who] || 0) + 1;
  });
  // 昨天走的人集中在哪个岗位：原因说明「为什么走」，岗位说明「哪儿的问题」——两句合起来才是可改的东西
  const lostByPos = {};
  yLost.forEach((l) => {
    const c = cById.get(l.candidateId);
    if (!c || !c.positionId) return; // 归不到岗位的不瞎归，句子里也就不提
    const pos = positionOf(c.positionId);
    if (!pos) return;
    if (!lostByPos[pos.id]) lostByPos[pos.id] = { positionId: pos.id, title: pos.title || pos.name || '未命名岗位', count: 0 };
    lostByPos[pos.id].count += 1;
  });
  // 昨天走的人在库里待了多久：同样是「年龄不合适 2 人」，当天掉的和跟了一周才掉的是两种病
  const yLostTenure = yLost.map((l) => {
    const c = cById.get(l.candidateId);
    return { days: c ? daySpan(c.createdAt, l.at) : null };
  });
  const lostPositions = Object.keys(lostByPos)
    .map((k) => lostByPos[k])
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
  // 昨天走的那几个人：谁、为什么走、原来在跟哪个岗位——句子里只说数量，名单要能点开
  const lostPeople = yLost
    .slice()
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, 20)
    .map((l) => {
      const c = cById.get(l.candidateId);
      return {
        candidateId: l.candidateId,
        name: l.name || (c && c.name) || '（未知）',
        reason: l.reason || '没写原因',
        at: l.at || '',
        owner: c && names.includes(c.owner) ? c.owner : '',
        positionTitle: c ? (positionOf(c.positionId) || {}).title || '' : '',
        positionId: (c && c.positionId) || '',
        gone: !c, // 候选人已被删，只剩这条流失记录——前端不装成可点
      };
    });

  const lostReasons = lostReasonRows(yLost);

  // 今天：组里还在跟的候选人 + 面试安排
  const now = Date.now();
  // 「在跟」= 还在流程里的人：流失/不合适 已经结束，已入职 也已经闭环
  // （已入职的人如果还留在「在跟」里，面试时间过了会被当成「待确认」，那是错的）
  const mine = (db.candidates || []).filter((c) => names.includes(c.owner) && !LOST_STAGES.includes(c.stage) && c.stage !== '已入职');
  const interviews = mine.filter((c) => c.interviewAt && new Date(c.interviewAt).getTime() >= now && new Date(c.interviewAt).getTime() - now < 86400000);
  const overdue = mine.filter((c) => c.interviewAt && new Date(c.interviewAt).getTime() < now);
  // 组里面试时间过了还没确认的人：同上，名单要能点开
  const late = overdue
    .slice()
    .sort((a, b) => new Date(a.interviewAt).getTime() - new Date(b.interviewAt).getTime())
    .slice(0, 20)
    .map((c) => ({
      candidateId: c.id,
      name: c.name,
      at: c.interviewAt || '',
      owner: names.includes(c.owner) ? c.owner : '',
      minutesLate: Math.max(0, Math.floor((now - new Date(c.interviewAt).getTime()) / 60000)),
    }));

  // 昨天一条跟进都没记的人：名单要能点开，看是「名下没活」还是「有活没动手」
  const idle = members
    .filter((m) => !perMember[m.name])
    .map((m) => {
      const cs = mine.filter((c) => c.owner === m.name);
      return {
        name: m.name,
        role: m.role || '',
        following: cs.length,
        candidates: cs.slice(0, 20).map((c) => ({ id: c.id, name: c.name, stage: c.stage, phone: c.phone || '', age: c.age || 0 })),
      };
    });

  // 「多久没联系」：口径同 lastTouchIndex()——候选人记的 lastContactAt、跟进流水、聊天消息取最晚
  // （只有 followups 会漏掉「只在聊天里回过话」的人；不看 lastContactAt 会和今日跟进队列对不上）
  const lastMs = lastTouchIndex();

  // 「静了」：已经在流程里却太久没有任何动作的人。
  // 阈值按阶段区分——三种「静」不是一回事：
  //   已邀约/已到面：面约好了，两天没动静就该问一句，三天算事故
  //   跟进中：正常节奏就是两三天看一眼
  //   待入职：报到前本来就安静，报到日之前催到人才是错
  // 已经在「待确认」（面试时间过了）里的不再重复报，那条比这条更急
  const STALE_DAYS_BY_STAGE = { 已邀约: 2, 已到面: 2, 跟进中: 3, 待入职: 5 };
  const staleDaysFor = (st) => STALE_DAYS_BY_STAGE[st] || 3;
  const lateIds = new Set(late.map((x) => x.candidateId));
  const stale = mine
    .filter((c) => STALE_DAYS_BY_STAGE[c.stage] && !lateIds.has(c.id)
      && (!lastMs.has(c.id) || now - lastMs.get(c.id) >= staleDaysFor(c.stage) * 86400000))
    // 排最静的在前：按「超出自己阶段阈值的倍数」排，这样 2 天阈值的 4 天
    // 和 5 天阈值的 10 天都是「超了两倍」，谁更该看一目了然
    .sort((a, b) => {
      const ra = lastMs.has(a.id) ? (now - lastMs.get(a.id)) / (staleDaysFor(a.stage) * 86400000) : 999;
      const rb = lastMs.has(b.id) ? (now - lastMs.get(b.id)) / (staleDaysFor(b.stage) * 86400000) : 999;
      return rb - ra;
    })
    .slice(0, 20)
    .map((c) => ({
      candidateId: c.id,
      name: c.name,
      stage: c.stage,
      owner: names.includes(c.owner) ? c.owner : (c.owner || ''),
      // 库里一条记录都没有时不能说「N 天前」——只能说没记录，所以 idleDays 给 null
      idleDays: lastMs.has(c.id) ? Math.floor((now - lastMs.get(c.id)) / 86400000) : null,
      // 该阶段「几天算静」，前端用它说清楚为什么这个人上榜
      staleDays: staleDaysFor(c.stage),
    }));

  // 组里在跟的人：句子里的「N 个在跟」要能点开，看这 N 个到底是谁、卡在哪一步
  // 排序：先按阶段（越靠后越该动）；同一阶段里有面试时间的按时间早的在前，
  // 没有面试时间的按「多久没联系」排，静得久的在前（从没联系过的排最前）
  const stageRank = (st) => {
    const i = ['已邀约', '已到面', '待入职', '跟进中', '平台线索', '人才库'].indexOf(st);
    return i < 0 ? 99 : i;
  };
  const mineSorted = mine.slice().sort((a, b) => {
    const d = stageRank(a.stage) - stageRank(b.stage);
    if (d) return d;
    const ia = a.interviewAt ? new Date(a.interviewAt).getTime() : null;
    const ib = b.interviewAt ? new Date(b.interviewAt).getTime() : null;
    if (ia && ib && ia !== ib) return ia - ib;
    if (ia && !ib) return -1;
    if (!ia && ib) return 1;
    return (lastMs.get(a.id) || 0) - (lastMs.get(b.id) || 0);
  });
  const followingList = mineSorted.slice(0, 60).map((c) => ({
    id: c.id,
    name: c.name,
    stage: c.stage,
    phone: c.phone || '',
    age: c.age || 0,
    owner: names.includes(c.owner) ? c.owner : (c.owner || ''),
    at: c.interviewAt || '',
    last: lastMs.has(c.id) ? new Date(lastMs.get(c.id)).toISOString() : '',
    idleMinutes: lastMs.has(c.id) ? Math.max(0, Math.floor((now - lastMs.get(c.id)) / 60000)) : null,
  }));

  const parts = [];
  if (!yFu.length && !yLost.length) {
    parts.push(`组里${win.label}没有跟进记录（${members.length} 个人）`);
  } else {
    if (!yFu.length) {
      // 两个括号挨着写很难读：「（4 个人）（前一天 2 条）」→ 合成一个
      const db2 = deltaBit(0, pFu.length, win);
      parts.push(`组里${win.label}一条跟进都没做${db2 ? `（${members.length} 个人，${db2.slice(1, -1)}）` : `（${members.length} 个人）`}${dropWho}`);
    }
    else {
      const head = rank[0];
      // 两个括号挨着写很难读：「（某人 4 条最多）（上一个 7 天 9 条）」→ 合成一个
      const db3 = deltaBit(yFu.length, pFu.length, win);
      const inner3 = [head ? `${head[0]} ${head[1]} 条最多` : '', db3.slice(1, -1)].filter(Boolean).join('，');
      parts.push(`组里${win.label}跟进了 ${yFu.length} 条，${members.length} 个人里 ${movers} 个人动手${inner3 ? `（${inner3}）` : ''}${dropWho}`);
    }
    if (yLost.length) {
      // 「其中 N 人在哪个岗位」只在能归到岗位、且不止一个人时加：
      // 一个人走了说「集中在某岗位」是把个案当规律；归不到岗位的（人已不在库里）也不硬安一个岗位
      const lp = lostPositions[0];
      const posBit = lp && lp.count >= 2 ? `，其中 ${lp.count} 人在「${lp.title}」` : '';
      parts.push(`流失 ${yLost.length} 人${lostBit(yLost.length, pLost.length, win)}${top ? `，最多是「${top[0]}」${top[1]} 人` : ''}${tenureBit(yLostTenure)}${posBit}`);
    }
    // 入职那半句：一个人都没入职也可能是有意义的信息（上一段入了几个人、这周 0 个），
    // 所以两边都为 0 时才整句不写
    if (hires.length || pHires.length) {
      parts.push(`入职 ${hires.length} 人${hireBit(hires.length, pHires.length, win)}`);
    }
    if (yIv.due) parts.push(ivBit(yIv));
    if (movers > 0 && idle.length) parts.push(`另外 ${idle.length} 个人${win.label}没动手：${idle.map((m) => m.name).join('、')}`);
  }
  const todayBit = [];
  if (mine.length) todayBit.push(`${mine.length} 个在跟`);
  if (interviews.length) todayBit.push(`${interviews.length} 个面试`);
  if (overdue.length) todayBit.push(`${overdue.length} 个面试时间已过还没确认`);
  parts.push(todayBit.length ? `今天组里 ${todayBit.join('、')}` : '今天组里没有在跟的人');
  if (stale.length) {
    // 阈值按阶段不同，所以不能说「N 天以上」——说「超过了该跟的天数」，并把阶段一起写出来，
    // 否则同一个「4 天前」，用户不知道它算不算静
    parts.push(`另外 ${stale.length} 个人超过了该跟的天数没动静：${stale.map((x) => x.idleDays === null ? `${x.name}（${x.stage}，库里没记录）` : `${x.name}（${x.stage}，${x.idleDays} 天前）`).join('、')}`);
  }

  const todo = []
    .concat(overdue.map((c) => ({ candidateId: c.id, name: c.name, kind: 'overdue', at: c.interviewAt || '' })))
    .concat(interviews.map((c) => ({ candidateId: c.id, name: c.name, kind: 'interview', at: c.interviewAt || '' })))
    .slice(0, 6);

  return {
    day: yKey,
    range: win.key,
    rangeLabel: win.label,
    note: win.note,
    text: parts.join('；') + '。',
    lines: parts.slice(),
    from: win.from,
    to: win.to,
    scope: 'team',
    groups,
    promises,
    iv: { due: yIv.due, arrived: yIv.arrived, missed: yIv.missed, cold: yIv.cold, missedList: yIv.missedList },
    yesterday: { flow: yFu.length, prevFlow: pFu.length, lostPrev: pLost.length, prevCovered: !!(win.prev && win.prev.covered), drops: drops.slice(0, 4), movers, rank: rank.map(([name, n]) => ({ name, n })), lost: yLost.length, lostByMember, topReason: top ? top[0] : '', topCount: top ? top[1] : 0 },
    today: { following: mine.length, interviews: interviews.length, overdue: overdue.length },
    idle,
    lost: lostPeople,
    lostReasons,
    lostPositions,
    hires: hires.slice(0, 12),
    hirePrev: pHires.length,
    late,
    stale,
    following: { total: mine.length, shown: followingList.length, list: followingList },
    todo,
  };
}

// 新手引导：只在新机器上出现一次，教三件事——设岗位、开托管、看今日跟进。
// 每一步都拿真实数据判断，不是点了按钮就算完成（否则引导教的是「点我」，不是「做完」）。
function onboardState() {
  const o = (db.onboard = db.onboard || { done: false, at: null });
  const posReady = (db.positions || []).filter((p) => (p.status || '招聘中') !== '已结束').length;
  const hosted = Object.values((db.hosting && db.hosting.items) || {})
    .filter((h) => ['running', 'on'].includes(h.state)).length;
  const touched = (db.followups || []).length + (db.tasks || []).filter((t) => t.handledAt).length;
  const steps = [
    { key: 'position', title: '先建一个岗位', done: posReady > 0, hint: posReady > 0 ? `已经有 ${posReady} 个在招岗位` : '岗位管理 → 新建岗位（客户、薪资、要求）', act: 'go-positions', btn: '去建岗位' },
    { key: 'hosting', title: '把托管开起来', done: hosted > 0, hint: hosted > 0 ? `${hosted} 个岗位在自动招人` : '打开托管后，上班时段它会按节奏自己打招呼、自己回话', act: 'go-positions', btn: '去开托管' },
    { key: 'today', title: '每天从这里开始', done: touched > 0, hint: touched > 0 ? '已经有跟进记录' : '今日跟进 = 今天该联系谁、谁该回一句，做完点右侧的结果按钮', act: 'onboard-close', btn: '知道了，开始干活' },
  ];
  return { done: !!o.done, at: o.at, steps, ready: steps.every((x) => x.done) };
}

// 给前端的「当前用户」：团队模式叠加登录人身份到共享工作区资料上，
// 这样顶栏署名 / 个人中心显示的是登录人，公司名 / 微信号槽位仍是团队共享配置。
function bootUser() {
  if (!TEAM_MODE) return db.user;
  const u = currentUser();
  if (!u) return db.user;
  return Object.assign({}, db.user, {
    id: u.id,
    name: u.name,
    displayName: u.displayName || u.name,
    employeeNo: u.employeeNo || '',
    email: u.email,
    phone: u.phone || '',
    role: ROLE_LABEL[u.role] || u.role,
    teamRole: u.role,
  });
}

// 团队模式只读成员：GET 也不得触发写库副作用（写操作由 admin/editor 或后台 tick 完成）
function viewerReadOnly() {
  if (!TEAM_MODE) return false;
  const u = currentUser();
  return !!(u && u.role === ROLE_VIEWER);
}

function bootstrap() {
  if (!viewerReadOnly()) syncDueTasks();
  // 前端要说出「本地只留最近多少条」，所以把上限一起发下去
  const retention = { messages: MSG_KEEP, followups: FU_KEEP };
  const { queue, distinct, done, pushedTomorrow } = todayQueue();
  const counts = {
    due: distinct.filter(t => t.group === '待跟进').length,
    platform: distinct.filter(t => t.group === '平台线索').length,
    bind: distinct.filter(t => t.group === '岗位绑定').length,
    following: distinct.filter(t => t.stage === '跟进中').length,
    invited: distinct.filter(t => t.stage === '已邀约').length,
    arrived: distinct.filter(t => t.stage === '已到面').length,
    pendingOnboard: distinct.filter(t => t.stage === '待入职').length,
    onboarded: distinct.filter(t => t.stage === '已入职').length,
  };
  const hostedQueue = queue.filter((t) => t.fromHosting);
  const waitRows = posWait();
  const platRows = posPlat();
  return {
    user: bootUser(),
    day: db.day,
    counts,
    queue,
    done,
    pushedTomorrow,
    remaining: distinct.length,
    estMinutes: Math.max(1, Math.round(distinct.length * TOTAL_EST_MIN)),
    brief: briefFor(),
    onboard: onboardState(),
    agenda: agenda(),
    stuck: stuckQueue(),
    // §90 #3：全站异常横幅的初始状态，后续由 /api/browser/alert 轮询刷新
    browserAlert: browserAlert(),
    hostingToday: {
      leads: hostedQueue.length,
      opened: Object.keys((db.hosting && db.hosting.items) || {}).filter((k) => db.hosting.items[k].on).length,
    },
    caps: (() => {
      const c = leadCaps();
      return {
        wechat: { used: c.wechat.used, cap: c.wechat.cap, left: c.wechat.left, window: c.wechat.window, open: c.wechat.open, enabled: c.wechat.enabled, interval: c.wechat.interval },
        call: { used: c.call.used, cap: c.call.cap, left: c.call.left },
      };
    })(),
    // §81 Y1：设置 → 招聘 那句「平台读到 N 个」读的是采集器报上来的额度，首屏就要有，不然要么空白要么得先点一次
    // §28 A：设置弹窗直接读 bootstrap.settings，所以诊断也随它一起下发，开抽屉就能看到。
    settings: { ...withLineStats(db.settings), platCaps: platCapsState(), readiness: leadsReadiness() },
    retention,
    positions: db.positions.map(p => ({
      ...p,
      // 只数还在流程里的人：已经标成「不合适 / 流失」的移到「历史流失」，
    // 否则卡片说 14 个在跟、点进去只有 11 个，两个数互相打脸。
    candidates: db.candidates.filter(c => c.positionId === p.id && !LOST_STAGES.includes(c.stage)).length,
    // 「面试中」也改成按候选人算：约上了、还没出结果的（已邀约 / 已到面）。
    // 原来这个是种子里的静态数字，会出现「在跟 0 人 · 面试中 3 人」这种自相矛盾的卡片。
    interviewing: db.candidates.filter(c => c.positionId === p.id && (c.stage === '已邀约' || c.stage === '已到面')).length,
      platformsLabel: (p.platforms || []).map(x => PLATFORM_LABEL[x] || x),
      // 岗位卡片上直接标「最近 7 天流失 N 人 · 主要是 X」，不点进去也能横向比哪个岗位在漏人
      lost7: positionLost(p.id).recent7,
      // §67 L4：停招时被关掉的托管留着一份原样，恢复招聘后卡片上问一句「按原样接回吗」
      resumeOffer: (() => {
        const off = posResumeStore()[p.id];
        if (!off) return null;
        const it = (hostingStore().items || {})[p.id];
        if (it && it.on) return null;
        if (p.status !== '招聘中') return null;
        return off;
      })(),
      ...posWaitFields(p.id, waitRows, platRows),
    })),
    // §81 Y3：顶栏消息图标要显示未读，先把总未读带出来（同一口径：候选人身上的 unread 之和）
    wechat: { slot: db.user.wechatSlot, bound: false, unread: db.candidates.reduce((a, c) => a + (c.unread || 0), 0) },
  };
}

/* ------------------------------------------------------------------
   数据统计：全部从真实数据算出来，不再有写死的数字
   —— 「今日招呼」= 托管今天打出去的量；「联系方式 / 回复 / 入职」都从
      候选人、消息、任务里数出来，所以个人数据、团队数据和托管永远对得上。
   ------------------------------------------------------------------ */
function localDay(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? String(iso).slice(0, 10) : dayKey(d);
}

function isToday(iso, today = dayKey()) {
  return localDay(iso) === today;
}

// range: day | week | month —— 返回日期窗口（含首尾），label 给界面用
function rangeWindow(range, opts) {
  // 团队数据有两套区间口径：团队概览用自然周/自然月（本周、本月 11-01 ~ 11-23），
  // 账户人效用「近 N 天」+ 自选起止。两套都从这里出，避免同一页两个 window 不同源。
  const o = opts || {};
  if (range === "custom" && o.from && o.to) {
    const from = String(o.from).slice(0, 10);
    const to = String(o.to).slice(0, 10);
    const days = Math.max(1, Math.round((Date.parse(to + "T00:00:00") - Date.parse(from + "T00:00:00")) / 86400000) + 1);
    return { key: "custom", days, from, to, label: from + " ~ " + to };
  }
  if (range === "thisweek" || range === "thismonth") {
    const now = new Date();
    let from;
    if (range === "thisweek") {
      const dow = (now.getDay() + 6) % 7; // 周一=0
      from = dayKey(new Date(now.getTime() - dow * 86400000));
    } else {
      from = dayKey(new Date(now.getTime())).slice(0, 8) + "01";
    }
    const to = dayKey();
    const days = Math.max(1, Math.round((Date.parse(to + "T00:00:00") - Date.parse(from + "T00:00:00")) / 86400000) + 1);
    return { key: range, days, from, to, label: range === "thisweek" ? "本周" : "本月" };
  }
  if (range === "quarter") {
    const to = dayKey();
    const from = dayKey(new Date(Date.now() - 89 * 86400000));
    return { key: "quarter", days: 90, from, to, label: "近 90 天" };
  }
  const r = range === "week" || range === "month" || range === "yesterday" ? range : "day";
  const days = r === "week" ? 7 : r === "month" ? 30 : 1;
  const to = r === "yesterday" ? dayKey(new Date(Date.now() - 86400000)) : dayKey();
  const from = r === "yesterday" ? to : dayKey(new Date(Date.now() - (days - 1) * 86400000));
  const label = r === "yesterday" ? "昨天" : days === 1 ? "今天" : days === 7 ? "近 7 天" : "近 30 天";
  return { key: r, days, from, to, label };
}

function inWin(iso, win) {
  const k = localDay(iso);
  return k >= win.from && k <= win.to;
}

function computeStats(today = dayKey(), win0 = rangeWindow('day')) {
  const h = hostingStore();
  const items = h.items || {};
  const cands = db.candidates || [];
  const msgs = db.messages || [];
  const win = { ...win0 };
  // 历史只存了 16 天：窗口比数据还早时，按实际有的天数算，并把这件事说清楚
  const all = db.stats.trend || [];
  const earliest = all.length ? all[0].d : null;
  if (earliest && win.from < earliest) {
    const covered = all.filter((x) => x.d <= win.to).length;
    win.from = earliest;
    win.note = `历史只留了 ${covered} 天数据，${win0.label}按这 ${covered} 天算`;
  }
  const trend = all.filter((x) => x.d >= win.from && x.d <= win.to);

  // 招呼：历史按天汇总（trend），今天用托管实时计数覆盖掉种子里的占位
  const liveGreets = Object.keys(items).reduce((a, k) => a + (items[k].used || 0), 0);
  // 「拿到联系方式」只认 contactAt（真的从候选人手里换到的时刻），不是「平台简历里带了号」
  const liveContacts = cands.filter((c) => isToday(c.contactAt, today)).length;
  const liveOnboarded = cands.filter((c) => isToday(c.onboardAt, today)).length;
  const past = trend.filter((x) => x.d < today);
  const greets = past.reduce((a, x) => a + (x.g || 0), 0) + liveGreets;
  const contactsN = past.reduce((a, x) => a + (x.c || 0), 0) + liveContacts;
  const onboardedN = past.reduce((a, x) => a + (x.o || 0), 0) + liveOnboarded;

  const repliedSet = new Set(msgs.filter((m) => m.role === 'candidate').map((m) => m.candidateId));
  const chattingSet = new Set(msgs.map((m) => m.candidateId));
  const leadsInWin = cands.filter((c) => inWin(c.createdAt, win));
  // 窗口内真正换到联系方式的人（contactAt 落在窗口里），与「新进线索里有号」无关
  const contactsInWin = cands.filter((c) => c.contactAt && inWin(c.contactAt, win));
  const contactsWechatWin = contactsInWin.filter((c) => c.contactVia === 'wechat');
  const contactsPhoneWin = contactsInWin.filter((c) => c.contactVia !== 'wechat');
  const wechatInWin = leadsInWin.filter((c) => c.wechat);
  // 主动来聊 = 窗口内主动投递（source 岗位投递）的候选人；复聊口径本地无可靠字段，先留空由前端标注
  const inboundWin = leadsInWin.filter((c) => c.source === '岗位投递');
  // 托管真的打出去招呼的人（窗口内新进来的、fromHosting 的线索）：对账表「我打招呼」按平台拆就靠它
  const hostedInWin = leadsInWin.filter((c) => c.fromHosting);
  const repliedWinSet = new Set(msgs.filter((m) => m.role === 'candidate' && inWin(m.at, win)).map((m) => m.candidateId));
  // §83 D2：复聊口径——同一候选人窗口内的第 2 条及以后「AI 主动消息」算复聊（第 1 条是首次招呼）。
  // 本地没有平台侧「复聊」事件表，所以按消息序列判定：只看 role=ai（他自己发的不算）、按时间排序、序号 ≥2 且在窗口内。
  const aiByCand = new Map();
  msgs.filter((m) => m.role === 'ai').sort((a, b) => new Date(a.at) - new Date(b.at))
    .forEach((m) => { const arr = aiByCand.get(m.candidateId) || []; arr.push(m); aiByCand.set(m.candidateId, arr); });
  let rechatN = 0;
  const rechatSet = new Set();
  aiByCand.forEach((arr, cid) => {
    arr.forEach((m, i) => { if (i >= 1 && inWin(m.at, win)) { rechatN += 1; rechatSet.add(cid); } });
  });
  const reached = (c) => c.stage === '已到面' || c.stage === '待入职' || c.stage === '已入职';

  // 各平台按「在库线索」口径算（累计），窗口内新增单独标出来，避免满屏 0
  const platformRows = ['boss', '58', 'liepin', 'zhaopin'].map((id) => {
    const name = PLATFORM_LABEL[id] || id;
    const mine = cands.filter((c) => c.platform === id);
    return {
      id, name,
      posts: (db.positions || []).filter((p) => p.status === '招聘中' && (p.platforms || []).includes(id)).length,
      greets: mine.length,
      newIn: leadsInWin.filter((c) => c.platform === id).length,
      replies: mine.filter((c) => repliedSet.has(c.id)).length,
      contacts: mine.filter((c) => c.contactAt).length,
    };
  });

  // 漏斗按「在库候选人」的生命周期算，天然单调：
  // 触达 ≥ 回过话 ≥ 拿到联系方式（聊上了才算拿到）≥ 到面 ≥ 入职
  const talked = cands.filter((c) => repliedSet.has(c.id));
  const contactTalked = talked.filter((c) => c.contactAt).length;
  const interviewedN = cands.filter(reached).length;
  // 到面不跟「联系方式」比大小：拿到号的人不一定来面试，见面的人一定拿到过号——
  // 以前用 Math.max(contactTalked, interviewedN) 强行凑单调，结果 22 个「到面」是编出来的数。
  const funnel = {
    reach: cands.length,
    replied: talked.length,
    contact: contactTalked,
    interviewed: interviewedN,
    onboarded: cands.filter((c) => c.stage === '已入职').length,
  };

  // 流失原因：窗口内离开漏斗的人（流水 lostLog + 候选人身上标了 lostAt 的），按原因聚合
  const lostAll = (db.lostLog || []).slice();
  cands.forEach((c) => {
    if (c.lostReason && c.lostAt && !lostAll.some((x) => x.candidateId === c.id)) {
      lostAll.push({ id: 'cand-' + c.id, candidateId: c.id, name: c.name, positionId: c.positionId, reason: c.lostReason, at: c.lostAt });
    }
  });
  const lostInWin = lostAll.filter((x) => inWin(x.at, win));
  const lostReasons = {};
  lostInWin.forEach((x) => { lostReasons[x.reason] = (lostReasons[x.reason] || 0) + 1; });
  const lostList = Object.entries(lostReasons).sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => ({ reason, count }));

  return {
    today, win,
    greets, contactsN, onboardedN,
    leadsInWin, contactsInWin, contactsWechatWin, contactsPhoneWin, wechatInWin, inboundWin, hostedInWin,
    rechat: rechatN, rechatPeople: rechatSet.size,
    repliedWin: repliedWinSet,
    chattingSet, repliedSet, platformRows, funnel, trend,
    lostReasons, lostList, lostTotal: lostInWin.length,
  };
}

function advices(st) {
  const h = hostingStore();
  const items = h.items || {};
  const positions = db.positions || [];
  const win = st.win || rangeWindow('day');
  const openPos = positions.filter((p) => items[p.id] && items[p.id].on);
  const capped = openPos.filter((p) => (items[p.id].used || 0) >= (items[p.id].greetPerDay || 30));
  const closed = positions.filter((p) => p.status === '招聘中' && !(items[p.id] && items[p.id].on));
  const out = [];
  if (st.greets > 0) {
    const conv = st.greets ? Math.round((st.contactsN / st.greets) * 100) : 0;
    out.push({
      level: 'good',
      text: win.days === 1
        ? `今天托管打了 ${st.greets} 个招呼，${st.leadsInWin.length} 条线索进了今日跟进，${st.contactsN} 条拿到了联系方式。`
        : `${win.label}托管打了 ${st.greets} 个招呼，拿到 ${st.contactsN} 个联系方式（转化 ${conv}%），其中 ${st.leadsInWin.length} 条是这期间新进的线索。`,
    });
  } else {
    out.push({ level: 'warn', text: `${win.label}还没有托管产出：到「岗位管理」打开自动招人，或者点一次「打一轮」。` });
  }
  if (capped.length) {
    out.push({
      level: 'tip',
      text: `「${capped.map((p) => p.title.slice(0, 6)).join('、')}」今天的额度已经打满，明天到点会自己继续；想多要量就调高这个岗位的「每岗每天」。`,
    });
  } else if (closed.length) {
    out.push({
      level: 'tip',
      text: `还有 ${closed.length} 个在招岗位没开自动招人：${closed.map((p) => p.title.slice(0, 10)).join('、')}。`,
    });
  } else {
    out.push({ level: 'good', text: '所有在招岗位都在自动招人，按上班时段自己跑，跑满当天的额度就停。' });
  }
  return out;
}

/* 助手页顶部三卡：对齐原版「收获简历数 / 获取电话量 / 获取微信量」
   ——当日值 + 过去 7 个完整自然日的日均 + 今日/日均双条 + 与日均的涨跌。
   本地口径：简历=当日新进线索数，电话=当日新进且已有电话，微信=当日新进且已加微信。 */
function asstCards() {
  const days = [];
  for (let i = 7; i >= 0; i--) days.push(dayKey(new Date(Date.now() - i * 86400000)));
  const rows = days.map((d) => {
    const cs = (db.candidates || []).filter((c) => c.createdAt && String(c.createdAt).slice(0, 10) === d);
    // 电话/微信都只认 contactAt（真的换到的时刻），不是简历里本来就带的号
    return {
      d,
      resume: cs.length,
      phone: cs.filter((c) => c.contactAt && c.contactVia !== 'wechat').length,
      wx: cs.filter((c) => c.contactAt && c.contactVia === 'wechat').length,
    };
  });
  const cur0 = rows[rows.length - 1] || { resume: 0, phone: 0, wx: 0 };
  const past = rows.slice(0, 7);
  const mk = (key, label, unit, note) => {
    const sum = past.reduce((a, x) => a + (x[key] || 0), 0);
    const avg = past.length ? sum / past.length : 0;
    const cur = cur0[key] || 0;
    const scale = Math.max(1, cur, avg, ...past.map((x) => x[key] || 0));
    return {
      key, label, unit, note, cur,
      avg: Number(avg.toFixed(1)),
      avgText: avg >= 10 ? String(Math.round(avg)) : avg.toFixed(1),
      pct: avg > 0 ? Number((((cur - avg) / avg) * 100).toFixed(1)) : null,
      todayPct: Math.max(cur > 0 ? 4 : 0, Math.round((cur / scale) * 100)),
      avgPct: Math.max(avg > 0 ? 4 : 0, Math.round((avg / scale) * 100)),
    };
  };
  return [
    mk('resume', '收获简历数', '份', '当日新进线索'),
    mk('phone', '获取电话量', '人', '当日换到电话'),
    mk('wx', '获取微信量', '人', '当日换到微信'),
  ];
}

function statsPersonal(range, opts) {
  const today = dayKey();
  // #31 自选区间：custom + from/to（rangeWindow 已支持，这里把 opts 透传进去）
  const win = rangeWindow(range, opts);
  const st = computeStats(today, win);
  const trend = (db.stats.trend || []).slice(-16).map((x) => ({ ...x }));
  if (trend.length) {
    const live = Object.keys(hostingStore().items || {}).reduce((a, k) => a + (hostingStore().items[k].used || 0), 0);
    trend[trend.length - 1] = { d: today, g: live, c: st.contactsInWin.length, o: st.onboardedN };
  }
  const chatting = db.candidates.filter((c) => st.chattingSet.has(c.id)).length;
  const unread = db.candidates.reduce((a, c) => a + (c.unread || 0), 0);
  // §53 线索节点 tab：8 段的「此刻停在」（与原版同名同序），口径和人才库 chips / 团队页漏斗一致
  const segReplied = segRepliedSets().replied;
  const segCounts = {};
  db.candidates.forEach((c) => { const k = segOf(c, segReplied); segCounts[k] = (segCounts[k] || 0) + 1; });
  const overdueN = db.candidates.filter((c) => c.interviewAt && new Date(c.interviewAt).getTime() < Date.now() && !LOST_STAGES.includes(c.stage)).length;
  return {
    range: win.key,
    stages: { counts: segCounts, total: db.candidates.length, lost: segCounts.lost || 0, rejected: segCounts.rejected || 0, overdue: overdueN },
    rangeLabel: st.win.label,
    note: st.win.note || '',
    from: win.from,
    to: win.to,
    today: {
      greets: st.greets,
      leads: st.leadsInWin.length,
      inbound: st.inboundWin.length,
      replies: st.repliedWin.size,
      rechat: st.rechat,            // §83：复聊 = 同一候选人窗口内第 2 条及以后的 AI 主动消息
      rechatPeople: st.rechatPeople, // 同上，去重人数（口径写在前端卡片副标题里）
      contacts: st.contactsN,
      contactsWechat: st.contactsWechatWin.length,
      contactsPhone: st.contactsPhoneWin.length,
      conversion: st.greets ? Number(((st.contactsN / st.greets) * 100).toFixed(1)) : 0,
      onboarded: st.onboardedN,
      onboardedAll: db.candidates.filter((c) => c.stage === '已入职').length,
      chatting,
      unread,
    },
    trend,
    asstCards: asstCards(),
    platform: st.platformRows,
    funnel: st.funnel,
    lostReasons: st.lostReasons,
    lostList: st.lostList,
    lostTotal: st.lostTotal,
    advice: advices(st),
  };
}

/* ------------------------------------------------------------------
   平台原值快照：假装「每天去平台后台抄一遍数」
   ——原版（招乎）这张表是真采集管线：逐日双折线 + 已采 N/N 天 + 最新终值 + 缺采详情。
     复刻没有平台登录，所以这里的数由本地演示采集器生成；接口和页面结构与原版一致，
     以后接上真实采集，把 platformStats() 里的数据源换掉即可，前端不用动。
   ------------------------------------------------------------------ */
function platformSnapSeed() {
  const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 99991; return h; };
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = dayKey(new Date(Date.now() - i * 86400000));
    const row = { d, collected: true };
    const wd = new Date(d + 'T00:00:00').getDay();
    const weekend = wd === 0 || wd === 6;
    ['boss', '58'].forEach((pf) => {
      const h = hash(d + pf);
      const base = pf === 'boss' ? 52 : 26;
      const greet = Math.round((base + (h % 26)) * (weekend ? 0.45 : 1));
      const newGreet = Math.round(greet * (0.3 + ((h >> 3) % 20) / 100));
      row[pf] = {
        greet,
        newGreet,
        views: greet * (6 + (h % 5)),
        resume: Math.max(0, Math.round(greet * 0.045 + (h % 3))),
        exchange: Math.max(0, Math.round(greet * 0.34 + ((h >> 5) % 6))),
        interview: h % 7 === 0 ? 1 : 0,
      };
    });
    days.push(row);
  }
  // 故意留两天没采到：让「缺采详情」这一块有真东西可看（采集器那两天没跑）
  [3, 9].forEach((k) => {
    const row = days[days.length - 1 - k];
    if (!row) return;
    row.collected = false;
    row.note = '采集器当天没跑（演示数据）';
    delete row.boss;
    delete row['58'];
  });
  return { days, paused: false, lastCollectedAt: nowISO(), source: 'local-demo' };
}

const PLAT_SNAP_KEYS = ['greet', 'newGreet', 'views', 'resume', 'exchange', 'interview'];

function platformStats(platform, dayCount) {
  const snap = db.platformSnap || platformSnapSeed();
  const pid = PLAT_INGEST_PFS.includes(platform) ? platform : 'boss';
  const n = [7, 14, 30].includes(Number(dayCount)) ? Number(dayCount) : 14;
  const all = snap.days || [];
  const pick = (row) => {
    const out = { d: row.d, ok: row.collected !== false };
    const v = row[pid] || {};
    PLAT_SNAP_KEYS.forEach((k) => { out[k] = out.ok ? (v[k] || 0) : null; });
    return out;
  };
  const cur = all.slice(-n).map(pick);
  const pre = all.slice(Math.max(0, all.length - n * 2), Math.max(0, all.length - n)).map(pick);
  const sumOk = (arr, k) => arr.reduce((a, x) => a + (x.ok ? (x[k] || 0) : 0), 0);
  const nOk = cur.filter((x) => x.ok).length;
  const nPre = pre.filter((x) => x.ok).length;
  const summary = {};
  const prev = {};
  const pct = {};
  PLAT_SNAP_KEYS.forEach((k) => {
    summary[k] = sumOk(cur, k);
    prev[k] = sumOk(pre, k);
    const a = nOk ? summary[k] / nOk : 0;
    const b = nPre ? prev[k] / nPre : 0;
    // 上期没有数据就别编「↑100%」——宁可显示「上期无数据」
    pct[k] = b ? Math.round(((a - b) / b) * 100) : null;
  });
  const okDays = cur.filter((x) => x.ok);
  return {
    platform: pid,
    platformLabel: PLATFORM_LABEL[pid] || pid,
    // 平台原值的平台选项：四个平台里，最近 30 天采到过数的才露出来（没接采集的平台不占位，见 §47.1）
    platforms: PLAT_INGEST_PFS.filter((pf) => pf === pid || (snap.days || []).slice(-30).some((r) => r.collected !== false && r[pf])).map((pf) => ({ id: pf, label: PLATFORM_LABEL[pf] || pf })),
    days: n,
    from: cur.length ? cur[0].d : '',
    to: cur.length ? cur[cur.length - 1].d : '',
    series: cur,
    prevSeries: pre,
    summary,
    prev,
    pct,
    hasPrev: nPre > 0,
    coverage: {
      collected: nOk,
      total: cur.length,
      latest: okDays.length ? okDays[okDays.length - 1].d : '',
    },
    missing: cur.filter((x) => !x.ok).map((x) => ({ d: x.d, why: '采集器当天没跑' })),
    paused: !!snap.paused,
    source: snap.source || 'local-demo',
    channel: platformChannel(),
    lastPushedAt: snap.lastPushedAt || '',
    checkedAt: snap.lastCollectedAt || '',
    // 最近上报里带体检提醒的那几条（§51）：只列有提醒的，最多 8 条，不塞一屏正常记录
    checks: all.filter((r) => r && r.warns && Object.keys(r.warns).length).slice(-8).reverse().map((r) => ({
      d: r.d,
      checkedAt: r.checkedAt || '',
      items: Object.keys(r.warns).map((pf) => ({ platform: pf, label: PLATFORM_LABEL[pf] || pf, n: (r.warns[pf] || []).length, warn: r.warns[pf] || [] })),
    })),
  };
}


/* 平台原值采集通道（§28）：原版这张表背后是平台后台采集管线。复刻把「上报入口」做实：
   外部采集器（浏览器插件 / 定时脚本 / 人工抄）把每天 6 个原值 POST 进来，页面读的还是同一张快照表；
   数据源从 local-demo 变成 push 之后，手动「采一次」不再编数，改为拉取通道或等上报。 */
const PLAT_INGEST_KEYS = ['greet', 'newGreet', 'views', 'resume', 'exchange', 'interview'];
// 采集通道认哪几个平台（§47.1：智联补进来了，猎聘也一起认；原版就是这四个平台）
const PLAT_INGEST_PFS = ['boss', '58', 'liepin', 'zhaopin'];
function platHookSnap() {
  if (!db.platformSnap) db.platformSnap = platformSnapSeed();
  return db.platformSnap;
}
function platformChannel() {
  const snap = platHookSnap();
  const ch = snap.channel || { mode: 'push', url: '', token: '' };
  snap.channel = ch;
  return {
    mode: ch.mode === 'pull' ? 'pull' : 'push',
    url: ch.url || '',
    hasToken: !!ch.token,
    tokenHint: ch.token ? ('已设置 · ' + String(ch.token).slice(0, 4) + '****') : '没设置',
    source: snap.source || 'local-demo',
    lastPushedAt: snap.lastPushedAt || '',
    pushedDays: (snap.days || []).filter((r) => r.byPush).length,
    ingestPath: '/api/platform-stats/ingest',
    auto: (() => { const a = platAuto(); return { on: a.on, everyMin: a.everyMin, lastRunAt: a.lastRunAt || '', lastResult: a.lastResult || '', pending: !!a.pending, lastFailedAt: a.lastFailedAt || '', log: (a.log || []).slice(0, 5) }; })(),
    missingDays: platMissingDays(14),
    sample: { platform: 'boss', day: dayKey(), values: { greet: 62, newGreet: 21, views: 380, resume: 4, exchange: 22, interview: 1 } },
    platforms: PLAT_INGEST_PFS,
    login: platLoginState(),
  };
}
function platformChannelSave(b) {
  const snap = platHookSnap();
  const ch = snap.channel || { mode: 'push', url: '', token: '' };
  if (b.mode === 'push' || b.mode === 'pull') ch.mode = b.mode;
  if (b.url != null) {
    const u = String(b.url || '').trim();
    if (u && !/^https?:\/\//.test(u)) return { ok: false, error: '通道地址要 http(s) 开头' };
    ch.url = u;
  }
  if (b.token != null) ch.token = String(b.token || '').trim();
  if (b.auto && typeof b.auto === 'object') {
    const a = platAuto();
    if (typeof b.auto.on === 'boolean') a.on = b.auto.on;
    const em = Number(b.auto.everyMin);
    if (Number.isFinite(em) && em >= 5 && em <= 720) a.everyMin = Math.round(em);
  }
  snap.channel = ch;
  logline('平台原值采集通道改成 ' + ch.mode + (ch.url ? ' · ' + ch.url : ''));
  saveDB();
  return { ok: true, channel: platformChannel() };
}
function platTokenOk(req) {
  const snap = platHookSnap();
  const token = (snap.channel && snap.channel.token) || '';
  if (!token) return true; // 本机自用默认不校验口令
  const h = (req && req.headers && req.headers['authorization']) || '';
  return timingSafeStrEqual(h, 'Bearer ' + token);
}
/* §81 Y1：平台后台「还能发多少个」这类额度，也走同一个采集通道可选上报。
   上报形状（三种都认）：
     { caps: { greet: 150 } }                                   // 单平台，默认 boss
     { caps: { platform: '58', greet: 200 } }                    // 指定平台
     { caps: { boss: { greet: 150 }, "58": { greet: 200 } } }     // 一次报多个
   greet = 平台后台显示的今日招呼额度；call = 平台显示的今日可拨号码数（可选）
   落库在 db.platCaps[平台] = { greet, call, at, by }，设置 → 招聘 里那句「平台读到 N 个」就读它。 */
function platCapsStore() {
  if (!db.platCaps || typeof db.platCaps !== 'object') db.platCaps = {};
  return db.platCaps;
}
function platCapsState() {
  const store = platCapsStore();
  const o = {};
  PLAT_INGEST_PFS.forEach((id) => {
    const rec = store[id];
    if (!rec) { o[id] = { known: false }; return; }
    const ageH = hoursSince(rec.at);
    o[id] = {
      known: true,
      greet: rec.greet == null ? null : rec.greet,
      call: rec.call == null ? null : rec.call,
      at: rec.at || '', by: rec.by || '',
      ageText: ageH == null ? '' : ageTextH(ageH),
    };
  });
  return o;
}
function platCapsSave(input, by) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'caps 要是对象：{ greet: 150 } 或 { boss: { greet: 150 }, "58": { greet: 200 } }' };
  const store = platCapsStore();
  const single = input.greet != null || input.call != null || input.platform != null;
  const items = single
    ? [{ platform: input.platform || 'boss', greet: input.greet, call: input.call }]
    : Object.keys(input).map((k) => {
      const v = input[k];
      const o = v && typeof v === 'object' ? v : { greet: v };
      return { platform: k, greet: o.greet, call: o.call };
    });
  const saved = [];
  for (const it of items) {
    const id = String(it.platform || 'boss');
    if (PLAT_INGEST_PFS.indexOf(id) < 0) return { ok: false, error: 'caps 的平台只能是 ' + PLAT_INGEST_PFS.join(' / ') };
    const g = it.greet == null ? null : Number(it.greet);
    const c = it.call == null ? null : Number(it.call);
    if (g == null && c == null) return { ok: false, error: 'caps.' + id + ' 至少给 greet（今日招呼额度）或 call（今日可拨号码数）' };
    if (g != null && (!Number.isFinite(g) || g < 0)) return { ok: false, error: 'caps.greet 要 ≥0 的数字' };
    if (c != null && (!Number.isFinite(c) || c < 0)) return { ok: false, error: 'caps.call 要 ≥0 的数字' };
    const prev = store[id] || {};
    // 保留 bridge 写入的本地计数字段（perDay/remaining/used/usedDay/window），只更新采集字段，
    // 避免「平台额度上报」与「bridge 本地计数」两套读写互相整体覆盖（实测：上报后 used/perDay 被抹掉）。
    store[id] = {
      ...prev,
      greet: g == null ? (prev.greet == null ? null : prev.greet) : Math.round(g),
      call: c == null ? (prev.call == null ? null : prev.call) : Math.round(c),
      at: nowISO(), by: String(by || 'collector').slice(0, 40),
    };
    const nm = PLATFORM_LABEL[id] || id;
    logline('平台额度上报：' + nm + ' 平台读到 ' + (store[id].greet == null ? '—' : store[id].greet + ' 个招呼') + (store[id].call == null ? '' : ' / ' + store[id].call + ' 个电话'), 'info', nm);
    saved.push({ platform: id, greet: store[id].greet, call: store[id].call, at: store[id].at });
  }
  return { ok: true, caps: platCapsState(), saved };
}
function platformIngest(body, req, opts) {
  if (bridgeWriteBlocked()) return { ok: false, paused: true, message: 'bridge/PAUSED 仍在，不上报平台原值' };
  const snap = platHookSnap();
  if (snap.paused) return { ok: false, paused: true, message: '采集已暂停，先恢复采集再上报' };
  if (!(opts && opts.internal) && !platTokenOk(req)) return { ok: false, error: '采集口令不对' };
  // §72 Q3：同一个通道也能报平台登录态（只报这个、不报数也行）
  let loginRes = null;
  if (body && body.login) {
    loginRes = platLoginSave(body.login, (opts && opts.via) || 'push');
    if (!loginRes.ok) return loginRes;
  }
  // §66：同一个通道也能推「平台事件」（登录失效 / 窗口最小化 / 预算打光 / 岗位没开放）
  const evIn = body && (Array.isArray(body.events) ? body.events : (body.event ? [body.event] : null));
  let evRes = null;
  if (evIn && evIn.length) {
    evRes = platformEventsIngest(evIn);
    if (!evRes.ok) return evRes;
  }
  // §81 Y1：同一个通道也能顺手报平台额度（只报这个、不报数也行）
  if (body && body.caps) {
    const capsRes = platCapsSave(body.caps, (opts && opts.via) || 'push');
    if (!capsRes.ok) return capsRes;
  }
  const list = Array.isArray(body && body.days) ? body.days : (body && body.values ? [body] : []);
  if (!list.length) {
    saveDB();
    return { ok: true, ingested: 0, days: [], events: evRes ? evRes.events : [], login: loginRes ? loginRes.login : platLoginState(), caps: platCapsState(), channel: platformChannel() };
  }
  const done = [];
  for (const it of list) {
    const pid = it.platform || 'boss';
    if (PLAT_INGEST_PFS.indexOf(pid) < 0) return { ok: false, error: 'platform 只能是 ' + PLAT_INGEST_PFS.join(' / ') };
    const day = String(it.day || '').slice(0, 10) || dayKey();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: 'day 要 YYYY-MM-DD' };
    const v = it.values || {};
    const out = {};
    for (const k of PLAT_INGEST_KEYS) {
      const n = Number(v[k]);
      if (v[k] == null || !Number.isFinite(n) || n < 0) return { ok: false, error: 'values.' + k + ' 要 ≥0 的数字' };
      out[k] = Math.round(n);
    }
    let row = (snap.days || []).find((x) => x.d === day);
    if (!row) { row = { d: day }; snap.days.push(row); }
    row[pid] = out;
    row.collected = true;
    row.byPush = true;
    row.pushedAt = nowISO();
    delete row.note;
    // 体检提醒（§51）：采集骨架在报数前自己查出来的提醒，跟着这一条一起落库，事后能查
    const chk = (it && it.check) || (list.length === 1 && body && body.check) || null;
    if (chk && typeof chk === 'object') {
      const warns = (Array.isArray(chk.warn) ? chk.warn : []).map((x) => String(x).slice(0, 200)).slice(0, 8);
      if (!row.warns) row.warns = {};
      if (warns.length) row.warns[pid] = warns; else delete row.warns[pid];
      if (!Object.keys(row.warns).length) delete row.warns;
      row.checkedAt = nowISO();
    }
    done.push({ day, platform: pid, values: out, warn: (row.warns && row.warns[pid]) || [] });
  }
  snap.days.sort((a, b) => String(a.d).localeCompare(String(b.d)));
  snap.days = snap.days.slice(-120);
  snap.source = (opts && opts.via) || 'push';
  snap.lastPushedAt = nowISO();
  logline('平台原值上报：' + done.map((x) => x.day + ' ' + x.platform).join(' / '));
  saveDB();
  return { ok: true, ingested: done.length, days: done, events: evRes ? evRes.events : [], login: loginRes ? loginRes.login : platLoginState(), caps: platCapsState(), channel: platformChannel() };
}


/* ---------------- 微信会话接入通道（§31） ----------------
   真微信不会有「让我拉」的接口，所以这里只做推送侧：外部工具（微信助手 / 导出的记录）把消息按 JSON POST 上来，
   落进同一个 db.messages，微信页、个人数据的「在聊 · 未读」就自动变成真会话。没接的时候照旧是演示生成。 */
function wxChan() {
  if (!db.wechatChan) db.wechatChan = { mode: 'demo', token: '', lastPushAt: '', ingested: 0 };
  const c = db.wechatChan;
  if (c.mode !== 'push') c.mode = 'demo';
  return c;
}
function wechatChannel() {
  const c = wxChan();
  const inDb = (db.messages || []).filter((m) => m.src === 'ingest').length;
  return {
    mode: c.mode,
    hasToken: !!c.token,
    tokenHint: c.token ? ('已设置 · ' + String(c.token).slice(0, 4) + '****') : '没设置',
    lastPushAt: c.lastPushAt || '',
    ingested: c.ingested || 0,
    ingestedInDb: inDb,
    ingestPath: '/api/wechat/ingest',
    sample: { messages: [{ candidateId: 'c12', dir: 'in', text: '你们宿舍几个人一间？', at: nowISO() }] },
  };
}
function wechatChannelSave(b) {
  const c = wxChan();
  if (b.mode === 'push' || b.mode === 'demo') c.mode = b.mode;
  if (b.token != null) c.token = String(b.token || '').trim();
  logline('微信会话通道改成 ' + (c.mode === 'push' ? '外部接入' : '演示生成') + (c.token ? ' · 带口令' : ''));
  saveDB();
  return { ok: true, channel: wechatChannel() };
}
function wxTokenOk(req) {
  const c = wxChan();
  if (!c.token) return true; // 本机自用默认不校验口令
  const h = (req && req.headers && req.headers['authorization']) || '';
  return timingSafeStrEqual(h, 'Bearer ' + c.token);
}
function candForMsg(m) {
  const cands = db.candidates || [];
  if (m && m.candidateId) { const hit = cands.find((c) => c.id === m.candidateId); if (hit) return hit; }
  if (m && m.phone) { const key = String(m.phone).replace(/\D/g, '').slice(-6); if (key) { const hit = cands.find((c) => String(c.phone || '').replace(/\D/g, '').endsWith(key)); if (hit) return hit; } }
  if (m && m.name) { const hit = cands.find((c) => c.name === m.name); if (hit) return hit; }
  return null;
}
function wxKey(str) {
  // 稳定短哈希：外部助手没给消息 id 时，用「谁 + 哪一刻 + 哪句话」拼一个去重键
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
const WX_MEDIA_LABEL = { image: '图片', voice: '语音', video: '视频', file: '文件', emoji: '表情', location: '位置', link: '链接' };
function wechatIngest(body, req) {
  const c = wxChan();
  if (!wxTokenOk(req)) return { ok: false, error: '接入口令不对' };
  const list = Array.isArray(body && body.messages) ? body.messages : [];
  if (!list.length) return { ok: false, error: 'messages 要是数组，至少一条' };
  const saved = [];
  const skipped = [];
  // 去重：同一个外部消息 id 只收一次；没给 id 就用「谁 + 哪一刻 + 哪句话」当键。
  // 推送方断线重推、批次重叠都是常事，不去重会把未读数越推越高。
  const seen = new Set((db.messages || []).filter((m) => m.src === 'ingest' && m.dedupe).map((m) => m.dedupe));
  for (const m of list) {
    const out = (m && (m.dir === 'out' || m.dir === 'me'));
    if (out && bridgeWriteBlocked()) {
      skipped.push({ reason: 'bridge/PAUSED，不记发出方向', name: (m && m.name) || '' });
      continue;
    }
    const cand = candForMsg(m || {});
    const kind = WX_MEDIA_LABEL[String((m && m.type) || '').toLowerCase()] ? String(m.type).toLowerCase() : 'text';
    let text = String((m && m.text) || '').trim();
    if (!text && kind !== 'text') text = '[' + WX_MEDIA_LABEL[kind] + ']';
    if (!cand) { skipped.push({ reason: '找不到这个候选人（candidateId / 手机尾号 / 姓名 都没对上）', name: (m && m.name) || '' }); continue; }
    if (!text) { skipped.push({ reason: 'text 是空的（图片/语音/文件这类请给 type: image / voice / video / file）', name: cand.name }); continue; }
    const at = String((m && m.at) || '').trim() || nowISO();
    if (!/^\d{4}-\d{2}-\d{2}/.test(at)) { skipped.push({ reason: 'at 要 ISO 时间（2026-11-22T15:30:00+08:00）', name: cand.name }); continue; }
    const mid = String((m && (m.id || m.msgId)) || '').trim();
    const dedupe = mid ? 'id:' + mid : 'h:' + wxKey([cand.id, out ? 'out' : 'in', at, kind, text].join('|'));
    if (seen.has(dedupe)) { skipped.push({ reason: '这条已经收过了（同一个消息 id，或同一个人同一时刻的同一句话）', name: cand.name }); continue; }
    seen.add(dedupe);
    const msg = {
      id: 'wx-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      candidateId: cand.id,
      role: out ? 'me' : 'candidate',
      text: text.slice(0, 2000),
      at,
      src: 'ingest',
      read: out,
      dedupe,
    };
    if (kind !== 'text') msg.type = kind;
    if (m && m.url) msg.media = { url: String(m.url).slice(0, 500) };
    db.messages.push(msg);
    cand.lastContactAt = at;
    if (!out) cand.unread = (cand.unread || 0) + 1;
    saved.push({ candidate: cand.name, dir: out ? 'out' : 'in', type: kind, text: msg.text.slice(0, 30) });
  }
  if (saved.length) {
    c.lastPushAt = nowISO();
    c.ingested = (c.ingested || 0) + saved.length;
    logline('微信会话接入：' + saved.length + ' 条' + (skipped.length ? '，跳过 ' + skipped.length + ' 条' : ''));
    saveDB();
  }
  const dup = skipped.filter((x) => String(x.reason || '').includes('已经收过')).length;
  // 整批都是重推也算这次调用成功（不然推送方会当成失败一直重试）
  return { ok: saved.length > 0 || dup > 0, ingested: saved.length, duplicated: dup, skipped, channel: wechatChannel() };
}

/* ---------------- 平台原值：定时采集 + 缺采自动补（§32） ----------------
   推送通道没法自己「要数」，所以自动这一套只在拉取模式下干活：到点了去通道取今天的数，
   窗口里哪几天还空着就按天补（一次最多补 3 天，省得把对面打崩）。推送模式下只把缺采摆出来让人看见。 */
function platAuto() {
  const snap = platHookSnap();
  if (!snap.auto) snap.auto = { on: true, everyMin: 30, lastRunAt: '', lastResult: '', log: [], pending: false, lastFailedAt: '' };
  const a = snap.auto;
  if (typeof a.on !== 'boolean') a.on = true;
  if (!(a.everyMin >= 5)) a.everyMin = 30;
  if (!Array.isArray(a.log)) a.log = [];
  if (typeof a.pending !== 'boolean') a.pending = false;
  return a;
}
function platMissingDays(days) {
  const snap = platHookSnap();
  const n = days || 14;
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = dayKey(new Date(Date.now() - i * 86400000));
    const row = (snap.days || []).find((x) => x.d === d);
    if (!row || row.collected === false) out.push(d);
  }
  return out;
}
function platAutoLog(text, ok) {
  const a = platAuto();
  a.log.unshift({ at: nowISO(), ok: !!ok, text: String(text).slice(0, 160) });
  a.log = a.log.slice(0, 8);
  a.lastRunAt = nowISO();
  a.lastResult = String(text).slice(0, 160);
}
async function platPullOnce(day) {
  const snap = platHookSnap();
  const ch = snap.channel || {};
  if (!(ch.mode === 'pull' && ch.url)) return { ok: false, message: '通道不是拉取模式，没地方去取数' };
  let url = ch.url;
  if (day) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'day=' + encodeURIComponent(day);
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 6000);
    const resp = await fetch(url, { headers: ch.token ? { authorization: 'Bearer ' + ch.token } : {}, signal: ac.signal });
    clearTimeout(timer);
    if (!resp.ok) return { ok: false, message: '采集通道回了 HTTP ' + resp.status };
    let data = await resp.json();
    // 请求了哪一天就落哪一天：采集器回包里带的 day 不作准（同一个接口不认 ?day= 时会把今天的数塞进别的日期）
    if (day && data && !data.days) data = Array.isArray(data) ? data : { ...data, day };
    const r = platformIngest(data, null, { internal: true, via: 'pull' });
    if (!r.ok) return { ok: false, message: r.error || r.message || '通道回的数据不对' };
    return { ok: true, ingested: r.ingested, days: (r.days || []).map((x) => x.day + ' ' + x.platform) };
  } catch (e) {
    return { ok: false, message: '连不上采集通道（' + String((e && e.message) || e).slice(0, 60) + '）' };
  }
}
async function platBackfill(maxDays) {
  if (bridgeWriteBlocked()) return { ok: false, paused: true, message: 'bridge/PAUSED 仍在，不同步平台' };
  const snap = platHookSnap();
  if (snap.paused) return { ok: false, message: '采集已暂停' };
  const miss = platMissingDays(14);
  if (!miss.length) return { ok: true, filled: 0, missing: 0, message: '窗口内 14 天都采到了，不用补' };
  const todo = miss.slice(0, maxDays || 3);
  const done = [];
  for (const d of todo) {
    const r = await platPullOnce(d);
    done.push({ day: d, ok: r.ok, message: r.message || ('补了 ' + (r.ingested || 0) + ' 条') });
    if (!r.ok) break; // 对面不健康就别连着重试
  }
  const left = platMissingDays(14).length;
  const okN = done.filter((x) => x.ok).length;
  const msg = okN ? ('自动补采：补了 ' + okN + ' 天，还缺 ' + left + ' 天') : ('自动补采没成功：' + (done[0] && done[0].message));
  platAutoLog(msg, okN > 0);
  logline('[平台原值] ' + msg);
  // 一次最多补 3 天；补满了说明缺口还长，下一轮 tick 别等 everyMin，30 秒后接着补
  platAuto().pending = okN >= (maxDays || 3) && left > 0;
  saveDB();
  return { ok: okN > 0, filled: okN, days: done, missing: left, message: msg };
}
async function platAutoTick() {
  if (bridgeWriteBlocked()) return;
  const snap = platHookSnap();
  if (snap.paused) return;
  const a = platAuto();
  if (!a.on) return;
  const ch = snap.channel || {};
  if (!(ch.mode === 'pull' && ch.url)) return; // 推送模式：等上报，不自己造数
  const last = a.lastRunAt ? new Date(a.lastRunAt).getTime() : 0;
  // pending = 上一轮把 3 天补满了、缺口还在：不等周期，下一轮 tick 接着补
  if (!a.pending && last && Date.now() - last < a.everyMin * 60000) return;
  const r = await platBackfill(3);
  if (!r.ok) {
    // 对面连不上：记一次失败，10 分钟内不再重试（别把采集器打崩，也别把日志刷满）
    a.lastFailedAt = nowISO();
    a.pending = false;
    if (!a.lastResult) a.lastResult = r.message || '自动补采没成功';
    saveDB();
  }
}
async function platformStatsCollect() {
  if (bridgeWriteBlocked()) return { ok: false, paused: true, message: 'bridge/PAUSED 仍在，不同步平台' };
  const snap = platHookSnap();
  if (snap.paused) return { ok: false, paused: true, message: '采集已暂停，先恢复采集再点' };
  const ch = snap.channel || {};
  // 接的是「我去拉取」：真的去通道地址取一份数据再落库
  if (ch.mode === 'pull' && ch.url) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 6000);
      const resp = await fetch(ch.url, {
        headers: ch.token ? { authorization: 'Bearer ' + ch.token } : {},
        signal: ac.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return { ok: false, message: '采集通道回了 HTTP ' + resp.status + '，这次没采到' };
      const data = await resp.json();
      const r = platformIngest(data, null, { internal: true, via: 'pull' });
      if (!r.ok) return { ok: false, message: r.error || r.message || '通道回的数据不对' };
      return { ok: true, via: 'pull', ingested: r.ingested, platform: platformStats('boss', 14), collectedAt: snap.lastCollectedAt };
    } catch (e) {
      return { ok: false, message: '连不上采集通道（' + String((e && e.message) || e).slice(0, 60) + '）' };
    }
  }
  // 接的是「外部推送」：手动采不再编数据，等外部采集器上报
  if (snap.source === 'push' || snap.source === 'pull') {
    return { ok: false, message: '这台接的是推送通道：等外部采集器上报（POST ' + '/api/platform-stats/ingest），上报后这张表自己会变' };
  }
  const today = dayKey();
  const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 99991; return h; };
  let row = (snap.days || []).find((x) => x.d === today);
  if (!row) { row = { d: today }; snap.days.push(row); }
  const wd = new Date(today + 'T00:00:00').getDay();
  const weekend = wd === 0 || wd === 6;
  ['boss', '58'].forEach((pf) => {
    const h = hash(today + pf);
    const base = pf === 'boss' ? 52 : 26;
    const greet = Math.round((base + (h % 26)) * (weekend ? 0.45 : 1));
    row[pf] = {
      greet,
      newGreet: Math.round(greet * (0.3 + ((h >> 3) % 20) / 100)),
      views: greet * (6 + (h % 5)),
      resume: Math.max(0, Math.round(greet * 0.045 + (h % 3))),
      exchange: Math.max(0, Math.round(greet * 0.34 + ((h >> 5) % 6))),
      interview: h % 7 === 0 ? 1 : 0,
    };
  });
  row.collected = true;
  delete row.note;
  snap.lastCollectedAt = nowISO();
  snap.days = snap.days.slice(-60);
  logline(`平台原值采集：BOSS直聘 今天我打招呼 ${row.boss.greet} 个 · 曝光 ${row.boss.views}；58招聘 ${row['58'].greet} 个`);
  saveDB();
  return { ok: true, platform: platformStats('boss', 14), collectedAt: snap.lastCollectedAt };
}

function platformStatsPause(paused) {
  const snap = db.platformSnap || platformSnapSeed();
  db.platformSnap = snap;
  snap.paused = !!paused;
  logline(snap.paused ? '平台原值采集已暂停' : '平台原值采集已恢复');
  saveDB();
  return { ok: true, paused: snap.paused };
}
function platWinRows(win) {
  // 平台原值快照里，落在区间内、并且那天确实采到过的行（collected === false 是缺采，别当 0 加进去）
  const snap = db.platformSnap || platformSnapSeed();
  const rows = (snap.days || []).filter((r) => inWin(r.d + 'T12:00:00', win) && r.collected !== false);
  return { snap, rows };
}

function platSumBy(keys, rows, key) {
  // 一个账号 / 全班托管岗位涉及的平台集合，在某几个原值字段上加总（平台口径，不是台账）
  if (!keys || !keys.size) return null;
  return rows.reduce((a, r) => a + [...keys].reduce((b, id) => b + (((r[id] || {})[key]) || 0), 0), 0);
}

function platPlatformsOf(list) {
  // 在托管的岗位（state 里 off/paused 之类不算在干活）所属的平台并集
  const OFF = ['off', 'paused', 'stopped', 'disabled'];
  const keys = new Set();
  const items = hostingStore().items || {};
  (list || []).forEach((p) => {
    const it = items[p.id];
    if (!it || it.on === false || OFF.includes(it.state)) return;
    (p.platforms || []).forEach((x) => keys.add(x));
  });
  return keys;
}

function reconPredsOf(win) {
  // 每个指标「本系统这一列」的取人规则：对账表和「导出这批人」共用一份，别让两处口径各自走偏
  return {
    greet: (c) => c.fromHosting && inWin(c.createdAt, win),
    newGreet: (c) => c.source === '岗位投递' && inWin(c.createdAt, win),
    resume: (c) => inWin(c.createdAt, win),
    exchange: (c) => c.contactAt && inWin(c.contactAt, win),
    interview: (c) => ['已到面', '待入职', '已入职'].includes(c.stage) && inWin(c.interviewAt || c.onboardAt, win),
    views: null,
  };
}
function teamRecon(st, win, members, total) {
  // 「平台口径 vs 本系统记账」：平台后台的数是平台自己数的，台账是本系统数的；两边本来就不该相等，
  // 这里把两个数并排放出来，让人一眼看出「差得很离谱」的那一项，而不是假装只有一个真数。
  const { snap, rows } = platWinRows(win);
  const PLAT_IDS = ['boss', '58', 'liepin', 'zhaopin', 'yupao'];
  const union = platPlatformsOf((db.positions || []).filter((p) => members.some((m) => m.name === p.owner)));
  // 这段窗口里真正落过原值的平台：不管岗位此刻是不是托管着。
  // （以前只按「现在托管着的岗位」取平台，一等托管下班/停手，整张对账表的平台列就全变成「—」，
  //   可上午采到的数明明还在库里——所以这里把「有数的平台」也算进来。）
  const dataPfs = rows.reduce((acc, r) => acc.concat(PLAT_IDS.filter((k) => r && r[k])), []);
  const basePfs = new Set(Array.from(union || []).concat(dataPfs));
  const hasPlat = basePfs.size > 0 && rows.length > 0;
  const val = (k) => (hasPlat ? platSumBy(basePfs, rows, k) : null);
  // 「本系统」这一列取分人明细的窗口内合计（和上面四张卡同一个数），不拿存量漏斗当窗口数
  const t = total || {};
  // 到面：平台数的是窗口内「接受面试」事件；我们这边按面试时间 / 报到时间落在窗口里算，
  // 不拿存量漏斗的 interviewed 直接减（那是「此刻已经面过的人」）
  const arrivedWin = (db.candidates || []).filter((c) => ['已到面', '待入职', '已入职'].includes(c.stage) && inWin(c.interviewAt || c.onboardAt, win)).length;
  // 按平台拆：平台原值本身就是按平台落行的，本系统这边只要能按候选人 platform 归的（换到联系方式 / 到面 / 新进线索）
  // 就能一平台一平台对上；归不了的（打招呼没存平台维度、曝光平台独有）在这一格里标清楚，不编。
  const LAB = { boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘', yupao: '鱼泡' };
  const cands = db.candidates || [];
  const labelOf = (k) => LAB[k] || k;
  // 平台这一列：窗口内每天、每个平台各自求和。不能只遍历 union——智联/猎聘可能没有在托管岗位，
  // 但采集器报了数，那部分也要进并按平台的表（否则那几格永远空着）。
  const platByPf = (key) => {
    const m = {};
    rows.forEach((r) => PLAT_IDS.forEach((id) => { if (r && r[id]) m[id] = (m[id] || 0) + ((r[id][key]) || 0); }));
    return m;
  };
  const oursByPf = (f) => {
    const m = {};
    cands.forEach((c) => { if (f(c)) m[c.platform || '?'] = (m[c.platform || '?'] || 0) + 1; });
    return m;
  };
  const splitOf = (key, oursMap, note) => {
    const p = platByPf(key);
    const keys = [...new Set([...Object.keys(p), ...Object.keys(oursMap || {})])].sort((a, b) => (p[b] || 0) - (p[a] || 0));
    return keys.map((id) => ({ key: id, label: labelOf(id), plat: hasPlat ? (p[id] || 0) : null, ours: oursMap ? (oursMap[id] || 0) : null }));
  };
  const inboundWin = st.inboundWin || [];
  const leadsWin = st.leadsInWin || [];
  const hostedWin = st.hostedInWin || [];
  // 差的归因：只给「怎么读这个差」的判断，不假装知道具体原因（不编细账）
  const verdictOf = (plat, ours) => {
    if (plat == null || ours == null) return { kind: 'na', text: '只有一边有数，不比' };
    const d = plat - ours;
    if (!d) return { kind: 'same', text: '两边一致' };
    if (d > 0) return { kind: 'more', text: '平台多 ' + d + '：可能平台重复计数，或这些量本系统没接住（没回 / 没进库）' };
    return { kind: 'less', text: '本系统多 ' + (-d) + '：可能含手工补录、跨平台重复，或平台当天还没结算完' };
  };
  // 每一格「数从哪来」：平台侧逐天、本系统侧点到人（最多 8 个名字），点开就能核
  const preds = reconPredsOf(win);

  const evidenceOf = (key) => {
    const platDays = rows.map((r) => ({
      d: r.d,
      v: hasPlat ? [...union].reduce((a, id) => a + ((((r[id] || {})[key]) || 0)), 0) : null,
    }));
    const f = preds[key];
    if (!f) return { platDays, oursTotal: null, oursSample: [], oursWhy: '本系统没有对应数' };
    const hit = cands.filter(f);
    return {
      platDays,
      oursTotal: hit.length,
      oursSample: hit.slice(0, 8).map((c) => ({ id: c.id, name: c.name, platform: labelOf(c.platform), at: (c.contactAt && inWin(c.contactAt, win) ? c.contactAt : c.createdAt) || '' })),
      oursWhy: '本系统这一列怎么数出来的（点名字看这个人）',
    };
  };
  // 历史种子反推：本系统这一列里「能对上人的」之外的差额，按平台后台原值的占比分摊——
  // 明确标成推算（est），不混进实测；最大余数法保证分摊合计正好等于差额。
  const estByPlat = (list, total) => {
    if (!list.length) return list.map(() => 0);
    const w = list.map((r) => Math.max(0, r.plat || 0));
    const sum = w.reduce((a, b) => a + b, 0);
    if (!total || !sum) return list.map(() => 0);
    const raw = w.map((x) => (total * x) / sum);
    const base = raw.map((x) => Math.floor(x));
    let left = total - base.reduce((a, b) => a + b, 0);
    const order = raw.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac);
    for (let k = 0; k < order.length && left > 0; k++) { base[order[k].i] += 1; left -= 1; }
    return base;
  };
  const greetSplit = splitOf('greet', oursByPf((c) => c.fromHosting && inWin(c.createdAt, win)));
  const greetSeed = Math.max(0, (st.greets || 0) - hostedWin.length);
  estByPlat(greetSplit, greetSeed).forEach((v, i) => { if (v) greetSplit[i].est = v; });
  const mk = (key, label, plat, ours, oursNote, split, splitNote) => ({ key, label, plat, ours, oursNote, split, splitNote, verdict: verdictOf(plat, ours), evidence: evidenceOf(key) });
  const rowList = [
    mk('greet', '我打招呼', val('greet'), st.greets, '本系统：托管在窗口内打出去的（其中 ' + hostedWin.length + ' 人能对上具体的人，其余是历史按天汇总）', greetSplit, '本系统：托管在窗口内新打出去、能对上具体人的 ' + hostedWin.length + ' 人，按候选人来源平台归；剩下的 ' + greetSeed + ' 人标 ≈，是按平台后台招呼原值占比反推的（推算值，不是实测归属，别当台账用）'),
    mk('newGreet', '牛人新招呼', val('newGreet'), inboundWin.length, '本系统：这些人是自己投过来的（source 岗位投递）', splitOf('newGreet', oursByPf((c) => c.source === '岗位投递' && inWin(c.createdAt, win))), '本系统按「自己投过来的人」归平台'),
    mk('resume', '收获简历', val('resume'), leadsWin.length, '本系统：窗口内新进线索（不管从哪个平台回来）', splitOf('resume', oursByPf((c) => inWin(c.createdAt, win))), '本系统按候选人进来的平台归'),
    mk('exchange', '交换电话微信', val('exchange'), st.contactsN, '本系统：窗口内真的换到联系方式的人', splitOf('exchange', oursByPf((c) => c.contactAt && inWin(c.contactAt, win))), '两边都能按平台归，这一格最该逐行核对'),
    mk('interview', '接受面试', val('interview'), arrivedWin, '本系统：面试/报到时间落在窗口里的人（「存量到面」见上面漏斗）', splitOf('interview', oursByPf((c) => ['已到面', '待入职', '已入职'].includes(c.stage) && inWin(c.interviewAt || c.onboardAt, win))), '本系统按面试/报到的人归平台'),
    mk('views', '曝光（看过）', val('views'), null, '平台独有口径，本系统没有对应数', splitOf('views', null), '平台独有，没有本系统那一列'),
  ];
  // 按平台并排：把六行的 split 转成「一行一个平台」的矩阵，前端直接画表。
  // 并排哪几个平台：①在托管岗位所属的平台（union）②各指标按平台拆里出现过的 ③这段窗口里平台原值真有数的
  // （③不能漏：智联/猎聘可能没有在托管岗位，但采集器报了数，就该并出来）
  const pfIds = [...new Set(Array.from(union || []).concat(rowList.reduce((acc, r) => acc.concat((r.split || []).map((x) => x.key)), []), dataPfs))];
  // 这个平台在这段窗口里有几天采到了数：0 天就意味着「这段窗口里根本没有这个平台的数」，
  // 不是「这个平台是 0」——前端据此把那一列标出来，不让人把空白读成 0。
  const pfDays = (id) => rows.filter((r) => r && r[id] != null).length;
  const byPf = pfIds.map((id) => {
    const cells = {};
    rowList.forEach((r) => {
      const s = (r.split || []).filter((x) => x.key === id)[0];
      cells[r.key] = { plat: s ? s.plat : null, ours: s && s.ours != null ? s.ours : null, est: (s && s.est) || 0 };
    });
    const dn = pfDays(id);
    return { id, label: labelOf(id), platDays: dn, hasPlat: dn > 0, cells };
  });
  return {
    window: { from: win.from, to: win.to, label: win.label, days: win.days },
    source: snap.source || 'local-demo',
    paused: !!snap.paused,
    lastPushedAt: snap.lastPushedAt || null,
    coverage: { days: rows.length, need: win.days },
    platforms: [...union],
    rows: rowList,
    byPf,
  };
}
/* 团队概览（§56）：原版这一屏是「当前停在 8 格 + 三张小结 + 按归属人 + 托管号加微信 + 每段进入人数 + 流失原因」。
   这里把原版这几块要的数一次算齐，前端只负责排版。 */
function teamOverview(win) {
  const cands = db.candidates || [];
  const msgs = db.messages || [];
  const replied = segRepliedSets().replied;
  const segKey = (c) => segOf(c, replied);
  const counts = {};
  cands.forEach((c) => { let k = segKey(c); if (k === 'noreply') k = 'reply'; counts[k] = (counts[k] || 0) + 1; });
  const tasksOverdue = (db.tasks || []).filter((t) => taskIsOverdue(t));
  // 「N 待办」：这一格里需要人动手的有几个。平台回复按原版口径不算待办（等对方开口）；
  // 获取线索每个人都要联系；跟进中只算有未读的；已邀约只算还没定时间的；后面的算确认类。
  const mergedSeg = (c) => { const k = segKey(c); return k === "noreply" ? "reply" : k; };
  // 在途的微信请求（排队中 / 等通过）：这类人现在不用人再动手，别再算成「待办」
  const cts0 = db.contacts || [];
  const inflight = new Set(cts0.filter((ct) => ["queued", "requested"].includes(ct.stage)).map((ct) => ct.candidateId));
  // 每个格子「待办」的口径（细化到人，不是整段人数）：
  //   平台回复 = 0（等对方开口，原版也这么算）
  //   获取线索 = 还没换到联系方式、也没有在途请求的人；或者有未读消息的人（他没等到我们回）
  //   跟进中   = 有未读的人
  //   已邀约   = 还没定面试时间的人
  //   已到面 / 待入职 = 还没销账的人（到面要填结果、待入职要确认报到）
  const waitWhy = {};
  const waitOf = (k) => {
    if (k === "reply" || k === "onboarded" || k === "active") { waitWhy[k] = []; return 0; }
    const list = cands.filter((c) => mergedSeg(c) === k);
    let hit = [];
    if (k === "lead") {
      hit = list.filter((c) => (c.unread || 0) > 0 || (!c.contactAt && !inflight.has(c.id)));
      waitWhy[k] = [
        { label: "还没换到联系方式", n: list.filter((c) => !c.contactAt && !inflight.has(c.id)).length },
        { label: "有未读消息", n: list.filter((c) => (c.unread || 0) > 0).length },
        { label: "请求在途（等通过）", n: list.filter((c) => inflight.has(c.id)).length },
      ].filter((x) => x.n > 0);
    } else if (k === "following") {
      hit = list.filter((c) => (c.unread || 0) > 0);
      waitWhy[k] = [{ label: "有未读消息", n: hit.length }].filter((x) => x.n > 0);
    } else if (k === "invited") {
      hit = list.filter((c) => !c.interviewAt);
      waitWhy[k] = [{ label: "还没定面试时间", n: hit.length }].filter((x) => x.n > 0);
    } else {
      hit = list;
      waitWhy[k] = [{ label: "还没销账", n: hit.length }].filter((x) => x.n > 0);
    }
    return hit.length;
  };
  const SEG8 = [
    ["reply", "平台回复"], ["lead", "获取线索"], ["following", "跟进中"], ["invited", "已邀约"],
    ["interviewed", "已到面"], ["pending_onboard", "待入职"], ["onboarded", "已入职"], ["active", "在职"],
  ];
  const candMsgWin = new Set(msgs.filter((m) => m.role === "candidate" && inWin(m.at, win)).map((m) => m.candidateId));
  const ourMsgWin = new Set(msgs.filter((m) => m.role !== "candidate" && inWin(m.at, win)).map((m) => m.candidateId));
  // 每段进入人数：没有状态流转历史，只能拿每个阶段现有的时间戳当「进段」依据；取不到的段如实写 0 并在页面注明。
  const entered = {
    reply: cands.filter((c) => inWin(c.createdAt, win)).length,
    lead: candMsgWin.size,
    // 跟进中 / 在职 没有状态流转历史，取不到「什么时候进的段」，如实给 0（页面注明），不拿消息数冒充
    following: 0,
    invited: cands.filter((c) => ["已邀约", "已到面", "待入职", "已入职"].includes(c.stage) && inWin(c.interviewAt, win)).length,
    interviewed: cands.filter((c) => ["已到面", "待入职", "已入职"].includes(c.stage) && inWin(c.interviewAt, win)).length,
    pending_onboard: cands.filter((c) => c.stage === "待入职" && inWin(c.onboardAt, win)).length,
    onboarded: cands.filter((c) => c.stage === "已入职" && inWin(c.onboardAt, win)).length,
    active: 0,
  };
  const stages = SEG8.map(([k, label]) => ({ key: k, label, count: counts[k] || 0, waiting: waitOf(k), why: waitWhy[k] || [] }));
  const lost = counts.lost || 0;
  const rejected = counts.rejected || 0;
  // 迷你卡是「本窗口」口径：入职/到面都取窗口内进入的人数，不拿在库存量冒充
  const onboarded = entered.onboarded;
  const interviewed = entered.interviewed;
  const contactsAll = cands.filter((c) => c.contactAt).length;
  const ownerRows = (db.members || []).map((m) => {
    const mine = cands.filter((c) => c.owner === m.name);
    const inSeg = (keys) => mine.filter((c) => keys.includes(segKey(c))).length;
    return {
      name: m.name, role: m.role,
      contacting: inSeg(["reply", "lead", "following"]),
      interviewing: inSeg(["invited"]),
      pending_onboard: inSeg(["pending_onboard"]),
      onboarded: mine.filter((c) => c.stage === "已入职" && inWin(c.onboardAt, win)).length,
      overdue: tasksOverdue.filter((t) => { const c = cands.find((x) => x.id === t.candidateId); return c && c.owner === m.name; }).length,
      wechatAdded: mine.filter((c) => c.contactVia === "wechat" && inWin(c.contactAt, win)).length,
      awaiting: (db.contacts || []).filter((ct) => { const c = cands.find((x) => x.id === ct.candidateId); return c && c.owner === m.name && ct.stage === "requested"; }).length,
    };
  });
  // §64 按大区汇总：把「按归属人」的行按组织架构的顶级部门（大区）归堆；没归部门的落「未分部」。
  // 两级组织架构里，成员挂在「站点」上时算到它上面那个大区，站点名单独列出来给人看。
  const deptRows = (() => {
    const list = db.departments || [];
    const byId = {};
    list.forEach((x) => { byId[x.id] = x; });
    const topOf = (x) => {
      if (!x) return '';
      const up = x.parentId ? byId[x.parentId] : null;
      return String((up || x).name || '');
    };
    const acc = {};
    (db.members || []).forEach((m, i) => {
      const r = ownerRows[i] || {};
      const d = deptOfMember(m);
      const key = (d && topOf(d)) || '未分部';
      const cur = acc[key] || (acc[key] = {
        name: key, accounts: 0, sites: [], people: [],
        contacting: 0, interviewing: 0, pending_onboard: 0, onboarded: 0, overdue: 0, wechatAdded: 0,
      });
      cur.accounts += 1;
      cur.people.push(String(m.name || ''));
      cur.contacting += Number(r.contacting || 0);
      cur.interviewing += Number(r.interviewing || 0);
      cur.pending_onboard += Number(r.pending_onboard || 0);
      cur.onboarded += Number(r.onboarded || 0);
      cur.overdue += Number(r.overdue || 0);
      cur.wechatAdded += Number(r.wechatAdded || 0);
      if (d && d.parentId) {
        const site = String(d.name || '');
        if (cur.sites.indexOf(site) < 0) cur.sites.push(site);
      }
    });
    return Object.keys(acc).map((k) => acc[k]).sort((a, b) => b.overdue - a.overdue || b.accounts - a.accounts);
  })();
  const cts = db.contacts || [];
  const wechatQueue = {
    sent: cts.filter((ct) => inWin(ct.at, win)).length,
    added: cts.filter((ct) => ct.stage === "added" && inWin(ct.addedAt || ct.at, win)).length,
    failed: cts.filter((ct) => ct.stage === "failed" && inWin(ct.failedAt || ct.at, win)).length,
    waiting: cts.filter((ct) => ct.stage === "requested").length,
    queued: cts.filter((ct) => ct.stage === "queued").length,
  };
  return {
    stages, entered, enteredNote: "没有状态流转历史：平台回复=本窗口新建档、获取线索=本窗口回过话、已邀约/已到面=面试时间落在窗口、待入职/已入职=报到时间落在窗口；跟进中/在职 取不到进入时点，按 0 显示",
    lost, rejected, totalLeads: cands.length,
    onboarded, interviewed, contactsAll,
    onboardingRate: interviewed ? Math.round((onboarded / interviewed) * 100) : null,
    pendingOverdue: tasksOverdue.length,
    pendingOverdueNote: "截止时间已过、还没结案的跟进任务（截止时间取面试/报到那一刻；普通跟进任务取排进来的那天 23:59）",
    ownerRows, deptRows, wechatQueue,
    depts: deptList(),
  };
}
// 部门名：公司全称太长，取「亿佰佳」这种短名放在表里（原版这一列写的是「广东亿佰佳」）
function coShort() {
  const co = (db.user && db.user.company) || '';
  return co.replace(/^深圳市?/, '').replace(/人力资源有限公司$/, '').replace(/有限公司$/, '').trim() || '总部';
}

// 组织架构：目前库里没有部门表，先支持 db.departments（[{id,name,members:[name]}]）与 member.dept 两种写法；
// 都没有就返回空串，前端退到「角色」。以后真接上组织架构，这里不用改。
// §60.7 组织架构：成员归属同时记「姓名」和「账号 id」——
// 姓名是给人看的，改过显示名之前用 id 也能对上，不至于一改名就掉出部门。
function deptOfMember(m) {
  if (!m) return null;
  const list = db.departments || [];
  for (let i = 0; i < list.length; i += 1) {
    const d = list[i] || {};
    if ((d.memberIds || []).indexOf(m.id) >= 0) return d;
    if ((d.members || []).indexOf(m.name) >= 0) return d;
  }
  return null;
}
function deptNameOf(m) {
  if (!m) return '';
  if (m.dept) return String(m.dept);
  const d = deptOfMember(m);
  return d ? String(d.name || '') : '';
}

// §60 组织架构的增删改：部门是独立实体，成员归属只存在 db.departments[] 里。
// 一个账号同时只归一个部门（靠 assign 先摘再挂保证），删部门后成员自动回到「按角色显示」。
function deptList() {
  return (db.departments || []).map((d, i) => ({
    id: d.id,
    name: String(d.name || ''),
    order: i,
    members: (d.members || []).slice(),
    memberIds: (d.memberIds || []).slice(), // 账号 id：改名也能对上，前端高亮用
    parentId: String(d.parentId || ''), // §61.7 两级：大区（无上级）→ 站点（挂在某个大区下）
    count: (d.members || []).length,
    leaderId: String(d.leaderId || ''),
    leaderName: deptLeaderName(d),
  }));
}
// 部门主管：存账号 id，显示时实时取姓名，改名也跟着变
function deptLeaderName(d) {
  const id = String((d && d.leaderId) || '');
  if (!id) return '';
  const m = (db.members || []).find((x) => x.id === id);
  return (m && m.name) || String((d && d.leaderName) || '');
}
// 部门只做两级：没有上级的是「大区/部门」，挂在某个部门下的是「站点/小组」。
// 再深的层级没有证据支持，也容易把筛选和面板做晕，先不做。
function deptSave(b) {
  const name = String((b && b.name) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) return { ok: false, error: '部门名不能是空的' };
  const id = String((b && b.id) || '').trim();
  db.departments = db.departments || [];
  const wantParent = b && Object.prototype.hasOwnProperty.call(b, 'parentId') ? String(b.parentId || '').trim() : null;
  if (id) {
    const hit = db.departments.find((d) => d.id === id);
    if (!hit) return { ok: false, error: '这个部门找不到了' };
    if (db.departments.some((d) => d.id !== id && String(d.name) === name)) return { ok: false, error: '已经有同名的部门了' };
    if (wantParent !== null) {
      if (wantParent === id) return { ok: false, error: '不能把自己挂在自己下面' };
      if (wantParent) {
        const up = db.departments.find((d) => d.id === wantParent);
        if (!up) return { ok: false, error: '找不到这个上级部门' };
        if (up.parentId) return { ok: false, error: '只做两级：上级不能再有上级' };
        if (db.departments.some((d) => d.parentId === id)) return { ok: false, error: '这个部门下面还有子部门，先把它升级成顶级或挪走子部门' };
      }
      hit.parentId = wantParent;
    }
    hit.name = name;
    hit.members = (hit.members || []).map((n) => {
      const mem = (db.members || []).find((x) => x.name === n || x.id === n);
      return mem ? mem.name : n;
    });
  } else {
    if (db.departments.some((d) => String(d.name) === name)) return { ok: false, error: '已经有同名的部门了' };
    let pid = '';
    if (wantParent) {
      const up = db.departments.find((d) => d.id === wantParent);
      if (!up) return { ok: false, error: '找不到这个上级部门' };
      if (up.parentId) return { ok: false, error: '只做两级：上级不能再有上级' };
      pid = up.id;
    }
    // 部门 id 带随机后缀：同一毫秒连建两个部门时，光靠时间戳会撞号
    db.departments.push({ id: 'dp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name, members: [], memberIds: [], parentId: pid, leaderId: '', leaderName: '' });
  }
  saveDB();
  logline('[组织架构] 部门「' + name + '」' + (id ? '改名' : '新建'));
  return { ok: true, list: deptList() };
}
function deptDelete(b) {
  const id = String((b && b.id) || '').trim();
  db.departments = db.departments || [];
  const i = db.departments.findIndex((d) => d.id === id);
  if (i < 0) return { ok: false, error: '这个部门找不到了' };
  if (db.departments.some((d) => d.parentId === id)) return { ok: false, error: '这个部门下面还有子部门，先把子部门删掉或挪出来' };
  const name = db.departments[i].name;
  db.departments.splice(i, 1);
  saveDB();
  logline('[组织架构] 删掉部门「' + name + '」，成员回到「按角色显示」');
  return { ok: true, list: deptList() };
}
// 上移 / 下移：部门顺序就是 db.departments 的数组顺序，面板和筛选下拉都照它排。
function deptMove(b) {
  const id = String((b && b.id) || '').trim();
  const dir = String((b && b.dir) || '').trim();
  db.departments = db.departments || [];
  const i = db.departments.findIndex((d) => d.id === id);
  if (i < 0) return { ok: false, error: '这个部门找不到了' };
  const pid = db.departments[i].parentId || '';
  // 只在同一父级里换位置：子部门不会跑到别的大区中间去
  const sibs = db.departments.map((d, k) => ({ d: d, k: k })).filter((x) => (x.d.parentId || '') === pid);
  const at = sibs.findIndex((x) => x.d.id === id);
  const sw = dir === 'up' ? at - 1 : (dir === 'down' ? at + 1 : -1);
  if (sw < 0 || sw >= sibs.length) return { ok: true, list: deptList() };
  const i2 = sibs[sw].k;
  const j = i2;
  if (i2 === j) return { ok: true, list: deptList() };
  const t = db.departments[i];
  db.departments[i] = db.departments[j];
  db.departments[j] = t;
  saveDB();
  logline('[组织架构] 部门「' + t.name + '」' + (dir === 'up' ? '上移' : '下移'));
  return { ok: true, list: deptList() };
}
function deptAssign(b) {
  const member = String((b && b.member) || '').trim();
  const deptId = String((b && b.deptId) || '').trim();
  if (!member) return { ok: false, error: '要指定给哪个账号' };
  const mem = (db.members || []).find((m) => m.name === member || m.id === member);
  if (!mem) return { ok: false, error: '没有这个账号：' + member };
  const key = mem.name || member;
  const mid = mem.id || '';
  db.departments = db.departments || [];
  db.departments.forEach((d) => {
    const was = (d.memberIds || []).includes(mid) || (d.members || []).includes(key);
    d.members = (d.members || []).filter((x) => x !== key && x !== mid);
    d.memberIds = (d.memberIds || []).filter((x) => x !== mid && x !== key);
    // 主管被调去别的部门时，原部门的主管标记跟着清掉
    if (was && d.id !== deptId && (d.leaderId === mid || d.leaderId === key)) {
      d.leaderId = '';
      d.leaderName = '';
    }
  });
  if (deptId) {
    const hit = db.departments.find((d) => d.id === deptId);
    if (!hit) return { ok: false, error: '这个部门找不到了' };
    hit.members = (hit.members || []).concat([key]);
    if (mid) hit.memberIds = (hit.memberIds || []).concat([mid]);
  }
  delete mem.dept; // 老写法（成员身上挂 dept 字符串）会把部门表的归属盖掉，这里清掉
  saveDB();
  logline('[组织架构] ' + key + ' 归到「' + (deptId ? ((db.departments.find((d) => d.id === deptId) || {}).name || deptId) : '不分部门') + '」');
  return { ok: true, list: deptList() };
}
// 设置 / 取消部门主管：只能从这个部门的成员里选，传空 memberId 表示取消
function deptLeader(b) {
  const deptId = String((b && b.deptId) || '').trim();
  const memberId = String((b && b.memberId) || '').trim();
  db.departments = db.departments || [];
  const d = db.departments.find((x) => x.id === deptId);
  if (!d) return { ok: false, error: '这个部门找不到了' };
  if (!memberId) {
    d.leaderId = '';
    d.leaderName = '';
    saveDB();
    return { ok: true, list: deptList() };
  }
  const mem = (db.members || []).find((x) => x.id === memberId);
  if (!mem) return { ok: false, error: '没有这个账号' };
  if (!(d.memberIds || []).includes(memberId) && !(d.members || []).includes(mem.name)) {
    return { ok: false, error: '这个人还不在本部门，先把 TA 归进来再设主管' };
  }
  d.leaderId = memberId;
  d.leaderName = mem.name || '';
  saveDB();
  logline('[组织架构] ' + (mem.name || memberId) + ' 设为「' + d.name + '」主管');
  return { ok: true, list: deptList() };
}
function statsTeam(range, opts) {
  const today = dayKey();
  const win = rangeWindow(range, opts);
  const st = computeStats(today, win);
  const h = hostingStore();
  const items = h.items || {};
  const members = (db.members || []).map((m) => {
    const mine = db.candidates.filter((c) => c.owner === m.name);
    const { rows: platRows } = platWinRows(win);
    const platMine = (key) => platSumBy(platPlatformsOf((db.positions || []).filter((p) => p.owner === m.name)), platRows, key);
    const winMine = mine.filter((c) => inWin(c.createdAt, win));
    // 招呼 = 自己名下岗位托管打出去的量；窗口内不是今天时按 trend 里的历史比例折算（历史没有分人数据）
    const liveGreets = (db.positions || [])
      .filter((p) => p.owner === m.name)
      .reduce((a, p) => a + (((items[p.id] || {}).used) || 0), 0);
    const totalUsed = Object.keys(items).reduce((a, k) => a + (items[k].used || 0), 0);
    // 多日区间：历史每天的量没有分人记录，只能按「当前的托管份额」折算。刚过零点时 used 全为 0，
    // 这时按各人名下在招岗位数占比兜底，免得整表招呼全变成 0。
    const myPosts = (db.positions || []).filter((p) => p.owner === m.name).length;
    const allPosts = (db.positions || []).length || 1;
    const share = totalUsed ? (liveGreets / totalUsed) : (myPosts / allPosts);
    const greets = win.days === 1 ? liveGreets : Math.round(st.greets * share);
    const inboundWinSet = new Set((st.inboundWin || []).map((c) => c.id));
    return {
      id: m.id, name: m.name, role: m.role, online: !!m.online,
      // 部门：有组织架构（db.departments / member.dept）就照实显示，没有就留空、
      // 前端退到「角色」这一列（不拿公司简称冒充部门，也不编「广东亿佰佳」）。
      dept: m.dept || deptNameOf(m) || '',
      deptFrom: m.dept ? 'member' : (deptNameOf(m) ? 'org' : ''),
      posts: (db.positions || []).filter((p) => p.owner === m.name).length,
      postTitles: (db.positions || []).filter((p) => p.owner === m.name).map((p) => p.title),
      // 主动 / 投递 / 自动聊：原版把「打招呼」拆成这三个来源，用来判断量是靠找人还是靠等投递
      active: winMine.filter((c) => inboundWinSet.has(c.id)).length,
      applied: winMine.filter((c) => c.source === '岗位投递').length,
      autoChat: mine.filter((c) => c.aiAutoReplyAt && inWin(c.aiAutoReplyAt, win)).length,
      greets,
      leads: winMine.length,
      replies: winMine.filter((c) => st.repliedWin.has(c.id)).length,
      contacts: mine.filter((c) => c.contactAt && inWin(c.contactAt, win)).length,
      wechatAdded: mine.filter((c) => c.contactAt && c.contactVia === 'wechat' && inWin(c.contactAt, win)).length,
      // 账号口径漏斗：约面 = 约到时间或已进邀约后面的人；到面 = 已经面过（含往后走的）
      invited: winMine.filter((c) => c.interviewAt || ['已邀约', '已到面', '待入职', '已入职'].includes(c.stage)).length,
      arrived: winMine.filter((c) => ['已到面', '待入职', '已入职'].includes(c.stage)).length,
      // 之前这里没带窗口：卡片写着「近 7 天入职」，数其实是全库已入职的人。入职是一次性事件，
      // 有 onboardAt 就该按它就位，没它就归不到任何一个区间
      onboarded: mine.filter((c) => c.stage === '已入职' && inWin(c.onboardAt, win)).length,
      // 看过（平台曝光）：这个账号托管的岗位所属平台，在窗口内的平台原值快照里加总；
      // 没有托管岗位就当没有可归的曝光，给 null（页面显示 —，不拿 0 假装）
      // 平台口径三件：曝光（看过）/ 交换电话微信 / 接受面试。都在同一份平台原值快照上按这个账号托管的平台加总，
      // 没有托管岗位就给 null（页面显示 —，不拿 0 假装）。本系统台账的对应数在 recon 里并排摆着。
      seen: platMine('views'),
      platExchange: platMine('exchange'),
      platInterview: platMine('interview'),
    };
  });
  const sum = members.reduce((a, m) => ({
    greets: a.greets + m.greets, leads: a.leads + m.leads, replies: a.replies + m.replies,
    contacts: a.contacts + m.contacts,
    wechatAdded: a.wechatAdded + m.wechatAdded, onboarded: a.onboarded + m.onboarded,
    invited: a.invited + m.invited, arrived: a.arrived + m.arrived,
    seen: a.seen + (m.seen || 0),
    platExchange: a.platExchange + (m.platExchange || 0),
    platInterview: a.platInterview + (m.platInterview || 0),
  }), { greets: 0, leads: 0, replies: 0, contacts: 0, wechatAdded: 0, onboarded: 0, invited: 0, arrived: 0, seen: 0, platExchange: 0, platInterview: 0 });
  const overdue = (db.tasks || []).filter((t) => taskIsOverdue(t)).length;
  const ov = teamOverview(win);
  const hostedN = (db.positions || []).filter((p) => (items[p.id] || {}).on).length;
  // 账户人效顶部的横排小结（原版：账户数 / 看过 / 打招呼 / 获取联系方式 / 约面 / 入职）
  const eff = {
    accounts: members.length,
    posts: (db.positions || []).length,
    hosted: hostedN,
    seen: sum.seen,
    greets: sum.greets,
    active: members.reduce((a, m) => a + m.active, 0),
    applied: members.reduce((a, m) => a + m.applied, 0),
    autoChat: members.reduce((a, m) => a + m.autoChat, 0),
    contacts: sum.contacts,
    contactRate: sum.greets ? Math.round((sum.contacts / sum.greets) * 100) : null,
    invited: sum.invited,
    arrived: sum.arrived,
    inviteRate: sum.contacts ? Math.round((sum.invited / sum.contacts) * 100) : null,
    onboarded: sum.onboarded,
  };
  // 招呼口径的覆盖情况：历史只按天汇总（db.stats.trend），汇总到哪天为止；窗口里比它晚、又不是今天的日子，
  // 就是「没汇总」的空档——按 0 记但要说出来，别让人以为是那天真没打。
  const trendAll = (db.stats && db.stats.trend) || [];
  const lastTrendDay = trendAll.length ? trendAll[trendAll.length - 1].d : '';
  const greetGaps = [];
  if (lastTrendDay) {
    for (let t = new Date(win.from + 'T00:00:00'); t <= new Date(win.to + 'T00:00:00'); t.setDate(t.getDate() + 1)) {
      const k = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
      if (k > lastTrendDay && k !== dayKey()) greetGaps.push(k);
    }
  }
  return {
    range: win.key,
    window: { from: win.from, to: win.to, label: win.label, days: win.days },
    greetCoverage: { lastTrendDay, gaps: greetGaps },
    overview: ov,
    eff,
    rangeLabel: win.label,
    note: st.win.note || '',
    from: win.from,
    to: win.to,
    members,
    depts: deptList(), // §60 组织架构：部门列、部门筛选、部门面板都用这一份
    brief: teamBriefFor(range),
    // 卡片用与「个人数据」同源的数，明细用分人的数（口径不同，表头写明「带电话」）
    statement: { contacts: st.contactsN, greets: st.greets, leads: st.leadsInWin.length, inbound: (st.inboundWin || []).length },
    total: sum,
    // 单日：联系方式 / 招呼；多日：招呼是按当前托管占比折算的，转化改按「线索 → 联系方式」算，避免混口径
    // 单日算转化；多日的「招呼」是折算值、表和卡片来源不同，索性不给转化率，免得算出 100% 这种没意义的数
    conversion: win.days === 1 ? (sum.greets ? Number(((sum.contacts / sum.greets) * 100).toFixed(1)) : 0) : null,
    lostReasons: st.lostReasons,
    lostList: st.lostList,
    lostTotal: st.lostTotal,
    overdue,
    funnel: st.funnel,
    recon: teamRecon(st, win, members, sum),
  };
}

/* ---------------- CSV 导出 ---------------- */

function csvCell(v) {
  let t = String(v == null ? '' : v);
  // 防 CSV 公式注入：= + - @ 制表符 回车 开头的单元格前置单引号，Excel 打开时不当公式执行
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}

function csvText(rows) {
  // Excel 双击不乱码：UTF-8 BOM + CRLF
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function exportPersonal(range) {
  const d = statsPersonal(range);
  const rows = [];
  rows.push(['亿招通 · 个人数据', d.rangeLabel, `${d.from} ~ ${d.to}`]);
  rows.push([]);
  rows.push(['指标', '数值', '说明']);
  rows.push(['招呼', d.today.greets, `${d.rangeLabel}托管打出去的量`]);
  rows.push(['线索', d.today.leads, '进今日跟进的条数']);
  rows.push(['拿到联系方式', d.today.contacts, `转化 ${d.today.conversion}%`]);
  rows.push(['入职', d.today.onboarded, `在库已入职 ${d.today.onboardedAll} 人`]);
  rows.push(['在聊', d.today.chatting, `未读 ${d.today.unread}`]);
  rows.push([]);
  rows.push(['平台', '在招岗位', '线索', `${d.rangeLabel}新增`, '回过话', '有联系方式']);
  for (const p of d.platform) rows.push([p.name, p.posts, p.greets, p.newIn, p.replies, p.contacts]);
  rows.push([]);
  rows.push(['漏斗（在库候选人）', '人数']);
  rows.push(['触达', d.funnel.reach]);
  rows.push(['回过话', d.funnel.replied]);
  rows.push(['拿到联系方式', d.funnel.contact]);
  rows.push(['到面', d.funnel.interviewed]);
  rows.push(['入职', d.funnel.onboarded]);
  rows.push([]);
  rows.push(['建议', '']);
  for (const a of d.advice) rows.push([({ good: '值得加', tip: '可考虑', warn: '该收手' })[a.level] || '', a.text]);
  return { name: `个人数据-${d.rangeLabel}-${d.to}.csv`, body: csvText(rows) };
}

// 「数从哪来」的导出：把某一行对应的本系统名单全量导出（页面上只给前 8 个名字，全量要能拿去核）
// 体检提醒的单元格文字（§51）：一天一个平台一行，最多带 3 句，多的折成「共 N 条」
function platWarnText(r, pf) {
  const w = r && r.warns && r.warns[pf];
  if (!Array.isArray(w) || !w.length) return '';
  return w.slice(0, 3).join('；') + (w.length > 3 ? '；…（共 ' + w.length + ' 条）' : '');
}
function exportPlatDays(platform, range) {
  // 平台原值逐天 CSV：窗口里每一天一行，缺采的那天标「缺采」而不是补 0（对账时最怕拿 0 当真实数）
  const snap = db.platformSnap || platformSnapSeed();
  const p = platform === '58' || platform === 'liepin' || platform === 'zhaopin' ? platform : 'boss';
  const win = rangeWindow(range || 'week');
  const LAB = { boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘' };
  const byDay = {};
  (snap.days || []).forEach((r) => { byDay[r.d] = r; });
  const rows = [['亿招通 · 平台原值逐天', LAB[p] || p, win.label, win.from + ' ~ ' + win.to]];
  rows.push([]);
  rows.push(['日期', '平台 · 我打招呼', '平台 · 牛人新招呼', '平台 · 收获简历', '平台 · 交换电话微信', '平台 · 接受面试', '平台 · 曝光', '本系统 · 打招呼', '本系统 · 换到联系方式', '本系统 · 到面', '差（招呼：平台 − 本系统）', '差（换联系方式：平台 − 本系统）', '差（到面：平台 − 本系统）', '状态', '体检提醒']);
  const sum = { greet: 0, newGreet: 0, resume: 0, exchange: 0, interview: 0, views: 0 };
  // 本系统那三列跟对账表同一份取人规则（reconPredsOf），只是按天切：同一天里各数各的
  const oursOn = (kk, dk) => {
    const f = reconPredsOf({ from: dk, to: dk })[kk];
    return f ? (db.candidates || []).filter(f).length : 0;
  };
  const oursSum = { greet: 0, exchange: 0, interview: 0 };
  let got = 0;
  let miss = 0;
  for (let t = new Date(win.from + 'T00:00:00').getTime(); t <= new Date(win.to + 'T00:00:00').getTime(); t += 86400000) {
    const d = new Date(t);
    const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const r = byDay[k];
    const ok = r && r.collected !== false;
    if (ok) {
      got += 1;
      const v = r[p] || {};
      ['greet', 'newGreet', 'resume', 'exchange', 'interview', 'views'].forEach((kk) => { sum[kk] += Number(v[kk] || 0); });
      const og = oursOn('greet', k); const oe = oursOn('exchange', k); const oi = oursOn('interview', k);
      oursSum.greet += og; oursSum.exchange += oe; oursSum.interview += oi;
      rows.push([k, v.greet || 0, v.newGreet || 0, v.resume || 0, v.exchange || 0, v.interview || 0, v.views || 0, og, oe, oi, (Number(v.greet || 0) - og), (Number(v.exchange || 0) - oe), (Number(v.interview || 0) - oi), '已采', platWarnText(r, p)]);
    } else {
      miss += 1;
      const og = oursOn('greet', k); const oe = oursOn('exchange', k); const oi = oursOn('interview', k);
      oursSum.greet += og; oursSum.exchange += oe; oursSum.interview += oi;
      rows.push([k, '', '', '', '', '', '', og, oe, oi, '', '', '', r ? '缺采' : '没这一天', platWarnText(r, p)]);
    }
  }
  rows.push([]);
  rows.push(['合计', sum.greet, sum.newGreet, sum.resume, sum.exchange, sum.interview, sum.views, oursSum.greet, oursSum.exchange, oursSum.interview, (sum.greet - oursSum.greet), (sum.exchange - oursSum.exchange), (sum.interview - oursSum.interview), '已采 ' + got + ' 天 / 缺 ' + miss + ' 天', '']);
  rows.push([]);
  rows.push(['数据来源：' + (snap.source === 'push' ? '外部采集通道（推送）' : snap.source === 'pull' ? '外部采集通道（拉取）' : '本地演示采集器') + (snap.lastPushedAt ? '；最近上报 ' + String(snap.lastPushedAt).slice(0, 16).replace('T', ' ') : '')]);
  rows.push(['缺采的日子是空白而不是 0：那天没有采到，就是不知道，不是没有发生。']);
  rows.push(['本系统三列按候选人明细逐天数：打招呼 = 托管在当天新打出去的人，换到联系方式 = 当天真的换到手的人，到面 = 当天已到面 / 待入职 / 已入职的人。']);
  rows.push(['三个差列都是「平台 − 本系统」：招呼 / 换联系方式 / 到面。换联系方式与到面的取人时点两边差得更远（平台记的是事件发生，本系统记的是人停在哪个阶段），差多少都先看一眼再下结论。']);
  rows.push(['平台那六列是平台后台自己数的口径，本系统这三列是台账里真发生的事；两边不该强行相等，差列只是把差摆出来，不是判谁错。']);
  return { name: '平台原值逐天-' + (LAB[p] || p) + '-' + win.to + '.csv', body: csvText(rows) };
}
// 逐天 × 按平台并排（§44.3）：一天一行，三个平台各三列并排，本系统三列放在最后
function exportPlatDaysAll(range, group, order) {
  const snap = db.platformSnap || platformSnapSeed();
  const win = rangeWindow(range || 'week');
  const LAB = { boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘' };
  const PFS_ALL = ['boss', '58', 'liepin', 'zhaopin'];
  // 只并「这段窗口里真有数」的平台：智联要是没采到，就不给它开空列（不填假 0）
  const hasPfData = (pf) => (snap.days || []).some((r) => r && r.collected !== false && r[pf]);
  const PFS = PFS_ALL.filter(hasPfData);
  const droppedPf = PFS_ALL.filter((pf) => PFS.indexOf(pf) < 0);
  if (!PFS.length) PFS.push('boss');
  // 列序跟着屏幕上看到的走：前端把当前排序结果按逗号传过来（order=boss,zhaopin,58），
  // 服务端只按它重排「有数的那些」；order 里没提到的平台排后面，顺序仍按固定序。
  const want = String(order || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (want.length) {
    PFS.sort((a, b) => {
      const ia = want.indexOf(a); const ib = want.indexOf(b);
      if (ia < 0 && ib < 0) return PFS_ALL.indexOf(a) - PFS_ALL.indexOf(b);
      if (ia < 0) return 1;
      if (ib < 0) return -1;
      return ia - ib;
    });
  }
  // group=full 时六个指标全并排（列多，但一屏能看全）；默认只并三列
  const full = group === 'full';
  const KEYS = full ? ['greet', 'newGreet', 'resume', 'exchange', 'interview', 'views'] : ['greet', 'resume', 'exchange'];
  const KN = { greet: '我打招呼', newGreet: '牛人新招呼', resume: '收获简历', exchange: '交换电话微信', interview: '接受面试', views: '曝光' };
  const byDay = {};
  (snap.days || []).forEach((r) => { byDay[r.d] = r; });
  const rows = [['亿招通 · 平台原值逐天（按平台并排' + (full ? ' · 全部六项' : '') + '）', win.label, win.from + ' ~ ' + win.to]];
  rows.push([]);
  const head = ['日期'];
  PFS.forEach((pf) => KEYS.forEach((k) => head.push(LAB[pf] + ' · ' + KN[k])));
  ['本系统 · 打招呼', '本系统 · 换到联系方式', '本系统 · 到面', '状态', '体检提醒'].forEach((x) => head.push(x));
  rows.push(head);
  const sum = {};
  PFS.forEach((pf) => { sum[pf] = {}; KEYS.forEach((kk) => { sum[pf][kk] = 0; }); });
  const oursOn = (kk, dk) => { const f = reconPredsOf({ from: dk, to: dk })[kk]; return f ? (db.candidates || []).filter(f).length : 0; };
  const oursSum = { greet: 0, exchange: 0, interview: 0 };
  let got = 0;
  let miss = 0;
  for (let t = new Date(win.from + 'T00:00:00').getTime(); t <= new Date(win.to + 'T00:00:00').getTime(); t += 86400000) {
    const d = new Date(t);
    const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const r = byDay[k];
    const gotPf = PFS.filter((pf) => r && r[pf] && r.collected !== false);
    const line = [k];
    PFS.forEach((pf) => {
      const v = (r && r[pf]) || null;
      const has = !!(r && r.collected !== false && v);
      KEYS.forEach((kk) => {
        if (!has) { line.push(''); return; }
        const n = Number(v[kk] || 0);
        sum[pf][kk] += n;
        line.push(n);
      });
    });
    const og = oursOn('greet', k); const oe = oursOn('exchange', k); const oi = oursOn('interview', k);
    oursSum.greet += og; oursSum.exchange += oe; oursSum.interview += oi;
    line.push(og, oe, oi);
    if (gotPf.length) { got += 1; line.push('已采 ' + gotPf.map((pf) => LAB[pf]).join('、')); }
    else { miss += 1; line.push(r ? '缺采' : '没这一天'); }
    const dayWarn = gotPf.map((pf) => { const w = platWarnText(r, pf); return w ? LAB[pf] + '：' + w : ''; }).filter(Boolean);
    line.push(dayWarn.join(' / '));
    rows.push(line);
  }
  rows.push([]);
  const total = ['合计'];
  PFS.forEach((pf) => KEYS.forEach((kk) => total.push(sum[pf][kk])));
  total.push(oursSum.greet, oursSum.exchange, oursSum.interview, '已采 ' + got + ' 天 / 缺 ' + miss + ' 天', '');
  rows.push(total);
  rows.push([]);
  rows.push(['数据来源：' + (snap.source === 'push' ? '外部采集通道（推送）' : snap.source === 'pull' ? '外部采集通道（拉取）' : '本地演示采集器') + (snap.lastPushedAt ? '；最近上报 ' + String(snap.lastPushedAt).slice(0, 16).replace('T', ' ') : '')]);
  rows.push(['缺采的日子是空白而不是 0：那天没有采到，就是不知道，不是没有发生。']);
  rows.push([full ? '这里是六个指标全并排（我打招呼 / 牛人新招呼 / 收获简历 / 交换电话微信 / 接受面试 / 曝光），列多、适合一屏看全。' : '这里每个平台只并排三列（我打招呼 / 收获简历 / 交换电话微信）；要看另外三项（牛人新招呼 / 接受面试 / 曝光）用「导出逐天（并排·全列）」。']);
  rows.push(['各平台各数各的口径，本系统三列是同一份台账；同一天并排看的是「哪个平台多、多多少」，不是判谁错。']);
  if (droppedPf.length) rows.push(['这段窗口里 ' + droppedPf.map((pf) => LAB[pf]).join('、') + ' 没有采到数，没并出来（不填假 0；等采集器报上来，再导一次就有了）。']);
  return { name: '平台原值逐天-按平台并排' + (full ? '-全列' : '') + '-' + win.to + '.csv', body: csvText(rows) };
}

function exportReconEvidence(range, key) {
  const win = rangeWindow(range || 'week');
  const preds = reconPredsOf(win);
  const f = preds[key];
  const LAB = { boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘', yupao: '鱼泡' };
  const out = [];
  out.push(['亿招通 · 对账证据', key || '', win.label, win.from + ' ~ ' + win.to]);
  out.push([]);
  if (!f) {
    out.push(['这一行没有本系统对应数（平台独有口径，只导得出平台侧）']);
  } else {
    out.push(['姓名', '平台', '岗位', '时间', '阶段', '来源', '电话']);
    const list = (db.candidates || []).filter(f);
    const posTitle = (id) => ((db.positions || []).find((p) => p.id === id) || {}).title || '';
    for (const c of list) {
      const at = (c.contactAt && inWin(c.contactAt, win) ? c.contactAt : c.createdAt) || '';
      const ph = c.contactAt && c.contactVia !== 'wechat' && c.phone ? maskPhone(c.phone) : '';
      out.push([c.name || '', LAB[c.platform] || c.platform || '', posTitle(c.positionId), String(at).slice(0, 16).replace('T', ' '), c.stage || '', c.source || '', ph]);
    }
    out.push([]);
    out.push(['合计', list.length + ' 人', '口径：' + win.label + '内，按这一行的取人规则数出来的']);
  }
  return { name: '对账证据-' + (key || 'x') + '-' + win.to + '.csv', body: csvText(out) };
}
function exportTeam(range, opts) {
  const d = statsTeam(range, opts);
  const rows = [];
  rows.push(['亿招通 · 团队数据', d.rangeLabel, `${d.from} ~ ${d.to}`]);
  rows.push([]);
  rows.push(['成员', '角色', '招呼', '线索', '回过话', '带电话', '加微信', '入职', '在线']);
  for (const m of d.members) {
    rows.push([m.name, m.role, m.greets, m.leads, m.replies, m.contacts, m.wechatAdded, m.onboarded, m.online ? '在线' : '离线']);
  }
  rows.push(['合计', '', d.total.greets, d.total.leads, d.total.replies, d.total.contacts, d.total.wechatAdded, d.total.onboarded, d.conversion == null ? '多日不折算' : `转化 ${d.conversion}%`]);
  rows.push([]);
  rows.push(['超时未跟', d.overdue, '近 24 小时没跟上、已回收的线索']);
  if (d.range !== 'day') rows.push(['口径说明', '', '多日视图的「招呼」按当前托管占比折算（历史没有分人数据）；线索/回话/联系方式是这期间新进的；转化按「线索 → 联系方式」算。']);
  rows.push([]);
  rows.push(['漏斗（在库候选人）', '人数']);
  rows.push(['触达', d.funnel.reach]);
  rows.push(['回过话', d.funnel.replied]);
  rows.push(['拿到联系方式', d.funnel.contact]);
  rows.push(['到面', d.funnel.interviewed]);
  rows.push(['入职', d.funnel.onboarded]);
  rows.push([]);
  rows.push(['流失原因（近 30 天）', '人数']);
  for (const [k, v] of Object.entries(d.lostReasons || {})) rows.push([k, v]);
  return { name: `团队数据-${d.rangeLabel}-${d.to}.csv`, body: csvText(rows) };
}

/* ------------------ 风控：账号出事之前，先看见它 ------------------ */
// 平台不会在限流前提醒你。能提前看见的只有这些数字：
// 今天还剩多少额度、发得多密、发出去的话有几成人接、话术重复得多不多。
// 这不是「预测封号」，是把已经偏了的指标摆出来——判断还是人做。
function riskScan(opts) {
  const day = dayKey();
  const items = [];
  const hs = hostingStore();

  // ⓪ 平台态：平台那边先出事。原版这一栏排在最前，因为这类问题不处理，
  // 后面的 AI 指标再漂亮，招呼也发不出去。
  const posAll = db.positions || [];
  const hostingPos = posAll.filter((p) => hs.items && hs.items[p.id] && hs.items[p.id].on);
  const stoppedPos = hostingPos.filter((p) => p.platformStatus && String(p.platformStatus).indexOf('停招') >= 0);
  if (stoppedPos.length) {
    items.push({ kind: 'pos-stopped', source: 'platform', level: 'high', title: '平台侧的岗位状态不对',
      why: `${stoppedPos.length} 个托管岗位在平台后台已停招：${stoppedPos.slice(0, 3).map((p) => p.title).join('、')}${stoppedPos.length > 3 ? ' 等' : ''}。`,
      advice: '托管还在跑，但平台那边已经不接新招呼了。要么去后台上架，要么这边先把这个岗位的托管暂停。',
      metrics: { count: stoppedPos.length } });
  }
  const neverSynced = hostingPos.filter((p) => !p.syncedAt);
  if (neverSynced.length) {
    items.push({ kind: 'pos-nosync', source: 'platform', level: 'mid', title: '托管岗位还没同步过平台状态',
      why: `${neverSynced.length} 个托管岗位从没同步过：${neverSynced.slice(0, 3).map((p) => p.title).join('、')}${neverSynced.length > 3 ? ' 等' : ''}。`,
      advice: '页面上的岗位状态是本地记的，平台那边是不是还在招没人知道。去「岗位管理」点一次「一键同步」。',
      metrics: { count: neverSynced.length } });
  }
  // 这两个平台在本地版没有登录态（跟「岗位管理 → 平台登录」那一栏同一份口径）
  // §71 P2：按平台拆开——一个平台一条（58 / 智联各自的登录态是两件事），
  // 而且只在这里报一次，岗位卡和设备卡的账号级行都按 same kind 认（静默键共用）
  const LOGIN_OFF = { '58': '58招聘', zhaopin: '智联招聘' };
  Object.keys(LOGIN_OFF)
    // §72 Q3：采集器既然报了 login.<plat>=true，这条就不该再出现（报 false / 没报才按本地口径推）
    .filter((id) => {
      const L = platLoginOf(id);
      if (L.known && L.ok) return false;
      return hostingPos.some((p) => (p.platforms || []).indexOf(id) >= 0);
    })
    .forEach((id) => {
      const n = hostingPos.filter((p) => (p.platforms || []).indexOf(id) >= 0).length;
      items.push({ kind: 'login-plat-' + id, source: 'platform', level: 'mid', title: '平台登录态没接上',
        why: `${LOGIN_OFF[id]} 还没接登录态，${n} 个托管岗位在那边招人。`,
        advice: '这个平台上的招呼发不出去、消息也读不到。要发就去平台窗口扫码登录，接上以后这条会自己消失。',
        metrics: { platform: id, count: n } });
    });
  // §71 P1：BOSS 登录态 / 窗口最小化是「今天平台那边出的事」，账号卡上要能点「去处理」，
  // 所以风险提示里也立一条——静默键与账号卡共用同一个 kind，静默一次两边一起收
  acctEventList(opts && opts.dev)
    .filter((ev) => ev.kind === 'acct-boss-login' || ev.kind === 'acct-boss-min' || ev.kind.indexOf('stale-') === 0)
    .forEach((ev) => {
      const soft = ev.kind.indexOf('stale-') === 0;
      items.push({ kind: ev.kind, source: 'platform', level: 'mid', title: ev.title, why: ev.detail,
        advice: soft
          ? '先确认采集器还在跑：确实还登录着就点「我这边报一下」报一次已登录，这条会自己消失。'
          : '处理一次就够：这个账号下所有托管岗位一起恢复。',
        metrics: { platform: ev.platform, soft } });
    });
  if (!(db.settings && db.settings.wechat && db.settings.wechat.name) && hostingPos.length) {
    items.push({ kind: 'no-wechat', source: 'platform', level: 'mid', title: '没有可用的微信号',
      why: `托管 ${hostingPos.length} 个岗位在招人，但一个微信号都没分配：加微信会降级成打电话。`,
      advice: '去右上角「未分配微信号」挂一个号，或者先把「获取微信」这条从流程里关掉，别让人以为在加。',
      metrics: { count: hostingPos.length } });
  }

  // ① 今日招呼还剩多少
  let used = 0;
  let cap = 0;
  // hs.items 是 { 岗位id: {...} } 的字典，不是数组
  Object.values(hs.items || {}).forEach((it) => {
    // state 的取值是 running / paused / off，用「不在跑」来排除，别假设只有 on
    if (!it || !['running', 'on'].includes(it.state)) return;
    const u = it.usedDay === day ? (it.used || 0) : 0;
    used += u;
    cap += greetCap(it);
  });
  if (cap > 0) {
    const pct = used / cap;
    if (pct >= 0.9) {
      items.push({ kind: 'cap', source: 'ai', level: pct >= 1 ? 'high' : 'mid', title: '今天的招呼额度基本打满了',
        why: `已打 ${used} / ${cap} 条（${Math.round(pct * 100)}%）。`,
        advice: '额度是平台给的，打满还硬发最容易被限流。剩下的事用打电话和回消息解决，别再点「再打一轮」。',
        metrics: { used, cap } });
    }
  }

  // ② 发得有多密（按最近 24 小时里最挤的那个小时算）
  const aiMsgs = (db.messages || []).filter((m) => m.role === 'ai' && m.at);
  const recent = aiMsgs.filter((m) => Date.now() - new Date(m.at).getTime() < 86400000);
  const byHour = {};
  recent.forEach((m) => { const h = String(m.at).slice(0, 13); byHour[h] = (byHour[h] || 0) + 1; });
  const peak = Object.values(byHour).reduce((a, b) => Math.max(a, b), 0);
  if (peak >= 25) {
    items.push({ kind: 'burst', source: 'ai', level: peak >= 40 ? 'high' : 'mid', title: '有一小时发得太密',
      why: `最近 24 小时里最挤的一小时发了 ${peak} 条招呼。`,
      advice: '真人不会一小时打 40 个招呼。去「额度与节奏」把上限调低，或者把时间窗拉开（09:00–12:00 / 14:00–18:30 这种）。',
      metrics: { peak } });
  }

  // ③ 发出去的话有没有人接
  const candMsgs = (db.messages || []).filter((m) => m.role === 'candidate' && m.at
    && Date.now() - new Date(m.at).getTime() < 7 * 86400000);
  const ai7 = aiMsgs.filter((m) => Date.now() - new Date(m.at).getTime() < 7 * 86400000);
  if (ai7.length >= 20) {
    const rate = candMsgs.length / ai7.length;
    if (rate < 0.08) {
      items.push({ kind: 'low-reply', source: 'ai', level: 'high', title: '回复率低得有点危险',
        why: `近 7 天发出去 ${ai7.length} 条，只收到 ${candMsgs.length} 条回话（${(rate * 100).toFixed(1)}%）。`,
        advice: '平台把「发了没人理」当成内容不受欢迎的信号。先改第一句话（说清楚岗位、工资、地点），别再靠加量硬拉。',
        metrics: { sent: ai7.length, replied: candMsgs.length, rate: Number((rate * 100).toFixed(1)) } });
    }
  }

  // ④ 话术重复度（同一句话反复发，是典型的机器特征）
  const last40 = recent.slice(-40).map((m) => String(m.text || '').trim());
  if (last40.length >= 10) {
    const cnt = {};
    last40.forEach((t) => { if (t) cnt[t] = (cnt[t] || 0) + 1; });
    const topText = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    const topN = topText ? cnt[topText] : 0;
    const share = topN / last40.length;
    if (share >= 0.5) {
      items.push({ kind: 'repeat', source: 'ai', level: 'mid', title: '最近发的招呼几乎一模一样',
        why: `最近 40 条里有 ${topN} 条是同一句（${Math.round(share * 100)}%）。`,
        advice: '同一句话高频重复是机器账号最明显的特征。在「话术模板」里多写几条，让招呼轮着来；卖点也可以换着讲。',
        metrics: { topN, sample: topText.slice(0, 30) } });
    }
  }

  // ⑤ 平台口径和本系统记账差得太多（对账表 §33 的自动提醒：差摆出来还不够，得有人看见）
  try {
    const rw = rangeWindow((opts && opts.reconRange) || uiReconRange() || 'week');
    const rc = teamRecon(computeStats(dayKey(), rw), rw, db.members || [], null);
    const bad = (rc.rows || []).filter((r) => r.plat != null && r.ours != null
      && Math.abs(r.plat - r.ours) >= Math.max(20, Math.round(r.plat * 0.25)));
    if (bad.length) {
      const top = bad.slice(0, 3);
      items.push({ kind: 'recon-gap', source: 'platform', level: bad.some((r) => Math.abs(r.plat - r.ours) >= Math.max(50, r.plat * 0.5)) ? 'high' : 'mid',
        title: '平台口径和本系统记账对不上', ackKey: 'recon-gap:' + rw.key, range: rw.key, rangeLabel: rw.label, window: { from: rw.from, to: rw.to },
        why: rw.label + '：' + top.map((r) => r.label + ' 平台 ' + r.plat + ' / 系统 ' + r.ours + '（差 ' + (r.plat - r.ours) + '）').join('；') + '。',
        advice: '去「团队数据 → 平台口径 vs 本系统记账」（右边可以先把这个窗口切过去），点每一行的「数从哪来」能看到平台逐天和本系统这一列点到人：先确认是不是平台重复计数，再看是不是有量本系统没接住。',
        metrics: { rows: bad.map((r) => ({ key: r.key, plat: r.plat, ours: r.ours })) } });
    }
  } catch (e) { /* 对账算不出来不该把风险卡整块弄崩 */ }
  // 「已处理 / 稍后再说」：静默到点自动回来。不做永久屏蔽——差被永久藏起来，等于没做对账。
  const _nowT = Date.now();
  const _ack = db.riskAck || {};
  // 静默的键：默认按 kind，对账那条按「kind + 窗口」——换个窗口就是另一件事，不能互相静默掉
  const ackKeyOf = (it) => it.ackKey || it.kind;
  const ackOf = (it) => { const a = _ack[ackKeyOf(it)]; return (a && a.until && new Date(a.until).getTime() > _nowT ? a : null); };
  const muted = items.filter((it) => ackOf(it)).map((it) => {
    const a = ackOf(it);
    return { kind: ackKeyOf(it), baseKind: it.kind, title: it.title, source: it.source || 'ai', level: it.level, action: a.action, by: a.by || '', note: a.note || '', at: a.at, until: a.until,
      hist: (a.history || []).length, history: (a.history || []).slice(0, 8) };
  });
  const live = items.filter((it) => !ackOf(it));
  // 落一行历史：同一天同一类只记一次，避免日志被刷满
  if (live.length) {
    db.riskLog = db.riskLog || [];
    live.forEach((it) => {
      const key = day + ':' + ackKeyOf(it);
      if (db.riskLog.some((x) => x.key === key)) return;
      db.riskLog.unshift({ key, kind: it.kind, source: it.source || 'ai', level: it.level, title: it.title, at: nowISO() });
      db.riskLog = db.riskLog.slice(0, 120);
      saveDB();
    });
  }

  const level = live.some((x) => x.level === 'high') ? 'high' : live.length ? 'mid' : 'ok';
  const rwBack = rangeWindow((opts && opts.reconRange) || uiReconRange() || 'week');
  const ackLog = (db.riskAckLog || []).slice(0, 30);
  return { checkedAt: nowISO(), level, items: live, muted, used, cap, history: (db.riskLog || []).slice(0, 12), reconRange: rwBack.key, reconRangeLabel: rwBack.label, ackLog, prefs: { reconRange: uiReconRange() || 'week' } };
}

// §75 T3：静默时长 / 过期阈值是「这台机器」层的数值（1–72 小时），存 db.prefsDev[设备号]，老值在 db.settings 里做兜底
const SETTING_NUM = { ackLogin: [1, 24], ackMin: [1, 24], ackPlat: [1, 24], staleBoss: [1, 72], stale58: [1, 72], staleZhaopin: [1, 72] };
// 界面偏好：一个账号一份（db.prefs[账号名]），刷新 / 换页回来还是上次那几段
// —— 从「只记对账窗口」扩到：团队页区间、平台原值（平台 + 天数）、人才库筛选（阶段 / 排序 / 平台 / 勾选项）
const PREF_VALID = {
  reconRange: ['day', 'week', 'month'],
  statsRange: ['day', 'yesterday', 'week', 'month'],
  platPlatform: ['boss', '58', 'liepin', 'zhaopin'],
  platDays: [7, 14, 30],
  candSeg: ['all', 'noreply', 'reply', 'lead', 'following', 'invited', 'interviewed', 'pending_onboard', 'onboarded', 'active', 'lost', 'rejected'],
  candSort: ['new', 'old', 'active', 'stage'],
  candPlatform: null,
  candHas: ['phone', 'wechat', 'overdue'],
  posTab: ['settings', 'platform', 'knowledge'],
  candView: ['list', 'timeline'],
  posHuntMore: [true, false],
  reconPfSort: ['fixed', 'plat', 'ours'],
  reconByPf: [true, false],
  statsTab: ['output', 'funnel', 'platform'],
  wxCur: null, // §67：默认看哪条微信号（值是 settings.lines 里的 id，动态校验）
  // §75 T3：数字，范围见 SETTING_NUM（下面单独校验，不走白名单）
  ackLogin: null, ackMin: null, ackPlat: null, staleBoss: null, stale58: null, staleZhaopin: null,
};
function prefAccount() { return String((db.user && actorName()) || 'default').slice(0, 40); }
// 这台机器的编号由前端生成（localStorage 里一把），只为把「只记这台机器」的偏好分开放。
function prefDevId(v) { return String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40); }
function prefsStores() {
  db.prefs = db.prefs || {};
  db.prefsDev = db.prefsDev || {};
  db.prefDropped = Array.isArray(db.prefDropped) ? db.prefDropped : [];
  const acc = prefAccount();
  // 老数据迁移：§38 只存过一个 db.ui.reconRange，这里折进账号偏好，别让它消失
  if (db.ui && db.ui.reconRange) {
    db.prefs[acc] = Object.assign({}, db.prefs[acc], { reconRange: db.ui.reconRange });
    delete db.ui;
    saveDB();
  }
  return { acc };
}
// 两级：这台机器记得的（db.prefsDev[设备号]）打底，账号记得的（db.prefs[账号]）盖上去。
function prefsMerge(acc, dev) {
  prefsStores();
  const device = dev ? (db.prefsDev[dev] || {}) : {};
  const account = db.prefs[acc] || {};
  return Object.assign({}, device, account);
}
function prefsLayer(acc, dev, scope) {
  prefsStores();
  if (scope === 'device') return dev ? (db.prefsDev[dev] || {}) : {};
  return db.prefs[acc] || {};
}
function prefsOf(dev) { return prefsMerge(prefAccount(), prefDevId(dev)); }
function uiReconRange() {
  const v = prefsOf().reconRange || '';
  return v === 'day' || v === 'week' || v === 'month' ? v : '';
}
// 一个校验器，保存 / 导入 都走它：认不出的键进 bad，空值等于删掉这一项。
function prefsApply(layer, body) {
  const cur = Object.assign({}, layer || {});
  const bad = [];
  Object.keys(body || {}).forEach((k) => {
    if (k === 'dev' || k === 'scope' || k === 'prefs') return;
    if (!(k in PREF_VALID)) { bad.push(k); return; }
    const v = body[k];
    if (k === 'candPlatform') {
      if (v === '' || v == null) { delete cur[k]; return; }
      if (Object.prototype.hasOwnProperty.call(PLATFORM_LABEL, String(v))) cur[k] = String(v); else bad.push(k);
      return;
    }
    if (k === 'wxCur') {
      if (v === '' || v == null) { delete cur[k]; return; }
      const hit = lineList().some((x) => x.id === String(v));
      if (hit) cur[k] = String(v); else bad.push(k);
      return;
    }
    if (k in SETTING_NUM) {
      if (v === '' || v == null) { delete cur[k]; return; }
      const rg = SETTING_NUM[k];
      const n = Number(v);
      if (Number.isFinite(n) && n >= rg[0] && n <= rg[1]) cur[k] = Math.round(n); else bad.push(k);
      return;
    }
    if (k === 'candHas') {
      const arr = Array.isArray(v) ? v.filter((x) => PREF_VALID.candHas.indexOf(String(x)) >= 0) : [];
      if (arr.length) cur[k] = arr; else delete cur[k];
      return;
    }
    if (v === '' || v == null) { delete cur[k]; return; }
    if (Array.isArray(PREF_VALID[k]) && PREF_VALID[k][0] === true) {
      const bb = v === true || v === 'true' || v === 1 || v === '1';
      const bf = v === false || v === 'false' || v === 0 || v === '0';
      if (bb || bf) cur[k] = bb; else bad.push(k);
      return;
    }
    const legal = PREF_VALID[k];
    if (legal.indexOf(v) >= 0) cur[k] = v; else bad.push(k);
  });
  return { cur, bad };
}
// 这台机器上还记着哪些账号的偏好（用于「拿来用」）；当前账号永远在列表里。
function prefsAccounts() {
  prefsStores();
  const acc = prefAccount();
  const out = Object.keys(db.prefs).map((k) => ({ account: k, count: Object.keys(db.prefs[k] || {}).length, prefs: db.prefs[k] || {} }));
  if (!out.some((x) => x.account === acc)) out.push({ account: acc, count: 0, prefs: {} });
  return out.sort((x, y) => (x.account === acc ? -1 : y.account === acc ? 1 : y.count - x.count));
}
// 预览导入：只说会写什么、覆盖什么、清掉什么，不动数据。
// 一层内的差异（不动数据）：prefsPreview / prefsImport 共用
function prefDiffLayer(before, p) {
  const r = prefsApply(Object.assign({}, before || {}), p || {});
  const add = [];
  const overwrite = [];
  const clear = [];
  if (!r.bad.length) {
    Object.keys(p || {}).forEach((k) => {
      if (k === 'dev' || k === 'scope' || k === 'prefs' || k === 'layers') return;
      if (!(k in PREF_VALID)) return;
      const had = (before || {})[k];
      const now = r.cur[k];
      if (now === undefined) { if (had !== undefined) clear.push({ k, from: had }); return; }
      if (had === undefined) add.push({ k, to: now });
      else if (JSON.stringify(had) !== JSON.stringify(now)) overwrite.push({ k, from: had, to: now });
    });
  }
  return { bad: r.bad, cur: r.cur, add, overwrite, clear, total: add.length + overwrite.length + clear.length };
}
function prefsPreview(b) {
  const body = b || {};
  const devId = prefDevId(body.dev);
  prefsStores();
  // 文件里带两层（§43.3「两层一起导出」的产物）时按两层分别算差异，别硬塞进一层
  if (body.layers && typeof body.layers === 'object' && !Array.isArray(body.layers)) {
    const accKey = prefAccount();
    const la = prefDiffLayer(db.prefs[accKey] || {}, body.layers.account || {});
    const ld = devId ? prefDiffLayer(db.prefsDev[devId] || {}, body.layers.device || {}) : { bad: [], add: [], overwrite: [], clear: [], total: 0 };
    const bad = la.bad.concat(ld.bad);
    if (bad.length) return { ok: false, error: '这几项读不懂：' + bad.join('、') };
    if (!devId && Object.keys(body.layers.device || {}).length) return { ok: false, error: '这台机器的编号丢了，刷新一下再试（文件里有机器层那部分）' };
    return { ok: true, scope: 'both', account: accKey, device: devId, parts: { account: la, device: ld }, total: la.total + ld.total };
  }
  const p = body.prefs;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: '导入文件里没有 prefs 对象' };
  const sc = body.scope === 'device' ? 'device' : 'account';
  if (sc === 'device' && !devId) return { ok: false, error: '这台机器的编号丢了，刷新一下再试' };
  const key = sc === 'device' ? devId : prefAccount();
  const store = sc === 'device' ? db.prefsDev : db.prefs;
  const d = prefDiffLayer(store[key] || {}, p);
  if (d.bad.length) return { ok: false, error: '这几项读不懂：' + d.bad.join('、') };
  return { ok: true, scope: sc, account: prefAccount(), device: devId, add: d.add, overwrite: d.overwrite, clear: d.clear, total: d.total };
}

// 偏好改动小本子（§45.3）：谁、什么时候、把哪几项从什么改成什么。按账号存，设备层的改动也记在账号名下。
function prefLogPush(entry, dev) {
  prefsStores();
  db.prefLog = db.prefLog && typeof db.prefLog === 'object' ? db.prefLog : {};
  const acc = prefAccount();
  const arr = Array.isArray(db.prefLog[acc]) ? db.prefLog[acc] : [];
  arr.unshift(Object.assign({ at: nowISO(), by: String((db.user && actorName()) || '我').slice(0, 40), dev: String(dev || '').slice(0, 40) }, entry || {}));
  db.prefLog[acc] = arr.slice(0, 100);
}
function prefLogClear() {
  // 清空当前账号的改动记录（§47.2）：只清这本小本子，偏好本身一项都不动
  const acc = prefAccount();
  if (!db.prefLog) db.prefLog = {};
  const n = (db.prefLog[acc] || []).length;
  db.prefLog[acc] = [];
  logline('偏好改动记录清空：' + n + ' 条');
  saveDB();
  return { ok: true, cleared: n };
}
function prefLogOf(limit) {
  prefsStores();
  db.prefLog = db.prefLog && typeof db.prefLog === 'object' ? db.prefLog : {};
  const arr = Array.isArray(db.prefLog[prefAccount()]) ? db.prefLog[prefAccount()] : [];
  return arr.slice(0, Math.max(1, Number(limit) || 15)).map((x) => ({ at: x.at, by: x.by || '', dev: x.dev || '', layer: x.layer === 'device' ? 'device' : 'account', action: x.action || '改', keys: Array.isArray(x.keys) ? x.keys.slice(0, 12) : [], detail: x.detail || '' }));
}
// 改动记录的导出（§49.1）：把面板上这本小本子按当前筛的时间段导成一份 CSV，谁、什么时候、动了哪几项都带走
const PREF_KEY_LABEL = {
  reconRange: '对账窗口', statsRange: '团队页区间', platPlatform: '平台原值·平台', platDays: '平台原值·区间',
  candSeg: '人才库·阶段', candSort: '人才库·排序', candPlatform: '人才库·来源', candHas: '人才库·筛选',
  posTab: '岗位详情·停留 tab', candView: '人才库·视图', posHuntMore: '更多设置·展开',
  reconPfSort: '并排·列序', reconByPf: '并排·展开',
  // §74 S3：静默时长 / 过期阈值也能进这本小本子
  ackLogin: '静默时长·登录态失效', ackMin: '静默时长·窗口最小化', ackPlat: '静默时长·平台长期事实',
  staleBoss: '过期阈值·BOSS直聘', stale58: '过期阈值·58招聘', staleZhaopin: '过期阈值·智联招聘',
};
const PREF_VAL_LABEL = {
  day: '今天', yesterday: '昨天', week: '近 7 天', month: '近 30 天', all: '全部',
  boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘',
  new: '最新', old: '最早', active: '最近活跃', stage: '阶段先后',
  list: '名单', timeline: '跟进时间线', settings: '招聘设置', platform: '平台信息', knowledge: '岗位知识',
  phone: '已换到电话', wechat: '已加微信', overdue: '逾期没跟',
  fixed: '固定序', plat: '按平台原值', ours: '按本系统',
};
function prefKeyText(k) { return PREF_KEY_LABEL[k] || String(k); }
function prefValText(v) {
  if (Array.isArray(v)) return v.map((x) => PREF_VAL_LABEL[x] || String(x)).join(' / ');
  if (v === true) return '开';
  if (v === false) return '关';
  return PREF_VAL_LABEL[v] || String(v);
}
function prefLogCut(range) {
  const r = String(range || 'all');
  if (r === 'day') { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  if (r === 'week') return Date.now() - 7 * 86400000;
  if (r === 'month') return Date.now() - 30 * 86400000;
  return null;
}
function prefLogExport(range, key, who) {
  const only = String(key || '');
  const onlyWho = String(who || '');
  prefsStores();
  const acc = prefAccount();
  const cut = prefLogCut(range);
  const all = Array.isArray((db.prefLog || {})[acc]) ? db.prefLog[acc] : [];
  const rows = all.filter((x) => {
    if (only && (Array.isArray(x.keys) ? x.keys : []).indexOf(only) < 0) return false;
    if (onlyWho && String(x.by || '') !== onlyWho) return false;
    if (!cut) return true;
    const ms = new Date(x.at || '').getTime();
    return Number.isFinite(ms) && ms >= cut;
  });
  const out = [['时间', '动作', '层', '项', '说明', '谁', '机器']];
  rows.forEach((x) => {
    out.push([
      stampWhen(x.at || ''),
      x.action || '改',
      x.layer === 'device' ? '这台机器' : '账号',
      (Array.isArray(x.keys) ? x.keys : []).map(prefKeyText).join('、'),
      x.detail || '',
      x.by || '',
      x.dev || '',
    ]);
  });
  if (rows.length === 0) out.push(['—', '—', '—', '—', '这段时间没有改动记录', '—', '—']);
  const rLabel = { day: '今天', week: '近7天', month: '近30天' }[String(range || 'all')] || '全部';
  const whoLabel = onlyWho ? '-' + onlyWho : '';
  return { name: '偏好改动记录-' + acc + '-' + rLabel + whoLabel + '-' + dayKey() + '.csv', body: csvText(out) };
}
function prefChanged() {
  // 每一项最近一次被谁、什么时候改的（面板上逐行显示）
  const out = {};
  prefLogOf().slice().reverse().forEach((x) => {
    // 清掉/恢复别的账号那条不算「这一项被改过」：动的是别人的那层
    if (x.action === '清掉账号' || x.action === '撤销清掉') return;
    (x.keys || []).forEach((k) => { out[(x.layer === 'device' ? 'device:' : 'account:') + k] = { at: x.at, by: x.by, action: x.action }; });
  });
  return out;
}
function prefsState(dev, extra) {
  prefsStores();
  const acc = prefAccount();
  const devId = prefDevId(dev);
  return Object.assign({
    ok: true, account: acc, device: devId,
    layers: { account: db.prefs[acc] || {}, device: (devId && db.prefsDev[devId]) || {} },
    prefs: prefsMerge(acc, devId),
    accounts: prefsAccounts(),
    dropped: (db.prefDropped || []).map((x) => ({ account: x.account, count: Object.keys(x.prefs || {}).length, at: x.at, by: x.by || '', prefs: x.prefs || {} })),
    resets: (Array.isArray(db.prefResetUndo) ? db.prefResetUndo : []).filter((x) => x.account === acc).map((x) => ({ scope: x.scope === 'device' ? 'device' : 'account', dev: x.dev || '', count: Object.keys(x.prefs || {}).length, at: x.at, by: x.by || '' })),
    valid: PREF_VALID,
    log: prefLogOf(30),
    // 这本小本子里出现过的人（§51）：面板上的「谁」下拉用它建选项，不写死
    whos: (function () {
      const seen = [];
      prefLogOf(100).forEach((x) => { const w = String(x.by || ''); if (w && seen.indexOf(w) < 0) seen.push(w); });
      return seen.slice(0, 8);
    })(),
    changed: prefChanged(),
  }, extra || {});
}
function prefsSave(b, dev, scope) {
  const body = b || {};
  const devId = prefDevId(dev || body.dev);
  const sc = scope === 'device' ? 'device' : 'account';
  if (sc === 'device' && !devId) return { ok: false, error: '这台机器的编号丢了，刷新一下再试' };
  prefsStores();
  const key = sc === 'device' ? devId : prefAccount();
  const store = sc === 'device' ? db.prefsDev : db.prefs;
  const r = prefsApply(store[key], body);
  if (r.bad.length) return { ok: false, error: '这几项记不住：' + r.bad.join('、') };
  const before = store[key] || {};
  store[key] = r.cur;
  const keys = [];
  Object.keys(body).forEach((k) => {
    if (!(k in PREF_VALID)) return;
    const b0 = before[k];
    const a0 = r.cur[k];
    if (JSON.stringify(b0) === JSON.stringify(a0)) return;
    keys.push(k);
  });
  if (keys.length) prefLogPush({ layer: sc, action: '改', keys, detail: '面板上直接改' }, devId);
  saveDB();
  const saved = Object.keys(body).filter((k) => k in PREF_VALID);
  return prefsState(devId, { scope: sc, saved });
}
// 导入：把导出的 JSON 读回来，按 scope 合进对应那一层。
function prefsImport(b) {
  const body = b || {};
  const devId = prefDevId(body.dev);
  prefsStores();
  const accKey = prefAccount();
  // 两层文件（scope=both 导出的形状）：各回各的层，别把机器层塞进账号层
  if (body.layers && typeof body.layers === 'object' && !Array.isArray(body.layers)) {
    const lay = body.layers;
    if (!devId && Object.keys(lay.device || {}).length) return { ok: false, error: '这台机器的编号丢了，刷新一下再试（文件里有机器层那部分）' };
    const a1 = prefsApply(db.prefs[accKey], lay.account || {});
    const d1 = devId ? prefsApply(db.prefsDev[devId], lay.device || {}) : { cur: null, bad: [] };
    const bad = a1.bad.concat(d1.bad);
    if (bad.length) return { ok: false, error: '这几项读不懂：' + bad.join('、') };
    db.prefs[accKey] = a1.cur;
    if (devId) db.prefsDev[devId] = d1.cur;
    const kA = Object.keys(lay.account || {}).filter((k) => k in PREF_VALID);
    const kD = Object.keys(lay.device || {}).filter((k) => k in PREF_VALID);
    if (kA.length) prefLogPush({ layer: 'account', action: '导入', keys: kA, detail: '两层文件' }, devId);
    if (kD.length) prefLogPush({ layer: 'device', action: '导入', keys: kD, detail: '两层文件' }, devId);
    saveDB();
    const nA = Object.keys(lay.account || {}).filter((k) => k in PREF_VALID).length;
    const nD = Object.keys(lay.device || {}).filter((k) => k in PREF_VALID).length;
    logline('[偏好] 两层导入：账号 ' + nA + ' 项、这台机器 ' + nD + ' 项');
    return prefsState(devId, { scope: 'both', imported: nA + nD, importedAccount: nA, importedDevice: nD });
  }
  const p = body.prefs;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return { ok: false, error: '导入文件里没有 prefs 对象' };
  const sc = body.scope === 'device' ? 'device' : 'account';
  if (sc === 'device' && !devId) return { ok: false, error: '这台机器的编号丢了，刷新一下再试' };
  const key = sc === 'device' ? devId : accKey;
  const store = sc === 'device' ? db.prefsDev : db.prefs;
  const r = prefsApply(store[key], p);
  if (r.bad.length) return { ok: false, error: '这几项读不懂：' + r.bad.join('、') };
  store[key] = r.cur;
  const impKeys = Object.keys(p).filter((k) => k in PREF_VALID);
  if (impKeys.length) prefLogPush({ layer: sc, action: '导入', keys: impKeys, detail: '导入文件' }, devId);
  saveDB();
  const imported = impKeys.length;
  logline('[偏好] 导入 ' + imported + ' 项（' + (sc === 'device' ? '这台机器' : '账号 ' + accKey) + '）');
  return prefsState(devId, { scope: sc, imported });
}
// 导出偏好：给联调 / 换机器用，一个 JSON 文件。
function prefsExport(opts) {
  const o = opts || {};
  const devId = prefDevId(o.dev);
  const acc = prefAccount();
  // scope=both：两层一起导（换机器时最常用），文件里把两层分开并附上合并后的结果
  if (o.scope === 'both') {
    prefsStores();
    const lay = { account: db.prefs[acc] || {}, device: (devId && db.prefsDev[devId]) || {} };
    const body = JSON.stringify({ account: acc, device: devId || '', scope: 'both', exportedAt: nowISO(), layers: lay, prefs: prefsMerge(acc, devId) }, null, 2);
    return { __file: { name: '偏好-' + acc + '-两层-' + dayKey() + '.json', body: body } };
  }
  const sc = o.scope === 'device' ? 'device' : 'account';
  const layer = prefsLayer(acc, devId, sc);
  const body = JSON.stringify({ account: acc, device: sc === 'device' ? devId : '', scope: sc, exportedAt: nowISO(), prefs: layer }, null, 2);
  return { __file: { name: '偏好-' + acc + (sc === 'device' ? '-' + devId : '') + '-' + dayKey() + '.json', body: body } };
}
// 清掉某个账号那层偏好（别的人在这台机器上留下的那份），当前账号不走这里（用「恢复默认」）。
function prefsDropAccount(account) {
  const who = String(account || '').trim().slice(0, 40);
  if (!who) return { ok: false, error: '要清哪个账号？' };
  prefsStores();
  if (who === prefAccount()) return { ok: false, error: '当前账号请用「恢复默认」清' };
  const had = Object.keys(db.prefs[who] || {}).length;
  if (!had) return { ok: false, error: who + ' 这里没有记东西' };
  // 留一份底：清掉是手滑率最高的动作，页面给一次「撤销」
  db.prefDropped = (db.prefDropped || []).filter((x) => x.account !== who).slice(0, 9);
  db.prefDropped.unshift({ account: who, prefs: db.prefs[who], at: nowISO(), by: String((db.user && actorName()) || '我').slice(0, 40) });
  delete db.prefs[who];
  saveDB();
  prefLogPush({ layer: 'account', action: '清掉账号', keys: Object.keys(db.prefDropped[0].prefs || {}), detail: who + ' 的 ' + had + ' 项' });
  logline('[偏好] 清掉了账号 ' + who + ' 的 ' + had + ' 项偏好（可撤销）');
  return prefsState('', { dropped: who, droppedCount: had });
}
function prefsRestoreAccount(account, picks) {
  const who = String(account || '').trim().slice(0, 40);
  if (!who) return { ok: false, error: '要撤销哪个账号？' };
  prefsStores();
  const list = db.prefDropped || [];
  const i = list.map((x) => x.account).indexOf(who);
  if (i < 0) return { ok: false, error: '这条清掉的记录找不到了（可能已经撤销，或服务重启过）' };
  const rec = list[i];
  const all = Object.keys(rec.prefs || {});
  // 勾着恢复哪几项：不传就整份回来；传了但一项没勾就不动
  const want = Array.isArray(picks) ? all.filter((k) => picks.indexOf(k) >= 0) : all;
  if (!want.length) return { ok: false, error: '一项都没勾，那就先不恢复' };
  const now = Object.assign({}, db.prefs[who] || {});
  want.forEach((k) => { now[k] = rec.prefs[k]; });
  db.prefs[who] = now;
  const left = all.filter((k) => want.indexOf(k) < 0);
  if (left.length) {
    const rest = {};
    left.forEach((k) => { rest[k] = rec.prefs[k]; });
    rec.prefs = rest;
    rec.at = nowISO();
  } else {
    list.splice(i, 1);
  }
  prefLogPush({ layer: 'account', action: '撤销清掉', keys: want, detail: who + (left.length ? '（还剩 ' + left.length + ' 项没恢复）' : '（整份回来了）') });
  saveDB();
  logline('[偏好] 撤销清掉：账号 ' + who + ' 的 ' + want.length + ' 项回来了' + (left.length ? '，还有 ' + left.length + ' 项没恢复' : ''));
  return prefsState('', { restored: who, restoredCount: want.length, leftCount: left.length, restoredKeys: want });
}
// 恢复默认：只清选中的那一层偏好，不动库里的业务数据。
function prefsReset(opts) {
  const o = opts || {};
  const devId = prefDevId(o.dev);
  const sc = o.scope === 'device' ? 'device' : 'account';
  if (sc === 'device' && !devId) return { ok: false, error: '这台机器的编号丢了，刷新一下再试' };
  prefsStores();
  const key = sc === 'device' ? devId : prefAccount();
  const store = sc === 'device' ? db.prefsDev : db.prefs;
  const before = store[key] || {};
  const had = Object.keys(before).length;
  store[key] = {};
  if (had) {
    db.prefResetUndo = Array.isArray(db.prefResetUndo) ? db.prefResetUndo : [];
    db.prefResetUndo.unshift({ account: prefAccount(), scope: sc, dev: sc === 'device' ? devId : '', prefs: before, at: nowISO(), by: String((db.user && actorName()) || '我').slice(0, 40) });
    db.prefResetUndo = db.prefResetUndo.slice(0, 10);
    prefLogPush({ layer: sc, action: '恢复默认', keys: Object.keys(before), detail: '清掉 ' + had + ' 项（可撤销）' }, devId);
  }
  saveDB();
  logline('[偏好] ' + (sc === 'device' ? '这台机器(' + devId + ')' : prefAccount()) + ' 恢复了默认（清掉 ' + had + ' 项）');
  return prefsState(devId, { scope: sc, cleared: had });
}
// 恢复默认也留一手：撤销把刚才清掉的这一层写回去（§46.2）。
function prefsUndoReset(opts) {
  const o = opts || {};
  const devId = prefDevId(o.dev);
  const sc = o.scope === 'device' ? 'device' : 'account';
  if (sc === 'device' && !devId) return { ok: false, error: '这台机器的编号丢了，刷新一下再试' };
  prefsStores();
  const list = Array.isArray(db.prefResetUndo) ? db.prefResetUndo : [];
  const acc = prefAccount();
  const i = list.findIndex((x) => x.account === acc && (x.scope === 'device' ? 'device' : 'account') === sc && (sc === 'account' || x.dev === devId));
  if (i < 0) return { ok: false, error: '没找到刚恢复默认的那一层（可能已经撤销过，或服务重启过）' };
  const rec = list[i];
  const store = sc === 'device' ? db.prefsDev : db.prefs;
  const key = sc === 'device' ? devId : acc;
  store[key] = Object.assign({}, rec.prefs || {}, store[key] || {});
  list.splice(i, 1);
  const n = Object.keys(rec.prefs || {}).length;
  prefLogPush({ layer: sc, action: '撤销恢复默认', keys: Object.keys(rec.prefs || {}), detail: '写回 ' + n + ' 项' }, devId);
  saveDB();
  logline('[偏好] 撤销恢复默认：' + (sc === 'device' ? '这台机器(' + devId + ')' : acc) + ' 的 ' + n + ' 项写回去了');
  return prefsState(devId, { scope: sc, undone: n });
}

// §73 R4：静默时长三档（登录失效 / 窗口最小化 / 平台长期事实），默认 1 / 4 / 12 小时，可在设备卡上调。
// §74 S3：这三档和过期阈值的名字也要给「偏好改动小本子」用（改完记一笔谁在什么时候把哪档改成多少）
const ACK_LABEL = { login: '登录态失效', min: '窗口被最小化', plat: '平台长期事实' };
function ackHoursOf(dev) {
  const s = (db.settings && db.settings.ackHours) || {};
  const dp = devPrefsOf(dev);
  return {
    login: settingNumOf(dp.ackLogin, s.login, 1, 1, 24),
    min: settingNumOf(dp.ackMin, s.min, 4, 1, 24),
    plat: settingNumOf(dp.ackPlat, s.plat, 12, 1, 24),
  };
}
// §75 T3：这三个数现在来自哪一层（这台机器 / 旧全局值 / 缺省），面板上要标出来
function ackSourceOf(dev) {
  const dp = devPrefsOf(dev);
  const s = (db.settings && db.settings.ackHours) || {};
  const ss = (db.settings && db.settings.loginStaleHours) || {};
  const stale = {};
  PLAT_LOGIN_PFS.forEach((id) => { stale[id] = settingSourceOf(dp[STALE_PREF_KEY[id]], ss[id], 1, 72); });
  return {
    ackHours: { login: settingSourceOf(dp.ackLogin, s.login, 1, 24), min: settingSourceOf(dp.ackMin, s.min, 1, 24), plat: settingSourceOf(dp.ackPlat, s.plat, 1, 24) },
    loginStale: stale,
  };
}
function ackHoursFor(kind, dev) {
  const h = ackHoursOf(dev);
  const k = String(kind || '');
  if (k.indexOf('boss-min') >= 0 || k.indexOf('minimized') >= 0) return h.min;
  if (k.indexOf('stale-') === 0) return h.plat;
  if (k.indexOf('login') >= 0) return h.login;
  return h.plat;
}
// 「已处理 / 稍后再说」：写一条静默记录，riskScan 到点会自动让这条回来。
function riskAck(kind, action, by, note, title, hoursIn, dev) {
  if (!kind) return { ok: false, error: '要静默哪一条？' };
  const act = action === 'done' ? 'done' : 'later';
  const want = Number(hoursIn);
  const hours = act === 'done' ? 72 : (Number.isFinite(want) && want >= 1 && want <= 24 ? Math.round(want) : ackHoursFor(kind, dev));
  const until = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  db.riskAck = db.riskAck || {};
  const who = String(by || (db.user && actorName()) || '我').slice(0, 40);
  const why = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  // 历史留痕：同一个风险反复被静默时，前几次的「谁 / 什么动作 / 为什么」不丢，只留最近 8 条
  const prev = db.riskAck[kind];
  const hist = (prev ? [{ action: prev.action, by: prev.by || '', note: prev.note || '', at: prev.at, until: prev.until }].concat(prev.history || []) : []).slice(0, 8);
  db.riskAck[kind] = { kind, action: act, by: who, note: why, at: nowISO(), until, history: hist, title: String(title || (prev && prev.title) || '').slice(0, 80) };
  saveDB();
  logline('[风控] 「' + kind + '」' + (act === 'done' ? '标成已处理，' : '先放一放，') + hours + ' 小时后重新提醒');
  return { ok: true, kind, action: act, until, hours };
}
// 提前解除静默：静默是「先别看」，不是「删掉」，人想立刻让它回来得有个入口
// §39：解除后悔了能撤销——解除记录里存着当时的静默内容（ack），撤销就把它放回去
function riskUndo(kind, at, id) {
  if (!kind) return { ok: false, error: '要撤销哪一条？' };
  const log = db.riskAckLog || [];
  const i = id
    ? log.findIndex((x) => x.id === id && !x.undoneAt)
    : log.findIndex((x) => x.kind === kind && !x.undoneAt && (!at || x.unmutedAt === at));
  if (i < 0) {
    const old = id ? log.find((x) => x.id === id) : log.find((x) => x.kind === kind && x.undoneAt);
    return { ok: false, error: old && old.undoneAt ? '这条已经撤销过了' : '这条解除记录找不到了（旧版本写的记录没有编号，换一条试）' };
  }
  const e = log[i];
  if (!e.ack) return { ok: false, error: '这条记录是旧版本写的，没有当时的静默内容；重新静默一次就行' };
  db.riskAck = db.riskAck || {};
  const now = Date.now();
  const until = e.ack.until && new Date(e.ack.until).getTime() > now ? e.ack.until : new Date(now + 4 * 3600 * 1000).toISOString();
  db.riskAck[kind] = Object.assign({}, e.ack, { until, undoneAt: nowISO() });
  log[i] = Object.assign({}, e, { undoneAt: nowISO() });
  db.riskAckLog = log;
  saveDB();
  logline('[风控] 「' + kind + '」撤销了解除，重新静默到 ' + until.slice(11, 16));
  return { ok: true, kind, until };
}
function riskUnmute(kind) {
  if (!kind) return { ok: false, error: '要解除哪一条？' };
  const a = (db.riskAck || {})[kind];
  if (!a) return { ok: false, error: '这条现在没静默' };
  if (!db.riskAckLog) db.riskAckLog = [];
  const rid = 'ra' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  db.riskAckLog.unshift({ id: rid, kind, title: a.title || '', action: a.action, by: a.by || '', note: a.note || '', at: a.at, until: a.until, unmutedAt: nowISO(), ack: a });
  db.riskAckLog = db.riskAckLog.slice(0, 120);
  delete db.riskAck[kind];
  saveDB();
  logline('[风控] 「' + kind + '」已解除静默，回到风险提示里');
  return { ok: true, kind, id: rid };
}

/* ------------------ 岗位 × 阶段：谁堵在哪一步 ------------------ */
// 数据页一直是「按人看」和「按平台看」，缺的是「按岗位看它堵在哪一步」。
// 40 个人全停在「已邀约」和 40 个人均匀散在四个阶段，是完全不同的两件事。
function matrixView() {
  // 用系统的阶段表，别自己再抄一份：少写一个阶段，合计就跟总人数对不上。
  const stages = STAGE_LIST.slice();
  const pos = (db.positions || []).slice();
  const rows = pos.map((p) => {
    const byStage = {};
    stages.forEach((st) => { byStage[st] = 0; });
    (db.candidates || []).forEach((c) => {
      if (c.positionId !== p.id) return;
      if (byStage[c.stage] === undefined) byStage[c.stage] = 0;
      byStage[c.stage] += 1;
    });
    const total = stages.reduce((n, st) => n + byStage[st], 0);
    // 「堵」= 流程内（还没走、还没入职）里人最多的一格
    const flowStages = ['平台线索', '跟进中', '已邀约', '已到面', '待入职'];
    let worst = null;
    flowStages.forEach((st) => {
      if (!worst || byStage[st] > worst.n) worst = { stage: st, n: byStage[st] };
    });
    const flow = flowStages.reduce((n, st) => n + byStage[st], 0);
    return {
      positionId: p.id, title: p.title, status: p.status, owner: p.owner,
      byStage, total, flow,
      stuck: worst && worst.n > 0 ? worst : null,
      onboarded: byStage['已入职'], lost: byStage['不合适'] + byStage['流失'],
      headcount: p.headcount || 0,
    };
  });
  const totals = {};
  stages.forEach((st) => { totals[st] = rows.reduce((n, r) => n + r.byStage[st], 0); });
  totals.total = rows.reduce((n, r) => n + r.total, 0);
  // 没有岗位的候选人（人才库/未分配）单列一行，否则加起来对不上总人数
  const orphans = (db.candidates || []).filter((c) => !c.positionId || !pos.some((p) => p.id === c.positionId));
  if (orphans.length) {
    const byStage = {};
    stages.forEach((st) => { byStage[st] = 0; });
    orphans.forEach((c) => { byStage[c.stage] = (byStage[c.stage] || 0) + 1; });
    rows.push({ positionId: '', title: '未归到岗位', status: '', owner: '', byStage, total: orphans.length,
      flow: 0, stuck: null, onboarded: byStage['已入职'], lost: (byStage['不合适'] || 0) + (byStage['流失'] || 0), headcount: 0 });
  }
  return { checkedAt: nowISO(), stages, rows, totals };
}

function runtime(opts) {
  const q = todayQueue();
  const hs = hostingStore();
  const items = hs.items || {};
  const today = dayKey();
  const OPEN_STAGES = ['平台线索', '跟进中', '已邀约', '已到面', '待入职'];
  const deptFilter = String((opts && opts.dept) || '').trim();
  const allDepts = deptList();
  const memberInDept = (m) => {
    if (!deptFilter) return true;
    const dn = deptNameOf(m);
    return dn === deptFilter || String(m.dept || '') === deptFilter;
  };
  // 成员运行卡：归属/在线/今日招呼/在跟/联系方式/入职/逾期；部门本地无字段，用角色兜底
  const members = (db.members || []).filter(memberInDept).map((m) => {
    const mine = db.candidates.filter((c) => c.owner === m.name);
    const todayMine = mine.filter((c) => inWin(c.createdAt, { from: today, to: today }));
    const liveGreets = (db.positions || []).filter((p) => p.owner === m.name)
      .reduce((a, p) => a + ((items[p.id] || {}).used || 0), 0);
    const overdue = (db.tasks || []).filter((t) => !t.handled && mine.some((c) => c.id === t.candidateId) && taskIsOverdue(t)).length;
    const hostingPos = (db.positions || []).filter((p) => p.owner === m.name && items[p.id] && items[p.id].on).length;
    return {
      id: m.id, name: m.name, role: m.role, online: !!m.online,
      greets: liveGreets, leads: todayMine.length,
      contacts: mine.filter((c) => c.contactAt).length,
      onboarded: mine.filter((c) => c.stage === '已入职').length,
      active: mine.filter((c) => OPEN_STAGES.includes(c.stage)).length,
      overdue, hostingPos,
    };
  });
  // 设备运行 / 工作情况：按账号汇总「平台侧到底哪里不通」，照原版四块来的
  const unWechat = !(db.settings && db.settings.wechat && db.settings.wechat.name);
  // §71：账号级事件分两拨——还在报的（进异常）和已记静默的（账号卡上灰着，能解除）。
  const acctEvents = acctEventList(opts && opts.dev);
  const devices = (db.members || []).filter(memberInDept).map((m) => {
    const minePos = (db.positions || []).filter((p) => p.owner === m.name);
    const hosting = minePos.filter((p) => items[p.id] && items[p.id].on);
    const issues = [];
    minePos.forEach((p) => {
      const plat = (p.platforms || []).map((x) => PLATFORM_LABEL[x] || x).join(' / ') || '平台';
      if (p.platformStatus && String(p.platformStatus).indexOf('停招') >= 0) {
        issues.push({ platform: plat, title: '岗位在平台已停招', positionId: p.id, positionTitle: p.title });
      }
      if (!p.syncedAt) {
        issues.push({ platform: plat, title: '还没同步过平台状态', positionId: p.id, positionTitle: p.title });
      }
    });
    if (unWechat && hosting.length) issues.push({ platform: '微信', title: '没有可用的微信号，加微信会降级成打电话' });
    // 账号级事件：这个账号下有托管岗位用到该平台，才挂一次（不带 positionId，表示整号共用）
    // §71：还在报的进 issues（算异常），记过静默的单独一列（不算异常，但要在卡上看得见、能解除）
    const acctLive = [];
    const acctMutedList = [];
    acctEvents.forEach((ev) => {
      if (!hosting.some((p) => (p.platforms || []).indexOf(ev.platform) >= 0)) return;
      const row = { kind: ev.kind, platform: PLATFORM_LABEL[ev.platform] || ev.platform, title: ev.title, detail: ev.detail, until: ev.until, from: ev.from || 'local', soft: !!ev.soft };
      if (ev.muted) { acctMutedList.push(row); return; }
      acctLive.push(row);
      issues.push({ platform: row.platform, title: ev.title, acct: true, kind: ev.kind, soft: !!ev.soft });
    });
    const syncedAt = minePos.map((p) => p.syncedAt).filter(Boolean).sort().pop() || null;
    let status = '正常在线';
    if (!m.online) status = '离线';
    else if (!hosting.length) status = '未开启托管';
    else if (issues.length) status = '异常';
    return {
      id: m.id, name: m.name, role: m.role, online: !!m.online, status,
      platformLabel: Array.from(new Set(minePos.reduce((a, p) => a.concat((p.platforms || []).map((x) => PLATFORM_LABEL[x] || x)), []))).join(' / ') || '—',
      issues: issues.slice(0, 8), issueCount: issues.length,
      hostingPos: hosting.length, positionCount: minePos.length,
      syncedCount: minePos.filter((p) => p.syncedAt).length, lastSyncAt: syncedAt,
      acctLive,
      acctMutedList,
      acctIssueCount: acctLive.length,
    };
  });
  const devCounts = {
    all: devices.length,
    ok: devices.filter((d) => d.status === '正常在线').length,
    hosting: devices.filter((d) => d.hostingPos > 0).length,
    bad: devices.filter((d) => d.status === '异常').length,
    offline: devices.filter((d) => d.status === '离线').length,
    nohost: devices.filter((d) => d.status === '未开启托管').length,
    nosync: devices.filter((d) => d.syncedCount === 0).length,
  };
  const riskNow = riskScan(opts);
  return {
    checkedAt: nowISO(),
    // §79 V3：这六格原来写死（Chrome 157 / Orange-CLI 0.5.26…），现在按真实登录态与号线算
    components: (() => {
      const L = platLoginState();
      const lastAt = ['boss', '58', 'zhaopin']
        .map((k) => L[k]).filter((x) => x && x.known && x.at)
        .map((x) => x.at).sort().pop() || '';
      const anyOk = !!(L.boss.ok || L['58'].ok || L.zhaopin.ok);
      const lines = lineList().filter((l) => l.enabled !== false);
      return [
        // §88 W2：这一格改读真进程（原版「招聘浏览器」组件说的就是浏览器壳本身）
        { name: '招聘浏览器', ok: browserAlive(), detail: browserAlive()
            ? '受控浏览器在跑 · PID ' + BROWSER_STATE.pid + ' · CDP ' + BROWSER_CDP + (BROWSER_STATE.platform ? ' · ' + (PLATFORM_LABEL[BROWSER_STATE.platform] || BROWSER_STATE.platform) : '')
            : (lastAt ? '采集器最近一次上报 ' + stampWhen(lastAt) + '，浏览器没启动' : '还没启动受控浏览器（设置 → 招聘 里点〔打开浏览器〕）') },
        { name: '浏览器插件', ok: true, detail: '本机采集器模式 · 无需插件' },
        { name: 'BOSS直聘账号', ok: !!(L.boss.ok && !L.boss.stale), detail: loginBriefText(L.boss) },
        { name: '58招聘账号', ok: !!(L['58'].ok && !L['58'].stale), detail: loginBriefText(L['58']) },
        { name: '微信客服号', ok: lines.length > 0, detail: lines.length ? '有 ' + lines.length + ' 条号：' + lines.map((l) => l.name).join('、') : '没分配微信号' },
        { name: '本地服务', ok: true, detail: 'http://127.0.0.1:' + PORT },
      ];
    })(),
    log: db.runlog.slice(0, 60),
    queue: q.distinct.length,
    queueItems: q.distinct.map((t) => ({
      id: t.id, name: t.name, positionTitle: t.positionTitle, stage: t.stage,
      platformLabel: t.platformLabel, kindLabel: t.kindLabel,
      urgent: !!t.urgent, retries: t.retries || 0, createdAt: t.createdAt,
      phone: t.phone || '', wechat: t.wechat || '',
    })),
    members,
    devices,
    devCounts,
    workload: devices.map((d) => {
      const mem = (db.members || []).find((m) => m.name === d.name);
      const minePos = (db.positions || []).filter((p) => p.owner === d.name);
      const hosting = minePos.filter((p) => items[p.id] && items[p.id].on);
      return {
        name: d.name, role: d.role, status: d.status, issueCount: d.issueCount,
        issues: d.issues.slice(0, 8), hostingPos: d.hostingPos, positionCount: d.positionCount, lastSyncAt: d.lastSyncAt,
        positions: hosting.map((p) => ({
          id: p.id, title: p.title,
          issue: (d.issues.find((it) => it.positionId === p.id) || {}).title || '',
          hosting: true,
        })),
        dept: deptNameOf(mem) || '',
      };
    }),
    depts: allDepts.map((d) => ({ id: d.id, name: d.name, count: d.count, leaderName: d.leaderName || '' })),
    scope: { dept: deptFilter || '', label: deptFilter ? ('部门 · ' + deptFilter) : '全部部门' },
    refreshHint: { intervalMin: 10, label: '10 分钟刷新' },
    risk: riskNow,
    login: platLoginState(opts && opts.dev),
    ackHours: ackHoursOf(opts && opts.dev),
    loginStale: loginStaleOf(opts && opts.dev),
    ackSource: ackSourceOf(opts && opts.dev),
    nightGate: (() => {
      const hour = new Date().getHours();
      const active = hour >= 0 && hour < 6;
      const nightPos = Object.keys(items).filter((id) => items[id] && items[id].on && items[id].state === 'night').length;
      return {
        active: active || nightPos > 0,
        hour,
        resumeAt: '06:00',
        nightPositions: nightPos,
        title: (active || nightPos > 0) ? '深夜停手' : '工作时段',
        body: (active || nightPos > 0)
          ? '深夜硬闸：0 点到 6 点不对平台做自动操作，6 点后自动恢复' + (nightPos ? ` · 当前 ${nightPos} 个托管岗处于深夜停手` : '')
          : '当前不在深夜闸内；若岗位标「深夜停手」仍按托管状态机为准。',
      };
    })(),
  };
}

// 微信会话列表：按候选人聚合最近一条消息、未读、AI 是否在聊；终态（不合适/流失/已入职）不进列表
function wechatConversations() {
  const OPEN = ['平台线索', '跟进中', '已邀约', '已到面', '待入职'];
  const byCand = {};
  (db.messages || []).forEach((m) => { (byCand[m.candidateId] = byCand[m.candidateId] || []).push(m); });
  const list = db.candidates.map((c) => {
    const msgs = (byCand[c.id] || []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const last = msgs[msgs.length - 1] || null;
    const hasAi = msgs.some((m) => m.role === 'ai');
    const hasCand = msgs.some((m) => m.role === 'candidate');
    const p = positionOf(c.positionId);
    return {
      id: c.id, name: c.name, age: c.age, gender: c.gender,
      stage: c.stage, platformLabel: PLATFORM_LABEL[c.platform] || c.platform || c.source || '',
      positionTitle: p ? p.title : '',
      wechat: c.wechat || '', phone: c.phone || '',
      unread: c.unread || 0,
      aiChatting: hasAi && hasCand,
      // §54 原版会话页那几行：来源账号 / 拥有 / AI 托管开关 / 是不是求职者
      owner: c.owner || (db.user && actorName()) || '',
      aiOn: c.aiOn !== false,
      wxRole: c.wxRole || '',
      active: OPEN.includes(c.stage),
      lastMsg: last ? { role: last.role, text: last.text || '', at: last.at } : null,
    };
  });
  const kept = list.filter((x) => x.lastMsg || x.wechat || x.active);
  kept.sort((a, b) => {
    const ta = a.lastMsg ? new Date(a.lastMsg.at).getTime() : 0;
    const tb = b.lastMsg ? new Date(b.lastMsg.at).getTime() : 0;
    return tb - ta;
  });
  return { conversations: kept, total: kept.length, unread: kept.reduce((a, x) => a + (x.unread || 0), 0) };
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

function json(res, code, body) {
  const buf = Buffer.from(JSON.stringify(body), 'utf8');
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': buf.length };
  // §88：登录/登出接口在 res 上挂会话 Cookie，这里统一写进响应头
  if (res.__cookie) head['Set-Cookie'] = res.__cookie;
  res.writeHead(code, head);
  res.end(buf);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (fn, v) => { if (!settled) { settled = true; fn(v); } };
    // 上限 12MB：简历截图是 base64 进来的，2MB 装不下一张手机截图。
    req.on('data', (c) => {
      if (settled) return;
      chunks.push(c); // 收集 Buffer 块，最后统一 concat 再转 utf8，避免跨 chunk 多字节中文截断
      size += c.length;
      if (size > 12e6) {
        const err = new Error('请求体超过 12MB 上限');
        err.statusCode = 413;
        finish(reject, err); // 先让 Promise settle，再断开连接，handler 不悬挂
        req.destroy();
      }
    });
    req.on('end', () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return finish(resolve, {}); // 无 body 的 GET 等仍正常返回 {}
      try { finish(resolve, JSON.parse(raw)); }
      catch {
        const err = new Error('请求体不是合法 JSON');
        err.statusCode = 400;
        finish(reject, err); // 非法体不再静默当 {} 放行
      }
    });
    req.on('error', (e) => finish(reject, e));
    // 客户端中途断开（close 早于 end）：同样必须 settle，不许悬挂
    req.on('close', () => {
      if (!settled && !req.readableEnded) {
        const err = new Error('请求体读取中断');
        err.statusCode = 400;
        finish(reject, err);
      }
    });
  });
}

function logline(text, level = 'info', plat = '') {
  if (!db) return;
  const row = { at: nowISO(), level, text };
  // §65：平台类事件带平台名，「动态」里在原版那个位置显示平台标签
  if (plat) row.plat = plat;
  db.runlog = db.runlog || [];
  db.runlog.unshift(row);
  if (db.runlog.length > 200) db.runlog.length = 200;
}

/* 团队协作闭环：操作审计日志。只有团队模式才写，本地模式静默返回。
   目的：管理员对成员做的每一次变更都要留痕，事后可追溯。 */
function logAudit(action, targetId, detail = {}) {
  if (!TEAM_MODE || !db || !db.auditLog) return;
  const actor = currentUser() || {};
  const row = {
    id: crypto.randomBytes(8).toString('hex'),
    at: nowISO(),
    action,              // 枚举：user.create / user.update / user.role / user.status / user.delete / user.password / user.dept
    actor: actor.id || '',
    actorEmail: actor.email || actor.phone || '',
    actorName: actor.name || '',
    targetId: String(targetId || ''),
    detail,              // { field, from, to } 等结构化信息
  };
  db.auditLog.unshift(row);
  // 审计日志最多保留 10000 条，超过截断（本地 JSON 也不能无限长）
  if (db.auditLog.length > 10000) db.auditLog.length = 10000;
  saveDB();
}

/* §65 G5：平台侧值守日志（对应原版「动态」里的平台类事件）。
   复刻没有真实平台通道，但事件不是编的——都由本系统当前状态推出来（上下班/额度打光/岗位停招/没接登录态），
   每类每天最多记一条，状态变了才会再记，避免刷屏。 */
function platLog(kind, text, level, plat) {
  if (!db.platLog) db.platLog = {};
  const key = dayKey() + '|' + kind;
  if (db.platLog[key]) return false;
  db.platLog[key] = 1;
  logline(text, level || 'info', plat || 'BOSS直聘');
  return true;
}


/* §66 平台事件上报（和 §28 的平台原值共用同一个 POST 通道）：
   采集器除了报每日原值，还能把平台侧发生的事推上来——登录失效、窗口被最小化、预算打光、岗位在后台没开放……
   推上来之后走同一个 platLog 去重键（天|kind），所以本机的「按状态推断」就不会重复记一条。 */
const PLAT_EVENT_RE = /^(duty-on|duty-off|login-boss|minimized|note|cap-[A-Za-z0-9_-]+|closed-[A-Za-z0-9_-]+)$/;
function platformEventsIngest(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: 'events 要是数组，至少一条' };
  const out = [];
  for (const ev of list) {
    const kind = String((ev && ev.kind) || '').trim();
    if (!PLAT_EVENT_RE.test(kind)) return { ok: false, error: 'events.kind 只能是 duty-on / duty-off / login-boss / minimized / note / cap-<岗位id> / closed-<岗位id>' };
    const text = String((ev && ev.text) || '').trim().slice(0, 300);
    if (!text) return { ok: false, error: 'events.text 必填（照平台自己那句话写）' };
    const plat = String((ev && ev.platform) || 'BOSS直聘').slice(0, 20);
    const level = ev && ev.level === 'warn' ? 'warn' : 'info';
    if (!db.platLog) db.platLog = {};
    const key = dayKey() + '|' + kind; // 同一把键：推上来过，本机按状态推断那一次就不会再记
    if (db.platLog[key]) { out.push({ kind, plat, skipped: '今天这类已经推过了' }); continue; }
    db.platLog[key] = 1;
    logline(text, level, plat);
    db.platEvents = db.platEvents || [];
    db.platEvents.push({ at: (ev && ev.at ? new Date(ev.at).toISOString() : nowISO()), kind, text, level, plat, src: 'push' });
    out.push({ kind, plat });
  }
  db.platEvents = (db.platEvents || []).slice(-200);
  return { ok: true, events: out };
}
function candidateDetail(id) {
  const c = candidateOf(id);
  if (!c) return null;
  const p = positionOf(c.positionId);
  const fu = db.followups.filter(f => f.candidateId === id).sort((a, b) => b.at.localeCompare(a.at));
  const msgs = db.messages.filter(m => m.candidateId === id).sort((a, b) => a.at.localeCompare(b.at));
  // 最近一次接触：口径同 lastTouchIndex()——候选人记的 lastContactAt、跟进流水、聊天记录，取最晚。
  // 只看流水会漏掉「只在聊天里回过话」的人；不看 lastContactAt 会和今日跟进队列对不上。
  let lastMs = 0;
  const putTouch = (at) => { const t = new Date(at || 0).getTime(); if (isFinite(t) && t > lastMs) lastMs = t; };
  putTouch(c.lastContactAt);
  fu.forEach((f) => putTouch(f.at));
  msgs.forEach((x) => putTouch(x.at));
  const seg = segOf(c, segRepliedSets().replied);
  // 右栏时间线：原版就两样——建档 + 跟进流水，新到旧排。最多给 8 条，再多也没人往下翻。
  const tl = [];
  if (c.createdAt) tl.push({ date: stampWhen(c.createdAt).slice(0, 5), text: '建档' });
  fu.slice(0, 8).forEach((f) => tl.push({ date: stampWhen(f.at).slice(0, 5), text: f.text, by: f.by || '' }));
  return {
    ...c,
    seg,
    segLabel: segLabelOf(seg),
    segIndex: SEG_INDEX[seg] || null,
    segTotal: SEG_STAGES.length,
    timeline: tl,
    position: p ? { id: p.id, title: p.title, city: p.city, salary: p.salary, pay: p.pay, requirements: p.requirements } : null,
    platformLabel: PLATFORM_LABEL[c.platform] || c.platform || c.source || '',
    messages: msgs,
    followups: fu,
    lastTouch: lastMs ? new Date(lastMs).toISOString() : '',
    idleDays: lastMs ? Math.floor((Date.now() - lastMs) / 86400000) : null,
    resume: (db.resumes || {})[id] || null,
    trimmed: (db.trimmed || {})[id] || null,
    // 联系方式交换状态机（对齐原版 wx 状态机）+ AI 外呼记录
    contact: (db.contacts || []).filter((x) => x.candidateId === id).sort((a, b) => b.at.localeCompare(a.at))[0] || null,
    // §26 这个人现在该不该开口（右栏那颗说明标签 + 「手动要」按钮靠它）
    ask: askRule(c, p),
    calls: (db.calls || []).filter((x) => x.candidateId === id).sort((a, b) => b.at.localeCompare(a.at)),
    // 他更适合去哪：只给「有理由的」几个，走了的人不必再推荐（人已经不在流程里）
    matches: LOST_STAGES.includes(c.stage) || c.stage === '已入职' ? [] : matchFor(c, 3),
  };
}

const STAGE_LIST = ['平台线索', '跟进中', '已邀约', '已到面', '待入职', '已入职', '不合适', '人才库', '流失'];
const LOST_STAGES = ['不合适', '流失'];
const LOST_REASONS = ['年龄不合适', '嫌工资低', '已找到工作', '要求包吃包住', '距离太远', '空号或错号', '联系不上', '其他'];

// 标记流失：写原因 + 记一条流水 + 把这个人今天没做完的跟进关掉
function markLost(c, reason) {
  c.lostReason = reason;
  c.lostAt = nowISO();
  // §78 维护 tab：刚标过「不合适」的人 6 小时内先别自动找他（拖回「沟通中」也算）
  if (c.stage === '不合适') c.rejectMarkAt = c.lostAt;
  db.lostLog = db.lostLog || [];
  const dup = db.lostLog.some((x) => x.candidateId === c.id && x.reason === reason && x.at === c.lostAt);
  if (!dup) {
    db.lostLog.unshift({ id: 'l' + Date.now() + Math.floor(Math.random() * 1000), candidateId: c.id, name: c.name, positionId: c.positionId, reason, at: c.lostAt });
  }
  (db.tasks || []).forEach((t) => {
    if (t.candidateId === c.id && !t.handled) { t.handled = true; t.outcome = 'lost'; t.handledAt = nowISO(); }
  });
}

function unmarkLost(c) {
  delete c.lostReason;
  delete c.lostAt;
  // 改回别的阶段 = 这条流失记错了，流水里也一起撤掉，否则统计里会留下幽灵记录
  if (Array.isArray(db.lostLog)) db.lostLog = db.lostLog.filter((x) => x.candidateId !== c.id);
}

/* ================================================================== */
/* 登录体系（零依赖，只用 Node 内置 crypto）                            */
/* 本地模式：默认关闭，保持「打开就能用」的演示形态；个人中心一键启用后， */
/*           所有 /api/ 请求都要会话，单密码 scrypt 哈希 + 随机盐。       */
/* 团队模式：TEAM_MODE 下强制登录，多用户 + 三类角色，会话带 userId。    */
/* ================================================================== */
const crypto = require('crypto');
// 定时安全的字符串比较：长度不等先拒，再用 timingSafeEqual（与密码/会话校验同口径）
function timingSafeStrEqual(a, b) {
  const ga = Buffer.from(String(a == null ? '' : a));
  const gb = Buffer.from(String(b == null ? '' : b));
  return ga.length > 0 && ga.length === gb.length && crypto.timingSafeEqual(ga, gb);
}
const { spawn, spawnSync } = require('child_process');
const AUTH_COOKIE = 'yzt_sid';
const SESSION_TTL = 12 * 3600 * 1000;
const SESSIONS = new Map();                 // token -> { at, ua, userId? }，只在内存里，服务重启即失效
// 本地模式下免登录可访问的接口
// /api/integrations/ 是本机 bridge（BOSS / 鱼泡 / 微信）的机器对机器通道：
// 这些脚本不跑浏览器会话，拿不到 yzt_sid cookie。
// 仅在「免登录演示模式」（auth.enabled=false）下整体放行，保持桥接兼容；
// 一旦启用本地登录，integrations 不再免认证——必须带有效 BRIDGE_TOKEN（或已登录会话），
// 由外层闸门 + integrationAuthOk 双重收口，避免未认证注入候选人/消息。
const AUTH_OPEN = /^\/api\/auth\/(session|login|logout|disable)$|^\/api\/integrations\//;
// 团队模式下未登录也可访问的接口（登录 / 会话 / 登出 / 首次 setup）
const TEAM_API_OPEN = /^\/api\/auth\/(session|login|logout|setup)$/;
// 只读成员也允许的「自服务」写操作：登出、改自己密码、改自己资料（业务数据写仍被 403 拦下）
const TEAM_SELF_WRITE = /^\/api\/auth\/(logout|password)$|^\/api\/profile$/;

function authStore() {
  db.auth = db.auth || { enabled: false, salt: '', hash: '', createdAt: '', updatedAt: '' };
  return db.auth;
}
function passwordHash(pwd, salt) {
  return crypto.scryptSync(String(pwd), salt, 64).toString('hex');
}
// 本地模式：校验 db.auth 里那份单密码
function passwordOk(pwd) {
  const a = authStore();
  if (!a.hash || !a.salt) return false;
  const got = Buffer.from(passwordHash(pwd, a.salt), 'hex');
  const want = Buffer.from(a.hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
// 团队模式：校验某个用户自己的密码
function userPasswordOk(u, pwd) {
  if (!u || !u.hash || !u.salt) return false;
  const got = Buffer.from(passwordHash(pwd, u.salt), 'hex');
  const want = Buffer.from(u.hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function passwordStrength(pwd) {
  // 团队里用统一初始密码（如 123456），规则放宽到 6 位；仍建议成员首次登录后改掉
  const s = String(pwd || '');
  return s.trim().length >= 6;
}
function emailValid(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || ''));
}
// 登录手机号：去掉空格/横线后必须是 11 位大陆手机号
function phoneValid(s) {
  return /^1[3-9]\d{9}$/.test(String(s || '').replace(/\D/g, ''));
}
function cookieMap(req) {  const out = {};
  String((req && req.headers && req.headers.cookie) || '').split(';').forEach((piece) => {
    const i = piece.indexOf('=');
    if (i > 0) out[piece.slice(0, i).trim()] = decodeURIComponent(piece.slice(i + 1).trim());
  });
  return out;
}
// 判断这次请求是否走 HTTPS。云端的 TLS 在网关终止，内部转发常把协议写成 http，
// 因此不能用 http 直接否定；只有明确 https 才提前返回，其余按主机名兜底。
function requestIsHttps(req) {
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (req.socket && req.socket.encrypted) return true;
  const host = String((req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '')
    .split(',')[0].split(':')[0].trim().toLowerCase();
  if (!host || host === 'localhost' || host === '::1') return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  return true;
}
// 团队会话的签名密钥随共享数据库保存；同一站点的不同实例因此能验证彼此签发的会话。
function teamSessionSecret() {
  const a = authStore();
  if (!a.sessionSecret) {
    a.sessionSecret = crypto.randomBytes(32).toString('hex');
    saveDB();
  }
  return a.sessionSecret;
}
function teamSessionSign(payload) {
  return crypto.createHmac('sha256', teamSessionSecret()).update(payload).digest('base64url');
}
function teamSessionCreate(userId, sessionVersion) {
  const now = Date.now();
  const payload = Buffer.from(JSON.stringify({
    uid: String(userId), sv: Number(sessionVersion) || 1,
    iat: now, exp: now + SESSION_TTL, jti: crypto.randomBytes(8).toString('hex'),
  })).toString('base64url');
  return 'v1.' + payload + '.' + teamSessionSign(payload);
}
function teamSessionRead(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const payload = parts[1];
  const got = Buffer.from(parts[2]);
  const want = Buffer.from(teamSessionSign(payload));
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || !Number.isFinite(data.iat) || !Number.isFinite(data.exp)) return null;
    if (data.exp <= Date.now() || data.iat > Date.now() + 30000) return null;
    return { at: data.iat, userId: data.uid, sessionVersion: Number(data.sv) || 1, ua: '' };
  } catch {
    return null;
  }
}
function sessionRecord(req) {
  const token = cookieMap(req)[AUTH_COOKIE];
  if (TEAM_MODE && String(token || '').startsWith('v1.')) return teamSessionRead(token);
  const rec = token && SESSIONS.get(token);
  if (!rec) return null;
  if (Date.now() - rec.at > SESSION_TTL) { SESSIONS.delete(token); return null; }
  return rec;
}
function sessionValid(req) {
  return !!sessionRecord(req);
}
// 团队模式：从会话取当前登录用户对象（无 userId 或用户不存在则返回 null）
function sessionUser(req) {
  const rec = sessionRecord(req);
  if (!rec || !rec.userId) return null;
  const u = (db.users || []).find((x) => x.id === rec.userId);
  if (!u || u.status !== 'active') return null;
  // 改密、管理员重置密码或停用账号时递增版本，旧签名会话即使在其他实例上也失效
  if (Number(rec.sessionVersion || 1) !== Number(u.sessionVersion || 1)) return null;
  return u;
}
function sessionCreate(req, res, userId) {
  const entry = { at: Date.now(), ua: String((req.headers && req.headers['user-agent']) || '').slice(0, 120) };
  let token;
  if (TEAM_MODE && userId) {
    const u = (db.users || []).find((x) => x.id === userId);
    entry.userId = userId;
    entry.sessionVersion = Number(u && u.sessionVersion || 1);
    token = teamSessionCreate(userId, entry.sessionVersion);
  } else {
    token = crypto.randomBytes(32).toString('hex');
    if (userId) entry.userId = userId;
  }
  SESSIONS.set(token, entry);
  res.__cookie = AUTH_COOKIE + '=' + token + '; HttpOnly; SameSite=Lax; Path=/'
    + (requestIsHttps(req) ? '; Secure' : '')
    + '; Max-Age=' + Math.floor(SESSION_TTL / 1000);
  return token;
}
function sessionDrop(req, res) {
  const token = cookieMap(req)[AUTH_COOKIE];
  if (token) SESSIONS.delete(token);
  res.__cookie = AUTH_COOKIE + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
}
function sessionDropAll() { SESSIONS.clear(); }

/* ---------- 团队版：用户 / 角色 / 当前请求上下文 ---------- */

// 对外返回用户时去掉哈希与盐，绝不外泄
function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, employeeNo: u.employeeNo || '', email: u.email, phone: u.phone || '', name: u.name, displayName: u.displayName || u.name,
    role: u.role, status: u.status, createdAt: u.createdAt || '', lastLoginAt: u.lastLoginAt || '',
  };
}
// 从请求上下文取当前登录人（requestScope 在主请求处理器里注入）
function currentUser() {
  const s = requestScope.getStore();
  return (s && s.user) || null;
}
// 署名用：优先当前登录人，回落到本地 db.user（后台定时任务没有请求上下文时）
function actor() {
  return currentUser() || (db && db.user) || null;
}
function actorName() {
  const a = actor();
  return (a && a.name) || '';
}
function isAdmin() {
  const u = currentUser();
  return !!(u && u.role === ROLE_ADMIN);
}
// 新建一个登录账号，同时同步一份到 db.members（团队报表 / 归属能看到）
// 登录账号可以是工号、手机号或邮箱：工号是团队花名册里的主账号，手机号与邮箱继续兼容。
function createUser({ email, phone, employeeNo, password, name, role }) {
  const id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const salt = crypto.randomBytes(16).toString('hex');
  const r = ROLES.includes(role) ? role : ROLE_RECRUITER;
  const phoneDigits = normalizePhone(phone);
  const staffNo = String(employeeNo || '').trim().slice(0, 40);
  const display = String(name || staffNo || phoneDigits || email).trim().slice(0, 40);
  const u = {
    id,
    employeeNo: staffNo,
    email: String(email || '').trim().toLowerCase().slice(0, 80),
    phone: phoneDigits.length === 11 ? phoneDigits : '',
    name: display,
    displayName: display,
    role: r,
    salt,
    hash: passwordHash(password, salt),
    sessionVersion: 1,
    createdAt: nowISO(),
    updatedAt: nowISO(),
    lastLoginAt: '',
    status: 'active',
  };
  (db.users = db.users || []).push(u);
  ensureMember(u);
  return u;
}
// 登录时按「工号 → 手机号 → 邮箱」的顺序找账号；工号不区分大小写
function userByAccount(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const users = db.users || [];
  const lower = s.toLowerCase();
  const byNo = users.find((x) => String(x.employeeNo || '').trim().toLowerCase() === lower);
  if (byNo) return byNo;
  const digits = normalizePhone(s);
  if (digits.length === 11) {
    const hit = users.find((x) => normalizePhone(x.phone) === digits);
    if (hit) return hit;
  }
  if (s.includes('@')) {
    return users.find((x) => String(x.email || '').toLowerCase() === lower) || null;
  }
  return null;
}
// 审计与日志里展示登录凭据：优先工号，其次手机号，最后邮箱
function accountLabel(u) {
  return (u && (u.employeeNo || u.phone || u.email)) || '';
}
// 把账号同步进团队成员名册：成员的 role 用中文展示名，报表页直接能用
const ROLE_LABEL = { admin: '管理员', recruiter: '招聘专员', viewer: '只读成员' };
function ensureMember(u) {
  db.members = db.members || [];
  let m = db.members.find((x) => x.id === u.id || x.name === u.name);
  if (m) {
    m.id = u.id; m.name = u.name; m.role = ROLE_LABEL[u.role] || m.role;
  } else {
    db.members.push({ id: u.id, name: u.name, role: ROLE_LABEL[u.role] || '招聘专员', online: true });
  }
}
function syncMemberFromUser(u) {
  const m = (db.members || []).find((x) => x.id === u.id);
  if (m) { m.name = u.name; m.role = ROLE_LABEL[u.role] || m.role; }
  else ensureMember(u);
}

// 首次启动：用环境变量建管理员，或生成一次性 SETUP_TOKEN 打到服务端日志
async function ensureInitialAdmin() {
  if (!TEAM_MODE) return;
  const users = db.users || (db.users = []);
  if (users.length) return; // 已经有账号，不再重置
  const email = String(process.env.ADMIN_EMAIL || '').trim();
  const pwd = process.env.ADMIN_PASSWORD || '';
  db.setup = db.setup || { token: '', used: false, createdAt: '' };
  if (email && pwd) {
    if (!emailValid(email) || !passwordStrength(pwd)) {
      throw new Error('ADMIN_EMAIL 格式不对，或 ADMIN_PASSWORD 不满足强度（至少 6 位）');
    }
    createUser({ email, password: pwd, name: '管理员', role: ROLE_ADMIN });
    db.setup.token = ''; db.setup.used = true; db.setup.createdAt = nowISO();
    saveDB();
    // 等落盘完成再往下走，避免启动日志先于数据写入
    await new Promise((r) => setTimeout(r, 50));
    console.log('  [团队版] 已从环境变量创建初始管理员：' + email);
    return;
  }
  const token = crypto.randomBytes(24).toString('hex');
  db.setup.token = token;
  db.setup.used = false;
  db.setup.createdAt = nowISO();
  saveDB();
  await new Promise((r) => setTimeout(r, 50));
  console.log('');
  console.log('  [团队版] 尚未创建管理员。请用下面的一次性 SETUP_TOKEN 创建首位管理员：');
  console.log('  SETUP_TOKEN=' + token);
  console.log('  打开 http://<本机或域名>:' + PORT + '/setup ，输入该 token 创建管理员（创建后立即失效）');
  console.log('  也可以直接调 POST /api/auth/setup ，body 带 { token, email, password, name }');
  console.log('');
}

/* ================================================================== */
/* §88 W2：受控浏览器桥（真进程，不做第三方站点自动登录）               */
/* 复用已有的 platLogin 状态位；登录态由本人扫码后手动确认或通过采集器   */
/* 上报，本项目只负责启停进程、开引导页、落库回读。                      */
/* ================================================================== */
const EGO_PATH = 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\ego.exe';
const BROWSER_PROF = path.join(ROOT, '_browser-prof');
const BROWSER_CDP = 9333;
let BROWSER_PROC = null;
// §90 #3：wantRunning 表示「用户明确启动过、还没主动关」；进程自己退出时它仍是 true，
// 就判定为意外退出（crashed）。只有这两种真实异常才挂全站横幅；从没启动过属正常状态，不报警。
const BROWSER_STATE = { pid: 0, startedAt: '', platform: '', headless: false, lastError: '', lastUrl: '', crashed: false, wantRunning: false };

function browserAvailable() { return fs.existsSync(EGO_PATH); }
function browserAlive() {
  if (!BROWSER_PROC || BROWSER_PROC.killed || BROWSER_PROC.exitCode !== null) return false;
  return true;
}
function browserState() {
  return {
    available: browserAvailable(),
    egoPath: EGO_PATH,
    running: browserAlive(),
    pid: browserAlive() ? BROWSER_STATE.pid : 0,
    cdpPort: BROWSER_CDP,
    startedAt: browserAlive() ? BROWSER_STATE.startedAt : '',
    platform: browserAlive() ? BROWSER_STATE.platform : '',
    headless: browserAlive() ? BROWSER_STATE.headless : false,
    lastError: BROWSER_STATE.lastError,
    lastUrl: BROWSER_STATE.lastUrl,
    login: platLoginState(),
  };
}
// §90 #3：把真进程的异常态汇总成一条给全站横幅用的状态。
// 原版文案是「招聘浏览器打不开 / 重启招乎试试，还不行就重启电脑 /〔重启招乎〕」；
// 复刻没有「重启整个程序」的能力，按钮对应「重新启动受控浏览器」，副文案如实写全三级处置。
function browserAlert() {
  const tip = '点〔重新启动浏览器〕试试，还不行就重启亿招通服务，再不行重启电脑';
  if (BROWSER_STATE.lastError) {
    return { show: true, title: '招聘浏览器打不开', detail: BROWSER_STATE.lastError + ' · ' + tip };
  }
  if (BROWSER_STATE.crashed) {
    return { show: true, title: '招聘浏览器意外退出', detail: '受控浏览器进程已经不在了 · ' + tip };
  }
  return { show: false, title: '', detail: '' };
}
async function browserCdpReady(timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 12000);
  while (Date.now() < deadline) {
    try {
      const r = await fetch('http://127.0.0.1:' + BROWSER_CDP + '/json/version');
      if (r.ok) return true;
    } catch (e) { /* 还没起来，继续等 */ }
    await new Promise((s) => setTimeout(s, 400));
  }
  return false;
}
async function browserNewTab(url) {
  try {
    const r = await fetch('http://127.0.0.1:' + BROWSER_CDP + '/json/new?' + encodeURIComponent(url), { method: 'PUT' });
    return r.ok;
  } catch (e) { return false; }
}
function guideUrl(platform, mode) {
  return 'http://127.0.0.1:' + PORT + '/browser-guide?platform=' + encodeURIComponent(platform) + '&mode=' + encodeURIComponent(mode || 'open');
}
async function browserStart(platform, headless) {
  if (!browserAvailable()) return { ok: false, error: '本机没找到 ego 浏览器（' + EGO_PATH + '）' };
  if (!browserAlive()) {
    fs.mkdirSync(BROWSER_PROF, { recursive: true });
    const args = [
      '--remote-debugging-port=' + BROWSER_CDP,
      '--user-data-dir=' + BROWSER_PROF,
      '--no-first-run', '--no-default-browser-check', '--disable-features=Translate',
    ];
    if (headless) args.push('--headless');
    args.push('about:blank');
    try {
      BROWSER_PROC = spawn(EGO_PATH, args, { stdio: 'ignore', windowsHide: !!headless });
      BROWSER_PROC.on('error', (e) => { BROWSER_STATE.lastError = String(e && e.message || e); });
      // §90 #3：只有「用户启动过且没主动关」的进程自己退出，才算异常；主动 close 不算。
      BROWSER_PROC.on('exit', () => {
        if (BROWSER_STATE.wantRunning) BROWSER_STATE.crashed = true;
        BROWSER_STATE.wantRunning = false;
        BROWSER_PROC = null;
      });
      BROWSER_STATE.pid = BROWSER_PROC.pid || 0;
      BROWSER_STATE.startedAt = nowISO();
      BROWSER_STATE.headless = !!headless;
      BROWSER_STATE.lastError = '';
    } catch (e) {
      BROWSER_STATE.lastError = String(e && e.message || e);
      return { ok: false, error: BROWSER_STATE.lastError };
    }
    const ready = await browserCdpReady();
    if (!ready) {
      browserStop();
      // §90 #3：启动失败要留痕，全站横幅据此出现；browserStop() 会清状态，所以写在它之后。
      BROWSER_STATE.lastError = '浏览器起来了但 CDP 端口 ' + BROWSER_CDP + ' 没就绪（12 秒内）';
      return { ok: false, error: BROWSER_STATE.lastError };
    }
    BROWSER_STATE.wantRunning = true;
  }
  BROWSER_STATE.crashed = false;
  BROWSER_STATE.platform = platform;
  const url = guideUrl(platform, 'open');
  const opened = await browserNewTab(url);
  BROWSER_STATE.lastUrl = url;
  return { ok: true, opened, state: browserState() };
}
function browserStop() {
  // §90 #3：先标「主动关闭」，随后触发的 exit 事件才不会被误判成崩溃。
  BROWSER_STATE.wantRunning = false;
  const pid = BROWSER_STATE.pid;
  if (BROWSER_PROC) {
    try { BROWSER_PROC.kill(); } catch (e) { /* 已退出 */ }
  }
  // Windows 上 Chromium 会拉一串子进程，用 taskkill 连树一起收，避免留孤儿进程
  if (pid && process.platform === 'win32') {
    try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* 忽略 */ }
  }
  BROWSER_PROC = null;
  BROWSER_STATE.pid = 0;
  BROWSER_STATE.startedAt = '';
  BROWSER_STATE.platform = '';
  BROWSER_STATE.crashed = false;
  BROWSER_STATE.lastError = '';
  return { ok: true };
}

/* 团队版登录防爆破：同一「邮箱 + 来源 IP」连续失败 5 次锁 15 分钟。
   计数落在共享数据库里，所以多实例和实例重启后同样生效。 */
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
function loginClientIp(req) {
  // 只认真实远端地址：本服务没有可信代理配置，x-forwarded-for 可被伪造轮换以绕过锁定
  return String((req.socket && req.socket.remoteAddress) || 'unknown');
}
function loginFailKey(req, email) {
  return String(email || '').trim().toLowerCase() + '|' + loginClientIp(req);
}
function loginLockRemainMs(key) {
  const rec = (db.loginFails || {})[key];
  if (!rec || !rec.lockedAt) return 0;
  return Math.max(0, LOGIN_LOCK_MS - (Date.now() - new Date(rec.lockedAt).getTime()));
}
function noteLoginFail(key) {
  db.loginFails = db.loginFails || {};
  const now = Date.now();
  // 顺手清掉已过观察期的记录，避免这张表无限增长；未锁定的计数要保留，否则永远累计不到上限
  for (const k of Object.keys(db.loginFails)) {
    const r = db.loginFails[k];
    const anchor = r && (r.lockedAt || r.firstAt);
    if (!anchor || now - new Date(anchor).getTime() > LOGIN_LOCK_MS) delete db.loginFails[k];
  }
  const rec = db.loginFails[key] || { count: 0, firstAt: new Date(now).toISOString() };
  rec.count = Number(rec.count || 0) + 1;
  if (rec.count >= LOGIN_MAX_FAILS) rec.lockedAt = new Date(now).toISOString();
  db.loginFails[key] = rec;
  saveDB();
  return rec;
}
function clearLoginFail(key) {
  if (!db.loginFails || !db.loginFails[key]) return;
  delete db.loginFails[key];
  saveDB();
}

const routes = [];

function route(method, pattern, fn) { routes.push({ method, pattern, fn }); }

/* ---------- 登录 / 会话 / 改密 / 首次 setup / 团队用户管理 ---------- */
route('GET', /^\/api\/auth\/session$/, (m, req) => {
  if (TEAM_MODE) {
    const u = sessionUser(req);
    const needSetup = !(db.users || []).length;
    return { enabled: true, teamMode: true, loggedIn: !!u, needSetup, user: publicUser(u) };
  }
  const a = authStore();
  return {
    enabled: !!a.enabled,
    loggedIn: sessionValid(req),
    hasPassword: !!a.hash,
    name: (db.user && actorName()) || '',
    phone: (db.user && db.user.phone) || '',
  };
});
// 首次创建管理员：还没账号时，任何人凭服务端日志里的一次性 SETUP_TOKEN 建号；
// 已有账号后，这个接口只能由管理员调用（新增成员统一走 /api/users）。
route('POST', /^\/api\/auth\/setup$/, async (m, req, url, res) => {
  const body = (await readBody(req)) || {};
  const hasUsers = (db.users || []).length > 0;
  if (hasUsers) {
    if (!isAdmin()) return [403, { error: '已有管理员，新增成员请由管理员操作' }];
  } else {
    const setup = db.setup || {};
    if (!setup.token || setup.used || String(body.token || '') !== setup.token) {
      return [400, { error: 'SETUP_TOKEN 无效或已使用' }];
    }
  }
  const email = String(body.email || '').trim();
  const pwd = body.password || '';
  const name = String(body.name || email).trim();
  if (!emailValid(email)) return [400, { error: '邮箱格式不对' }];
  if ((db.users || []).some((x) => x.email === email.toLowerCase())) return [400, { error: '这个邮箱已经注册了' }];
  if (!passwordStrength(pwd)) return [400, { error: '密码至少 6 位' }];
  const u = createUser({ email, password: pwd, name, role: ROLE_ADMIN });
  if (!hasUsers) { db.setup.token = ''; db.setup.used = true; db.setup.consumedAt = nowISO(); }
  saveDB();
  sessionCreate(req, res, u.id); // 建完即登录，不用再跳一次登录页
  logline('[团队版] 创建管理员：' + email, 'info', '账号');
  return { ok: true, loggedIn: true, user: publicUser(u) };
});
route('POST', /^\/api\/auth\/enable$/, async (m, req, url, res) => {
  if (TEAM_MODE) return [403, { error: '团队模式始终需要登录，不提供开关' }];
  const body = (await readBody(req)) || {};
  const a = authStore();
  if (a.enabled) return [400, { error: '本地登录已经开了' }];
  if (!passwordStrength(body.password)) return [400, { error: '初始密码至少 6 位' }];
  a.salt = crypto.randomBytes(16).toString('hex');
  a.hash = passwordHash(body.password, a.salt);
  a.enabled = true;
  a.createdAt = a.createdAt || nowISO();
  a.updatedAt = nowISO();
  saveDB();
  sessionCreate(req, res);   // 启用即登录，避免刚启用就被踢回登录页
  logline('[登录] 已启用本地登录', 'info', '账号');
  return { ok: true, enabled: true, loggedIn: true };
});
route('POST', /^\/api\/auth\/disable$/, async (m, req, url, res) => {
  if (TEAM_MODE) return [403, { error: '团队模式始终需要登录，不能关闭' }];
  const body = (await readBody(req)) || {};
  const a = authStore();
  if (!a.enabled) return { ok: true, enabled: false };
  // 关闭登录门一律要当前密码：即使没有会话（比如忘了密码退出了），也不能被无密码绕过
  if (!passwordOk(body.password)) return [400, { error: '当前密码不对' }];
  a.enabled = false; a.salt = ''; a.hash = ''; a.updatedAt = nowISO();
  sessionDropAll();
  sessionDrop(req, res);
  saveDB();
  logline('[登录] 已关闭本地登录，回到免登录演示', 'info', '账号');
  return { ok: true, enabled: false };
});
route('POST', /^\/api\/auth\/login$/, async (m, req, url, res) => {
  const body = (await readBody(req)) || {};
  if (TEAM_MODE) {
    // 登录账号：手机号优先，邮箱继续兼容（老账号不用迁移）
    const account = String(body.account || body.email || '').trim();
    const key = loginFailKey(req, account);
    // 先看锁：锁定期间即使密码正确也不放行，否则限流形同虚设
    const remain = loginLockRemainMs(key);
    if (remain > 0) {
      return [429, { error: '登录尝试次数过多，请稍后再试', retryAfterSeconds: Math.ceil(remain / 1000) }];
    }
    const u = userByAccount(account);
    if (!u || u.status !== 'active' || !userPasswordOk(u, body.password)) {
      const rec = noteLoginFail(key);
      if (rec.lockedAt) {
        logAudit('auth.lock', '', { targetEmail: account });
        logline('[登录] ' + account + ' 连续失败 ' + LOGIN_MAX_FAILS + ' 次，已锁定 15 分钟', 'warn', '账号');
      }
      return [401, { error: '账号或密码不对' }];
    }
    clearLoginFail(key);
    u.lastLoginAt = nowISO();
    saveDB();
    sessionCreate(req, res, u.id);
    // 让同一请求后续的审计把本次登录人当作操作者
    const scope = requestScope.getStore();
    if (scope) scope.user = u;
    logAudit('auth.login', u.id, { targetEmail: accountLabel(u), role: u.role });
    return { ok: true, loggedIn: true, user: publicUser(u) };
  }
  const a = authStore();
  if (!a.enabled) return { ok: true, loggedIn: true, skipped: true };
  if (!passwordOk(body.password)) return [401, { error: '密码不对' }];
  sessionCreate(req, res);
  return { ok: true, loggedIn: true, name: (db.user && actorName()) || '' };
});
route('POST', /^\/api\/auth\/logout$/, (m, req, url, res) => {
  const u = currentUser();
  if (TEAM_MODE && u) logAudit('auth.logout', u.id, { targetEmail: accountLabel(u) });
  sessionDrop(req, res);
  return { ok: true, loggedIn: false };
});
route('POST', /^\/api\/auth\/password$/, async (m, req, url, res) => {
  const body = (await readBody(req)) || {};
  if (TEAM_MODE) {
    const u = currentUser();
    if (!u) return [401, { error: '未登录' }];
    if (!userPasswordOk(u, body.current)) return [400, { error: '当前密码不对' }];
    if (!passwordStrength(body.next)) return [400, { error: '新密码至少 6 位' }];
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = passwordHash(body.next, u.salt);
    u.sessionVersion = Number(u.sessionVersion || 1) + 1;
    u.updatedAt = nowISO();
    saveDB();
    // 签名会话递增版本后，其它实例上的旧会话也会失效；当前会话重新签发
    sessionCreate(req, res, u.id);
    logAudit('auth.password', u.id, { targetEmail: accountLabel(u) });
    logline('[登录] 密码已修改，其它会话已失效', 'info', '账号');
    return { ok: true };
  }
  const a = authStore();
  if (!a.enabled) return [400, { error: '本地登录没开，先启用才能改密码' }];
  if (!sessionValid(req)) return [401, { error: '未登录' }];
  if (!passwordOk(body.current)) return [400, { error: '当前密码不对' }];
  if (!passwordStrength(body.next)) return [400, { error: '新密码至少 6 位' }];
  a.salt = crypto.randomBytes(16).toString('hex');
  a.hash = passwordHash(body.next, a.salt);
  a.updatedAt = nowISO();
  saveDB();
  // 改密后旧会话一律作废，但当前这条保留（用户不用重新登一次）
  const keep = cookieMap(req)[AUTH_COOKIE];
  SESSIONS.forEach((v, k) => { if (k !== keep) SESSIONS.delete(k); });
  logline('[登录] 密码已修改，其它会话已失效', 'info', '账号');
  return { ok: true };
});

/* ---------- 团队用户管理（仅管理员；列表现任登录人都能查自己） ---------- */
route('GET', /^\/api\/users\/me$/, () => {
  if (!TEAM_MODE) return { ok: true, user: null };
  return { ok: true, user: publicUser(currentUser()) };
});
route('GET', /^\/api\/users$/, () => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有多用户' }];
  if (!isAdmin()) return [403, { error: '只有管理员能查看成员列表' }];
  return { ok: true, list: (db.users || []).map(publicUser), me: publicUser(currentUser()) };
});
route('POST', /^\/api\/users$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有多用户' }];
  if (!isAdmin()) return [403, { error: '只有管理员能新增成员' }];
  const body = (await readBody(req)) || {};
  const email = String(body.email || '').trim();
  const phone = normalizePhone(body.phone);
  const employeeNo = String(body.employeeNo || '').trim().slice(0, 40);
  const pwd = body.password || '';
  const name = String(body.name || employeeNo || phone || email).trim();
  const role = String(body.role || ROLE_RECRUITER);
  if (!employeeNo && !phone && !email) return [400, { error: '工号、手机号、邮箱至少填一个' }];
  if (phone && !phoneValid(phone)) return [400, { error: '手机号格式不对（11 位，1 开头）' }];
  if (email && !emailValid(email)) return [400, { error: '邮箱格式不对' }];
  if (employeeNo && (db.users || []).some((x) => String(x.employeeNo || '').toLowerCase() === employeeNo.toLowerCase())) return [400, { error: '这个工号已经注册了' }];
  if (phone && (db.users || []).some((x) => normalizePhone(x.phone) === phone)) return [400, { error: '这个手机号已经注册了' }];
  if (email && (db.users || []).some((x) => String(x.email || '').toLowerCase() === email.toLowerCase())) return [400, { error: '这个邮箱已经注册了' }];
  if (!passwordStrength(pwd)) return [400, { error: '密码至少 6 位' }];
  if (!ROLES.includes(role)) return [400, { error: '角色只能是 admin / recruiter / viewer' }];
  const u = createUser({ email, phone, employeeNo, password: pwd, name, role });
  logAudit('user.create', u.id, { targetEmail: accountLabel(u), targetName: u.name, role: u.role });
  saveDB();
  logline('[团队版] 新增成员：' + accountLabel(u) + '（' + ROLE_LABEL[role] + '）', 'info', '账号');
  return { ok: true, user: publicUser(u) };
});
route('PATCH', /^\/api\/users\/([\w-]+)$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有多用户' }];
  if (!isAdmin()) return [403, { error: '只有管理员能编辑成员' }];
  const body = (await readBody(req)) || {};
  const u = (db.users || []).find((x) => x.id === m[1]);
  if (!u) return [404, { error: '没有这个成员' }];
  if (body.name !== undefined) { const v = String(body.name).trim().slice(0, 40); if (v) { u.name = v; u.displayName = v; } }
  if (body.role !== undefined && ROLES.includes(body.role)) {
    // 不能把最后一个管理员降级，避免团队没人能管
    if (u.role === ROLE_ADMIN && body.role !== ROLE_ADMIN) {
      const admins = (db.users || []).filter((x) => x.role === ROLE_ADMIN && x.status === 'active');
      if (admins.length <= 1) return [400, { error: '至少要留一个管理员' }];
    }
    logAudit('user.role', u.id, { targetEmail: accountLabel(u), from: u.role, to: body.role });
    u.role = body.role;
  }
  // 老账号补工号：补完就能用工号登录
  if (body.employeeNo !== undefined) {
    const v = String(body.employeeNo).trim().slice(0, 40);
    if (v && (db.users || []).some((x) => x.id !== u.id && String(x.employeeNo || '').toLowerCase() === v.toLowerCase())) return [400, { error: '这个工号已经注册了' }];
    if (!v && !u.phone && !u.email) return [400, { error: '清空工号前得先有手机号或邮箱，否则这个账号登不进来' }];
    if (v !== (u.employeeNo || '')) {
      logAudit('user.employeeNo', u.id, { targetEmail: v || accountLabel(u), from: u.employeeNo || '', to: v });
      u.employeeNo = v;
    }
  }
  // 老账号补手机号：补完就能用手机号登录，邮箱仍然可用
  if (body.phone !== undefined) {
    const v = normalizePhone(body.phone);
    if (v && !phoneValid(v)) return [400, { error: '手机号格式不对（11 位，1 开头）' }];
    if (v && (db.users || []).some((x) => x.id !== u.id && normalizePhone(x.phone) === v)) return [400, { error: '这个手机号已经注册了' }];
    if (!v && !u.employeeNo && !u.email) return [400, { error: '清空手机号前得先有工号或邮箱，否则这个账号登不进来' }];
    if (v !== (u.phone || '')) {
      logAudit('user.phone', u.id, { targetEmail: v || u.email, from: u.phone || '', to: v });
      u.phone = v;
    }
  }
  if (body.status !== undefined && ['active', 'disabled'].includes(body.status)) {
    if (u.id === (currentUser() || {}).id && body.status === 'disabled') return [400, { error: '不能停用自己' }];
    logAudit('user.status', u.id, { targetEmail: accountLabel(u), from: u.status, to: body.status });
    if (u.status !== body.status) u.sessionVersion = Number(u.sessionVersion || 1) + 1;
    u.status = body.status;
  }
  u.updatedAt = nowISO();
  syncMemberFromUser(u);
  saveDB();
  return { ok: true, user: publicUser(u) };
});
route('DELETE', /^\/api\/users\/([\w-]+)$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有多用户' }];
  if (!isAdmin()) return [403, { error: '只有管理员能删除成员' }];
  const u = (db.users || []).find((x) => x.id === m[1]);
  if (!u) return [404, { error: '没有这个成员' }];
  if (u.id === (currentUser() || {}).id) return [400, { error: '不能删除自己' }];
  if (u.role === ROLE_ADMIN) {
    const admins = (db.users || []).filter((x) => x.role === ROLE_ADMIN && x.status === 'active');
    if (admins.length <= 1) return [400, { error: '至少要留一个管理员' }];
  }
  db.users = db.users.filter((x) => x.id !== u.id);
  db.members = (db.members || []).filter((x) => x.id !== u.id);
  logAudit('user.delete', u.id, { targetEmail: accountLabel(u), targetName: u.name, role: u.role });
  saveDB();
  logline('[团队版] 删除成员：' + accountLabel(u), 'info', '账号');
  return { ok: true };
});
route('POST', /^\/api\/users\/([\w-]+)\/password$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有多用户' }];
  if (!isAdmin()) return [403, { error: '只有管理员能重置密码' }];
  const body = (await readBody(req)) || {};
  const u = (db.users || []).find((x) => x.id === m[1]);
  if (!u) return [404, { error: '没有这个成员' }];
  if (!passwordStrength(body.password)) return [400, { error: '密码至少 6 位' }];
  u.salt = crypto.randomBytes(16).toString('hex');
  u.hash = passwordHash(body.password, u.salt);
  u.sessionVersion = Number(u.sessionVersion || 1) + 1;
  u.updatedAt = nowISO();
  logAudit('user.password', u.id, { targetEmail: accountLabel(u) });
  saveDB();
  return { ok: true };
});

/* 强制下线：让某个成员在所有设备上的会话立即失效；账号本身不受影响。 */
route('POST', /^\/api\/users\/([\w-]+)\/logout-all$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有多用户' }];
  if (!isAdmin()) return [403, { error: '只有管理员能强制成员下线' }];
  const u = (db.users || []).find((x) => x.id === m[1]);
  if (!u) return [404, { error: '没有这个成员' }];
  if (u.id === (currentUser() || {}).id) return [400, { error: '不能强制自己下线，请让另一位管理员操作' }];
  u.sessionVersion = Number(u.sessionVersion || 1) + 1;
  u.updatedAt = nowISO();
  logAudit('user.logoutAll', u.id, { targetEmail: accountLabel(u), targetName: u.name });
  saveDB();
  logline('[团队版] 强制下线：' + accountLabel(u), 'info', '账号');
  return { ok: true, user: publicUser(u) };
});

/* 团队协作闭环：审计日志查询。管理员专属，按时间倒序，支持分页。只读不提供删除——审计留痕不可擦除。 */
route('GET', /^\/api\/audit$/, (m, req, url) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有审计日志' }];
  if (!isAdmin()) return [403, { error: '只有管理员能查看审计日志' }];
  const logs = (db.auditLog || []);
  const action = String(url.searchParams.get('action') || '').trim();
  const actor = String(url.searchParams.get('actor') || '').trim();
  const target = String(url.searchParams.get('target') || '').trim();
  let filtered = logs;
  if (action) filtered = filtered.filter(x => x.action === action);
  if (actor) filtered = filtered.filter(x => (x.actorEmail || '').includes(actor) || (x.actorName || '').includes(actor));
  if (target) filtered = filtered.filter(x => (x.detail && (x.detail.targetEmail || '').includes(target)) || (x.targetId || '').includes(target));
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '50', 10), 200);
  const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10), 0);
  return {
    ok: true,
    total: filtered.length,
    list: filtered.slice(offset, offset + limit),
  };
});

/* 团队协作闭环：管理员全量数据备份。
   为什么单独开一个口：现有 /api/app/backup 读的是本地 db.json，团队模式下数据在 PostgreSQL 里，
   云端实例上那个文件是空的。这里直接从内存 db 导出全部集合，打成 JSON 附件下载。
   安全边界：账号只留可读字段，密码哈希/盐与会话签名密钥不外带，避免备份文件流出后被离线爆破。 */
route('GET', /^\/api\/admin\/backup$/, () => {
  if (!TEAM_MODE) return [404, { error: '本地模式请用 /api/app/backup 导出数据文件' }];
  if (!isAdmin()) return [403, { error: '只有管理员能导出全量数据' }];
  const collections = {};
  for (const key of Object.keys(db || {})) {
    if (key === 'users') {
      collections.users = (db.users || []).map((u) => ({
        id: u.id, email: u.email, name: u.name, displayName: u.displayName || u.name,
        role: u.role, status: u.status, sessionVersion: u.sessionVersion,
        createdAt: u.createdAt || '', updatedAt: u.updatedAt || '', lastLoginAt: u.lastLoginAt || '',
      }));
      continue;
    }
    if (key === 'auth') {
      const a = db.auth || {};
      collections.auth = { enabled: !!a.enabled, createdAt: a.createdAt || '', updatedAt: a.updatedAt || '' };
      continue;
    }
    if (key === 'setup') continue; // 一次性初始化令牌不写进备份
    collections[key] = db[key];
  }
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const name = `亿招通全量备份-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const body = JSON.stringify({
    app: '亿招通',
    version: APP_VERSION,
    exportedAt: nowISO(),
    exportedBy: (currentUser() || {}).email || '',
    note: 'users 不含密码哈希与盐，auth 不含会话签名密钥；用该文件恢复后需重置成员密码。',
    collections,
  }, null, 2);
  logAudit('admin.backup', '', { collections: Object.keys(collections).length, bytes: Buffer.byteLength(body) });
  return { __file: { name, body, type: 'application/json; charset=utf-8' } };
});

/* 上次导出信息：成员页的「数据备份」卡片用。
   为什么不直接查 /api/audit?action=admin.backup：线上网关会拦截带这个查询串的请求（返回空 403），
   所以单独开一个路径接口，页面不用把动作名拼进查询串。 */
route('GET', /^\/api\/admin\/backup\/last$/, () => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有团队备份记录' }];
  if (!isAdmin()) return [403, { error: '只有管理员能查看备份记录' }];
  const row = (db.auditLog || []).find((x) => x.action === 'admin.backup');
  if (!row) return { ok: true, last: null };
  return {
    ok: true,
    last: {
      at: row.at || '',
      ageDays: backupAgeInDays(row.at),
      by: row.actorEmail || row.actorName || '',
      collections: (row.detail && row.detail.collections) || 0,
      bytes: (row.detail && row.detail.bytes) || 0,
    },
  };
});

/* 恢复预演：把上传的备份与当前库比对，只返回计划，绝不写库。
   口径与 scripts/restore-backup.mjs 一致：只动备份里出现的集合，auth/setup 不覆盖，
   账号按邮箱合并、库里没有的账号跳过，不做半套写入。 */
route('POST', /^\/api\/admin\/restore\/preview$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有团队恢复预演' }];
  if (!isAdmin()) return [403, { error: '只有管理员能做恢复预演' }];
  const body = await readBody(req);
  if (typeof body.text !== 'string' || !body.text.trim()) return [400, { error: '请先选择备份文件' }];
  let parsed;
  try { parsed = JSON.parse(body.text); } catch { return [400, { error: '备份文件不是合法 JSON' }]; }
  if (!parsed || typeof parsed !== 'object' || !parsed.collections || typeof parsed.collections !== 'object') {
    return [400, { error: '备份文件缺少 collections 字段' }];
  }

  const skip = new Set(['auth', 'setup']);
  const skipped = [];
  const warnings = [];
  const plan = [];
  const idsOf = (list) => new Set((Array.isArray(list) ? list : [])
    .map((x) => (x && x.id != null ? String(x.id) : '')).filter(Boolean));

  for (const [name, incoming] of Object.entries(parsed.collections)) {
    if (skip.has(name)) { skipped.push(name); continue; }
    if (name === 'users') {
      const list = Array.isArray(incoming) ? incoming : [];
      // 账号按手机号或邮箱任意一个对上就算匹配（手机号是主用登录方式，老账号只有邮箱）
      const keys = new Set();
      for (const u of db.users || []) {
        if (u && u.email) keys.add('e:' + String(u.email).toLowerCase());
        const p = normalizePhone(u && u.phone);
        if (p) keys.add('p:' + p);
        if (u && u.employeeNo) keys.add('n:' + String(u.employeeNo).toLowerCase());
      }
      const matched = list.filter((u) => {
        if (!u) return false;
        if (u.employeeNo && keys.has('n:' + String(u.employeeNo).toLowerCase())) return true;
        if (u.email && keys.has('e:' + String(u.email).toLowerCase())) return true;
        const p = normalizePhone(u.phone);
        return !!p && keys.has('p:' + p);
      }).length;
      plan.push({
        collection: name, action: '按工号/手机号/邮箱合并（保留现有密码）',
        incoming: list.length, current: (db.users || []).length,
        added: 0, removed: 0, matched, skippedUsers: list.length - matched,
      });
      continue;
    }
    if (Array.isArray(incoming)) {
      const cur = Array.isArray(db[name]) ? db[name] : [];
      const inIds = idsOf(incoming);
      const curIds = idsOf(cur);
      let added = 0;
      let removed = 0;
      if (inIds.size && curIds.size) {
        for (const id of inIds) if (!curIds.has(id)) added++;
        for (const id of curIds) if (!inIds.has(id)) removed++;
      }
      plan.push({ collection: name, action: '整表覆盖', incoming: incoming.length, current: cur.length, added, removed });
    } else if (incoming && typeof incoming === 'object') {
      plan.push({
        collection: name, action: '整体覆盖',
        incoming: Object.keys(incoming).length, current: Object.keys(db[name] || {}).length,
        added: 0, removed: 0,
      });
    }
  }

  if (!parsed.exportedAt) warnings.push('备份缺少导出时间，无法判断新旧');
  if (!plan.some((p) => p.collection === 'users')) warnings.push('备份不含账号，恢复后账号保持现状');
  return {
    ok: true,
    app: parsed.app || '',
    version: parsed.version || '',
    exportedAt: parsed.exportedAt || '',
    exportedBy: parsed.exportedBy || '',
    plan,
    skipped,
    warnings,
    totalIncoming: plan.reduce((n, p) => n + (p.incoming || 0), 0),
  };
});

/* 跟进阈值：管理员可把「多久算超期未跟进」改成 1–90 天，超期与从未联系共用。 */
route('POST', /^\/api\/admin\/followup$/, async (m, req) => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有团队跟进阈值' }];
  if (!isAdmin()) return [403, { error: '只有管理员能调整跟进阈值' }];
  const body = await readBody(req);
  const days = Number(body.days);
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    return [400, { error: '跟进阈值需为 1–90 的整数天数' }];
  }
  db.settings = db.settings || {};
  db.settings.followupDays = days;
  logAudit('settings.followup', 'followupDays', { days });
  saveDB();
  return { ok: true, days };
});

/* 管理员数据健康检查：只读诊断，用来暴露跨平台重复线索和断链引用。
   电话号码先归一化再比：去掉空格、横线，去掉 +86 前缀，避免同一人写两种格式漏判。 */
function backupAgeInDays(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}
function normalizePhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('86')) d = d.slice(2);
  return d;
}
function normalizeWechat(v) {
  return String(v || '').trim().toLowerCase();
}
function buildHealthReport(opts) {
  const full = !!(opts && opts.full);
  const cap = (arr, n) => (full ? arr : arr.slice(0, n));
  const positions = db.positions || [];
  const candidates = db.candidates || [];
  const tasks = db.tasks || [];
  const messages = db.messages || [];
  const posIds = new Set(positions.map((p) => String(p.id)));
  const candIds = new Set(candidates.map((c) => String(c.id)));

  const byPhone = new Map();
  for (const c of candidates) {
    const phone = normalizePhone(c.phone);
    if (phone.length < 7) continue; // 太短的不像手机号，不参与查重
    if (!byPhone.has(phone)) byPhone.set(phone, []);
    byPhone.get(phone).push({ id: c.id, name: c.name || '', platform: c.platform || '', owner: c.owner || '' });
  }
  const dupGroups = [...byPhone.entries()].filter(([, list]) => list.length > 1)
    .sort((a, b) => b[1].length - a[1].length);

  // 微信查重：去掉首尾空格、统一小写后比对；太短的不像微信号，不参与
  const byWechat = new Map();
  for (const c of candidates) {
    const wx = normalizeWechat(c.wechat);
    if (wx.length < 4) continue;
    if (!byWechat.has(wx)) byWechat.set(wx, []);
    byWechat.get(wx).push({
      id: c.id, name: c.name || '', phone: c.phone || '', platform: c.platform || '', owner: c.owner || '',
    });
  }
  const wxGroups = [...byWechat.entries()].filter(([, list]) => list.length > 1)
    .sort((a, b) => b[1].length - a[1].length);

  // 同名同龄：只在不共用同一个手机号时才单独报，避免和上面的号码重复叠加
  const byNameAge = new Map();
  for (const c of candidates) {
    const name = String(c.name || '').trim();
    const age = Number(c.age);
    if (name.length < 2 || !age) continue;
    const key = name + '|' + age;
    if (!byNameAge.has(key)) byNameAge.set(key, { name, age, list: [] });
    byNameAge.get(key).list.push(c);
  }
  const nameGroups = [...byNameAge.values()].filter((g) => {
    if (g.list.length < 2) return false;
    const phones = new Set(g.list.map((c) => normalizePhone(c.phone)).filter((p) => p.length >= 7));
    return phones.size >= 2;
  }).sort((a, b) => b.list.length - a.list.length);

  // 超期未跟进 / 从未联系：只盯还在流程里的人，终态与人才库不催
  const rawDays = Number(db.settings && db.settings.followupDays);
  const STALE_DAYS = Number.isInteger(rawDays) && rawDays >= 1 && rawDays <= 90 ? rawDays : 7;
  const isTerminalStage = (c) => /入职|淘汰|流失|放弃|不合适|人才库/.test(String(c.stage || ''));
  const stale = [];
  const never = [];
  const nowMs = Date.now();
  for (const c of candidates) {
    if (isTerminalStage(c)) continue;
    if (!c.lastContactAt) {
      const born = Date.parse(c.createdAt || '');
      if (!Number.isFinite(born)) continue;
      const days = Math.floor((nowMs - born) / 86400000);
      if (days >= STALE_DAYS) never.push({ c, days });
      continue;
    }
    const t = Date.parse(c.lastContactAt);
    if (!Number.isFinite(t)) continue;
    const days = Math.floor((nowMs - t) / 86400000);
    if (days >= STALE_DAYS) stale.push({ c, days });
  }
  stale.sort((a, b) => b.days - a.days);
  never.sort((a, b) => b.days - a.days);

  const orphanCandidates = candidates.filter((c) => c.positionId && !posIds.has(String(c.positionId)));
  const orphanTasks = tasks.filter((t) => t.candidateId && !candIds.has(String(t.candidateId)));
  const orphanMessages = messages.filter((m) => m.candidateId && !candIds.has(String(m.candidateId)));
  const backupRow = (db.auditLog || []).find((x) => x.action === 'admin.backup');

  return {
    ok: true,
    version: APP_VERSION,
    at: nowISO(),
    counts: {
      positions: positions.length,
      candidates: candidates.length,
      messages: messages.length,
      tasks: tasks.length,
      users: (db.users || []).length,
      members: (db.members || []).length,
    },
    issues: {
      duplicatePhones: {
        groups: dupGroups.length,
        items: cap(dupGroups, 10).map(([phone, list]) => ({
          phone, count: list.length, people: cap(list, 5),
        })),
      },
      duplicateWechats: {
        groups: wxGroups.length,
        items: cap(wxGroups, 10).map(([wechat, list]) => ({
          wechat, count: list.length, people: cap(list, 5),
        })),
      },
      duplicateNames: {
        groups: nameGroups.length,
        items: cap(nameGroups, 10).map((g) => ({
          name: g.name,
          age: g.age,
          count: g.list.length,
          people: cap(g.list, 5).map((c) => ({
            id: c.id, phone: c.phone || '', platform: c.platform || '',
          })),
        })),
      },
      staleCandidates: {
        days: STALE_DAYS,
        count: stale.length,
        items: cap(stale, 10).map(({ c, days }) => ({
          id: c.id, name: c.name || '', stage: c.stage || '', owner: c.owner || '', days,
        })),
      },
      neverContacted: {
        days: STALE_DAYS,
        count: never.length,
        items: cap(never, 10).map(({ c, days }) => ({
          id: c.id, name: c.name || '', stage: c.stage || '', owner: c.owner || '', days,
        })),
      },
      orphanCandidates: {
        count: orphanCandidates.length,
        items: cap(orphanCandidates, 10).map((c) => ({ id: c.id, name: c.name || '', positionId: c.positionId })),
      },
      orphanTasks: {
        count: orphanTasks.length,
        items: cap(orphanTasks, 10).map((t) => ({ id: t.id, title: t.title || '', candidateId: t.candidateId })),
      },
      orphanMessages: {
        count: orphanMessages.length,
        items: cap(orphanMessages, 10).map((m) => ({ id: m.id, candidateId: m.candidateId })),
      },
    },
    recentMerges: (db.mergedCandidates || []).slice(0, 10).map((x) => ({
      id: x.id,
      name: x.name || '',
      mergedInto: x.mergedInto || '',
      keepName: ((db.candidates || []).find((c) => c.id === x.mergedInto) || {}).name || '',
      mergedAt: x.mergedAt || '',
      mergedBy: x.mergedBy || '',
      undoable: !!x.mergeMeta,
    })),
    backupAgeDays: backupRow ? backupAgeInDays(backupRow.at) : null,
    lastBackup: backupRow ? {
      at: backupRow.at || '',
      by: backupRow.actorEmail || backupRow.actorName || '',
      collections: (backupRow.detail && backupRow.detail.collections) || 0,
      bytes: (backupRow.detail && backupRow.detail.bytes) || 0,
    } : null,
  };
}

/* CSV 单元格：含逗号、引号或换行时加引号，内部引号翻倍 */
function csvCell(v) {
  let t = String(v == null ? '' : v);
  // 防 CSV 公式注入：= + - @ 制表符 回车 开头的单元格前置单引号（与另一处 csvCell 同口径）
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  const s = t.replace(/"/g, '""');
  return /[",\r\n]/.test(s) ? '"' + s + '"' : s;
}

route('GET', /^\/api\/admin\/health$/, () => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有团队数据健康检查' }];
  if (!isAdmin()) return [403, { error: '只有管理员能查看数据健康' }];
  return buildHealthReport();
});

/* 健康清单 CSV：把诊断结果导出成表格，方便离线核对与交接 */
route('GET', /^\/api\/admin\/health\.csv$/, () => {
  if (!TEAM_MODE) return [404, { error: '本地模式没有团队数据健康检查' }];
  if (!isAdmin()) return [403, { error: '只有管理员能导出健康清单' }];
  const h = buildHealthReport({ full: true });
  const rows = [['分类', '姓名/对象', '号码/阶段', '负责人', '天数', '链接']];
  for (const g of h.issues.duplicatePhones.items) {
    rows.push(['重复号码', g.people.map((p) => p.name || p.id).join('、'), g.phone, '', '', '']);
  }
  for (const g of h.issues.duplicateNames.items) {
    rows.push(['同名同龄', g.name + ' ' + g.age + '岁', g.people.map((p) => p.phone || '').join('、'), '', '', '']);
  }
  for (const g of h.issues.duplicateWechats.items) {
    rows.push(['重复微信', g.people.map((p) => p.name || p.id).join('、'), g.wechat, '', '', '']);
  }
  for (const x of h.issues.staleCandidates.items) {
    rows.push(['超期未跟进', x.name || x.id, x.stage || '', x.owner || '', x.days, '/#/candidates/' + x.id]);
  }
  for (const x of h.issues.neverContacted.items) {
    rows.push(['从未联系', x.name || x.id, x.stage || '', x.owner || '', x.days, '/#/candidates/' + x.id]);
  }
  for (const x of h.issues.orphanCandidates.items) {
    rows.push(['断链候选人', x.name || x.id, '岗位 ' + (x.positionId || ''), '', '', '/#/candidates/' + x.id]);
  }
  for (const x of h.issues.orphanTasks.items) {
    rows.push(['断链待办', x.title || x.id, '候选人 ' + (x.candidateId || ''), '', '', '']);
  }
  for (const x of h.issues.orphanMessages.items) {
    rows.push(['断链消息', x.id, '候选人 ' + (x.candidateId || ''), '', '', '']);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const d = new Date();
  const stamp = '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  logAudit('admin.healthCsv', '', { rows: rows.length - 1 });
  return { __file: { name: '亿招通健康清单-' + stamp + '.csv', body: csv, type: 'text/csv; charset=utf-8' } };
});

/* ---------- §88 W2：受控浏览器进程 ---------- */
route('GET', /^\/api\/browser\/status$/, () => browserState());
// §90 #3：轻量告警状态，前端每 15 秒拉一次，进程崩溃后不必刷新页面就能挂出全站横幅
route('GET', /^\/api\/browser\/alert$/, () => browserAlert());
route('POST', /^\/api\/browser\/open$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不开受控浏览器' }];
  const body = (await readBody(req)) || {};
  const pf = String(body.platform || '').trim();
  if (['boss', '58', 'zhaopin'].indexOf(pf) < 0) return [400, { error: 'platform 只认 boss / 58 / zhaopin' }];
  const headless = body.headless === true;
  const r = await browserStart(pf, headless);
  if (r.ok) logline('[浏览器] 已启动受控浏览器（' + (PLATFORM_LABEL[pf] || pf) + '）', 'info', '组件');
  return r.ok ? [200, r] : [400, r];
});
route('POST', /^\/api\/browser\/close$/, () => {
  browserStop();
  logline('[浏览器] 已关闭受控浏览器', 'info', '组件');
  return { ok: true, state: browserState() };
});
// 用系统默认浏览器打开招聘网站。不启动 ego，不扫码，不发招呼。总闸只挡受控浏览器。
const SYSTEM_SITE = {
  boss: 'https://www.zhipin.com/',
  '58': 'https://employer.58.com/',
  zhaopin: 'https://rd6.zhaopin.com/',
  yupao: 'https://www.yupao.com/',
};
function openSystemBrowser(url) {
  const { spawn } = require('child_process');
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return;
  }
  const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(cmd, [url], { detached: true, stdio: 'ignore' });
  child.unref();
}
route('POST', /^\/api\/browser\/system-open$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const pf = String(body.platform || '').trim();
  const url = SYSTEM_SITE[pf];
  if (!url) return [400, { ok: false, error: '这个平台没有可打开的网页' }];
  openSystemBrowser(url);
  return { ok: true, url, via: 'system' };
});
route('POST', /^\/api\/browser\/scan$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不打开扫码页' }];
  const body = (await readBody(req)) || {};
  const pf = String(body.platform || '').trim();
  if (['boss', '58', 'zhaopin'].indexOf(pf) < 0) return [400, { error: 'platform 只认 boss / 58 / zhaopin' }];
  if (!browserAlive()) {
    const r = await browserStart(pf, body.headless === true);
    if (!r.ok) return [400, r];
  }
  const url = guideUrl(pf, 'scan');
  const opened = await browserNewTab(url);
  BROWSER_STATE.lastUrl = url;
  return { ok: true, opened, guideUrl: url, state: browserState() };
});

/* ---------- §92 W3：真实外部渠道接入桥 ---------- */
/* 架构：本机跑 ego + CDP 驱动脚本，把抓到的候选和招呼结果 POST 给云端亿招通。
   为什么：BOSS/58/微信 强风控要求固定企业 IP + 人类化节奏 + 扫码登录态，
   这些必须在本机完成；云端亿招通只做数据落库和业务闭环调度。                  */
const INTEGRATION_PLATFORMS = ['boss', '58', 'liepin', 'zhaopin', 'yupao', 'wechat'];
function integrationPlatformOk(pf) { return INTEGRATION_PLATFORMS.indexOf(pf) >= 0; }
// Bridge 安全校验：携带有效 BRIDGE_TOKEN（定时安全比较），或团队模式下的管理员会话。
// 团队模式 / 本地已启用登录：没有有效 BRIDGE_TOKEN 一律拒绝（不走单机自动放行）；
// 仅「免登录演示模式」的单机保留自动放行（桥接兼容）。与外层闸门（AUTH_OPEN/TEAM_API_OPEN）口径一致。
function integrationAuthOk(req) {
  const h = req?.headers || {};
  const token = h['x-bridge-token'] || h['x-bridge-auth'] || '';
  if (process.env.BRIDGE_TOKEN && timingSafeStrEqual(token, process.env.BRIDGE_TOKEN)) return true;
  if (TEAM_MODE) return isAdmin();
  if (authStore().enabled) return false; // 本地开了登录：桥接必须带有效 BRIDGE_TOKEN
  return true; // 免登录演示的单机模式自动放行
}

// 1) 推送抓到的候选列表（本机 bridge → 云端）
route('POST', /^\/api\/integrations\/([\w]+)\/candidates$/, async (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (!integrationPlatformOk(pf)) return [400, { error: 'platform 只认 ' + INTEGRATION_PLATFORMS.join(' / ') }];
  const body = (await readBody(req)) || {};
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return { ok: true, created: 0, skipped: 0 };

  // 第一次跑时自动补平台账号（防止 prefDropped 或 platCaps 里缺 pf 导致后续报错）
  if (!db.platCaps || typeof db.platCaps !== 'object') db.platCaps = {};
  if (!db.platCaps[pf]) db.platCaps[pf] = { perDay: 30, remaining: 30, used: 0, usedDay: dayKey(), window: [9, 20] };

  let created = 0, skipped = 0;
  const today = dayKey();
  const greeted = new Set(); // 已成功打过招呼的 expectId，返回给 bridge 避免重复发送
  for (const it of items) {
    // 去重键：优先用平台自己的 expectId/href；没有就用 name+position+platform 组合
    const dedup = String(it.expectId || it.href || '').trim()
      || (String(it.name || '') + '|' + String(it.position || '') + '|' + pf);
    if (dedup && (db.huntSkip || []).some(x => typeof x === 'string' && x === dedup)) { skipped++; continue; }
    // 反查已有候选人：先按 expectId 精确匹配
    let exist = dedup ? (db.candidates || []).find(c => c.expectId === dedup) : null;
    // 兜底匹配：鱼泡 expectId = YP_姓名_年龄_职位，职位解析不稳定（同一人这轮有职位、下轮为空），
    // 会导致 expectId 变化、精确匹配失效 → 被当成新人重复推送、重复打招呼（实测袁佐海因此被发 2 次）。
    // 用 platform + name + age 兜底识别同一人：找到则复用旧记录、刷新 expectId，避免新建第二条。
    if (!exist && it.name) {
      const itAge = it.age ? Number(it.age) : null;
      exist = (db.candidates || []).find(c =>
        c.platform === pf && c.name === String(it.name).trim() && c.age === itAge
      );
      if (exist) {
        exist.expectId = dedup || exist.expectId; // 刷新为最新 expectId，保证后续精确匹配命中
        exist.updatedAt = nowISO();
      }
    }
    if (exist) {
      // 已打过招呼判定：不只看命中的这条，还要看同一人（platform+name+age）的其他记录——
      // 历史脏数据可能把同一个人分裂成多条（实测：贾茂林 49 岁同时存在 YP_贾茂林_49_ 与 YP_贾茂林_49_组装工 两条）。
      // 若任一条已成功打招呼，即视为已打过；否则推送另一条时会漏加 greeted → bridge 再次打招呼 → 重复发送（已实测复现）。
      let greetedAt = exist.lastGreetAt || '';
      if (!greetedAt && it.name) {
        const itAge = it.age ? Number(it.age) : null;
        const sibling = (db.candidates || []).find(c =>
          c.platform === pf && c.name === String(it.name).trim() && c.age === itAge && c.lastGreetAt
        );
        if (sibling) greetedAt = sibling.lastGreetAt;
      }
      if (greetedAt) greeted.add(dedup); // 用最新 dedup 与 bridge 当前 expectId 对齐，返回给 bridge 避免重复发送
      skipped++;
      continue;
    }
    // 职位可能抓不到（卡片布局变体：缺少「期望：城市·职位」块），但仍须入库：
    // 否则 report 上报时按 expectId 反查不到候选人 → 不写 lastGreetAt → 永远不进 greeted 跳过名单 → 每天被重复打招呼。
    if (!it.name) { skipped++; continue; }

    const cid = 'c' + crypto.randomBytes(5).toString('hex');
    const cand = {
      id: cid,
      expectId: dedup,               // 平台给的唯一标识，用来跨轮次去重
      name: String(it.name).trim(),
      age: it.age ? Number(it.age) : null,
      gender: it.gender || '',
      phone: String(it.phone || '').trim(),
      wechat: String(it.wechat || it.weixin || '').trim(),
      job: String(it.position || it.job || '').trim(),
      salary: String(it.salary || '').trim(),
      city: String(it.city || '').trim(),
      exp: [],                       // 简历工作经验（BOSS 上一般能拿到 1-2 条）
      note: String(it.snippet || it.note || '').trim().slice(0, 400),
      stage: '平台线索',             // 还没打过招呼，属于原始线索
      bucket: '',
      positionId: it.positionId || '',
      customer: it.customer || '',
      owner: it.owner || (currentUser() || {}).name || '',
      platform: pf,
      href: String(it.href || '').trim(),
      tags: Array.isArray(it.tags) ? it.tags.slice(0, 8) : [],
      scrapedAt: it.scrapedAt || nowISO(),
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    (db.candidates || []).unshift(cand);
    created++;

    // 总闸在时只留下线索，不生成「今日招呼」任务。
    if (bridgeWriteBlocked()) continue;

    // 同时生成一条跟进任务（进今天或次日队列，让招聘成员今天就看到）
    const tdate = (Array.isArray(db.prefs && db.prefs.greetWindow) && pf === 'boss' && (db.prefs.greetWindow[1] || 20) < new Date().getHours() + 1)
      ? dayOffsetKey(1) : today;
    const tid = 't' + crypto.randomBytes(5).toString('hex');
    (db.tasks || []).unshift({
      id: tid, date: tdate, kind: 'boss-greet', group: '平台线索', bucket: 'BOSS今日招呼',
      candidateId: cid, platform: pf, priority: 7, handled: false,
      payload: { href: cand.href, expectId: cand.expectId },
      createdAt: nowISO(),
    });
  }

  // 持久化 + 留痕
  saveDB();
  logline('[集成][' + pf + '] 推送候选 created=' + created + ' skipped=' + skipped, 'info', '平台');
  logAudit('integration.pull', pf, { platform: pf, pulled: created, skipped, href: items.slice(0, 2).map(x => String(x.href || '').slice(-40)) });
  const paused = bridgeWriteBlocked();
  return { ok: true, paused, platform: pf, created, skipped, greeted: Array.from(greeted), todayQueue: today, tasksCreated: paused ? 0 : created };
});

// 2) 回报招呼执行结果（本机 bridge 调完 sendGreet 后回传）
route('POST', /^\/api\/integrations\/([\w]+)\/greet$/, async (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (!integrationPlatformOk(pf)) return [400, { error: 'bad platform' }];
  const body = (await readBody(req)) || {};
  const targetId = String(body.targetId || '').trim();
  const status = String(body.status || '').trim();     // ok / rate_limited / blocked / unknown_candidate
  const text = String(body.text || '').trim();
  const at = body.at || nowISO();
  if (status === 'ok' && bridgeWriteBlocked()) {
    return [409, { ok: false, paused: true, error: 'bridge/PAUSED，不记已发出的招呼' }];
  }

  // 反查候选：targetId 是平台 expectId 或本地 cid
  let cand = (db.candidates || []).find(c => c.expectId === targetId || c.id === targetId);
  // 兜底匹配：expectId 可能因职位解析不稳定而变化，精确匹配失败时用 platform + name + age 定位
  // （bridge report 会携带 name/age），避免漏写 lastGreetAt → 永远不进 greeted → 重复打招呼。
  if (!cand && body.name) {
    const bAge = body.age ? Number(body.age) : null;
    cand = (db.candidates || []).find(c =>
      c.platform === pf && c.name === String(body.name).trim() && c.age === bAge
    );
  }

  let ok = false;
  if (cand) {
    cand.platform = pf;
    cand.updatedAt = at;
    if (status === 'ok') {
      cand.stage = '跟进中';
      cand.lastGreetAt = at;
      cand.lastGreetText = text.slice(0, 300);
      // 加一条跟进记录（AI 发出的招呼，等候选人回复后由成员接）
      (db.followups || []).unshift({
        id: 'f' + crypto.randomBytes(5).toString('hex'),
        candidateId: cand.id, kind: 'boss-greet', ai: true,
        text: text || '[平台招呼] 已自动发送',
        at, createdAt: at, handled: true, handledAt: at,
      });
      // 配额扣减（按自然日累计，跨天归零；实测修复前 used 从不重置，已累加到 80，远超 perDay 30）
      const caps = db.platCaps[pf];
      if (caps) {
        const todayK = dayKey();
        if (caps.usedDay !== todayK) { caps.used = 0; caps.usedDay = todayK; }
        if (typeof caps.used === 'number') caps.used++;
      }
      ok = true;
    } else if (status === 'rate_limited') {
      cand.stage = '平台受限';
      noteAppend(cand, '[平台返回频繁] ' + text.slice(0, 120));
      // 连累失败 → 挂掉该账号，等人工处理
      if (!db.platLogin) db.platLogin = {};
      db.platLogin[pf] = Object.assign({}, db.platLogin[pf], { blocked: true, blockedAt: at, blockedReason: '今日招呼次数打满 / 触发风控' });
      ok = true;
    } else if (status === 'blocked') {
      cand.stage = '平台受限';
      noteAppend(cand, '[平台返回账号限制] ' + text.slice(0, 120));
      if (!db.platLogin) db.platLogin = {};
      db.platLogin[pf] = Object.assign({}, db.platLogin[pf], { blocked: true, blockedAt: at, blockedReason: '账号被平台限制' });
      ok = true;
    } else if (status === 'send_blocked') {
      // OS 真实点击未生效（锁屏 / 窗口遮挡 / 风控升级）：不挂账号，记失败原因，留待人工或下次重试
      noteAppend(cand, '[招呼未发出·send_blocked] ' + (text || '发送动作被拦截').slice(0, 120));
      ok = false;
    } else if (status === 'failed' || status === 'not_found') {
      // 准备阶段失败（面板未渲染 / 候选人不存在）：记原因，不挂账号，下次推送可重试
      noteAppend(cand, '[招呼失败·' + status + '] ' + (text || '').slice(0, 120));
      ok = false;
    } else if (status) {
      // 未识别状态：记一条防止静默丢失
      noteAppend(cand, '[招呼回报未知状态·' + status + '] ' + (text || '').slice(0, 120));
      ok = false;
    }
  }

  saveDB();
  logline('[集成][' + pf + '] 招呼回报 targetId=' + targetId + ' status=' + status, status === 'ok' ? 'info' : 'warn', '平台');
  logAudit('integration.greet', targetId || pf, { platform: pf, targetId, status });
  return { ok, platform: pf, candidateFound: !!cand, candidateId: cand ? cand.id : '' };
});

// 3) 回报登录态（扫码 / 会话过期 / 新 profile 就位）
route('POST', /^\/api\/integrations\/([\w]+)\/login-state$/, async (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (!integrationPlatformOk(pf)) return [400, { error: 'bad platform' }];
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不记登录态' }];
  const body = (await readBody(req)) || {};
  if (!db.platLogin) db.platLogin = {};
  db.platLogin[pf] = Object.assign({}, db.platLogin[pf], {
    loggedIn: !!body.loggedIn,
    username: String(body.username || '').trim(),
    company: String(body.company || '').trim(),
    profileDir: String(body.profileDir || '').trim(),
    expireAt: String(body.expireAt || '').trim(),
    cookieCount: body.cookieCount | 0,
    lastCheckAt: nowISO(),
    blocked: false,
    blockedAt: '',
  });
  saveDB();
  logline('[集成][' + pf + '] 登录态回报 loggedIn=' + !!body.loggedIn + ' user=' + (body.username || ''), 'info', '平台');
  logAudit('integration.login', pf, { platform: pf, loggedIn: !!body.loggedIn, username: String(body.username || '').trim() });
  return { ok: true, platform: pf, state: db.platLogin[pf] };
});

// 4) 报风控/异常（bridge 调完接口发现账户异常、极验弹出、CDP 异常，都调这个）
route('POST', /^\/api\/integrations\/([\w]+)\/failure$/, async (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (!integrationPlatformOk(pf)) return [400, { error: 'bad platform' }];
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不记平台异常' }];
  const body = (await readBody(req)) || {};
  const reason = String(body.reason || '').trim();
  const retryable = body.retryable !== false; // 默认可重试；账号级/硬封禁调用方要显式传 false
  const at = body.at || nowISO();
  if (!db.platLogin) db.platLogin = {};
  const prev = db.platLogin[pf] || {};
  db.platLogin[pf] = Object.assign({}, prev, {
    lastError: reason, lastErrorAt: at,
    consecutiveFailures: (prev.consecutiveFailures || 0) + 1,
    blocked: !retryable,
    blockedAt: !retryable ? at : (prev.blockedAt || ''),
    blockedReason: !retryable ? reason : '',
  });
  saveDB();
  logline('[集成][' + pf + '] 失败 reason=' + reason + ' retryable=' + retryable, retryable ? 'warn' : 'error', '平台');
  logAudit('integration.fail', pf, { platform: pf, reason, retryable });
  return { ok: true, platform: pf, state: db.platLogin[pf] };
});

// 4c) bridge 回报候选人回复（快照检测到的新消息）
//     命中已有候选人 → stage 改「已回复」+ 记录内容；未命中 → 新建一条线索
route('POST', /^\/api\/integrations\/([\w]+)\/replies$/, async (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (!integrationPlatformOk(pf)) return [400, { error: 'bad platform' }];
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不同步回复' }];
  const body = (await readBody(req)) || {};
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return { ok: true, platform: pf, updated: 0, created: 0 };

  const at = nowISO();
  let updated = 0, created = 0;
  for (const it of items) {
    const text = String(it.replyText || '').trim().slice(0, 500);
    if (!text) continue;
    const job = String(it.job || it.position || '').trim();
    const hit = (db.candidates || []).find(c =>
      (it.expectId && c.expectId === it.expectId) ||
      (it.wechat && c.wechat && c.wechat === it.wechat) ||
      (it.name && c.name === String(it.name).trim() && (!job || c.job === job))
    );
    if (hit) {
      hit.stage = '已回复';
      hit.lastReplyAt = it.detectedAt || at;
      hit.lastReplyText = text;
      hit.updatedAt = at;
      updated++;
    } else if (it.name) {
      const cid = 'c' + crypto.randomBytes(5).toString('hex');
      (db.candidates || []).unshift({
        id: cid,
        expectId: String(it.expectId || '').trim() || (String(it.name).trim() + '|' + job + '|' + pf),
        name: String(it.name).trim(),
        age: null, gender: '', phone: '',
        wechat: String(it.wechat || '').trim(),
        job, salary: '', city: '', exp: [],
        note: text.slice(0, 400),
        stage: '已回复',
        bucket: '', positionId: '', customer: '', owner: '',
        href: '',
        tags: [],
        lastReplyAt: it.detectedAt || at,
        lastReplyText: text,
        scrapedAt: at, createdAt: at, updatedAt: at,
      });
      created++;
    }
  }
  saveDB();
  logline('[集成][' + pf + '] 回复同步 updated=' + updated + ' created=' + created, 'info', '平台');
  logAudit('integration.reply', pf, { platform: pf, updated, created });
  return { ok: true, platform: pf, updated, created };
});

// 5) bridge 拉话术模板（替代 bridge 里硬编码的默认值，便于从亿招通后台统一调）
//    默认模板首次访问时自动初始化，存 db.prefs.greetTemplates，按 platform 分组
route('GET', /^\/api\/integrations\/templates$/, (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  if (!db.prefs) db.prefs = {};
  let T = db.prefs.greetTemplates;
  const DEFAULTS = {
    boss: [
      '你好啊，可以聊一聊~',
      '你好，方便了解一下吗？',
      '您好，看到您的简历跟我们岗位很匹配，方便聊聊吗？',
      'Hi 您好，我们这边是做XX的，方便沟通一下吗？',
      '你好，我看了下您的简历非常合适，方便聊聊~',
    ],
    yupao: [
      '你好啊，可以聊一聊~',
      '您好，方便沟通一下吗？',
      '你好，我看了您的简历，方便聊聊这个岗位吗？',
    ],
    wechat: [
      '您好，可以加个微信方便联系吗？',
      '您好，我是刚才BOSS/鱼泡上跟您聊过的~',
    ],
  };
  let changed = false;
  for (const [pf, arr] of Object.entries(DEFAULTS)) {
    if (!T || !T[pf] || !Array.isArray(T[pf]) || T[pf].length === 0) {
      if (!T) T = {};
      T[pf] = arr.slice();
      changed = true;
    }
  }
  db.prefs.greetTemplates = T;
  if (changed) saveDB();
  return { ok: true, templates: T, defaultPlatform: 'boss' };
});

// 6) bridge 拉"今天待招呼"的候选人队列
//    wechat 是跨平台渠道——返回所有平台（boss/yupao/zhaopin...）有 wechat 字段但没打过招呼的候选人
//    boss/yupao 等渠道只返回本平台的（平台内招呼）
//    query: ?platform=wechat&limit=5
route('GET', /^\/api\/integrations\/([\w]+)\/queue$/, (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (!integrationPlatformOk(pf)) return [400, { error: 'bad platform' }];
  const url = new URL(req.url, 'http://localhost');
  const limit = Math.min(parseInt(url.searchParams.get('limit'), 10) || 5, 20);
  if (bridgeWriteBlocked()) {
    return { ok: true, paused: true, platform: pf, limit, returned: 0, candidates: [] };
  }
  const IS_WECHAT = pf === 'wechat';
  const sinceDays = parseInt(url.searchParams.get('since'), 10) || 7;
  const since = new Date(Date.now() - sinceDays * 86400000).toISOString();

  // 打过招呼的候选人（所有平台，因为一个候选人被任何平台打过就不该再打）
  const greetedIds = new Set();
  (db.auditLog || []).forEach(x => {
    if (x?.topic === 'integration.greet' && x?.candidateId) greetedIds.add(x.candidateId);
  });

  let items = (db.candidates || []).filter(c => {
    // wechat 跨平台：任意 platform 都可，只要有 wechat 字段
    if (!IS_WECHAT && c.platform !== pf) return false;
    if (!c.wechat || !String(c.wechat).trim()) return false;
    if (greetedIds.has(c.id)) return false;
    const ga = c.greetAt || '';
    if (ga && ga >= since) return false;
    if (c.stage === '已跟进' || c.stage === '已邀约' || c.status === 'wechat_sent') return false;
    return true;
  });

  items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  items = items.slice(0, limit);

  return {
    ok: true, platform: pf, limit, returned: items.length,
    candidates: items.map(c => ({
      id: c.id,
      name: c.name,
      wechat: c.wechat,
      job: c.job || c.position || '',
      city: c.city || '',
      note: c.note || '',
      href: c.href || '',
      platform: c.platform,
    })),
  };
});

// 7) bridge 回报招呼结果（独立于 /greet 路由，queue 专用回传）
//    POST /api/integrations/{platform}/queue/ack
route('POST', /^\/api\/integrations\/([\w]+)\/queue\/ack$/, async (m, req) => {
  if (!integrationAuthOk(req)) return [403, { error: 'bridge auth failed' }];
  const pf = m[1];
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED，不记已发送' }];
  const body = (await readBody(req)) || {};
  const items = Array.isArray(body.items) ? body.items : [body];

  let ok = 0, fail = 0;
  for (const it of items) {
    const cand = (db.candidates || []).find(c => c.id === it.candidateId || c.wechat === it.wechat);
    if (!cand) { fail++; continue; }
    const status = String(it.status || '').trim();
    cand.greetAt = nowISO();
    cand.greetResult = status;
    if (status === 'sent') { cand.stage = '已跟进'; cand.status = 'wechat_sent'; ok++; }
    else if (status === 'failed') { cand.status = 'wechat_failed'; fail++; }
    else if (status === 'blocked') { cand.status = 'wechat_blocked'; fail++; }
    else { ok++; }

    // 也记一条 auditLog
    (db.auditLog || []).unshift({
      topic: 'integration.greet', platform: pf, candidateId: cand.id,
      targetId: cand.wechat, status, ts: nowISO(),
      evidence: Array.isArray(it.evidence) ? it.evidence : [],
      stageAtFail: it.stage_at_fail || null,
      errors: Array.isArray(it.errors) ? it.errors : [],
    });
  }
  saveDB();
  return { ok: true, platform: pf, updated: ok, failed: fail };
});

route('GET', /^\/api\/bootstrap$/, () => bootstrap());

route('GET', /^\/api\/queue$/, () => todayQueue());

route('POST', /^\/api\/tasks\/([\w-]+)\/outcome$/, async (m, req) => {
  const body = await readBody(req);
  const t = db.tasks.find(x => x.id === m[1]);
  if (!t) return [404, { error: '任务不存在' }];
  const outcome = String(body.outcome || 'skip');
  t.handled = true;
  t.outcome = outcome;
  t.handledAt = nowISO();
  const c = candidateOf(t.candidateId);
  const map = {
    invalid: { stage: '流失', note: '空号 / 错号，回平台要联系方式' },
    no_answer: { stage: '跟进中', note: '没接通，2 小时后再打' },
    unfit: { stage: '不合适', note: '不合适，流失' },
    following: { stage: '跟进中', note: '跟进中，明天再跟' },
    invited: { stage: '已邀约', note: '已邀约，待填面试时间' },
    later: { stage: null, note: '明天再说' },
    skip: { stage: null, note: '跳过，先做下一个' },
    wechat_fail: { stage: '不合适', note: '微信加不上，回平台再要' },
    applied: { stage: '跟进中', note: '已发加友申请，等通过' },
  };
  if (c) {
    const r = map[outcome] || {};
    // 记下改之前的阶段 + 写进去的跟进记录 id，供「撤销」回滚
    t.prevStage = c.stage;
    t.prevNote = c.note;
    // 「明天再说 / 跳过」这两个结果不改阶段，但同样会改备注、写跟进记录、刷新联系时间，
    // 所以把原联系时间一并记下，撤销时才能还回去。
    t.prevLastContactAt = c.lastContactAt;
    t.appliedStage = r.stage || null;
    if (r.stage) c.stage = r.stage;
    if (r.stage && LOST_STAGES.includes(r.stage)) markLost(c, outcome === 'invalid' ? '空号或错号' : outcome === 'wechat_fail' ? '联系不上' : '不合适');
    else if (r.stage) unmarkLost(c);
    c.note = r.note || c.note;
    c.lastContactAt = nowISO();
    const fuId = 'f' + Date.now() + Math.floor(Math.random() * 1000);
    t.followupId = fuId;
    db.followups.unshift({ id: fuId, candidateId: c.id, at: nowISO(), by: actorName(), text: OUTCOME_LABEL[outcome] || outcome });
    if (outcome === 'later' || outcome === 'skip') {
      t.handled = false; t.outcome = null; t.handledAt = null;
      t.pushedTo = outcome === 'later' ? '明天' : '队尾';
      // 记下推送当天，「明天再说」只在今天生效，跨天自动回到队列
      if (outcome === 'later') t.pushedOn = dayKey(); else delete t.pushedOn;
    }
  }
  logline(`[inflight] ${c ? c.name : t.candidateId} → ${OUTCOME_LABEL[outcome] || outcome}`);
  saveDB();
  return [200, { ok: true, queue: todayQueue() }];
});

// 撤销「已处理」：这条重新排队，阶段和它写下的那条跟进记录一起回滚
// 「明天再说 / 跳过」不置 handled，但会写备注与跟进记录，所以按 pushedTo 也允许撤销
route('POST', /^\/api\/tasks\/([\w-]+)\/reopen$/, async (m) => {
  const t = db.tasks.find(x => x.id === m[1]);
  if (!t) return [404, { error: '任务不存在' }];
  if (!t.handled && !t.pushedTo) return [400, { error: '这条没有可撤销的操作' }];
  const c = candidateOf(t.candidateId);
  const rolledBack = [];
  if (c) {
    if (t.appliedStage && c.stage === t.appliedStage) {
      if (t.prevStage && t.prevStage !== t.appliedStage) {
        c.stage = t.prevStage;
        rolledBack.push(`阶段回到「${t.prevStage}」`);
      }
      if (LOST_STAGES.includes(t.appliedStage)) unmarkLost(c);
    }
    if (t.prevNote !== undefined) { c.note = t.prevNote; rolledBack.push('备注还原'); }
    // 原值不存在时把字段删掉，不要留一个被刷新过的联系时间
    if (t.prevLastContactAt === undefined || t.prevLastContactAt === null) delete c.lastContactAt;
    else c.lastContactAt = t.prevLastContactAt;
    if (t.followupId) {
      const before = db.followups.length;
      db.followups = db.followups.filter(f => f.id !== t.followupId);
      if (db.followups.length < before) rolledBack.push('删掉那条跟进记录');
    }
  }
  t.handled = false;
  delete t.outcome;
  delete t.handledAt;
  delete t.pushedTo;
  delete t.pushedOn;
  delete t.appliedStage;
  delete t.followupId;
  delete t.prevStage;
  delete t.prevNote;
  delete t.prevLastContactAt;
  logline(`[undo] 撤销「已处理」：${c ? c.name : t.candidateId}${rolledBack.length ? '（' + rolledBack.join('、') + '）' : ''}`);
  saveDB();
  return [200, { ok: true, rolledBack, queue: todayQueue(), candidate: c ? candidateDetail(c.id) : null }];
});

route('POST', /^\/api\/tasks\/([\w-]+)\/reply$/, async (m, req) => {
  const body = await readBody(req);
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不记发出的回复' }];
  const t = db.tasks.find(x => x.id === m[1]);
  const text = String(body.text || '').trim();
  if (!t || !text) return [400, { error: '没有内容' }];
  const cfg = configNow();
  const c = candidateOf(t.candidateId);
  const msg = { id: 'm' + Date.now(), candidateId: t.candidateId, role: 'me', text, at: nowISO() };
  db.messages.push(msg);
  // 人工接管：人刚回过就不再插嘴（AI 只在「这段对话还没被人工接管」时接一句）
  const wasPaused = !!(c && c.aiPausedUntil && new Date(c.aiPausedUntil).getTime() > Date.now());
  if (c) c.aiPausedUntil = new Date(Date.now() + cfg.work.humanYieldMinute * 60000).toISOString();
  if (cfg.auto.reply && c && c.aiHosting !== false && !wasPaused) {
    const [lo, hi] = cfg.work.replyDelaySec;
    const delayMs = (lo + Math.random() * Math.max(0, hi - lo)) * 1000;
    const say = aiSay(c, text);
    db.messages.push({
      id: 'm' + (Date.now() + 1), candidateId: t.candidateId, role: 'ai', corrected: false,
      text: say.text,
      qaRef: say.ref || null,
      at: new Date(Date.now() + delayMs).toISOString(),
      by: cfg.persona.name,
    });
  }
  trimHistory();
  saveDB();
  return [200, {
    ok: true,
    messages: db.messages.filter(x => x.candidateId === t.candidateId).sort((a, b) => a.at.localeCompare(b.at)),
    trimmed: (db.trimmed || {})[t.candidateId] || null,
  }];
});

route('POST', /^\/api\/tasks\/([\w-]+)\/ai$/, async (m, req) => {
  const body = await readBody(req);
  const t = db.tasks.find(x => x.id === m[1]);
  if (!t) return [404, { error: '任务不存在' }];
  const c = candidateOf(t.candidateId);
  if (c) c.aiHosting = body.on !== false;
  saveDB();
  return [200, { ok: true, aiHosting: c ? c.aiHosting : true }];
});

route('POST', /^\/api\/messages\/([\w-]+)\/correct$/, async (m, req) => {
  const body = await readBody(req);
  const msg = db.messages.find(x => x.id === m[1]);
  if (!msg) return [404, { error: '消息不存在' }];
  msg.text = String(body.text || msg.text);
  msg.corrected = true;  msg.correctedAt = nowISO();
  logline(`[纠正] 人工改写了 ${candidateOf(msg.candidateId)?.name || ''} 的一条消息`);
  // 纠正答法落知识库（对齐原版 correction）：纠正的是 AI 回的话，
  // 问题的原文取这条 AI 消息前面最近一条候选人消息；存成 QA，下次同样的问法直接命中
  let savedQa = null;
  if (body.saveQa !== false) {
    const before = db.messages
      .filter((x) => x.candidateId === msg.candidateId && x.at <= msg.at)
      .sort((a, b) => b.at.localeCompare(a.at));
    const qMsg = before.find((x) => x.role === 'candidate');
    const q = String(body.q || (qMsg && qMsg.text) || '').trim();
    const a = String(msg.text).trim();
    if (q && a) {
      const k = (db.knowledge = db.knowledge || { sites: [], qa: [] });
      const dup = k.qa.find((x) => x.q === q && x.a === a);
      if (!dup) {
        savedQa = {
          id: 'k' + Date.now().toString(36), q, a,
          source: '纠正答法 · ' + actorName(), enabled: true, hits: 0, updatedAt: nowISO(),
        };
        k.qa.unshift(savedQa);
        if (resolveGapByQuestion(q)) logline(`[知识库] 缺口已补：「${q}」`);
        logline(`[知识库] 纠正答法存为问答「${q}」`);
      }
    }
  }
  saveDB();
  return [200, { ok: true, message: msg, savedQa }];
});

// 把「该跟谁」接进今日跟进：面试到期、报到、久没联系的人自动排进今天的队列，
// 否则这些事只在时间线里看得见、在今天的活儿里看不见。
const DUE_LABEL = {
  overdue: '确认结果',
  interview: '面试提醒',
  needtime: '定时间',
  onboard: '确认报到',
  stale: '回访',
};

function syncDueTasks() {
  let due = [];
  try { due = dueList(); } catch (e) { return 0; }
  const open = new Set((db.tasks || []).filter((t) => !t.handled).map((t) => t.candidateId));
  // 今天已经因为「该跟谁」补过一次的人不再补，否则做完立刻又冒出来
  const today = dayKey();
  const already = new Set((db.tasks || [])
    .filter((t) => t.fromDue && localDay(t.createdAt) === today)
    .map((t) => t.candidateId));
  let added = 0;
  due.forEach((d) => {
    if (open.has(d.candidateId) || already.has(d.candidateId)) return;
    open.add(d.candidateId);
    already.add(d.candidateId);
    const c = candidateOf(d.candidateId) || {};
    db.tasks.push({
      id: 'td' + Date.now() + Math.floor(Math.random() * 10000),
      candidateId: d.candidateId,
      positionId: c.positionId,
      kind: 'due',
      dueKind: d.kind,
      dueLabel: DUE_LABEL[d.kind] || '待跟进',
      dueWhy: d.why,
      group: '待跟进',
      bucket: DUE_LABEL[d.kind] || '待跟进',
      handled: false,
      fromDue: true,
      dueAt: d.dueAt || nowISO(),
      createdAt: nowISO(),
    });
    added += 1;
  });
  if (added) {
    saveDB();
    logline(`[due] 按面试/报到/回访状态补了 ${added} 条今日跟进`);
  }
  return added;
}

// 跟进时间线：把散在各候选人身上的跟进记录汇总成「按天倒序的一张流水」，
// 外加一列「接下来该跟谁」——面试快到期的、久没联系的。
const TIMELINE_RANGES = { day: 1, week: 7, month: 30 };

// 「最近一次接触」全场只能有一份口径。
// 三个地方都在回答「他多久没被联系了」，原来各算各的：
//   今日跟进队列只看 c.lastContactAt、日报只看跟进流水+聊天消息，
//   于是同一个人一边显示「2 天没联系了」、一边显示「库里没记录」——两个答案都摆在他自己眼前。
// 现在统一取三者的最晚：候选人身上记的 lastContactAt、最后一条跟进流水、最后一条聊天消息。
// 三个都空才算「真的没记录」。
function lastTouchIndex() {
  const m = new Map();
  const put = (cid, at) => {
    if (!cid || !at) return;
    const t = new Date(at).getTime();
    if (!isFinite(t)) return;
    if (!m.has(cid) || t > m.get(cid)) m.set(cid, t);
  };
  (db.candidates || []).forEach((c) => put(c.id, c.lastContactAt));
  (db.followups || []).forEach((f) => put(f.candidateId, f.at));
  (db.messages || []).forEach((x) => put(x.candidateId, x.at));
  return m;
}

function dueList(today = dayKey()) {
  const out = [];
  const now = Date.now();
  const touch = lastTouchIndex();
  (db.candidates || []).forEach((c) => {
    const pos = positionOf(c.positionId);
    const base = { candidateId: c.id, name: c.name, stage: c.stage, positionTitle: pos ? pos.title : '' };
    if (c.stage === '已邀约' || c.stage === '已到面') {
      if (c.interviewAt) {
        const t = new Date(c.interviewAt).getTime();
        const hours = Math.round((t - now) / 3600000);
        if (isNaN(t)) return;
        if (t < now) {
          out.push({ ...base, kind: 'overdue', dueAt: c.interviewAt, why: `面试时间过了（${stampWhen(c.interviewAt)}），去确认结果` , rank: 0 });
        } else if (hours <= 72) {
          out.push({ ...base, kind: 'interview', dueAt: c.interviewAt, why: hours <= 24 ? `今天/明天面试：${stampWhen(c.interviewAt)}` : `${stampWhen(c.interviewAt)} 面试，还有 ${Math.ceil(hours / 24)} 天`, rank: 1 });
        }
      } else {
        out.push({ ...base, kind: 'needtime', dueAt: '', why: '已邀约但没填面试时间', rank: 2 });
      }
    } else if (c.stage === '待入职') {
      out.push({ ...base, kind: 'onboard', dueAt: c.onboardAt || '', why: c.onboardAt ? `报到：${stampWhen(c.onboardAt)}` : '待入职，确认报到日期', rank: 3 });
    } else if (c.stage === '跟进中' || c.stage === '平台线索') {
      const last = touch.has(c.id) ? new Date(touch.get(c.id)).toISOString() : c.createdAt;
      const days = last ? Math.floor((now - new Date(last).getTime()) / 86400000) : 99;
      if (days >= 2) {
        out.push({ ...base, kind: 'stale', dueAt: last, why: `${days} 天没联系了`, rank: 4 });
      }
    }
  });
  return out.sort((a, b) => a.rank - b.rank || String(a.dueAt).localeCompare(String(b.dueAt)));
}

route('GET', /^\/api\/timeline$/, (m, req, url) => {
  const key = TIMELINE_RANGES[String(url.searchParams.get('range') || 'day')] ? String(url.searchParams.get('range')) : 'day';
  const days = TIMELINE_RANGES[key];
  const to = dayKey();
  const win0 = { from: dayKey(new Date(Date.now() - (days - 1) * 86400000)), to };
  let from = win0.from;
  const allDates = (db.followups || []).map((f) => localDay(f.at)).filter(Boolean).sort();
  const earliest = allDates[0];
  let note = '';
  if (earliest && earliest > win0.from) {
    from = earliest;
    const covered = new Set(allDates.filter((d) => d >= earliest && d <= to)).size;
    note = `历史只留了 ${covered} 天记录，${days === 1 ? '今天' : days === 7 ? '近 7 天' : '近 30 天'}按这 ${covered} 天算`;
  }
  const archived = Object.values(db.trimmed || {}).reduce((n, t) => n + (t.followups || 0), 0);
  if (archived) note = `${note ? note + '；' : ''}更早的 ${archived} 条跟进记录只留了计数（每人只存最近 ${FU_KEEP} 条）`;
  const rows = (db.followups || [])
    .filter((f) => {
      const k = localDay(f.at);
      return k >= from && k <= to;
    })
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const byDay = new Map();
  rows.forEach((f) => {
    const k = localDay(f.at);
    const c = candidateOf(f.candidateId);
    if (!byDay.has(k)) byDay.set(k, []);
    const fd = new Date(f.at);
    byDay.get(k).push({
      id: f.id, at: f.at, time: isNaN(fd.getTime()) ? '--:--' : `${pad(fd.getHours())}:${pad(fd.getMinutes())}`,
      candidateId: f.candidateId, name: c ? c.name : '（已删除）', stage: c ? c.stage : '',
      positionTitle: c ? (positionOf(c.positionId) || {}).title || '' : '',
      by: f.by || '', text: f.text || '', manual: !!f.manual,
    });
  });
  const today = dayKey();
  const grouped = [...byDay.entries()].map(([date, items]) => ({
    date,
    label: date === today ? '今天' : date === dayKey(new Date(Date.now() - 86400000)) ? '昨天' : date.slice(5),
    items,
  }));
  const people = new Set(rows.map((f) => f.candidateId));
  return {
    range: TIMELINE_RANGES[key] ? key : 'day',
    window: { from, to, days, note },
    counts: { entries: rows.length, people: people.size },
    archived: Object.entries(db.trimmed || {})
      .filter(([, t]) => (t.followups || 0) > 0)
      .map(([cid, t]) => ({ candidateId: cid, name: (candidateOf(cid) || {}).name || '（已删除）', count: t.followups })),
    days: grouped,
    due: dueList(today),
  };
});

// 「下一步」：名单里光看阶段看不出该动谁。原版是把动作和「多久前」一起印在阶段下面
// （打电话 · 1 天前 / 加微信 · 16 小时前）。这里按阶段 + 联系方式 + 未读算同一条。
function candNext(c) {
  if (LOST_STAGES.includes(c.stage) || c.stage === '人才库' || c.stage === '已入职') return null;
  const at = c.lastContactAt || c.createdAt || null;
  if (c.stage === '待入职') return { label: '等报到', at: c.onboardAt || at };
  if (c.stage === '已到面') return { label: '确认结果', at: c.interviewAt || at };
  if (c.stage === '已邀约') return c.interviewAt ? { label: '等面试', at: c.interviewAt } : { label: '定面试时间', at };
  if (!c.contactAt) return { label: c.wechat ? '加微信' : '打电话', at };
  if (c.unread) return { label: '回消息', at };
  if (c.stage === '跟进中') return { label: '等回复', at };
  return { label: '跟进', at };
}

// ---- 原版「阶段 · 下一步」的八段口径 ----
// 平台回复 → 获取线索 → 跟进中 → 已邀约 → 已到面 → 待入职 → 已入职 → 在职。
// 原版把「平台刚回话、还没换到联系方式」和「已经拿到联系方式在跟」拆成两段；
// 本地库里这两段都落在 stage=平台线索，只能靠「对方回过话没有」分开。
const SEG_STAGES = ['平台回复', '获取线索', '跟进中', '已邀约', '已到面', '待入职', '已入职', '在职'];
const SEG_CHIPS = [
  { key: 'all', label: '全部' },
  { key: 'noreply', label: '未回复' },
  { key: 'reply', label: '平台回复' },
  { key: 'lead', label: '获取线索' },
  { key: 'following', label: '跟进中' },
  { key: 'invited', label: '已邀约' },
  { key: 'interviewed', label: '已到面' },
  { key: 'pending_onboard', label: '待入职' },
  { key: 'onboarded', label: '已入职' },
  { key: 'active', label: '在职' },
  { key: 'lost', label: '流失' },
  { key: 'rejected', label: '已淘汰' },
];
const SEG_INDEX = { noreply: 1, reply: 1, lead: 2, following: 3, invited: 4, interviewed: 5, pending_onboard: 6, onboarded: 7, active: 8 };
function segOf(c, replied) {
  if (c.stage === '不合适' || c.stage === '人才库') return 'rejected';
  if (c.stage === '流失') return 'lost';
  // 平台线索内部再分三档：还没回话（未回复）→ 回了话但没换到联系方式（平台回复）→ 换到了（获取线索）
  if (c.stage === '平台线索') {
    if (!replied.has(c.id)) return 'noreply';
    return c.contactAt ? 'lead' : 'reply';
  }
  if (c.stage === '跟进中') return 'following';
  if (c.stage === '已邀约') return 'invited';
  if (c.stage === '已到面') return 'interviewed';
  if (c.stage === '待入职') return 'pending_onboard';
  if (c.stage === '已入职') return c.workNo ? 'active' : 'onboarded';
  return 'following';
}
function segLabelOf(seg) {
  const ch = SEG_CHIPS.find((x) => x.key === seg);
  return ch ? ch.label : '';
}
function segRepliedSets() {
  const msgs = db.messages || [];
  const replied = new Set(msgs.filter((m) => m.role === 'candidate').map((m) => m.candidateId));
  const lastRole = new Map();
  msgs.slice().sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .forEach((m) => lastRole.set(m.candidateId, m.role));
  return { replied, lastRole };
}

// 名单查询：列表和导出共用一个口径，省得导出的表和屏幕上看到的不是一批人
function candQuery(url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const stage = url.searchParams.get('stage') || '';
  const positionId = url.searchParams.get('positionId') || '';
  const platform = url.searchParams.get('platform') || '';
  const segPick = url.searchParams.get('seg') || 'all';
  const sort = url.searchParams.get('sort') || 'new';
  const has = url.searchParams.get('has') || '';
  const { replied, lastRole } = segRepliedSets();
  let list = db.candidates.map((c) => {
    const p = positionOf(c.positionId);
    // 他挂的那个岗位，自己的要求还收他吗？（岗位暂停、年龄超、性别不符）
    // 不算「流失」的人：人还在跟，只是挂的岗对不上，这是要当场发现的错配
    let mis = '';
    if (p && !LOST_STAGES.includes(c.stage) && c.stage !== '已入职') {
      mis = screenReject(c, p);
      const ar = posAgeRange(p);
      const age = Number(c.age);
      if (!mis && ar && Number.isFinite(age) && (age < ar.min || age > ar.max)) {
        mis = `岗位要求 ${ar.min}–${ar.max} 岁，他 ${age} 岁`;
      }
      if (!mis && p.status !== '招聘中') mis = '岗位已暂停';
    }
    const seg = segOf(c, replied);
    return {
      ...c,
      positionTitle: p?.title || '',
      platformLabel: PLATFORM_LABEL[c.platform] || c.platform || c.source || '',
      mismatch: mis,
      next: candNext(c),
      seg,
      segLabel: segLabelOf(seg),
      segIndex: SEG_INDEX[seg] || null,
      replied: replied.has(c.id),
      waiting: lastRole.get(c.id) !== 'candidate',
    };
  });
  if (q) list = list.filter((c) => (c.name + c.phone + c.note + c.positionTitle + (c.wechat || '')).toLowerCase().includes(q));
  // stage 允许传「显示名」的分组：同一显示名下可能有多个内部段（如 不合适/人才库 都显示「已淘汰」）
  if (stage && stage !== '全部') {
    const want = String(stage).split('|').map((x) => x.trim()).filter(Boolean);
    if (want.length) list = list.filter((c) => want.includes(c.stage));
  }
  if (positionId) list = list.filter((c) => c.positionId === positionId);
  if (platform) list = list.filter((c) => c.platform === platform);
  const hasList = String(has).split(',').map((x) => x.trim()).filter(Boolean);
  if (hasList.includes('phone')) list = list.filter((c) => c.contactAt && c.contactVia !== 'wechat');
  if (hasList.includes('wechat')) list = list.filter((c) => (c.contactAt && c.contactVia === 'wechat') || c.contactAdded);
  if (hasList.includes('overdue')) list = list.filter((c) => {
    const at = c.next && c.next.at ? new Date(c.next.at).getTime() : 0;
    return at && Date.now() - at > 2 * 86400000 && c.segIndex && c.segIndex <= 3;
  });
  // 阶段 chips 的计数按「其余筛选条件都生效、只放开阶段」算，点一下才知道会剩几个
  const counts = {};
  SEG_CHIPS.forEach((ch) => { counts[ch.key] = 0; });
  list.forEach((c) => { counts[c.seg] = (counts[c.seg] || 0) + 1; });
  counts.all = list.length;
  if (segPick && segPick !== 'all') list = list.filter((c) => c.seg === segPick);
  const byNew = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  if (sort === 'active') list.sort((a, b) => String(b.lastContactAt || '').localeCompare(String(a.lastContactAt || '')) || byNew(a, b));
  else if (sort === 'stage') list.sort((a, b) => (a.segIndex || 99) - (b.segIndex || 99) || byNew(a, b));
  else if (sort === 'old') list.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  else list.sort(byNew);
  return {
    list,
    total: list.length,
    segs: SEG_CHIPS.map((ch) => ({ ...ch, count: counts[ch.key] || 0 })),
    stages: ['平台线索', '跟进中', '已邀约', '已到面', '待入职', '已入职', '不合适', '人才库', '流失'],
  };
}

route('GET', /^\/api\/candidates$/, (m, req, url) => candQuery(url));

// 导出 Excel（其实是 CSV，Excel 双击不乱码）：导出的就是屏幕上这批人、这个顺序
route('GET', /^\/api\/candidates\/export$/, (m, req, url) => {
  const { list } = candQuery(url);
  const rows = [['姓名', '性别', '年龄', '手机号', '微信', '平台', '岗位', '阶段', '下一步', '最近活跃', '备注']];
  list.forEach((c) => {
    rows.push([
      c.name,
      c.gender || '',
      c.age || '',
      c.contactAt && c.contactVia !== 'wechat' ? c.phone : '',
      c.wechat || '',
      c.platformLabel,
      c.positionTitle,
      c.segLabel,
      c.next ? `${c.next.label} · ${c.next.at ? stampWhen(c.next.at) : ''}` : '',
      c.lastContactAt ? stampWhen(c.lastContactAt) : '',
      c.note || '',
    ]);
  });
  return { __file: { name: '人才库-' + dayKey() + '.csv', body: csvText(rows) } };
});

// 面试时间：填 / 改 / 清空。已邀约的人没定时间，这条线就断了，所以给个正经入口。
// 手输格式认这些：2026-11-20 14:30 / 11-20 14:30 / 11/20 14:30 / 11月20日 14:30，后面不带时间就按 09:00
function parseWhen(raw) {
  const s = String(raw).trim().replace(/：/g, ':').replace(/\s+/g, ' ');
  if (!s) return null;
  const time = s.match(/(\d{1,2}):(\d{2})/);
  const hh = time ? Number(time[1]) : 9;
  const mm = time ? Number(time[2]) : 0;
  if (hh > 23 || mm > 59) return null;
  let y, mo, d;
  let m = s.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (m) { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
  else {
    m = s.match(/(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
    if (!m) return null;
    y = new Date().getFullYear(); mo = Number(m[1]); d = Number(m[2]);
  }
  const dt = new Date(y, mo - 1, d, hh, mm);
  if (isNaN(dt.getTime()) || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt;
}

function stampWhen(iso) {
  const d = new Date(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

route('POST', /^\/api\/candidates\/([\w-]+)\/interview$/, async (m, req) => {
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '候选人不存在' }];
  const body = await readBody(req);
  const raw = String(body.text || '').trim();
  if (!raw) {
    if (!c.interviewAt) return [400, { error: '这个人还没定面试时间' }];
    const old = stampWhen(c.interviewAt);
    delete c.interviewAt;
    db.followups.unshift({ id: 'f' + Date.now() + Math.floor(Math.random() * 1000), candidateId: c.id, at: nowISO(), by: actorName(), text: `取消面试时间（原 ${old}）`, manual: true });
    logline(`[面试] ${c.name} 取消面试时间（原 ${old}）`);
    saveDB();
    return [200, { ok: true, candidate: candidateDetail(c.id) }];
  }
  const dt = parseWhen(raw);
  if (!dt) return [400, { error: '这个时间没看懂，照着「11-20 14:30」这样写' }];
  const had = c.interviewAt ? stampWhen(c.interviewAt) : '';
  c.interviewAt = dt.toISOString();
  c.lastContactAt = nowISO();
  const label = stampWhen(c.interviewAt);
  db.followups.unshift({ id: 'f' + Date.now() + Math.floor(Math.random() * 1000), candidateId: c.id, at: nowISO(), by: actorName(), text: had ? `面试时间改成 ${label}` : `面试时间定在 ${label}`, manual: true });
  logline(`[面试] ${c.name} ${had ? '改成' : '定在'} ${label}`);
  saveDB();
  return [200, { ok: true, candidate: candidateDetail(c.id) }];
});

// 人才库：手写一条跟进记录（打电话没接通、已经加了微信、约了周四上午…）
// 工作备注直存：备注挂在候选人身上（候选人已绑定岗位，天然仅本岗位可见），不写跟进流水。
route('PUT', /^\/api\/candidates\/([\w-]+)\/note$/, async (m, req) => {
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '候选人不存在' }];
  const body = await readBody(req);
  const text = String(body.text == null ? '' : body.text).trim().replace(/\s+/g, ' ');
  if (text.length > 200) return [400, { error: '备注最多 200 字' }];
  c.note = text;
  saveDB();
  return [200, { ok: true, candidate: candidateDetail(c.id) }];
});

route('POST', /^\/api\/candidates\/([\w-]+)\/note$/, async (m, req) => {
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '候选人不存在' }];
  const body = await readBody(req);
  const text = String(body.text || '').trim().replace(/\s+/g, ' ');
  if (!text) return [400, { error: '写点什么再存' }];
  if (text.length > 200) return [400, { error: '跟进记录最多 200 字' }];
  c.lastContactAt = nowISO();
  db.followups.unshift({
    id: 'f' + Date.now() + Math.floor(Math.random() * 1000),
    candidateId: c.id, at: nowISO(), by: actorName(), text, manual: true,
  });
  logline(`[跟进] ${c.name}：${text}`);
  saveDB();
  return [200, { ok: true, candidate: candidateDetail(c.id) }];
});

route('GET', /^\/api\/candidates\/([\w-]+)$/, (m) => {
  const d = candidateDetail(m[1]);
  return d ? d : [404, { error: 'not found' }];
});

// 人才库：手动推进阶段 / 按原因标记流失。这是「在库里有几个人卡在哪」的唯一入口
/* §84 B：原版详情头部那排动作里，有两个不是「阶段推进」——
   「微信加不上 → 2 小时后再试」和「已发申请 → 等对方通过，明天再看」。
   它们在原版阶段词表里没有对应档位，所以复刻按「打标记 + 记一条跟进」实现，不去动 stage，
   免得为了复刻一个按钮，把这个人硬塞进一个不准确的阶段。 */
route('POST', /^\/api\/candidates\/([\w-]+)\/mark$/, async (m, req) => {
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '候选人不存在' }];
  const body = await readBody(req);
  const kind = String(body.kind || '').trim();
  const MARKS = {
    wxfail: { field: 'wechatFailAt', text: '微信加不上 → 2 小时后再试' },
    applied: { field: 'appliedAt', text: '已发申请 → 等对方通过，明天再看' },
  };
  const conf = MARKS[kind];
  if (!conf) return [400, { error: '动作不对' }];
  c[conf.field] = nowISO();
  c.lastContactAt = nowISO();
  db.followups.unshift({ id: 'f' + Date.now() + 'mk', candidateId: c.id, at: nowISO(), by: actorName(), text: conf.text });
  logline(`[mark] ${c.name} ${conf.text}`);
  saveDB();
  return [200, { ok: true, candidate: candidateDetail(c.id) }];
});

route('POST', /^\/api\/candidates\/([\w-]+)\/stage$/, async (m, req) => {
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '候选人不存在' }];
  const body = await readBody(req);
  const stage = String(body.stage || '').trim();
  const reason = String(body.reason || '').trim();
  if (!STAGE_LIST.includes(stage)) return [400, { error: '阶段不对' }];
  if (stage === c.stage) return [400, { error: `已经是「${stage}」了` }];
  if (LOST_STAGES.includes(stage) && !reason) return [400, { error: '标流失要选一个原因' }];
  const from = c.stage;
  c.stage = stage;
  if (LOST_STAGES.includes(stage)) {
    markLost(c, reason);
  } else {
    unmarkLost(c);
    // 从「不合适 / 流失」改回来 = 又值得跟了，把他今天被关掉的跟进任务重新打开
    if (LOST_STAGES.includes(from)) {
      (db.tasks || []).forEach((t) => {
        if (t.candidateId === c.id && t.handled) {
          t.handled = false;
          delete t.outcome;
          delete t.handledAt;
        }
      });
    }
  }
  if (stage === '已入职' && !c.onboardAt) c.onboardAt = nowISO();
  c.lastContactAt = nowISO();
  db.followups.unshift({
    id: 'f' + Date.now(), candidateId: c.id, at: nowISO(), by: actorName(),
    text: `${from} → ${stage}${reason ? '（' + reason + '）' : ''}`,
  });
  logline(`[inflight] ${c.name} ${from} → ${stage}${reason ? '（' + reason + '）' : ''}`);
  saveDB();
  return [200, { ok: true, candidate: candidateDetail(c.id), stages: STAGE_LIST, lostReasons: LOST_REASONS }];
});

// 候选人换应聘岗位：同一个人适合另一个厂区/工种是常事，没有这个入口就只能改库
route('POST', /^\/api\/candidates\/([\w-]+)\/position$/, async (m, req) => {
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '候选人不存在' }];
  const body = await readBody(req);
  const pid = String(body.positionId || '').trim();
  const p = positionOf(pid);
  if (!p) return [400, { error: '岗位不存在' }];
  if (p.id === c.positionId) return { ok: true, changed: false, candidate: candidateDetail(c.id) };
  if (p.status !== '招聘中') return [400, { error: `「${p.title}」已暂停招聘，先恢复再加人` }];
  const fromTitle = (positionOf(c.positionId) || {}).title || (c.positionTitle || '');
  c.positionId = p.id;
  c.positionTitle = p.title;
  c.lastContactAt = nowISO();
  // 他今天还没做的跟进任务也得跟着换岗位，否则弹出来还写着原来那个厂的待遇
  let moved = 0;
  for (const t of db.tasks || []) {
    if (t.candidateId === c.id && !t.handled) { t.positionId = p.id; moved++; }
  }
  db.followups.unshift({
    id: 'f' + Date.now(), candidateId: c.id, at: nowISO(), by: actorName(),
    text: `应聘岗位从「${fromTitle}」换成「${p.title}」`,
  });
  logline(`[岗位] ${c.name} 转到「${p.title}」${moved ? `（${moved} 条待办同步改岗位）` : ''}`);
  saveDB();
  return { ok: true, changed: true, movedTasks: moved, candidate: candidateDetail(c.id) };
});

route('GET', /^\/api\/positions$/, () => {
  const waitRows = posWait();
  const platRows = posPlat();
  return {
  list: db.positions.map(p => ({
    ...p,
    // 只数还在流程里的人：已经标成「不合适 / 流失」的移到「历史流失」，
    // 否则卡片说 14 个在跟、点进去只有 11 个，两个数互相打脸。
    candidates: db.candidates.filter(c => c.positionId === p.id && !LOST_STAGES.includes(c.stage)).length,
    // 「面试中」也改成按候选人算：约上了、还没出结果的（已邀约 / 已到面）。
    // 原来这个是种子里的静态数字，会出现「在跟 0 人 · 面试中 3 人」这种自相矛盾的卡片。
    interviewing: db.candidates.filter(c => c.positionId === p.id && (c.stage === '已邀约' || c.stage === '已到面')).length,
    platformsLabel: (p.platforms || []).map(x => PLATFORM_LABEL[x] || x),
    // 卡片上直接标「最近 7 天流失 N 人 · 主要是 X」，不点进去也能横向比哪个岗位在漏人
    lost7: positionLost(p.id).recent7,
    // §67 L4：停招时被关掉的托管，恢复招聘后还留着一份原样，卡片上可以一键接回
    resumeOffer: (() => {
      const off = posResumeStore()[p.id];
      if (!off) return null;
      const it = (hostingStore().items || {})[p.id];
      if (it && it.on) return null;
      if (p.status !== '招聘中') return null;
      return off;
    })(),
    ...posWaitFields(p.id, waitRows, platRows),
  })),
  members: (db.members || []).map(m => ({ id: m.id, name: m.name, role: m.role, me: m.name === actorName() })),
  };
});

// 这个岗位的历史流失：按原因聚合。
// 用途是反查——某个岗位来的人如果全死在同一个原因，那不是招工难，是卡口和宣传口径对不上。
// 两份来源：候选人身上还带着「不合适/流失」（档案在，信息最全）+ 流失流水里还能找回候选人的。
// 走之前在库里待了几天：从建档到流失。
// 这一列是为了把「筛进来就不合格」和「跟了很久才掉的」分开——
// 同样是「年龄不合适 2 人」，刚进来就掉说明入口有问题，跟了十天才掉说明过程有问题。
function daySpan(from, to) {
  const a = new Date(from || 0).getTime();
  const b = new Date(to || 0).getTime();
  if (!isFinite(a) || !isFinite(b) || a <= 0 || b <= 0 || b < a) return null; // 算不出来就是算不出来，不拿 0 冒充
  return Math.floor((b - a) / 86400000);
}
function spanStats(list) {
  const ds = list.map((r) => r.days).filter((d) => d !== null && d !== undefined);
  if (!ds.length) return { avgDays: null, minDays: null, maxDays: null };
  const sum = ds.reduce((a, b) => a + b, 0);
  return {
    avgDays: Math.round((sum / ds.length) * 10) / 10,
    minDays: Math.min(...ds),
    maxDays: Math.max(...ds),
  };
}

// 昨天走的这几个人，在库里待了多久。
// 「流失 3 人，最多是年龄不合适」说明为什么走；「平均在跟 1 天」才说明该改哪儿——
// 刚进来就掉是入口（要求/渠道/宣传）的问题，跟了一周才掉是过程（沟通/安排/待遇预期）的问题。
// 只有一个人时不加「基本都是」这类结论：一个人说明不了规律。
function tenureBit(rows) {
  const list = rows || [];
  const st = spanStats(list);
  const a = st.avgDays;
  if (a === null || a === undefined) return '';
  const n = list.filter((r) => r.days !== null && r.days !== undefined).length;
  const unknown = list.length - n;
  const aText = a <= 0 ? '当天' : `平均在跟 ${a} 天`;
  let inner = aText;
  if (n >= 2 && a <= 2) inner = `${aText}，基本都是刚进来就掉的`;
  else if (n >= 2 && a >= 7) inner = `${aText}，多是跟了一周以上才掉的`;
  // 有人的档案已经不在了（算不出在跟几天）：不能拿剩下的几个人代表全部，
  // 数字前面先说清楚这是「能查到的几个」
  if (unknown > 0) return `（能查到在跟时间的 ${n} 人：${inner}）`;
  return `（${inner}）`;
}

function positionLost(pid) {
  const rows = [];
  const seen = new Set();
  const push = (c, at, reason) => {
    if (!c || seen.has(c.id)) return;
    seen.add(c.id);
    rows.push({ candidateId: c.id, name: c.name, reason: reason || '没写原因', at: at || '', days: daySpan(c.createdAt, at) });
  };
  (db.candidates || [])
    .filter((c) => c.positionId === pid && LOST_STAGES.includes(c.stage))
    .forEach((c) => push(c, c.lostAt || c.updatedAt, c.lostReason));
  (db.lostLog || []).forEach((l) => {
    if (!l.candidateId) return; // 没有 candidateId 的流水归不到任何岗位，不瞎归
    const c = (db.candidates || []).find((x) => x.id === l.candidateId);
    if (!c || c.positionId !== pid) return;
    push(c, l.at, l.reason);
  });
  const groups = {};
  rows.forEach((r) => { (groups[r.reason] = groups[r.reason] || []).push(r); });
  const reasons = Object.keys(groups)
    .map((reason) => {
      const list = groups[reason].slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
      return { reason, count: list.length, lastAt: list[0].at || '', people: list.slice(0, 20), ...spanStats(list) };
    })
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  // 最近 7 天：岗位列表卡片上要一眼看出「这个岗位最近在漏人」，不用点进去。
  // 只给出数字和首要原因，具体名单还是详情页那块表的事。
  const since7 = Date.now() - 7 * 86400000;
  const recentRows = rows.filter((r) => {
    const t = new Date(r.at || 0).getTime();
    return isFinite(t) && t > 0 && t >= since7;
  });
  const recentGroups = {};
  recentRows.forEach((r) => { (recentGroups[r.reason] = recentGroups[r.reason] || []).push(r); });
  // 近 7 天也带上名单：岗位页那块表要能在「全部 / 近 7 天」之间切，
  // 切开之后表里还是得能看到「是谁」，不然一切换就只剩个数字。
  const recentReasons = Object.keys(recentGroups)
    .map((reason) => {
      const list = recentGroups[reason].slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
      return { reason, count: list.length, lastAt: list[0].at || '', people: list.slice(0, 20), ...spanStats(list) };
    })
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  return {
    total: rows.length,
    reasons,
    ...spanStats(rows),
    recent7: { total: recentRows.length, reasons: recentReasons, ...spanStats(recentRows) },
  };
}

route('GET', /^\/api\/positions\/(?!sync(?:-jobs|-result|-commit)?$)([\w-]+)$/, (m) => {
  const p = positionOf(m[1]);
  if (!p) return [404, { error: 'not found' }];
  // §68 复核：详情页头部那四格必须和库里的真实状态同一套口径。
  // 原来「已入职 38 / 面试中 11」是种子带进来的静态值，而 p1 库里其实只有 1 人已入职、0 人面试中——
  // 同一页「在跟候选人 101」是现算的，两组数互相打脸。现在三格全部现算（需求人数仍是平台侧的原值）。
  const csAll = db.candidates.filter((c) => c.positionId === p.id);
  return {
    ...p,
    onboarded: csAll.filter((c) => c.stage === '已入职').length,
    interviewing: csAll.filter((c) => c.stage === '已邀约' || c.stage === '已到面').length,
    platformsLabel: (p.platforms || []).map(x => PLATFORM_LABEL[x] || x),
    // 「在跟的候选人」只放还在流程里的人：已经标成「不合适 / 流失」的移到下面的「历史流失」，
    // 否则同一个人会同时出现在「在跟」和「历史流失」两块里，两组数字互相打脸。
    candidates: db.candidates.filter(c => c.positionId === p.id && !LOST_STAGES.includes(c.stage)).map(c => ({
      id: c.id, name: c.name, stage: c.stage, phone: c.phone, age: c.age, platformLabel: PLATFORM_LABEL[c.platform] || c.source || '',
    })),
    lost: positionLost(p.id),
    // 没设过也要给一份默认值：否则前端第一次进来输入框是空的，
    // 用户以为自己把规则清空了——其实只是从来没设过。
    screen: screenOf(p),
    points: pointsOf(p),
    // 岗位级「招人计划」（§21）：原来只读托管全局，现在每岗一份可改，改了立刻落库。
    hunt: huntOf(p),
    // 时间轴要真实时段（含「聊天设置 → 上班时段」算出来的），所以直接把托管算好的这份贴给前端。
    hosting: hostingState().positions.find((x) => x.id === p.id) || null,
    // §24 按现在这套筛选规则，在库这批人能打几个、被挡的都在哪几条理由上
    preview: screenPreview(p),
    // §26 开口时机：在跟的人里几个现在就该开口、几个在等他先问（托管按这套自己动手）
    ask: askPreview(p),
    // §25 岗位知识 tab：岗位类型 / 常问覆盖 / 招聘地址 / 关联知识库 / 这个岗位的 AI 知道
    knowledge: posKnowledge(p),
    // 聊天助手块用的两个数：待补的知识缺口、这个岗位沉下来的问答
    helper: {
      // §27 合流后这里数的是「这个岗位」的待补缺口，不再拿全公司的数充数
      gaps: posKnowledge(p).missingTotal,
      qa: ((db.knowledge && db.knowledge.qa) || []).filter((x) => x.positionId === p.id).length,
    },
    // 平台漏斗（对齐原版 funnelGreeted/funnelInbound/funnelReplied）：从候选人真实状态算
    funnel: (() => {
      const cs = db.candidates.filter((c) => c.positionId === p.id);
      const msgCount = (cid) => db.messages.filter((m) => m.candidateId === cid).length;
      return {
        greeted: cs.filter((c) => msgCount(c.id) > 0 || c.source === '托管').length,
        inbound: cs.filter((c) => c.source === '主动投递').length,
        replied: cs.filter((c) => db.messages.some((m) => m.candidateId === c.id && m.role === 'candidate')).length,
        contacted: cs.filter((c) => c.contactAdded).length,
        onboarded: p.onboarded || 0,
      };
    })(),
  };
});

const POS_STATUS = ['招聘中', '暂停'];

route('POST', /^\/api\/positions\/([\w-]+)\/update$/, async (m, req) => {
  const p = positionOf(m[1]);
  if (!p) return [404, { error: '岗位不存在' }];
  const b = await readBody(req);
  const changes = [];
  const bad = [];

  const text = (key, label, max) => {
    if (b[key] === undefined) return;
    const v = String(b[key]).replace(/\s+/g, ' ').trim();
    if (!v) { bad.push(`${label}不能为空`); return; }
    if (v.length > max) { bad.push(`${label}最多 ${max} 个字`); return; }
    if (v !== p[key]) { p[key] = v; changes.push(`${label}：${v}`); }
  };
  text('title', '岗位名称', 40);
  text('customer', '客户 / 厂区', 40);
  text('city', '工作地点', 24);
  text('salary', '综合月薪', 30);
  text('pay', '工价', 40);

  if (b.headcount !== undefined) {
    const n = Number(String(b.headcount).trim());
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) bad.push('需求人数要是正整数');
    else if (n < (p.onboarded || 0)) bad.push(`需求人数不能小于已入职的 ${p.onboarded} 人`);
    else if (n !== p.headcount) { p.headcount = n; changes.push(`需求人数：${n}`); }
  }

  if (b.owner !== undefined) {
    const o = String(b.owner).trim();
    const m = (db.members || []).find((x) => x.id === o || x.name === o);
    const nm = m ? m.name : (o === actorName() ? actorName() : '');
    if (!nm) bad.push('负责人只能是团队里的成员');
    else if (nm !== p.owner) { p.owner = nm; changes.push(`负责人：${nm}`); }
  }

  let hostingClosed = false;
  if (b.status !== undefined) {
    const st = String(b.status).trim();
    if (!POS_STATUS.includes(st)) bad.push('状态只能是「招聘中」或「暂停」');
    else if (st !== p.status) {
      p.status = st;
      changes.push(st === '暂停' ? '暂停招聘' : '恢复招聘');
      if (st === '暂停') {
        const h = hostingStore();
        const it = h.items[p.id];
        if (it && it.on) {
          // 先把托管原样记下来（额度 / 模式 / 回复开关），停招不等于把这些选择也一起扔掉
          posResumeStore()[p.id] = {
            at: nowISO(),
            mode: it.mode || 'smart',
            greetPerDay: Number(it.greetPerDay) || 0,
            replyOn: it.replyOn !== false,
            rechatOn: it.rechatOn !== false,
            used: Number(it.used) || 0,
            usedDay: it.usedDay || '',
            why: '暂停招聘时托管被关',
          };
          hostingOff(p.id);
          hostingClosed = true;
        }
      }
    }
  }

  if (bad.length) return [400, { error: bad[0], errors: bad }];
  if (!changes.length) return { ok: true, changed: false, position: positionSummary(p.id), changes: [] };

  // 岗位改名后，候选人身上那份快照标题也跟着改（筛选按 positionId，但列表显示的是快照）
  if (changes.some((c) => c.startsWith('岗位名称'))) {
    let touched = 0;
    for (const c of db.candidates || []) {
      if (c.positionId === p.id && c.positionTitle !== p.title) { c.positionTitle = p.title; touched++; }
    }
    if (touched) changes.push(`候选人岗位名同步 ${touched} 人`);
  }

  saveDB();
  logline(`[岗位] ${p.title}：${changes.join('、')}${hostingClosed ? '（自动招人跟着关了）' : ''}`);
  return {
    ok: true, changed: true, changes, hostingClosed,
    position: positionSummary(p.id),
    hosting: hostingState(),
  };
});


// 岗位自己的问答：AI 回答时优先于知识库的通版答案
route('POST', /^\/api\/positions\/([\w-]+)\/questions$/, async (m, req) => {
  const p = positionOf(m[1]);
  if (!p) return [404, { error: '岗位不存在' }];
  const b = await readBody(req);
  const raw = Array.isArray(b.list) ? b.list : [];
  if (raw.length > 20) return [400, { error: '一个岗位最多 20 条问答' }];
  const list = [];
  const bad = [];
  const prev = Array.isArray(p.questions) ? p.questions : [];
  for (const it of raw) {
    const q = String((it && it.q) || '').replace(/\s+/g, ' ').trim();
    const a = String((it && it.a) || '').replace(/\s+/g, ' ').trim();
    if (!q && !a) continue;                       // 空行直接丢掉，不算错
    if (!q) { bad.push('有问答缺了问题'); continue; }
    if (!a) { bad.push(`「${q}」还没有答案`); continue; }
    if (q.length > 40) { bad.push('问题最多 40 个字'); continue; }
    if (a.length > 200) { bad.push('答案最多 200 个字'); continue; }
    // 同一句问题改答案时，命中数接着往下数（不是每次编辑都清零）
    const same = prev.find((x) => x && x.q === q);
    const row = { q, a };
    if (same && same.hits) row.hits = same.hits;
    if (same && same.lastHitAt) row.lastHitAt = same.lastHitAt;
    if (same && (same.flags || []).length) {
      // 答案没改就留着「答得不好」的标记；改了答案说明处理过了，标记清掉
      if (String(same.a || '') === a) row.flags = same.flags;
      else row.fixedAt = nowISO();
    }
    list.push(row);
  }
  if (bad.length) return [400, { error: bad[0], errors: bad }];
  const before = JSON.stringify(p.questions || []);
  if (JSON.stringify(list) === before) return { ok: true, changed: false, questions: p.questions || [], position: positionSummary(p.id) };
  p.questions = list;
  saveDB();
  logline(`[岗位] ${p.title}：岗位问答改成 ${list.length} 条`);
  return { ok: true, changed: true, questions: p.questions, position: positionSummary(p.id) };
});

function nextPosId() {
  let n = 1;
  const used = new Set((db.positions || []).map((p) => p.id));
  while (used.has('p' + n)) n++;
  return 'p' + n;
}

// 新建一个空岗位（还没发出去、也没有托管计划）
// 对客户的承诺：谁、哪个客户、答应什么。不做完就会一直留在周报里。
route('POST', /^\/api\/promises$/, async (m, req) => {
  const b = await readBody(req);
  const text = String(b.text || '').replace(/\s+/g, ' ').trim();
  if (!text) return [400, { error: '写一句答应过的事' }];
  if (text.length > 80) return [400, { error: '一句话够了，最多 80 个字' }];
  const customer = String(b.customer || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!Array.isArray(db.promises)) db.promises = [];
  const p = { id: 'pr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), customer, text, at: new Date().toISOString() };
  db.promises.push(p);
  saveDB();
  return [200, { ok: true, promise: p }];
});

route('POST', /^\/api\/promises\/([^/]+)\/done$/, async (m) => {
  const id = m[1];
  const p = (db.promises || []).find((x) => x.id === id);
  if (!p) return [404, { error: '没有这条承诺' }];
  p.doneAt = new Date().toISOString();
  saveDB();
  return [200, { ok: true }];
});

// 「按这个顺序排」：把人手点的那次排序记下来，队列就照它走。
// 记的是 key（cand:xxx），不是顺序号——人换了阶段、新的线索进来，旧顺序不会错位。
route('POST', /^\/api\/agenda\/adopt$/, async (m, req) => {
  const b = await readBody(req);
  const keys = Array.isArray(b.keys) ? b.keys.filter((k) => typeof k === 'string' && k.startsWith('cand:')).slice(0, 20) : [];
  if (!keys.length) return [400, { error: '没有可排的顺序' }];
  db.agenda = { order: keys, adoptedAt: new Date().toISOString() };
  saveDB();
  return [200, { ok: true, agenda: agenda() }];
});

// 卡住队列单独也能取：助手和以后的提醒都能复用同一份判断
route('GET', /^\/api\/im\/stuck$/, () => {
  const q = stuckQueue();
  return [200, { total: q.total, list: q.list, afterMin: STUCK_AFTER_MIN }];
});

route('POST', /^\/api\/agenda\/reset$/, async () => {
  db.agenda = null;
  saveDB();
  return [200, { ok: true }];
});

// 批量操作：一次改一批人。原版的人才库有「批量删除 / 批量填表」，
// 我们原来只能一个一个点开弹窗改——清理 20 条没人接的线索要点 40 下。
// 三条规矩：有上限（50，防手滑一次清空）、流失必须给原因（否则统计就废了）、
// 删除是真删（候选人 + 他的待办 + 聊天记录 + 跟进流水），所以前端必须二次确认。
/* 重复候选人人工合并：把 mergeIds 并到 keepId。
   保留者已有字段一律不覆盖，只用被合并者补齐空字段；聊天、待办、跟进改挂到保留者；
   被合并者不删除，移入 mergedCandidates 归档，便于追溯。 */
route('POST', /^\/api\/candidates\/merge$/, async (m, req) => {
  const body = await readBody(req);
  if (body.confirm !== '合并') return [400, { error: '请先确认合并操作' }];
  const keep = candidateOf(String(body.keepId || ''));
  if (!keep) return [404, { error: '保留的候选人不存在' }];
  const ids = Array.isArray(body.mergeIds)
    ? [...new Set(body.mergeIds.map(String).filter((x) => x && x !== keep.id))]
    : [];
  if (!ids.length) return [400, { error: '请选择要合并的候选人' }];
  if (ids.length > 20) return [400, { error: '一次最多合并 20 人' }];
  const drops = ids.map((id) => candidateOf(id)).filter(Boolean);
  if (drops.length !== ids.length) return [404, { error: '有候选人已经不存在，请刷新后重试' }];

  const dropIds = new Set(drops.map((d) => d.id));
  const moved = { messages: 0, tasks: 0, followups: 0 };
  // 记录每条被合并者名下有哪些引用被迁走，撤销时按 id 精确迁回
  const refsByDrop = new Map(drops.map((d) => [d.id, { messages: [], tasks: [], followups: [] }]));
  const relink = (list, key) => {
    for (const item of list || []) {
      const from = String(item.candidateId);
      if (!dropIds.has(from)) continue;
      const bucket = refsByDrop.get(from);
      if (bucket) bucket[key].push(item.id);
      item.candidateId = keep.id;
      moved[key]++;
    }
  };
  relink(db.messages, 'messages');
  relink(db.tasks, 'tasks');
  relink(db.followups, 'followups');

  const fill = ['phone', 'wechat', 'positionId', 'intent', 'owner', 'source', 'gender', 'age'];
  // 记录「从被合并者补了哪个字段、补进来的值是什么」，撤销时只在值没被改过的情况下撤回
  const filledByDrop = new Map(drops.map((d) => [d.id, []]));
  for (const d of drops) {
    for (const f of fill) {
      if ((keep[f] === undefined || keep[f] === '' || keep[f] === null) && d[f] !== undefined && d[f] !== '') {
        keep[f] = d[f];
        filledByDrop.get(d.id).push({ field: f, from: d[f] });
      }
    }
    keep.unread = (Number(keep.unread) || 0) + (Number(d.unread) || 0);
    if (d.lastContactAt && (!keep.lastContactAt || String(d.lastContactAt) > String(keep.lastContactAt))) {
      keep.lastContactAt = d.lastContactAt;
    }
    noteAppend(keep, `与候选人 ${d.name || d.id}（${d.platform || '未知平台'} / ${d.phone || '无电话'}，阶段 ${d.stage || '未标注'}）合并，保留本条`);
  }
  keep.updatedAt = nowISO();
  db.mergedCandidates = db.mergedCandidates || [];
  for (const d of drops) {
    db.mergedCandidates.unshift({
      ...d,
      mergedInto: keep.id,
      mergedAt: nowISO(),
      mergedBy: actorName(),
      mergeMeta: {
        refs: refsByDrop.get(d.id),
        filled: filledByDrop.get(d.id),
        unread: Number(d.unread) || 0,
      },
    });
  }
  db.candidates = db.candidates.filter((c) => !dropIds.has(c.id));
  logAudit('candidate.merge', keep.id, {
    keepName: keep.name, merged: drops.length, names: drops.map((d) => d.name || d.id),
  });
  logline(`[合并] ${drops.map((d) => d.name || d.id).join('、')} → ${keep.name || keep.id}`);
  saveDB();
  return { ok: true, keepId: keep.id, merged: drops.length, moved };
});

/* 撤销合并：按合并时记录的明细把候选人、引用与补齐字段还原。
   只对带 mergeMeta 的归档生效；更早的归档无法精确还原，直接拒绝而不是做半套。 */
route('POST', /^\/api\/candidates\/unmerge$/, async (m, req) => {
  const body = await readBody(req);
  if (body.confirm !== '撤销合并') return [400, { error: '请先确认撤销操作' }];
  const id = String(body.id || '');
  const list = db.mergedCandidates || [];
  const idx = list.findIndex((x) => x.id === id);
  if (idx < 0) return [404, { error: '没有这条合并归档' }];
  const entry = list[idx];
  if (!entry.mergeMeta) return [409, { error: '这条合并早于撤销功能，无法安全还原' }];
  if (candidateOf(id)) return [409, { error: '该候选人已经存在，无需还原' }];

  const cand = { ...entry };
  delete cand.mergedInto;
  delete cand.mergedAt;
  delete cand.mergedBy;
  delete cand.mergeMeta;
  db.candidates.push(cand);

  const keep = candidateOf(entry.mergedInto);
  const moved = { messages: 0, tasks: 0, followups: 0 };
  const back = (key, ids) => {
    const set = new Set(ids || []);
    for (const item of db[key] || []) {
      if (set.has(item.id) && keep && String(item.candidateId) === String(keep.id)) {
        item.candidateId = id;
        moved[key]++;
      }
    }
  };
  back('messages', entry.mergeMeta.refs && entry.mergeMeta.refs.messages);
  back('tasks', entry.mergeMeta.refs && entry.mergeMeta.refs.tasks);
  back('followups', entry.mergeMeta.refs && entry.mergeMeta.refs.followups);

  if (keep) {
    for (const f of entry.mergeMeta.filled || []) {
      if (f && f.field && keep[f.field] === f.from) keep[f.field] = ''; // 值没被改过才撤回
    }
    keep.unread = Math.max(0, (Number(keep.unread) || 0) - (Number(entry.mergeMeta.unread) || 0));
    noteAppend(keep, `撤销与候选人 ${cand.name || id} 的合并，数据已还原`);
    keep.updatedAt = nowISO();
  }
  list.splice(idx, 1);
  logAudit('candidate.unmerge', id, { keepId: entry.mergedInto, keepName: keep ? keep.name : '' });
  logline(`[撤销合并] ${cand.name || id}`);
  saveDB();
  return { ok: true, restored: id, moved };
});

route('POST', /^\/api\/candidates\/bulk$/, async (m, req) => {
  const body = await readBody(req);
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter(Boolean).slice(0, 50);
  if (!ids.length) return [400, { ok: false, error: '一个人都没选' }];
  const op = String(body.op || 'stage');
  const found = ids.map((id) => db.candidates.find((c) => c.id === id)).filter(Boolean);
  if (!found.length) return [404, { ok: false, error: '这些人已经不在库里了' }];
  const skipped = ids.length - found.length;

  if (op === 'delete') {
    const set = new Set(found.map((c) => c.id));
    db.candidates = db.candidates.filter((c) => !set.has(c.id));
    db.tasks = (db.tasks || []).filter((t) => !t.candidateId || !set.has(t.candidateId));
    db.messages = (db.messages || []).filter((x) => !set.has(x.candidateId));
    db.followups = (db.followups || []).filter((f) => !set.has(f.candidateId));
    saveDB();
    return [200, { ok: true, op, affected: found.length, skipped }];
  }

  const stage = String(body.stage || '');
  if (!STAGE_LIST.includes(stage)) return [400, { ok: false, error: '没有这个阶段：' + stage }];
  let reason = String(body.lostReason || '');
  if (LOST_STAGES.includes(stage)) {
    if (!reason) return [400, { ok: false, error: '标「' + stage + '」必须给一个原因' }];
    if (!LOST_REASONS.includes(reason)) return [400, { ok: false, error: '没有这个流失原因：' + reason }];
  } else {
    reason = '';
  }
  // 复用单个人改阶段那套：markLost 会写 lostLog（带 positionId，岗位流失统计靠它）、
  // 关掉他今天还没做的跟进任务；unmarkLost 会把从「不合适」改回来的人重新放开。
  found.forEach((c) => {
    const from = c.stage;
    c.stage = stage;
    c.updatedAt = nowISO();
    if (LOST_STAGES.includes(stage)) markLost(c, reason);
    else unmarkLost(c);
    if (LOST_STAGES.includes(from) && !LOST_STAGES.includes(stage)) {
      (db.tasks || []).forEach((t) => { if (t.candidateId === c.id && t.outcome === 'lost') { t.handled = false; t.outcome = ''; t.handledAt = ''; } });
    }
  });
  saveDB();
  return [200, { ok: true, op: 'stage', stage, affected: found.length, skipped }];
});

// 建档：识别出来的简历（或手动录入）落成候选人。
// 只收最基本的几项——剩下的可以进去再补，别在弹窗里做一张长表单。
route('POST', /^\/api\/candidates$/, async (m, req) => {
  const body = await readBody(req);
  const name = String(body.name || '').trim().slice(0, 20);
  const phone = String(body.phone || '').replace(/\D/g, '').slice(0, 11);
  if (!name) return [400, { ok: false, error: '姓名不能为空' }];
  if (phone && !/^1[3-9]\d{9}$/.test(phone)) return [400, { ok: false, error: '手机号看着不对' }];
  if (phone && db.candidates.some((c) => c.phone === phone)) {
    const dup = db.candidates.find((c) => c.phone === phone);
    return [409, { ok: false, error: `这个手机号库里已经有了：${dup.name}`, candidateId: dup.id }];
  }
  const age = body.age ? Number(body.age) : null;
  const c = {
    id: 'c' + Math.random().toString(36).slice(2, 10),
    name,
    phone,
    gender: ['男', '女'].includes(body.gender) ? body.gender : '',
    age: Number.isFinite(age) && age >= 16 && age <= 65 ? age : null,
    positionId: body.positionId && db.positions.some((p) => p.id === body.positionId) ? body.positionId : '',
    stage: '人才库',
    // 平台叫法统一为「58招聘」（对齐原版）；旧数据里 wrote 的「58同城」仍认，避免来源被降级成「简历识别」
    source: ['BOSS直聘', '58招聘', '58同城', '猎聘', '智联招聘', '鱼泡', '手动录入', '简历识别'].includes(body.source) ? body.source : '简历识别',
    owner: actorName(),
    note: String(body.note || '').slice(0, 120),
    createdAt: nowISO(),
    updatedAt: nowISO(),
    lastContactAt: '',
    unread: 0,
  };
  db.candidates.unshift(c);
  db.followups.unshift({ id: 'f' + Date.now() + Math.floor(Math.random() * 1000), candidateId: c.id, at: nowISO(), by: actorName(), text: `从${c.source}进了人才库`, manual: true });
  saveDB();
  logline(`[建档] ${c.name} 进了人才库（${c.source}）`);
  return { ok: true, id: c.id, candidate: c };
});

// 岗位批量删除：只放行「没在跟的人、没在跑的托管」的空壳岗位。
// 真删一个还有 12 个候选人的岗位，等于把人的归属线剪断——那种情况让用户先「暂停招聘」。
route('POST', /^\/api\/positions\/bulk$/, async (m, req) => {
  const body = await readBody(req);
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter(Boolean).slice(0, 50);
  if (!ids.length) return [400, { ok: false, error: '一个岗位都没选' }];
  const op = String(body.op || 'delete');
  const found = ids.map((id) => db.positions.find((p) => p.id === id)).filter(Boolean);
  if (!found.length) return [404, { ok: false, error: '这些岗位已经不在库里了' }];
  const set = new Set(found.map((p) => p.id));

  if (op === 'pause' || op === 'resume') {
    found.forEach((p) => { p.status = op === 'pause' ? '暂停' : '招聘中'; });
    saveDB();
    return [200, { ok: true, op, affected: found.length }];
  }

  const busy = found.filter((p) => (db.candidates || []).some((c) => c.positionId === p.id && !LOST_STAGES.includes(c.stage)));
  if (busy.length) {
    return [400, { ok: false, error: '「' + busy[0].title + '」还有 ' + (db.candidates.filter((c) => c.positionId === busy[0].id && !LOST_STAGES.includes(c.stage)).length) + ' 个在跟的候选人，先处理完或者改成「暂停招聘」' }];
  }
  db.positions = db.positions.filter((p) => !set.has(p.id));
  if (db.hosting && db.hosting.items) Object.keys(db.hosting.items).forEach((k) => { if (set.has(k)) delete db.hosting.items[k]; });
  saveDB();
  return [200, { ok: true, op: 'delete', affected: found.length }];
});

// 单岗位删除：对齐原版「删除岗位」这级危险操作。
// 语义与原版一致：只删招乎这边的岗位，平台上的岗位不受影响；
// 还有在跟的候选人时默认拦住（force=true 才放行，放行后这些人转为「人才库」阶段而不是被删掉）。
route('POST', /^\/api\/positions\/([^/]+)\/delete$/, async (m, req) => {
  const body = await readBody(req);
  const p = positionOf(decodeURIComponent(m[1]));
  if (!p) return [404, { ok: false, error: '岗位不存在' }];
  const staying = (db.candidates || []).filter((c) => c.positionId === p.id && !LOST_STAGES.includes(c.stage));
  if (staying.length && !body.force) {
    return [400, { ok: false, error: '「' + p.title + '」还有 ' + staying.length + ' 个在跟的候选人，先处理完或者改成「暂停招聘」', staying: staying.length }];
  }
  db.positions = db.positions.filter((x) => x.id !== p.id);
  if (db.hosting && db.hosting.items) delete db.hosting.items[p.id];
  // 人不能跟着岗位一起消失：转成人才库，归属线留着
  staying.forEach((c) => { c.stage = '人才库'; c.positionId = ''; });
  saveDB();
  logline('[岗位] 删除「' + p.title + '」（' + p.id + '）' + (staying.length ? '，' + staying.length + ' 人转为人才库' : ''));
  return [200, { ok: true, deleted: p.id, movedToPool: staying.length }];
});

// 单岗位「同步」：对齐原版平台信息 tab 顶部的「更新于 1 天前 · 同步」。
// 平台原值这层还没接采集，所以这里只做本地能确认的事：记下同步时间、按平台状态刷新发布态。
route('POST', /^\/api\/positions\/([^/]+)\/sync$/, async (m) => {
  if (bridgeWriteBlocked()) {
    return [409, { ok: false, paused: true, synced: false, error: 'bridge/PAUSED 仍在，不同步岗位', notice: '上次同步失败，可从原入口重新同步。' }];
  }
  const p = positionOf(decodeURIComponent(m[1]));
  if (!p) return [404, { ok: false, error: '岗位不存在' }];
  const at = nowISO();
  p.syncedAt = at;
  p.syncedFrom = (p.platforms || []).map((x) => PLATFORM_LABEL[x] || x).join(' / ') || '本地';
  p.platformStatus = p.status === '招聘中' ? '平台在招' : '平台在招 · 招乎已停招（下次同步会重新出现）';
  p.updatedAt = at;
  saveDB();
  return { ok: true, syncedAt: at, platformStatus: p.platformStatus, syncedFrom: p.syncedFrom };
});

// 保存「筛选规则 + 职位卖点」。原版拆成 screen-rules / job-points 两个接口，
// 这里合成一个：它们本来就是同一件事的两半——「只要什么人」和「跟他讲什么」。
route('POST', /^\/api\/positions\/([^/]+)\/hunt$/, async (m, req) => {
  const body = await readBody(req);
  const p = positionOf(decodeURIComponent(m[1]));
  if (!p) return [404, { ok: false, error: '岗位不存在' }];
  if (body.screen && typeof body.screen === 'object') {
    // 部分更新也要合并：只传 gender 时不能把年龄两端清成「不限」
    const s = screenOf({ screen: { ...(p.screen || {}), ...body.screen } });
    const bothAges = s.ageMin !== null && s.ageMax !== null;
    if (bothAges && s.ageMax - s.ageMin > 40) return [400, { ok: false, error: '年龄区间开得太宽了（' + s.ageMin + '-' + s.ageMax + '），这样等于不筛' }];
    p.screen = s;
  }
  if (Array.isArray(body.points)) {
    p.points = body.points
      .map((x) => ({ text: String((x && x.text) || '').trim().slice(0, 40), asked: !!(x && x.asked), used: Number((x && x.used) || 0) }))
      .filter((x) => x.text)
      .slice(0, 8);
  }
  // 招人计划（§21）：额度 / 智能或自定义 / 急招 / 话术 / 筛选程度 / 获取目标 / 主动加微信 / 自动回复 / 复聊
  if (body.hunt && typeof body.hunt === 'object') {
    const cur = huntOf(p);
    const inH = body.hunt;
    const raw = { ...cur };
    if (inH.quota !== undefined) {
      const q = Number(inH.quota);
      if (!Number.isFinite(q) || q < 1 || q > 60) return [400, { ok: false, error: '每天主动招呼要 1–60 个' }];
      raw.quota = Math.round(q);
    }
    if (inH.mode !== undefined) raw.mode = inH.mode === 'custom' ? 'custom' : 'smart';
    if (inH.urgent !== undefined) raw.urgent = !!inH.urgent;
    if (inH.greeting !== undefined) raw.greeting = String(inH.greeting).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (inH.filterLevel !== undefined) {
      if (!HUNT_FILTERS.includes(inH.filterLevel)) return [400, { ok: false, error: '筛选程度只有 严格筛选 / 适当放宽 / 全部都要 / 自定义 四档' }];
      raw.filterLevel = inH.filterLevel;
    }
    if (inH.goal !== undefined) {
      if (!HUNT_GOALS.includes(inH.goal)) return [400, { ok: false, error: '获取目标只有 换微信 / 要电话 / 微信＋电话 / 要简历 四档' }];
      raw.goal = inH.goal;
    }
    if (inH.askAddWechat !== undefined) raw.askAddWechat = !!inH.askAddWechat;
    if (inH.wechatGuide !== undefined) raw.wechatGuide = String(inH.wechatGuide).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (inH.replyOn !== undefined) raw.replyOn = !!inH.replyOn;
    if (inH.rechatOn !== undefined) raw.rechatOn = !!inH.rechatOn;
    // 更多设置（§22）
    if (inH.eduMin !== undefined && !HUNT_EDU.includes(inH.eduMin)) return [400, { ok: false, error: '学历只能选 ' + HUNT_EDU.join(' / ') }];
    if (inH.eduMax !== undefined && !HUNT_EDU.includes(inH.eduMax)) return [400, { ok: false, error: '学历只能选 ' + HUNT_EDU.join(' / ') }];
    if (inH.eduMin !== undefined) raw.eduMin = inH.eduMin;
    if (inH.eduMax !== undefined) raw.eduMax = inH.eduMax;
    if (inH.colleague !== undefined) {
      if (!HUNT_COLLEAGUE.includes(inH.colleague)) return [400, { ok: false, error: '同事只能选 ' + HUNT_COLLEAGUE.join(' / ') }];
      raw.colleague = inH.colleague;
    }
    if (inH.statusFilter !== undefined) {
      if (!HUNT_STATUS.includes(inH.statusFilter)) return [400, { ok: false, error: '状态只能选 不限 / 离职/离校' }];
      raw.statusFilter = inH.statusFilter;
    }
    if (inH.active !== undefined) {
      if (!HUNT_ACTIVE.includes(inH.active)) return [400, { ok: false, error: '活跃只能选 ' + HUNT_ACTIVE.join(' / ') }];
      raw.active = inH.active;
    }
    if (inH.exchangeTiming !== undefined) {
      if (!HUNT_TIMING.includes(inH.exchangeTiming)) return [400, { ok: false, error: '交换时机只能选 智能判断 / 直接交换 / 提问模式' }];
      raw.exchangeTiming = inH.exchangeTiming;
    }
    if (inH.matchUnfit !== undefined) raw.matchUnfit = !!inH.matchUnfit;
    if (inH.rejectOtherExchange !== undefined) raw.rejectOtherExchange = !!inH.rejectOtherExchange;
    if (inH.leadPost !== undefined) raw.leadPost = !!inH.leadPost;
    if (inH.otherReq !== undefined) raw.otherReq = String(inH.otherReq).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (raw.goal === '要简历' && raw.exchangeTiming === '提问模式') {
      return [400, { ok: false, error: '当前获取目标不支持提问' }];
    }
    p.hunt = raw;
    // 托管那份必须跟着走：额度 / 智能自定义 / 自动回复 / 复聊本来就是同一件事的两处显示，
    // 分开存就会出现「计划写 20 个、托管按 10 个打」。
    const h = hostingStore();
    const it = h.items[p.id] || {};
    h.items[p.id] = {
      ...it,
      on: !!it.on,
      since: it.since || null,
      state: it.state || (it.on ? 'running' : 'off'),
      used: it.used || 0,
      plan: it.plan || { windows: [] },
      mode: raw.mode === 'custom' ? 'advanced' : 'smart',
      greetPerDay: raw.quota,
      replyOn: !!raw.replyOn,
      rechatOn: !!raw.rechatOn,
    };
    markTemplateDrift(p.id, h.items[p.id]);
    logline('[岗位] ' + p.title + ' 招人计划改过：每天 ' + raw.quota + ' 个 · ' + (raw.mode === 'custom' ? '自定义' : '智能') + (raw.urgent ? ' · 急招' : ''));
  }
  p.updatedAt = nowISO();
  saveDB();
  return [200, { ok: true, screen: screenOf(p), points: pointsOf(p), hunt: huntOf(p) }];
});

// 岗位类型：原版是「自动判定：工厂普工」，也能手动改；改完影响岗位知识页第一块
route('POST', /^\/api\/positions\/([^/]+)\/kind$/, async (m, req) => {
  const p = positionOf(decodeURIComponent(m[1]));
  if (!p) return [404, { ok: false, error: '岗位不存在' }];
  const body = await readBody(req);
  const v = String(body.kind || '').trim();
  if (v && !POS_KIND_OPTS.includes(v)) return [400, { ok: false, error: '岗位类型只能选 ' + POS_KIND_OPTS.join(' / ') }];
  p.kind = v;
  p.updatedAt = nowISO();
  saveDB();
  logline('[岗位] ' + p.title.slice(0, 16) + ' 类型改成 ' + (v || ('自动判定：' + posKindAuto(p))));
  return [200, { ok: true, kind: posKind(p) }];
});

// 招聘地址：一个岗位只挂一个招聘地点（原版就是单选「选择招聘地点」）。
// 挂上以后 placesForPosIds 就能给这个岗位推出厂区地址，AI 回答「在哪上班」时不会再转人工。
route('POST', /^\/api\/positions\/([^/]+)\/place$/, async (m, req) => {
  const p = positionOf(decodeURIComponent(m[1]));
  if (!p) return [404, { ok: false, error: '岗位不存在' }];
  const body = await readBody(req);
  const sid = String(body.siteId || '');
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [], groups: [] });
  // 先把这个岗位从所有地点上摘掉，再挂新的：既不重复推地点，也不会一条都不挂
  (k.sites || []).forEach((s) => {
    if (Array.isArray(s.posIds)) s.posIds = s.posIds.filter((x) => String(x) !== String(p.id));
  });
  if (sid) {
    const s = (k.sites || []).find((x) => x.id === sid);
    if (!s) return [404, { ok: false, error: '这个招聘地点不在了，刷新一下再挂' }];
    if (!Array.isArray(s.posIds)) s.posIds = [];
    s.posIds.push(p.id);
    logline('[岗位] ' + p.title.slice(0, 16) + ' 挂了招聘地点「' + s.name + '」');
  } else {
    logline('[岗位] ' + p.title.slice(0, 16) + ' 取消招聘地点');
  }
  saveDB();
  return [200, { ok: true, address: posAddress(p) }];
});

route('POST', /^\/api\/positions\/create$/, async (m, req) => {
  const b = await readBody(req);
  const title = String(b.title || '').replace(/\s+/g, ' ').trim();
  if (!title) return [400, { error: '岗位名称不能为空' }];
  if (title.length > 40) return [400, { error: '岗位名称最多 40 个字' }];
  const headcount = Number(String(b.headcount === undefined ? 30 : b.headcount).trim());
  if (!Number.isInteger(headcount) || headcount < 1) return [400, { error: '需求人数要是正整数' }];
  const o = String(b.owner || actorName()).trim();
  const mem = (db.members || []).find((x) => x.id === o || x.name === o);
  const owner = mem ? mem.name : (o === actorName() ? actorName() : '');
  if (!owner) return [400, { error: '负责人只能是团队里的成员' }];
  const id = nextPosId();
  const p = {
    id,
    title,
    customer: String(b.customer || '待补客户 / 厂区').replace(/\s+/g, ' ').trim().slice(0, 40),
    city: String(b.city || '深圳·龙华').replace(/\s+/g, ' ').trim().slice(0, 24),
    salary: String(b.salary || '面议').replace(/\s+/g, ' ').trim().slice(0, 30),
    pay: String(b.pay || '面议').replace(/\s+/g, ' ').trim().slice(0, 40),
    headcount,
    onboarded: 0,
    interviewing: 0,
    status: '招聘中',
    platforms: Array.isArray(b.platforms) && b.platforms.length ? b.platforms.filter((x) => PLATFORM_LABEL[x]) : ['boss'],
    owner,
    publishedAt: dayKey(),
    requirements: [],
    questions: [],
  };
  db.positions.push(p);
  saveDB();
  logline(`[岗位] 新建「${p.title}」（${p.id}，需求 ${p.headcount} 人，负责人 ${p.owner}）`);
  return { ok: true, position: positionSummary(p.id), positions: db.positions.length };
});

/* ------------------------------------------------------------------
   一键同步（对齐原版「一键同步」岗位导入，模拟层）
   - 从「平台」拉岗位：随机 0–2 个草稿岗位直接入库（带 syncedFrom 平台标记）
   - republish 候选：本地「暂停」但模拟平台仍在招的岗位，前端确认后走 update 恢复
   ------------------------------------------------------------------ */
const SYNC_TITLES = ['电子厂组装工 包吃住', '仓库拣货员 日结', '质检员 坐班', '流水线操作员 无尘车间'];
const SYNC_CITIES = ['深圳·龙华', '深圳·观澜', '深圳·坂田', '东莞·塘厦'];

function syncJobStore() {
  if (!Array.isArray(db.syncJobs)) db.syncJobs = [];
  return db.syncJobs;
}
function runSyncImportOnce() {
  const n = Math.floor(Math.random() * 3); // 0–2 个新岗位
  const added = [];
  for (let i = 0; i < n; i += 1) {
    const platform = ['boss', '58', 'zhaopin'][Math.floor(Math.random() * 3)];
    const id = nextPosId();
    const p = {
      id,
      title: SYNC_TITLES[Math.floor(Math.random() * SYNC_TITLES.length)],
      customer: '平台同步 · 待补客户',
      city: SYNC_CITIES[Math.floor(Math.random() * SYNC_CITIES.length)],
      salary: `${5000 + Math.floor(Math.random() * 12) * 250}–${6500 + Math.floor(Math.random() * 10) * 250} 元/月`,
      pay: `${17 + Math.floor(Math.random() * 6)} 元/小时`,
      headcount: 10 + Math.floor(Math.random() * 40),
      onboarded: 0,
      interviewing: 0,
      status: '招聘中',
      platforms: [platform],
      owner: actorName(),
      publishedAt: dayKey(),
      requirements: [],
      questions: [],
      syncedFrom: PLATFORM_LABEL[platform],
      syncedAt: nowISO(),
    };
    db.positions.push(p);
    added.push(p);
  }
  const republish = db.positions.filter((x) => x.status === '暂停').map((x) => ({ id: x.id, title: x.title }));
  if (added.length) logline(`[同步] 一键同步拉回 ${added.length} 个平台岗位${republish.length ? `，${republish.length} 个已停招岗位平台上还在招` : ''}`);
  else logline(`[同步] 一键同步完成：平台暂无新岗位${republish.length ? `，${republish.length} 个已停招岗位上还在招` : ''}`);
  saveDB();
  return {
    added: added.map((p) => ({ id: p.id, title: p.title, city: p.city, salary: p.salary, platformsLabel: PLATFORM_LABEL[p.platforms[0]] })),
    republish,
    positions: db.positions.length,
  };
}
function advanceSyncJob(job) {
  if (!job || job.status === 'done' || job.status === 'error') return job;
  const stepDefs = [
    { key: 'reading', label: '正在读取平台岗位详情…' },
    { key: 'parsing', label: '岗位解析中…' },
    { key: 'binding', label: '岗位入库中…' },
    { key: 'done', label: '同步任务已结束' },
  ];
  const idx = Math.max(0, Number(job.stepIndex) || 0);
  if (idx >= stepDefs.length - 1) {
    if (!job.result) job.result = runSyncImportOnce();
    job.stepIndex = stepDefs.length - 1;
    job.status = 'done';
    job.steps = stepDefs.map((s, i) => ({ ...s, state: i < stepDefs.length - 1 ? 'ok' : 'done' }));
    job.finishedAt = nowISO();
    return job;
  }
  job.stepIndex = idx + 1;
  job.polls = (job.polls || 0) + 1;
  const cur = stepDefs[job.stepIndex];
  job.status = cur.key === 'done' ? 'done' : 'running';
  job.steps = stepDefs.map((s, i) => ({
    ...s,
    state: i < job.stepIndex ? 'ok' : (i === job.stepIndex ? (s.key === 'done' ? 'done' : 'active') : 'pending'),
  }));
  job.message = cur.label;
  if (cur.key === 'done') {
    job.result = runSyncImportOnce();
    job.finishedAt = nowISO();
  }
  return job;
}
route('POST', /^\/api\/positions\/sync$/, async () => {
  if (bridgeWriteBlocked()) {
    return [409, { ok: false, paused: true, synced: false, error: 'bridge/PAUSED 仍在，不同步岗位', notice: '上次同步失败，可从原入口重新同步。' }];
  }
  // 兼容：仍支持瞬时完成；默认返回可轮询的 demo job（对齐招乎多步同步 UI）
  const job = {
    id: 'sj' + Date.now().toString(36),
    status: 'running',
    stepIndex: 0,
    polls: 0,
    message: '正在读取平台岗位详情…',
    steps: [
      { key: 'reading', label: '正在读取平台岗位详情…', state: 'active' },
      { key: 'parsing', label: '岗位解析中…', state: 'pending' },
      { key: 'binding', label: '岗位入库中…', state: 'pending' },
      { key: 'done', label: '同步任务已结束', state: 'pending' },
    ],
    createdAt: nowISO(),
    result: null,
  };
  syncJobStore().unshift(job);
  if (syncJobStore().length > 20) db.syncJobs = syncJobStore().slice(0, 20);
  saveDB();
  return { ok: true, jobId: job.id, job };
});
function syncResultView(input) {
  const q = input || {};
  if (q.changed) return { ok: true, synced: false, message: '本次岗位或账号已变化，请重新核对平台岗位。' };
  const total = Number(q.total);
  const checked = Number(q.checked);
  if (Number.isFinite(total) && total > 0 && Number.isFinite(checked) && checked >= 0 && checked < total) {
    return { ok: true, synced: false, message: '本次共有 ' + total + ' 项，已核对 ' + checked + ' 项，其余结果待确认。' };
  }
  if (q.status === 'login') return { ok: true, synced: false, message: '请核对当前平台登录状态。' };
  if (q.status === 'failed') return { ok: true, synced: false, message: '上次同步失败，可从原入口重新同步。' };
  return { ok: true, synced: false, message: '暂未读到上次同步的完成结果，可在平台招聘中核对。' };
}
function syncCommitNum(v) {
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0;
}
function syncCommitView(input) {
  const q = input || {};
  if (q.stale) return { ok: true, synced: false, wrote: false, message: '职位列表读取期间已变化，这一次不写入岗位库。' };
  const keys = ['created', 'updated', 'closed', 'republished', 'newlyBound', 'bindFailed', 'closeFailed', 'ownedByOther', 'offline', 'bossDone', 'wubaFailed'];
  const has = keys.some((k) => q[k] != null && q[k] !== '');
  if (!has) return { ok: true, synced: false, wrote: false, message: '暂未读到上次同步的提交结果。' };
  const created = syncCommitNum(q.created);
  const updated = syncCommitNum(q.updated);
  const closed = syncCommitNum(q.closed);
  const republished = syncCommitNum(q.republished);
  const newlyBound = syncCommitNum(q.newlyBound);
  const bindFailed = syncCommitNum(q.bindFailed);
  const closeFailed = syncCommitNum(q.closeFailed);
  const owned = syncCommitNum(q.ownedByOther);
  const offline = syncCommitNum(q.offline);
  const bossDone = syncCommitNum(q.bossDone);
  const wubaFailed = syncCommitNum(q.wubaFailed);
  return {
    ok: true,
    synced: false,
    wrote: false,
    message: '复核：离线 ' + offline + '，BOSS 完成 ' + bossDone + '，58 失败 ' + wubaFailed + '。提交：新建 ' + created + '，更新 ' + updated + '，关闭 ' + closed + '，重新发布 ' + republished + '。新绑定 ' + newlyBound + '，绑定失败 ' + bindFailed + '，关闭失败 ' + closeFailed + '，归属他人 ' + owned + '。这一次不写入岗位库。',
  };
}
route('GET', /^\/api\/positions\/sync-commit$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return syncCommitView({
    stale: q.get('stale') === '1',
    created: q.get('created'),
    updated: q.get('updated'),
    closed: q.get('closed'),
    republished: q.get('republished'),
    newlyBound: q.get('newlyBound'),
    bindFailed: q.get('bindFailed'),
    closeFailed: q.get('closeFailed'),
    ownedByOther: q.get('ownedByOther'),
    offline: q.get('offline'),
    bossDone: q.get('bossDone'),
    wubaFailed: q.get('wubaFailed'),
  });
});
route('GET', /^\/api\/positions\/sync-result$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return syncResultView({
    changed: q.get('changed') === '1',
    total: q.get('total'),
    checked: q.get('checked'),
    status: q.get('status') || '',
  });
});
route('GET', /^\/api\/positions\/sync\/([^/]+)$/, (m) => {
  const id = decodeURIComponent(m[1]);
  const job = syncJobStore().find((x) => x.id === id);
  if (!job) return [404, { error: '同步任务不存在' }];
  if (bridgeWriteBlocked()) {
    return { ok: true, paused: true, synced: false, job, notice: '上次同步失败，可从原入口重新同步。' };
  }
  // 团队只读成员：GET 只读当前进度，不推进任务、不触发导入写库（admin/editor 行为不变）
  if (viewerReadOnly()) return { ok: true, job };
  advanceSyncJob(job);
  saveDB();
  return { ok: true, job };
});
route('GET', /^\/api\/positions\/sync-jobs\/?$/, () => {
  const list = syncJobStore().slice(0, 10).map((j) => ({
    id: j.id, status: j.status, message: j.message, createdAt: j.createdAt, finishedAt: j.finishedAt,
    added: (j.result && j.result.added && j.result.added.length) || 0,
  }));
  const running = list.find((j) => j.status === 'running');
  return { ok: true, list, running: running || null };
});

// 从现有岗位复制一个（换批次时最常用）：复制字段和计划，但不带候选人、不带已入职
route('POST', /^\/api\/positions\/([\w-]+)\/duplicate$/, async (m, req) => {
  const src = positionOf(m[1]);
  if (!src) return [404, { error: '岗位不存在' }];
  const b = await readBody(req);
  const title = String(b.title || `${src.title}（新批次）`).replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!title) return [400, { error: '岗位名称不能为空' }];
  const id = nextPosId();
  const p = {
    ...JSON.parse(JSON.stringify(src)),
    id,
    title,
    onboarded: 0,
    interviewing: 0,
    status: '暂停',
    publishedAt: dayKey(),
    questions: (src.questions || []).map((x) => ({ ...x })),
  };
  db.positions.push(p);
  // 托管计划跟着复制，但默认关着——新岗位先自己想清楚再开
  const h = hostingStore();
  if (h.items[src.id]) {
    h.items[id] = { ...JSON.parse(JSON.stringify(h.items[src.id])), on: false, used: 0 };
  }
  saveDB();
  logline(`[岗位] 从「${src.title}」复制出「${p.title}」（${id}，暂暂停状态，计划已复制但没开）`);
  return { ok: true, position: positionSummary(p.id), positions: db.positions.length };
});

route('GET', /^\/api\/stats\/personal$/, (m, req, url) => statsPersonal(url.searchParams.get('range'), { from: url.searchParams.get('from'), to: url.searchParams.get('to') }));
route('GET', /^\/api\/stats\/team$/, (m, req, url) => statsTeam(url.searchParams.get('range'), { from: url.searchParams.get('from'), to: url.searchParams.get('to') }));
route('GET', /^\/api\/stats\/personal\/export$/, (m, req, url) => ({ __file: exportPersonal(url.searchParams.get('range')) }));
function platformStatsSkipView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false, probes: false, collects: false };
  const raw = String(q.until || '').trim();
  let clock = '';
  if (raw) {
    const mins = dayPaceMinutes(raw);
    if (mins == null) return { ...base, message: '时刻未识别，本轮跳过采集，不探平台。' };
    clock = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  }
  return {
    ...base,
    until: clock,
    message: clock
      ? ('BOSS 处于故障退避窗口内，至 ' + clock + '。本轮跳过采集，不探平台。')
      : 'BOSS 处于故障退避窗口内。本轮跳过采集，不探平台。',
  };
}
route('GET', /^\/api\/platform-stats\/skip$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return platformStatsSkipView({ until: q.get('until') || '' });
});
route('GET', /^\/api\/platform-stats$/, (m, req, url) => platformStats(url.searchParams.get('platform'), url.searchParams.get('days')));
route('POST', /^\/api\/platform-stats\/collect$/, () => platformStatsCollect());
route('POST', /^\/api\/platform-stats\/pause$/, async (m, req) => { const b = (await readBody(req)) || {}; return platformStatsPause(!!b.paused); });

route('POST', /^\/api\/platform-stats\/backfill$/, async () => ({ ...(await platBackfill(3)), channel: platformChannel() }));
route('GET', /^\/api\/platform-stats\/channel$/, () => platformChannel());

route('POST', /^\/api\/platform-stats\/channel$/, async (m, req) => platformChannelSave(await readBody(req)));

route('POST', /^\/api\/platform-stats\/ingest$/, async (m, req) => platformIngest(await readBody(req), req));
route('GET', /^\/api\/stats\/team\/export$/, (m, req, url) => ({ __file: exportTeam(url.searchParams.get('range'), { from: url.searchParams.get('from'), to: url.searchParams.get('to') }) }));
route('GET', /^\/api\/stats\/team\/recon\/export$/, (m, req, url) => ({ __file: exportReconEvidence(url.searchParams.get('range'), url.searchParams.get('key')) }));
route('GET', /^\/api\/platform-stats\/export$/, (m, req, url) => { const pf = url.searchParams.get('platform'); const rg = url.searchParams.get('range'); return { __file: pf === 'all' ? exportPlatDaysAll(rg, url.searchParams.get('group'), url.searchParams.get('order')) : exportPlatDays(pf, rg) }; });
// 微信会话的聊天记录：右侧聊天窗格用。只读，不改未读。
function wechatThread(candidateId) {
  const c = db.candidates.find((x) => x.id === candidateId);
  if (!c) return null;
  const p = positionOf(c.positionId);
  const msgs = (db.messages || []).filter((m) => m.candidateId === c.id)
    .slice().sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .map((m) => ({ id: m.id, role: m.role, text: m.text || '', at: m.at, kind: m.kind || '' }));
  return {
    candidate: {
      id: c.id, name: c.name, age: c.age, gender: c.gender, stage: c.stage,
      platformLabel: PLATFORM_LABEL[c.platform] || c.platform || c.source || '',
      positionTitle: p ? p.title : '', phone: c.phone || '', wechat: c.wechat || '',
      unread: c.unread || 0, aiChatting: msgs.some((m) => m.role === 'ai') && msgs.some((m) => m.role === 'candidate'),
      owner: c.owner || (db.user && actorName()) || '',
      aiOn: c.aiOn !== false,
      wxRole: c.wxRole || '',
    },
    messages: msgs,
    total: msgs.length,
  };
}
// 岗位管理右栏：今日成果 / 平台登录 / 动态 / 需要关注（照招乎原版右栏口径）
function positionsSide() {
  const st = computeStats(dayKey(), rangeWindow('day'));
  const hs = hostingStore();
  const items = hs.items || {};
  const today = {
    greets: st.greets,
    inbound: st.inboundWin.length,
    replied: st.repliedWin && st.repliedWin.size ? st.repliedWin.size : 0,
    contacts: st.contactsN,
  };
  const loginMap = platLoginState();
  const platforms = st.platformRows.map((row) => {
    const L = loginMap[row.id];
    if (L && L.known) {
      return {
        id: row.id, name: row.name, posts: row.posts,
        ok: !!(L.ok && !L.stale),
        detail: loginBriefText(L),
        stale: !!L.stale,
      };
    }
    return {
      id: row.id, name: row.name, posts: row.posts,
      ok: false,
      detail: '还没报过登录态 · 本机演示',
      stale: false,
    };
  });
  const log = (db.runlog || []).slice(0, 20).map((x) => ({ at: x.at, level: x.level, text: x.text, plat: x.plat || '' }));
  const attention = [];
  (db.positions || []).forEach((p) => {
    if (p.status === '招聘中' && !(items[p.id] && items[p.id].on)) {
      attention.push({ level: 'tip', title: p.title, text: '在招着，但没开自动招人' });
    }
    if (p.platformStatus && String(p.platformStatus).indexOf('停招') >= 0) {
      attention.push({ level: 'warn', title: p.title, text: '平台侧已经停招，下次同步会重新出现' });
    }
    const l7 = positionLost(p.id).recent7;
    if (l7 && l7.total) {
      const why = l7.reasons && l7.reasons[0] ? ' · 主要是「' + l7.reasons[0].reason + '」' : '';
      attention.push({ level: 'warn', title: p.title, text: '最近 7 天流失 ' + l7.total + ' 人' + why });
    }
  });
  const cands = db.candidates || [];
  const hosted = (db.positions || [])
    .filter((p) => items[p.id] && items[p.id].on)
    .map((p) => {
      const it = items[p.id];
      const mine = cands.filter((c) => c.positionId === p.id);
      const ref = templateRefs()[p.id];
      const tpl = ref ? (db.templates || []).find((t) => t.id === ref.templateId) : null;
      return {
        id: p.id, title: p.title, customer: p.customer || '', city: p.city || '',
        platformsLabel: (p.platforms || []).map((x) => PLATFORM_LABEL[x] || x).join(' / '),
        state: it.state, stateLabel: STATE_LABEL[it.state] || it.state,
        template: tpl ? tpl.name : '', drifted: !!(ref && ref.driftAt),
        used: it.used || 0, cap: greetCap(it),
        greets: it.used || 0,
        inbound: mine.filter((c) => c.source === '岗位投递' && isToday(c.createdAt)).length,
        replied: mine.filter((c) => st.repliedWin && st.repliedWin.has(c.id)).length,
        contacts: mine.filter((c) => c.contactAt && isToday(c.contactAt)).length,
      };
    });
  return { today, platforms, log, attention: attention.slice(0, 8), hosted, templates: (db.templates || []).length, checkedAt: nowISO() };
}
route('GET', /^\/api\/pos-side$/, () => positionsSide());
route('GET', /^\/api\/runtime$/, (m, req, url) => runtime({ reconRange: url.searchParams.get('range'), dev: url.searchParams.get('dev'), dept: url.searchParams.get('dept') }));
route('POST', /^\/api\/runtime\/risk\/ack$/, async (m, req) => { const b = await readBody(req); return riskAck(b && b.kind, b && b.action, b && b.by, b && b.note, b && b.title, b && b.hours, b && b.dev); });
  route('GET', /^\/api\/prefs$/, (m, req, url) => prefsState(url.searchParams.get('dev')));
  route('POST', /^\/api\/prefs$/, async (m, req) => { const b = (await readBody(req)) || {}; return prefsSave(b, b.dev, b.scope); });
  route('POST', /^\/api\/prefs\/preview$/, async (m, req) => prefsPreview(await readBody(req)));
route('POST', /^\/api\/prefs\/import$/, async (m, req) => prefsImport(await readBody(req)));
  route('GET', /^\/api\/prefs\/export$/, (m, req, url) => prefsExport({ dev: url.searchParams.get('dev'), scope: url.searchParams.get('scope') }));
  route('POST', /^\/api\/prefs\/reset$/, async (m, req) => { let b = {}; try { b = (await readBody(req)) || {}; } catch { b = {}; } return prefsReset(b); });
route('POST', /^\/api\/prefs\/reset\/undo$/, async (m, req) => prefsUndoReset(await readBody(req)));
route('POST', /^\/api\/prefs\/account\/drop$/, async (m, req) => { const b = (await readBody(req)) || {}; return prefsDropAccount(b.account); });
route('POST', /^\/api\/prefs\/account\/restore$/, async (m, req) => { const b = (await readBody(req)) || {}; return prefsRestoreAccount(b.account, b.picks); });
  route('POST', /^\/api\/prefs\/log\/clear$/, () => prefLogClear());
route('GET', /^\/api\/prefs\/log\/export$/, (m, req, url) => ({ __file: prefLogExport(url.searchParams.get('range'), url.searchParams.get('key'), url.searchParams.get('who')) }));
  route('POST', /^\/api\/ui\/pref$/, async (m, req) => { const b = (await readBody(req)) || {}; return prefsSave(b, b.dev, b.scope); });
route('POST', /^\/api\/runtime\/risk\/unmute$/, async (m, req) => { const b = await readBody(req); return riskUnmute(b && b.kind); });
route('POST', /^\/api\/runtime\/risk\/undo$/, async (m, req) => { const b = await readBody(req); return riskUndo(b && b.kind, b && b.at, b && b.id); });
route('GET', /^\/api\/wechat\/channel$/, () => wechatChannel());
route('POST', /^\/api\/wechat\/channel$/, async (m, req) => wechatChannelSave(await readBody(req)));
route('POST', /^\/api\/wechat\/ingest$/, async (m, req) => wechatIngest(await readBody(req), req));
route('GET', /^\/api\/wechat\/conversations$/, () => wechatConversations());
route('GET', /^\/api\/wechat\/thread$/, (m, req, url) => wechatThread(url.searchParams.get('candidateId')) || { candidate: null, messages: [], total: 0 });
route('POST', /^\/api\/wechat\/([\w-]+)\/reply$/, async (m, req) => {
  const body = await readBody(req);
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不记微信发出' }];
  const text = String(body.text || '').trim();
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '没有这个候选人' }];
  if (!text) return [400, { error: '没有内容' }];
  const cfg = configNow();
  db.messages.push({ id: 'm' + Date.now(), candidateId: c.id, role: 'me', text, at: nowISO(), by: actorName() });
  c.unread = 0;
  c.aiPausedUntil = new Date(Date.now() + cfg.work.humanYieldMinute * 60000).toISOString();
  trimHistory();
  saveDB();
  return [200, { ok: true, thread: wechatThread(c.id) }];
});

route('POST', /^\/api\/wechat\/([\w-]+)\/ai$/, async (m, req) => {
  const body = await readBody(req);
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '没有这个候选人' }];
  const on = body.on === undefined ? true : !!body.on;
  c.aiOn = on;
  if (on) c.aiPausedUntil = '';
  saveDB();
  logline('[wx] ' + c.name + ' 的 AI 托管' + (on ? '打开了' : '关掉了') + '（人在接手时机器人不再插话）');
  return [200, { ok: true, aiOn: on, thread: wechatThread(c.id) }];
});
route('POST', /^\/api\/wechat\/([\w-]+)\/role$/, async (m, req) => {
  const body = await readBody(req);
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '没有这个候选人' }];
  const role = String(body.role || '');
  if (['seeker', 'not', ''].indexOf(role) < 0) return [400, { error: 'role 只能是 seeker / not / 空' }];
  c.wxRole = role;
  saveDB();
  logline('[wx] ' + c.name + ' 标成' + (role === 'seeker' ? '求职者' : (role === 'not' ? '不是求职者' : '没标')));
  return [200, { ok: true, wxRole: role, thread: wechatThread(c.id) }];
});

route('GET', /^\/api\/platform-risk$/, () => riskScan());

/* ---- 后台常驻 / 自动更新 / 数据备份 ---------------------------------- */
// ── 扫码绑定：把这台机器的只读状态生成一个 10 分钟有效的链接，用二维码给手机扫 ──
const QR = require('./_tools/qr.js');

function pairStore() { if (!db.pairs) db.pairs = []; return db.pairs; }
function pairCreate() {
  const now = Date.now();
  pairStore();
  db.pairs = db.pairs.filter((x) => x.expiresAt > now).slice(-20);
  const token = crypto.randomBytes(16).toString('hex');
  const it = { token, createdAt: nowISO(), expiresAt: now + 10 * 60 * 1000 };
  db.pairs.push(it);
  saveDB();
  return it;
}
function pairFind(token) {
  const it = pairStore().find((x) => x.token === token);
  if (!it) return null;
  if (it.expiresAt <= Date.now()) return { expired: true };
  return it;
}
// 把矩阵画成 SVG：每个格子一个 rect，手机上放大也不会糊
function qrSvg(text, px = 220) {
  const { matrix } = QR.qrMatrix(text);
  const n = matrix.length;
  const q = 4;
  const cells = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (matrix[r][c]) cells.push(`<rect x="${c + q}" y="${r + q}" width="1" height="1"/>`);
    }
  }
  const size = n + q * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><g fill="#111">${cells.join('')}</g></svg>`;
}

function pairPageHtml(token) {
  const it = pairFind(token);
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>亿招通 · 手机查看</title>`;
  const style = `<style>body{margin:0;background:#f5f6f8;font:16px/1.6 -apple-system,"Microsoft YaHei",sans-serif;color:#1f2430}
.wrap{max-width:520px;margin:0 auto;padding:28px 18px}
h1{font-size:20px;margin:0 0 4px}.sub{color:#6b7280;font-size:13px;margin-bottom:18px}
.card{background:#fff;border-radius:14px;padding:18px;box-shadow:0 1px 3px rgb(16 24 40 / .06);margin-bottom:14px}
.row{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #f1f2f4}.row:last-child{border:0}
.k{color:#6b7280}.v{font-weight:600}
.warn{color:#b45309}</style>`;
  if (!it) {
    return `<!doctype html><html lang="zh-CN"><head>${head}${style}</head><body><div class="wrap">
<h1>这个码过期了</h1><div class="sub">配对码 10 分钟有效。</div>
<div class="card">在电脑上重新点一次「手机查看」，再扫新生成的码就行。</div></div></body></html>`;
  }
  if (it.expired) {
    return `<!doctype html><html lang="zh-CN"><head>${head}${style}</head><body><div class="wrap">
<h1>这个码过期了</h1><div class="sub">配对码 10 分钟有效，刚才那个已经失效。</div>
<div class="card">回到电脑上重新点一次「手机查看」。</div></div></body></html>`;
  }
  const info = appInfo();
  const brief = teamBriefFor();
  const st = brief.today || {};
  // appInfo() 里没有招呼额度（那是托管的账），这里自己算一次：
  // 只看在托管的岗位，cap 用 greetCap（已含按天节奏的折扣）。
  const day = dayKey();
  let used = 0;
  let cap = 0;
  Object.values(hostingStore().items || {}).forEach((h) => {
    if (!['running', 'on'].includes(h.state)) return;
    if (h.usedDay === day) used += h.used || 0;
    const p = db.positions.find((x) => x.id === h.positionId);
    if (p) cap += greetCap(h);
  });
  return `<!doctype html><html lang="zh-CN"><head>${head}${style}</head><body><div class="wrap">
<h1>这台电脑上的亿招通在跑</h1>
<div class="sub">${info.version} · 端口 ${info.port} · 已运行 ${info.uptime}</div>
<div class="card">
  <div class="row"><span class="k">今天招呼（托管）</span><span class="v">${cap ? `${used} / ${cap}` : '没有岗位在托管'}</span></div>
  <div class="row"><span class="k">组里在跟</span><span class="v">${st.following || 0} 人</span></div>
  <div class="row"><span class="k">面试时间已过还没确认</span><span class="v${(st.overdue || 0) > 0 ? ' warn' : ''}">${st.overdue || 0} 个</span></div>
  <div class="row"><span class="k">数据文件</span><span class="v">${Math.round((info.dataBytes || 0) / 1024)} KB</span></div>
</div>
<div class="card" style="color:#6b7280;font-size:13px">这是只读页面：手机上能看状态，改东西还是回电脑上。<br>链接 ${new Date(it.expiresAt).toTimeString().slice(0, 5)} 之前有效。</div>
</div></body></html>`;
}

// 配对二维码要编码局域网地址：手机扫 127.0.0.1 打开的是手机自身回环，看不到电脑上的服务
function lanIPv4() {
  try {
    const ifs = require('os').networkInterfaces();
    for (const name of Object.keys(ifs)) {
      for (const a of ifs[name] || []) {
        if (a && a.family === 'IPv4' && !a.internal) return a.address;
      }
    }
  } catch (e) { /* 取不到就回落回环 */ }
  return '127.0.0.1';
}
route('POST', /^\/api\/app\/pair$/, () => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不连接扩展' }];
  const it = pairCreate();
  const url = `http://${lanIPv4()}:${PORT}/b/${it.token}`;
  return { ok: true, token: it.token, url, svg: qrSvg(url), expiresAt: it.expiresAt };
});

route('POST', /^\/api\/onboarding\/done$/, () => {
  db.onboard = Object.assign({}, db.onboard, { done: true, at: nowISO() });
  saveDB();
  return { ok: true, onboard: onboardState() };
});

route('GET', /^\/api\/app\/info$/, () => appInfo());
route('GET', /^\/api\/app\/update$/, () => pickUpdate());
route('POST', /^\/api\/app\/autostart$/, async (m, req) => {
  const body = await readBody(req);
  const on = !!(body.on ?? body.enabled);
  const file = autostartFile();
  if (on) {
    try {
      fs.mkdirSync(startupDir(), { recursive: true });
      const script = `Set sh = CreateObject("WScript.Shell")\r\nsh.CurrentDirectory = "${__dirname}"\r\nsh.Run "node server.js", 0, False\r\n`;
      fs.writeFileSync(file, script, 'utf8');
      logline('[自启] 已设置为开机后自动在后台启动');
    } catch (e) {
      return [500, { ok: false, error: '写开机自启失败：' + e.message }];
    }
  } else {
    try { if (fs.existsSync(file)) fs.unlinkSync(file); logline('[自启] 已关闭开机自动启动'); } catch (e) {
      return [500, { ok: false, error: '关掉开机自启失败：' + e.message }];
    }
  }
  return [200, { ok: true, info: appInfo() }];
});
route('GET', /^\/api\/app\/backup$/, () => {
  // 团队模式：原始数据文件只允许管理员下载（与 /api/admin/backup 同口径），viewer/recruiter 一律 403
  if (TEAM_MODE && !isAdmin()) return [403, { error: '只有管理员能导出数据文件' }];
  // 更新/迁移之前先留一份：这是唯一一个「点一下就真的能救回来」的按钮。
  let raw = '{}';
  try { raw = fs.readFileSync(DB_FILE, 'utf8'); } catch { raw = '{}'; }
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const name = `亿招通数据-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  return { __file: { name, body: raw, type: 'application/json; charset=utf-8' } };
});

// 「托盘常驻」在这个复刻里的实质是：**关掉浏览器窗口，服务还在跑**。
// 所以这里如实报告进程活着的时长，并且提供「开机自启」这个真能落地的开关。
// Windows 的自启目录里放一个 .vbs，登录后隐藏窗口启动 node server.js。
function startupDir() {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  return path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}
function autostartFile() { return path.join(startupDir(), '亿招通-后台.vbs'); }
function autostartState() {
  try { return fs.existsSync(autostartFile()); } catch { return false; }
}
function dataSize() {
  try { return fs.statSync(DB_FILE).size; } catch { return 0; }
}
function uptimeText(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时 ${m % 60} 分钟`;
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`;
}
function appInfo() {
  return {
    version: APP_VERSION,
    built: APP_BUILT,
    port: PORT,
    pid: process.pid,
    node: process.version,
    startedAt: new Date(STARTED_AT).toISOString(),
    uptime: uptimeText(Date.now() - STARTED_AT),
    dataBytes: dataSize(),
    dbPath: DB_FILE,
    autostart: autostartState(),
    autostartPath: autostartFile(),
    bridgePaused: fs.existsSync(path.join(ROOT, 'bridge', 'PAUSED')),
    shellTarget: '1.1.20',
    shellLabel: '小蓝桔招乎',
    shellSource: 'builtin',
    lineAutoStart: false,
    linePresent: false,
    trial: false,
    trialStartHere: false,
    componentsSpawnHere: false,
    upgradeRunsHere: false,
    // 诚实交代：这里是 Node 服务常驻，不是系统托盘图标。
    // 招乎 1.1.20 的小蓝桔可以把窗口收进托盘；本复刻没有原生外壳，做不出真托盘，也不拉起出网线路。
    note: '对照已安装的招乎 1.1.20（小蓝桔招乎）。服务在后台常驻，没有原生托盘，出网线路和招聘浏览器组件不在这里拉起。',
  };
}
function pickUpdate() {
  const f = path.join(__dirname, 'update.json');
  const current = APP_VERSION;
  let info = null;
  try { if (fs.existsSync(f)) info = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { info = null; }
  if (!info || !info.version) {
    return {
      current, latest: current, hasUpdate: false, source: 'none', checkedAt: nowISO(),
      note: '本地版没有云端更新源：把 update.json 放进程序目录，这里就会读到它。',
    };
  }
  return {
    current,
    latest: String(info.version),
    hasUpdate: String(info.version) !== current,
    notes: info.notes || '',
    url: info.url || '',
    source: 'update.json',
    checkedAt: nowISO(),
  };
}


/* --------------------------- 简历识别（OCR） ---------------------------
   本机有 Windows 自带的 OCR 引擎（Windows.Media.Ocr），不用装 tesseract、
   不联网、不上传。识别出来是「带空格的碎字」，所以真正的活儿在下面的
   还原与抽取：中文之间的空格要并回去，字段靠标签正则抓。 */
function ocrDespace(text) {
  let out = String(text || '').replace(/\r/g, '');
  const isCJK = (ch) => /[\u4e00-\u9fa5]/.test(ch);
  // 中文与中文之间的空格去掉（Windows OCR 每个字都会吐一个空格）
  for (let i = 0; i < 4; i += 1) {
    out = out.replace(/([\u4e00-\u9fa5])[ \u00a0]+(?=[\u4e00-\u9fa5])/g, '$1');
  }
  // 数字被拆成「1 3612345678」这种，把数字之间的空格收掉
  for (let i = 0; i < 4; i += 1) {
    out = out.replace(/(\d)[ ]+(?=\d)/g, '$1');
  }
  out = out.replace(/[：]/g, ':').replace(/[（]/g, '(').replace(/[）]/g, ')');
  out = out.replace(/[ \u00a0]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n');
  return out.trim();
}

function ocrFields(text) {
  const t = ocrDespace(text);
  const pick = (re) => { const m = t.match(re); return m ? (m[1] || '').trim() : ''; };
  // 名字后面常常紧跟「性别」「年龄」，所以不能贪心取满 4 个字：
  // 「姓名：李秀英 性别：女」会变成「李秀英性」。
  const NAME_END = '(?=\\s|性\\s*别|年\\s*龄|电\\s*话|籍\\s*贯|学\\s*历|应\\s*聘|期\\s*望|[，,、。；;0-9]|$)';
  let name = pick(new RegExp('姓\\s*名\\s*:?\\s*([\\u4e00-\\u9fa5]{2,4}?)' + NAME_END));
  if (!name) name = pick(new RegExp('名\\s*字\\s*:?\\s*([\\u4e00-\\u9fa5]{2,4}?)' + NAME_END));
  let phone = (t.match(/1[3-9]\d{9}/) || [''])[0];
  if (!phone) {
    const m = t.match(/(?:电\s*话|手\s*机|联系方式)\s*:?\s*([\d\-—\s]{11,20})/);
    if (m) phone = (m[1].match(/\d/g) || []).join('').slice(0, 11);
  }
  const ageRaw = pick(/年\s*龄\s*:?\s*(\d{1,2})/) || pick(/(\d{2})\s*岁/);
  const age = ageRaw ? Number(ageRaw) : null;
  let gender = '';
  const g = t.match(/性\s*别\s*:?\s*([男女性别])/);
  if (g) gender = g[1] === '女' ? '女' : g[1] === '男' ? '男' : '';
  if (!gender && /男/.test(t.slice(0, 120)) && !/女/.test(t.slice(0, 120))) gender = '男';
  if (!gender && /女/.test(t.slice(0, 120)) && !/男/.test(t.slice(0, 120))) gender = '女';

  const posLine = pick(/(?:应\s*聘|期\s*望|求\s*职)\s*(?:岗\s*位|职\s*位|工\s*种)?\s*:?\s*([^\n]{1,24})/)
    || pick(/(?:岗\s*位|工\s*种)\s*:?\s*([^\n]{1,24})/);
  // 一行里常常并排放好几个字段（「籍贯：湖南邵阳 学历：初中」），
  // 所以取值要停在下一个标签之前，否则会把「学历」两个字带进去。
  const LABELS = '姓\\s*名|性\\s*别|年\\s*龄|电\\s*话|手\\s*机|籍\\s*贯|学\\s*历|民\\s*族|婚\\s*姻|现\\s*居|住\\s*址|应\\s*聘|期\\s*望|求\\s*职|岗\\s*位|工\\s*种|薪\\s*资|到\\s*岗|工\\s*作\\s*经\\s*历|备\\s*注|自\\s*我\\s*评\\s*价';
  const noteBits = [];
  const grab = (key, label) => {
    const re = new RegExp(key + '\\s*:?\\s*([^\\n:]{1,24}?)(?=\\s*(?:' + LABELS + ')\\s*:?|\\n|$)');
    const m = t.match(re);
    if (m && m[1].trim()) noteBits.push(label ? label + m[1].trim() : m[1].trim());
  };
  grab('籍\\s*贯');
  grab('学\\s*历');
  grab('住\\s*址');
  grab('现\\s*居');
  const wantPay = pick(/(?:期\s*望|要\s*求)?\s*薪\s*资\s*:?\s*([^\n]{1,20})/);
  if (wantPay) noteBits.push('期望薪资 ' + wantPay.split(/到\s*岗|工\s*作/)[0].trim());
  const wantTime = pick(/到\s*岗\s*时\s*间\s*:?\s*([^\n]{1,16})/);
  if (wantTime) noteBits.push('到岗 ' + wantTime);

  const fields = { name, phone, age, gender, position: posLine, note: noteBits.join(' · ') };
  const missing = [];
  if (!fields.name) missing.push('姓名');
  if (!fields.phone) missing.push('手机号');
  if (!fields.age) missing.push('年龄');
  return { fields, missing, text: t };
}

// 异步 OCR：spawn 包 Promise，不阻塞事件循环；保留 25s 超时，超时 kill 子进程
function ocrRun(imagePath) {
  const script = require('path').join(__dirname, '_tools', 'ocr.ps1');
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', imagePath], {
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      return resolve({ ok: false, reason: 'OCR 引擎启动失败：' + (e && e.message || e) });
    }
    let out = '';
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => {
      try { child.kill(); } catch (e) { /* 已退出 */ }
      finish({ ok: false, reason: '识别超时（25 秒）—— 试试截得清楚一点，或者直接把简历文字粘进来' });
    }, 25000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (c) => { out += c; });
    child.on('error', (e) => finish({ ok: false, reason: 'OCR 引擎启动失败：' + (e && e.message || e) }));
    child.on('close', () => {
      const text = out.trim();
      if (text === '__NO_ENGINE__') return finish({ ok: false, reason: '这台机器上没有可用的 Windows OCR 语言包（装一个中文语言包就有）' });
      if (!text) return finish({ ok: false, reason: '这张图没认出字来 —— 试试截得清楚一点，或者直接把简历文字粘进来' });
      finish({ ok: true, text });
    });
  });
}

route('POST', /^\/api\/ocr\/recognize$/, async (m, req) => {
  const body = await readBody(req);
  const manual = String(body.text || '').trim();
  if (manual) {
    const r = ocrFields(manual);
    return { ok: true, engine: 'text', raw: manual, ...r };
  }
  const data = String(body.image || '');
  if (!data) return [400, { error: '没有图，也没有文字' }];
  const b64 = data.replace(/^data:image\/[a-z]+;base64,/i, '');
  if (b64.length > 8 * 1024 * 1024) return [400, { error: '图片太大了（超过 8MB）' }];
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '_shots', 'ocr');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  // 临时名加随机后缀：同毫秒并发上传不再互相覆盖/删除对方文件
  const file = path.join(dir, 'upload-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex') + '.png');
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  let r;
  try { r = await ocrRun(file); }
  finally { try { fs.unlinkSync(file); } catch (e) { /* 识别完就删，不留简历原图 */ } }
  if (!r.ok) return [200, { ok: false, reason: r.reason }];
  const parsed = ocrFields(r.text);
  return { ok: true, engine: 'windows-ocr', raw: r.text, ...parsed };
});

route('POST', /^\/api\/candidates\/([\w-]+)\/share$/, (m) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不分享简历' }];
  const c = candidateOf(m[1]); if (!c) return [404, { error: '没有这个候选人' }]; const it = shareCreate(c); return { ok: true, token: it.token, url: `/s/${it.token}`, expiresAt: it.expiresAt, views: 0 };
});
route('GET', /^\/api\/departments$/, () => ({ ok: true, list: deptList(), members: (db.members || []).map((m) => ({ name: m.name, role: m.role, dept: deptNameOf(m) })) }));
route('POST', /^\/api\/departments\/save$/, async (m, req) => deptSave(await readBody(req)));
route('POST', /^\/api\/departments\/delete$/, async (m, req) => deptDelete(await readBody(req)));
route('POST', /^\/api\/departments\/assign$/, async (m, req) => deptAssign(await readBody(req)));
route('POST', /^\/api\/departments\/leader$/, async (m, req) => deptLeader(await readBody(req)));
route('POST', /^\/api\/departments\/move$/, async (m, req) => deptMove(await readBody(req)));
route('GET', /^\/api\/stats\/matrix$/, () => matrixView());

// 个人资料：只改「怎么称呼我」和「对人怎么说」，不改账号名
// （账号名是历史跟进记录的署名，改了那些记录就认不出是谁了）
route('GET', /^\/api\/profile$/, () => {
  // 老库没有 id（这个字段是后加的），补一个再返回，别让界面显示空 ID
  if (!db.user.id) { db.user.id = '9533952' + String(Date.now()).slice(-7); saveDB(); }
  return {
    user: bootUser(),
    persona: configNow().persona,
    note: TEAM_MODE ? '手机号（或邮箱）是登录凭据：手机号可改，但不能和别人重复；账号邮箱请让管理员在成员管理里改。' : '账号名是历史跟进记录的署名，不能在这里改。',
  };
});

route('PUT', /^\/api\/profile$/, async (m, req) => {
  const body = await readBody(req) || {};
  const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  // 团队模式：姓名 / 邮箱落到当前登录人的账号；公司 / 微信号槽位是团队共享配置，存在 db.user
  const teamUser = TEAM_MODE ? currentUser() : null;
  if (body.displayName !== undefined) {
    const v = cut(body.displayName, 24);
    if (teamUser) { if (v) { teamUser.displayName = v; teamUser.name = v; syncMemberFromUser(teamUser); } }
    // §79：原版「姓名」是空的、只给占位；这里也允许清空，清空后顶栏回落到账号名
    else if (v) db.user.displayName = v; else delete db.user.displayName;
  }
  if (body.company !== undefined) db.user.company = cut(body.company, 40);
  if (body.wechatSlot !== undefined) db.user.wechatSlot = cut(body.wechatSlot, 24) || '未分配微信号';
  if (body.email !== undefined) {
    const v = cut(body.email, 60);
    if (v && !emailValid(v)) return [400, { error: '邮箱格式看着不对' }];
    // 邮箱是登录凭据之一，不能和别人重复（以前没校验，会撞号）
    if (v && (db.users || []).some((x) => x.id !== (teamUser && teamUser.id) && String(x.email || '').toLowerCase() === v.toLowerCase())) {
      return [400, { error: '这个邮箱已经被其他成员用了' }];
    }
    if (teamUser) teamUser.email = v.toLowerCase();
    else db.user.email = v;
  }
  if (body.phone !== undefined) {
    const v = normalizePhone(cut(body.phone, 20));
    if (v && !phoneValid(v)) return [400, { error: '手机号格式看着不对（11 位，1 开头）' }];
    if (v && (db.users || []).some((x) => x.id !== (teamUser && teamUser.id) && normalizePhone(x.phone) === v)) {
      return [400, { error: '这个手机号已经被其他成员用了' }];
    }
    // 团队版：手机号是登录凭据，写进当前登录人的账号；本地版仍放共享资料里
    if (teamUser) teamUser.phone = v;
    else db.user.phone = v;
  }
  // 手机号和邮箱都清空就登不进来了，拦在保存之前
  if (teamUser && !accountLabel(teamUser)) return [400, { error: '手机号和邮箱至少留一个，否则下次登录不上' }];
  if (body.persona && typeof body.persona === 'object') {
    const p = body.persona;
    const np = {};
    if (p.name !== undefined) np.name = cut(p.name, 12) || '小招';
    if (p.tone !== undefined) np.tone = cut(p.tone, 40);
    if (p.address !== undefined) np.address = cut(p.address, 8) || '你';
    if (p.intro !== undefined) np.intro = cut(p.intro, 200);
    db.settings.persona = Object.assign({}, db.settings.persona || {}, np);
  }
  if (teamUser) teamUser.updatedAt = nowISO();
  logline('[个人资料] 已保存');
  saveDB();
  return [200, { ok: true, user: bootUser(), persona: configNow().persona }];
});

// 维护：哪些东西现在卡着、能一键清掉（对着原版「设置 → 维护」那几格）
// 原版分两组：①「让招乎重新看一遍这些人」= 被岗位要求跳过的人 / 标过不合适的人
//            ②「让自动招人立刻再试一次」= 网站出错后的暂停 / 被关掉的微信提醒
const UNFIT_COOL_HOURS = 6;   // 标过「不合适」之后的冷却（原版设置 → 维护里写的 6 小时）
function unfitCooling(c) {
  if (!c || !c.rejectMarkAt) return false;
  return Date.now() - new Date(c.rejectMarkAt).getTime() < UNFIT_COOL_HOURS * 3600 * 1000;
}
// 托管扫到「被岗位要求挡掉」的人时记一条流水（原版设置 → 维护里「因为岗位要求被跳过的人」）
function huntSkipPush(cand, p, why) {
  if (!db.huntSkip) db.huntSkip = [];
  db.huntSkip.unshift({
    id: 'hs' + Date.now() + Math.floor(Math.random() * 1000),
    name: (cand && cand.name) || '—',
    positionId: p.id, position: p.title,
    why: String(why || '').slice(0, 80),
    at: nowISO(),
  });
  db.huntSkip = db.huntSkip.slice(0, 200);
  return true;
}
const SEVEN_DAY_MS = 7 * 24 * 3600 * 1000;
// 静默项里只存了 kind，标题要在读的时候补回来（原版这一栏是「被你关掉的微信提醒」这类人话）
const MUTED_TITLE = {
  "no-wechat": "没有可用的微信号",
  "login-boss": "BOSS 登录态没接上",
  "login-plat-58": "58招聘 还没接登录态",
  "login-plat-zhaopin": "智联招聘 还没接登录态",
  "acct-boss-login": "BOSS 登录态没接上",
  "minimized": "平台窗口被最小化，读不到新消息",
  "pos-nosync": "托管岗位还没同步过平台状态",
  "burst": "有一小时发得太密",
  "recon-gap": "平台口径和本系统记账对不上",
};
function maintState() {
  const day = dayKey();
  const now = Date.now();
  let used = 0;
  Object.values((db.hosting && db.hosting.items) || {}).forEach((it) => {
    if (it.usedDay === day) used += it.used || 0;
  });
  const paused = (db.candidates || []).filter((c) => c.aiPausedUntil && new Date(c.aiPausedUntil).getTime() > now);
  // ① 因为岗位要求被跳过的人：7 天内的流水（原版写「7 天后自己消失」）
  const skipRows = (db.huntSkip || []).filter((x) => now - new Date(x.at).getTime() < SEVEN_DAY_MS);
  // ② 你标过「不合适」的人：6 小时冷却还没过的（原版写「6 小时后自己消失」）
  const unfitRows = (db.candidates || []).filter((c) => unfitCooling(c));
  // ③ 网站出错后的暂停：风控挂起 + 被平台/岗位状态按住的托管腿
  const h = hostingStore();
  const faulted = [];
  Object.entries(h.items || {}).forEach(([id, it]) => {
    if (!it || !it.on) return;
    if (it.state !== "risk" && it.state !== "faulted") return;
    const p = positionOf(id);
    faulted.push({ id, name: (p && p.title) || id, why: it.state === "risk" ? "风控暂停" : "托管被按下" });
  });
  const riskOn = !!(h.riskUntil && h.riskUntil > now);
  // ④ 被你关掉的微信提醒：正在静默中的风险项（团队运行里点过「已处理 / 稍后再说」的）
  const muted = Object.values(db.riskAck || {}).filter((a) => a && a.until && new Date(a.until).getTime() > now);
  return {
    limit: { used, on: used > 0 },
    paused: { count: paused.length, people: paused.slice(0, 8).map((c) => ({ id: c.id, name: c.name })) },
    skip: { count: skipRows.length, people: skipRows.slice(0, 8).map((x) => ({ name: x.name, position: x.position, why: x.why })) },
    unfit: { count: unfitRows.length, people: unfitRows.slice(0, 8).map((c) => ({ id: c.id, name: c.name, at: c.rejectMarkAt })) },
    faulted: { count: faulted.length, people: faulted.slice(0, 8), riskUntil: h.riskUntil || 0, riskOn },
    muted: { count: muted.length, people: muted.slice(0, 8).map((a) => ({ kind: a.kind, title: a.title || MUTED_TITLE[a.kind] || a.kind, until: a.until })) },
  };
}

route('GET', /^\/api\/maintenance$/, () => maintState());

route('POST', /^\/api\/maintenance\/clear$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const raw = Array.isArray(body.what) ? body.what : [String(body.what || "")];
  const wants = raw.map((x) => String(x)).filter(Boolean);
  if (!wants.length) return [400, { error: "清什么？" }];
  if (bridgeWriteBlocked() && wants.indexOf('limit') >= 0) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不恢复额度' }];
  const done = [];
  let n = 0;
  wants.forEach((what) => {
    if (what === "limit") {
      Object.values((db.hosting && db.hosting.items) || {}).forEach((it) => { if (it.used) n += 1; it.used = 0; it.usedDay = dayKey(); });
      done.push("当天招呼上限");
    } else if (what === "pause") {
      (db.candidates || []).forEach((c) => { if (c.aiPausedUntil) { c.aiPausedUntil = null; n += 1; } });
      done.push("AI 人工让位");
    } else if (what === "skip") {
      n += (db.huntSkip || []).length;
      db.huntSkip = [];
      done.push("被岗位要求跳过的人");
    } else if (what === "unfit") {
      (db.candidates || []).forEach((c) => { if (c.rejectMarkAt) { delete c.rejectMarkAt; n += 1; } });
      done.push("标过「不合适」的人");
    } else if (what === "faulted") {
      const h = hostingStore();
      if (h.riskUntil) { delete h.riskUntil; n += 1; }
      Object.values(h.items || {}).forEach((it) => { if (it && it.on && (it.state === "risk" || it.state === "faulted")) { it.state = "idle"; n += 1; } });
      done.push("网站出错后的暂停");
    } else if (what === "muted") {
      n += Object.keys(db.riskAck || {}).length;
      db.riskAck = {};
      done.push("被你关掉的微信提醒");
    }
  });
  if (!done.length) return [400, { error: "清什么？" }];
  logline("[维护] 清了：" + done.join("、") + "（" + n + " 项）");
  saveDB();
  return { ok: true, cleared: n, done, state: maintState() };
});
// §81 Y1：设置页那句「平台读到 N 个」读的是采集器报上来的额度，跟着设置一起发出去
// §28 A：设置页的今日拉人诊断随设置一起下发；保存额度后前端重取本接口即可自动刷新。
route('GET', /^\/api\/settings$/, () => ({ ...db.settings, platCaps: platCapsState(), readiness: leadsReadiness() }));
// §81 Y1：也可以单独查（采集器自检 / 页面别处要用）
route('GET', /^\/api\/platform-stats\/caps$/, () => ({ ok: true, caps: platCapsState() }));
function assistantMaterialError(list) {
  for (const a of list || []) {
    const nodes = a && a.flow && Array.isArray(a.flow.nodes) ? a.flow.nodes : [];
    if (nodes.length > 12) return '固定材料节点最多 12 个';
    for (const n of nodes) {
      const name = typeof n === 'string' ? n : ((n && (n.name || n.label)) || '');
      if (!String(name).trim()) return '请填写固定材料节点名称';
      const items = typeof n === 'string'
        ? String(n).split(/[、,，]/).map((x) => x.trim()).filter(Boolean)
        : (Array.isArray(n && n.items) ? n.items.map((x) => String(x || '').trim()).filter(Boolean) : []);
      if (items.length > 30) return '每个节点最多 30 项材料';
    }
  }
  return '';
}
route('PUT', /^\/api\/settings$/, async (m, req) => {
  const body = await readBody(req) || {};
  if (Array.isArray(body.assistants)) {
    const materialErr = assistantMaterialError(body.assistants);
    if (materialErr) return [400, { ok: false, error: materialErr }];
  }
  // 外观只收认识的值，别的丢掉（前端也别指望能存进任意字符串）
  if (body.display && typeof body.display === 'object') {
    const THEMES = ['default', 'workwear', 'warm', 'national'];
    const LANGS = ['zh-CN', 'en-US'];
    if (body.display.theme !== undefined && !THEMES.includes(body.display.theme)) delete body.display.theme;
    if (body.display.language !== undefined && !LANGS.includes(body.display.language)) delete body.display.language;
  }
  db.settings = deepMerge(db.settings, body);
  logline('[设置] 已保存');
  saveDB();
  return [200, { ok: true, settings: db.settings }];
});

/* §73 R3：手动报一次登录态（没接采集器时用）。和采集器共用同一个状态位，最后一次为准。 */
route('POST', /^\/api\/platform-login\/report$/, async (m, req) => {
  // 总闸仍挡打招呼和受控浏览器。这一下只记「本人说已登录 / 未登录」，不打开网站，不发消息。
  const body = (await readBody(req)) || {};
  const id = String(body.platform || body.id || '').trim();
  const ok = body.ok;
  if (typeof ok !== 'boolean') return [400, { error: 'ok 要 true / false' }];
  if (PLAT_LOGIN_PFS.indexOf(id) < 0) return [400, { error: 'platform 只认 ' + PLAT_LOGIN_PFS.join(' / ') }];
  const res = platLoginSave({ [id]: ok }, 'manual');
  if (!res.ok) return [400, res];
  saveDB();
  return [200, { ok: true, paused: bridgeWriteBlocked(), sends: false, probes: false, login: res.login }];
});
/* §73 R4：静默时长三档可调（1–24 小时，默认 1 / 4 / 12）
   §74 S1：同一个接口还能改「登录态过期阈值」（按平台，1–72 小时，默认 BOSS 6 / 58 24 / 智联 24）；
   §74 S3：改完写进偏好改动小本子（谁、什么时候、把哪几档从多少改成多少），不再只有一行 runlog。 */
route('GET', /^\/api\/settings\/ack-hours$/, (m, req, url) => {
  const dev = prefDevId(url.searchParams.get('dev'));
  return { ackHours: ackHoursOf(dev), loginStale: loginStaleOf(dev), loginStaleDefault: LOGIN_STALE_DEFAULT, ackSource: ackSourceOf(dev), dev };
});
route('POST', /^\/api\/settings\/ack-hours$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  // §75 T3：这三个数记在「这台机器」那层；没有设备号（脚本直调）才写回全局 db.settings
  const dev = prefDevId(body.dev);
  const input = body.ackHours && typeof body.ackHours === 'object' ? body.ackHours : {};
  const before = ackHoursOf(dev);
  const next = ackHoursOf(dev);
  let changed = 0;
  const parts = [];
  const keys = [];
  ['login', 'min', 'plat'].forEach((k) => {
    if (input[k] === undefined) return;
    const n = Number(input[k]);
    if (!Number.isFinite(n) || n < 1 || n > 24) return;
    next[k] = Math.round(n);
    changed += 1;
    if (before[k] !== next[k]) {
      keys.push('ack' + k.charAt(0).toUpperCase() + k.slice(1));
      parts.push(ACK_LABEL[k] + ' ' + before[k] + '→' + next[k] + ' 小时');
    }
  });
  if (!changed) return [400, { error: '三个数都要在 1–24 小时之间' }];
  db.settings.ackHours = next;
  // §74 S1：过期阈值（按平台）
  const stIn = body.loginStale && typeof body.loginStale === 'object' ? body.loginStale : {};
  const stBefore = loginStaleOf(dev);
  const stNext = loginStaleOf(dev);
  let stChanged = 0;
  PLAT_LOGIN_PFS.forEach((id) => {
    if (stIn[id] === undefined) return;
    const n = Number(stIn[id]);
    if (!Number.isFinite(n) || n < 1 || n > 72) return;
    stNext[id] = Math.round(n);
    stChanged += 1;
    if (stBefore[id] !== stNext[id]) {
      keys.push(id === '58' ? 'stale58' : id === 'zhaopin' ? 'staleZhaopin' : 'staleBoss');
      parts.push((PLATFORM_LABEL[id] || id) + '过期 ' + stBefore[id] + '→' + stNext[id] + ' 小时');
    }
  });
  if (dev) {
    prefsStores();
    db.prefsDev[dev] = Object.assign({}, db.prefsDev[dev] || {}, {
      ackLogin: next.login, ackMin: next.min, ackPlat: next.plat,
      staleBoss: stNext.boss, stale58: stNext['58'], staleZhaopin: stNext.zhaopin,
    });
    if (db.settings) { delete db.settings.ackHours; delete db.settings.loginStaleHours; }
  } else {
    db.settings.ackHours = next;
    db.settings.loginStaleHours = stNext;
  }
  if (!parts.length) return [200, { ok: true, ackHours: next, loginStale: stNext, ackSource: ackSourceOf(dev), unchanged: true }];
  if (keys.length) prefLogPush({ layer: 'device', action: '改', keys, detail: parts.join('，') }, dev);
  saveDB();
  logline('[设置] 静默/过期改成：' + parts.join('，') + (dev ? '（记在这台机器 ' + dev + '）' : '（没带设备号，写进全局）'));
  return [200, { ok: true, ackHours: next, loginStale: stNext, ackSource: ackSourceOf(dev), changed: parts }];
});
/* ------------------ 微信号（号线）：新增 / 修改 / 删除 ------------------ */
route('POST', /^\/api\/lines\/new$/, async (m, req) => {
  const body = await readBody(req) || {};
  const lines = lineList();
  const name = String(body.name || '').trim() || `号线 ${lines.length + 1}`;
  const ln = {
    id: newLineId(),
    name,
    wechatId: String(body.wechatId || '').trim(),
    enabled: body.enabled !== false,
    perDay: body.perDay == null || body.perDay === '' ? null : Math.max(0, Number(body.perDay) || 0),
    intervalMinute: body.intervalMinute == null || body.intervalMinute === '' ? null : Math.max(0, Number(body.intervalMinute) || 0),
    window: Array.isArray(body.window) && body.window.length === 2 ? body.window.map((v) => Math.max(0, Number(v) || 0)) : null,
    fallbackFirst: String(body.fallbackFirst || ''),
    note: String(body.note || ''),
  };
  lines.push(ln);
  logline(`[号线] 新增 ${ln.name}${ln.wechatId ? '（' + ln.wechatId + '）' : ''}`);
  saveDB();
  return [200, { ok: true, line: ln, settings: withLineStats(db.settings) }];
});

route('POST', /^\/api\/lines\/([\w-]+)\/update$/, async (m, req) => {
  const body = await readBody(req) || {};
  const ln = lineList().find((x) => x.id === m[1]);
  if (!ln) return [404, { error: '没有这条号线' }];
  if (body.name !== undefined) ln.name = String(body.name).trim() || ln.name;
  if (body.wechatId !== undefined) ln.wechatId = String(body.wechatId).trim();
  if (body.enabled !== undefined) ln.enabled = !!body.enabled;
  if (body.perDay !== undefined) ln.perDay = body.perDay === '' || body.perDay == null ? null : Math.max(0, Number(body.perDay) || 0);
  if (body.intervalMinute !== undefined) ln.intervalMinute = body.intervalMinute === '' || body.intervalMinute == null ? null : Math.max(0, Number(body.intervalMinute) || 0);
  if (body.window !== undefined) ln.window = Array.isArray(body.window) && body.window.length === 2 ? body.window.map((v) => Math.max(0, Number(v) || 0)) : null;
  if (body.fallbackFirst !== undefined) ln.fallbackFirst = String(body.fallbackFirst);
  if (body.note !== undefined) ln.note = String(body.note);
  saveDB();
  return [200, { ok: true, line: ln, settings: withLineStats(db.settings) }];
});

route('POST', /^\/api\/lines\/([\w-]+)\/delete$/, async (m, req) => {
  const lines = lineList();
  if (lines.length <= 1) return [400, { error: '至少要留一条号线' }];
  const i = lines.findIndex((x) => x.id === m[1]);
  if (i < 0) return [404, { error: '没有这条号线' }];
  const [gone] = lines.splice(i, 1);
  // 绑在这条线上的助手退回「用默认号线」，免得指向一条已经不存在的号
  for (const a of (db.settings.assistants || [])) if (a.lineId === gone.id) a.lineId = '';
  logline(`[号线] 删除 ${gone.name}`);
  saveDB();
  return [200, { ok: true, settings: withLineStats(db.settings) }];
});

route('POST', /^\/api\/assistant$/, async (m, req) => {
  const body = await readBody(req);
  const text = String(body.text || '');
  let chips = [];
  let idle = [];
  let late = [];
  let lost = [];
  let stale = [];
  let following = null;
  let lostPositions = []; // 昨天走的人集中在哪个岗位（团队句里有半句，助手这边也要能点）
  let lostReasons = []; // 句子里「最多是「年龄不合适」」那半句也要能点（同一张名单）
  let hires = []; // 入职那半句的可点名单
  let iv = null; // 到面率那半句：没到的人也要能点开
  let yesterday = {}; // 句子的判断依据，前端拿它决定哪半句包成链接
  let rangeLabel = '昨天'; // 这句话说的是哪一段（「昨天」还是「近 7 天」）
  let note = ''; // 历史不够长时要说清楚，不能拿 7 天冒充 30 天
  let stuck = []; // 卡住的对话（他等我们 / 我们等他），助手和今日跟进页共用
  // 先看问的是哪一段：「这周怎么样」和「昨天怎么样」是同一个问题、不同口径
  const rng = rangeOf(text);
  // 不接大模型：给出可解释的本地应答
  const s = db.settings;
  const q = queueSummary();
  let reply = '';
  if (/我们组|组里|团队|组员|同事们/.test(text)) {
    const b = teamBriefFor(rng);
    reply = b.text;
    late = b.late || [];
    chips = (b.todo || []).filter((x) => x.kind !== 'overdue');
    idle = b.idle || [];
    lost = b.lost || [];
    stale = b.stale || [];
    following = b.following || null; // 「组里 N 个在跟」也要能在助手这儿点开
    lostPositions = b.lostPositions || [];
    lostReasons = b.lostReasons || [];
    hires = b.hires || [];
    iv = b.iv || null;
    yesterday = b.yesterday || {};
    rangeLabel = b.rangeLabel || '昨天';
    note = b.note || '';
    if (late.length) reply += '\n还没确认的：' + late.map((x) => `${x.name}（${mdhm(x.at)} 的面试，${lateWords(x.minutesLate)}）`).join('、') + '。';
    if (chips.length) reply += '\n先去处理：' + chips.map((x) => `${x.name}（今天面试）`).join('、') + '。';
    if (lost.length) reply += `\n${rangeLabel}走的：` + lost.map((x) => `${x.name}（${x.reason}）`).join('、') + '。';
  } else if (/昨天|前天|今天|日报|汇报|进展|做得怎么样|干了什么|这周|本周|一周|近\s*7\s*天|近\s*30\s*天|这个月|本月/.test(text)) {
    // 日报只有一处算法（briefFor），助手读同一份，不另算一套
    const b = briefFor(rng);
    reply = b.text;
    late = b.late || [];
    chips = (b.todo || []).filter((x) => x.kind !== 'overdue');
    lostReasons = b.lostReasons || [];
    hires = b.hires || [];
    iv = b.iv || null;
    yesterday = b.yesterday || {};
    rangeLabel = b.rangeLabel || '昨天';
    note = b.note || '';
    if (late.length) reply += '\n还没确认的：' + late.map((x) => `${x.name}（${mdhm(x.at)} 的面试，${lateWords(x.minutesLate)}）`).join('、') + '。';
    if (chips.length) {
      reply += '\n先去处理：' + chips.map((x) => `${x.name}（今天面试）`).join('、') + '。';
    }
  } else if (/卡住|卡在|没人接|没回音|没回我|断了/.test(text)) {
    const sk = stuckQueue();
    stuck = sk.list;
    if (!sk.total) {
      reply = '现在没有卡住的对话：该回的回了，该等的在等。';
    } else {
      const nr = sk.list.filter((x) => x.kind === 'no-reply');
      const mn = sk.list.filter((x) => x.kind === 'monologue');
      const bits = [];
      if (nr.length) bits.push(`${nr.length} 个人最后一句还没人接`);
      if (mn.length) bits.push(`${mn.length} 个是我们连发几条没回音`);
      reply = `有 ${sk.total} 段对话卡住了：${bits.join('，')}。` +
        '\n' + sk.list.map((x) => `${x.name}（${x.stage}）：${x.why}，最后一句「${x.lastText}」`).join('\n');
    }
    } else if (/风控|封号|限流|风险|安全/.test(text)) {
      const rk = riskScan();
      let reply;
      if (!rk.items.length) {
        reply = `账号这边目前没有异常信号：今天打了 ${rk.used} / ${rk.cap} 条，回复率和话术重复度都在正常范围。`;
      } else {
        reply = `有 ${rk.items.length} 个信号需要看一眼：`
          + rk.items.map((x) => `\n${x.title}——${x.why}`).join('')
          + `\n${rk.items.map((x) => x.advice).join(' ')}`;
      }
      return [200, { reply }];
  } else if (/今天|还剩|几件|多少/.test(text)) {
    reply = `今天还有 ${q.work} 件要跟进：平台线索 ${q.platform} 条、岗位绑定 ${q.bind} 条。已经做了 ${q.done} 条。估计还要 ${q.minutes} 分钟。`;
  } else if (/岗位|招什么/.test(text)) {
    reply = '现在在招的岗位：\n' + db.positions.filter(p => p.status === '招聘中').map(p => `· ${p.title}｜${p.city}｜${p.salary}｜已入职 ${p.onboarded}/${p.headcount}`).join('\n');
  } else if (/设置|话术|上限/.test(text)) {
    reply = `当前：每天最多招呼 ${s.caps.bossGreetPerDay} 次、打电话 ${s.caps.callPerDay} 个，微信每天最多加 ${s.caps.wechatPerDay} 个、每 ${s.caps.wechatIntervalMinute} 分钟一个。自动回复${s.auto.reply ? '已开启' : '已关闭'}。`;
  } else if (/微信/.test(text)) {
    reply = '这个账号还没分配微信号，陌生人加你微信时 AI 不会自动接待。需要的话找管理员在后台分配。';
  } else {
    reply = '我可以帮你看：今天还剩多少活、在招的岗位、自动招人的设置、微信额度。你想先看哪个？';
  }
  if (note) reply += `\n（${note}）`;
  return [200, { reply, hires, iv, todo: chips, idle, lost, late, stale, following, lostPositions, lostReasons, yesterday, rangeLabel, note, stuck }];
});

/* ---------------- 知识库：招聘地点 + 问答知识 ---------------- */

const SITE_FIELDS = ['name', 'district', 'address', 'interviewAddr', 'owner', 'phone', 'headcount', 'salary', 'shift', 'age', 'dorm', 'hiring', 'note'];

const SITE_ALIAS = {
  name: ['站点名称', '站点名', '站点', '地点名称', '门店名称', '门店', '名称'],
  district: ['所在区', '行政区', '区县', '区域', '区'],
  city: ['城市', '所在市'],
  address: ['详细地址', '工作地址', '站点地址', '具体地址', '地址'],
  interviewAddr: ['面试地址', '面试地点', '报到地址', '面试', '报到'],
  owner: ['站长姓名', '站长名字', '站长', '负责人', '联系人', '对接人', '站长/负责人'],
  phone: ['站长电话', '负责人电话', '联系电话', '联系方式', '手机号', '电话', '手机'],
  headcount: ['需求人数', '招聘人数', '缺口数', '人数'],
  salary: ['薪资待遇', '薪资', '薪酬', '工资', '待遇', '时薪'],
  shift: ['班次工时', '班次', '工时', '班段'],
  age: ['年龄要求', '年龄'],
  dorm: ['住宿', '宿舍'],
  hiring: ['是否在招', '是否招聘', '招聘状态', '状态'],
  note: ['内部备注', '备注', '说明'],
};

function normKey(s) {
  const t = String(s || '').replace(/\s+/g, '');
  if (!t) return null;
  const fields = Object.keys(SITE_ALIAS);
  // 先精确命中，避免「站长电话」被「站长」抢走
  for (const field of fields) if (SITE_ALIAS[field].some(a => t === a)) return field;
  // 再按别名长度从长到短做包含匹配
  const cands = [];
  for (const field of fields) for (const a of SITE_ALIAS[field]) if (t.includes(a)) cands.push({ field, len: a.length });
  if (!cands.length) return null;
  cands.sort((x, y) => y.len - x.len);
  return cands[0].field;
}

function parseHiring(v) {
  const t = String(v || '').trim();
  if (!t) return true;
  if (/停招|暂停|关停|已满|否|不招|停|0/.test(t)) return false;
  return true;
}

function splitRow(line) {
  if (line.includes('\t')) return line.split('\t').map(x => x.trim());
  if (line.includes('|')) return line.split('|').map(x => x.trim());
  if (line.includes(',')) return line.split(',').map(x => x.trim());
  if (/\s{2,}/.test(line)) return line.split(/\s{2,}/).map(x => x.trim());
  return line.split(/\s+/).map(x => x.trim());
}

function importSites(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return { rows: [], skipped: 0, total: 0 };
  let order = SITE_FIELDS.slice();
  let start = 0;
  const head = splitRow(lines[0]);
  const mapped = head.map(normKey);
  if (mapped.filter(Boolean).length >= 3) { order = mapped; start = 1; }
  const rows = [];
  let skipped = 0;
  for (let i = start; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    const row = {};
    order.forEach((field, idx) => { if (field) row[field] = cells[idx] || ''; });
    if (!row.name) { skipped++; continue; }
    row.id = 's' + Date.now().toString(36) + i;
    row.city = row.city || '深圳';
    row.district = row.district || '';
    row.headcount = Number(String(row.headcount || '').replace(/[^\d]/g, '')) || 0;
    row.hiring = parseHiring(row.hiring);
    row.confirmedAt = nowISO();
    row.imported = true;
    rows.push(row);
  }
  return { rows, skipped, total: lines.length - start };
}

/* 拆条：只认资料里写清楚的。加班费、发薪日、食堂餐补、识字、产线排班不单独生题。 */
const QA_RULES = [
  { q: '每小时多少钱？', test: (s) => /(时薪|小时工资|小时工|每小时|一个小时|一小时)/.test(s) && /\d/.test(s) },
  { q: '工资由谁发？', test: (s) => /(公司|工厂|厂方|厂里|劳务|雇主|人力|单位)/.test(s) && /(发工资|发放工资|结算工资|代发|由谁发)/.test(s) },
  { q: '包吃吗？', test: (s) => /(包吃|包餐|免费供餐|吃饭不要钱|吃饭不收钱|餐费自理|吃饭自费|伙食自理|伙食免费)/.test(s) },
  { q: '对学历有什么要求？', test: (s) => !(/识字/.test(s) && !/(学历|文凭|初中|高中|中专|大专|本科|研究生|小学)/.test(s)) && /(学历|文凭|初中|高中|中专|大专|本科|研究生)/.test(s) },
  { q: '是流水线工作吗？', test: (s) => /(流水线|流水作业|装配线)/.test(s) },
  { q: '住宿当天能安排吗？', test: (s) => /(当天能住|入职当天|当天安排住宿|住宿当天)/.test(s) },
  { q: '什么时候能住宿？', test: (s) => /(什么时候.*住|入住时间|安排住宿)/.test(s) && !/(当天能住|入职当天|当天安排住宿|住宿当天)/.test(s) },
  { q: '周末休息吗？', test: (s) => /(周末休息|周末上班|双休|月休|周末不休)/.test(s) },
  { q: '要会什么技能？', test: (s) => !(/培训/.test(s) && !/(会开|会用|需要会|要会|识字|会操作)/.test(s)) && /(会开|会用|需要会|要会|识字|会操作)/.test(s) },
  { q: '在哪上班？', test: (s) => /(在哪上班|工作地点|上班地址)/.test(s) },
  { q: '在哪面试？', test: (s) => /(在哪面试|面试地址|面试地点)/.test(s) },
];

function parseQA(text) {
  const raw = String(text || '');
  const lines = raw.split(/\r?\n/).map(l => l.trim());
  const items = [];
  const seen = new Set();
  const push = (q, a) => {
    const qq = String(q || '').replace(/^[\s·\-\d.]*/, '').trim();
    const aa = String(a || '').trim();
    if (!qq || aa.length < 4) return;
    const key = qq.replace(/[\s，。！？?、]/g, '');
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ q: qq, a: aa, source: '粘贴的资料 · ' + db.day });
  };

  // 1) 显式的「问：/答：」成对
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(?:问|问题)\s*[:：]\s*(.+)$/);
    if (!m) continue;
    const ans = [];
    for (let j = i + 1; j < lines.length; j++) {
      const am = lines[j].match(/^(?:答|答案)\s*[:：]\s*(.+)$/);
      if (am) { ans.push(am[1]); } else if (lines[j] === '') break; else if (/^(?:问|问题)\s*[:：]/.test(lines[j])) break; else ans.push(lines[j]);
    }
    push(m[1], ans.join(' '));
  }

  // 2) 「xxx？」独立成行，下一行起是答案
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!/[?？]\s*$/.test(l) || /^(?:问|问题)\s*[:：]/.test(l)) continue;
    const ans = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j] === '' || /[?？]\s*$/.test(lines[j]) || /^(?:问|问题)\s*[:：]/.test(lines[j])) break;
      ans.push(lines[j]);
      if (ans.length >= 3) break;
    }
    push(l.replace(/[?？]\s*$/, ''), ans.join(' '));
  }

  // 3) 剩下的句子：命中关键词才生成问题（只认明确信息）
  if (!items.length) {
    const sentences = raw.split(/[。；\n]+/).map(s => s.trim()).filter(s => s.length >= 6);
    for (const s of sentences) {
      const rule = QA_RULES.find((r) => r.test(s));
      if (!rule) continue;
      push(rule.q, s);
    }
  }
  const itemsOut = items.slice(0, 60);
  return itemsOut.length ? { items: itemsOut } : { items: [], empty: '原文中暂无可提取的知识条目' };
}

/* ------------------ AI 推地点：招聘地址 ∩ 岗位（含分组整组绑定） ------------------ */
// 一个招聘地点能推给哪些岗位 = 地点自己绑的 ∪ 它所属分组整组绑的。
// 这是「AI 推地点」唯一的取数口径：聊天设置预览、试聊、真实托管回复都走这里，
// 免得三处各写一套，改一处漏两处。
function siteGroupOf(name) {
  const groups = (db.knowledge && db.knowledge.groups) || [];
  return groups.find((g) => g.name === (name || '未分组')) || null;
}

// 给一组岗位 id，返回这些岗位现在能推的招聘地点（只算在招的）
function placesForPosIds(posIds) {
  const want = new Set((posIds || []).map(String).filter(Boolean));
  const out = [];
  const skipped = [];
  for (const s of ((db.knowledge && db.knowledge.sites) || [])) {
    const g = siteGroupOf(s.group);
    const own = (s.posIds || []).map(String).filter((x) => want.has(x));
    const grp = ((g && g.posIds) || []).map(String).filter((x) => want.has(x));
    if (!own.length && !grp.length) continue;
    const row = {
      id: s.id, name: s.name, city: s.city || '', district: s.district || '',
      address: s.address || '', interviewAddr: s.interviewAddr || '',
      owner: s.owner || '', phone: s.phone || '',
      salary: s.salary || '', shift: s.shift || '', dorm: s.dorm || '',
      group: s.group || '未分组', hiring: s.hiring !== false,
      confirmedAt: s.confirmedAt || '',
      // via 说明这条地点是怎么被带进来的：site = 地点自己绑了这个岗位，group = 分组整组绑的
      via: own.length ? 'site' : 'group',
      viaPosIds: own.length ? own : grp,
    };
    if (!row.hiring) { skipped.push(Object.assign({}, row, { reason: '不在招' })); continue; }
    out.push(row);
  }
  return { sites: out, skipped };
}

// 助手级并集：绑了岗位就按绑的算；没绑岗位退到「未识别来源时的兜底默认岗位」
function assistantPlaces(asst) {
  const bound = (asst && Array.isArray(asst.bindPositions)) ? asst.bindPositions.map(String).filter(Boolean) : [];
  const fb = String((((db.settings || {}).caps) || {}).fallbackDefaultPos || '');
  const posIds = bound.length ? bound : (fb ? [fb] : []);
  const source = bound.length ? 'bind' : (fb ? 'fallback' : 'none');
  const { sites, skipped } = placesForPosIds(posIds);
  const positions = db.positions
    .filter((p) => posIds.includes(p.id))
    .map((p) => ({ id: p.id, title: p.title || p.name || '' }));
  const groups = ((db.knowledge && db.knowledge.groups) || [])
    .filter((g) => (g.posIds || []).some((x) => posIds.includes(String(x))))
    .map((g) => ({ id: g.id, name: g.name, customer: g.customer || '', posIds: g.posIds || [] }));
  return { assistantId: (asst && asst.id) || '', source, posIds, positions, groups, sites, skipped, count: sites.length };
}

// 聊天设置里预览「这个助手到底能推哪些地点」——和托管回复读同一份
route('GET', /^\/api\/assistants\/([\w-]+)\/places$/, (m) => {
  const a = (db.settings.assistants || []).find((x) => x.id === m[1]);
  if (!a) return [404, { error: '没有这个助手' }];
  return assistantPlaces(a);
});

route('GET', /^\/api\/knowledge$/, () => {
  const k = db.knowledge || { sites: [], qa: [] };
  return {
    sites: k.sites,
    qa: k.qa,
    // 分组：整组绑岗位，组下的地点跟着能推（原版就是分组级绑定，站点只是组里的一个地址）
    groups: k.groups || [],
    // §64 招聘地址 ↔ 组织架构：地点可以指定「归属站点」（部门表里的两级部门），人员、大区汇总和地点用同一套组织架构
    depts: deptList(),
    stats: {
      sites: k.sites.length,
      hiring: k.sites.filter(s => s.hiring).length,
      qa: k.qa.length,
      enabled: k.qa.filter(x => x.enabled).length,
      hits: k.qa.reduce((n, x) => n + (x.hits || 0), 0),
    },
    gaps: gapRows(30),
    clusters: gapClusters(gapRows(30)),
    // 三层归属：原版知识库分「公司 / 团队 / 我的」三层，一个人能看全、但知道哪条是谁的
    layers: KN_LAYER_META.map((L) => ({
      ...L,
      count: k.qa.filter((x) => qaLayer(x) === L.key).length,
      enabled: k.qa.filter((x) => qaLayer(x) === L.key && x.enabled !== false).length,
      hits: k.qa.filter((x) => qaLayer(x) === L.key).reduce((n, x) => n + (x.hits || 0), 0),
    })),
    // 我的岗位沉淀：按岗位数问答。原版这里还会带「停招·已删 1 个」
    sediment: sedimentRows(),
    // 知识库按「库」为单位（§57）：原版左侧列 公司/团队/我的 三层，每层下挂若干「库」，点进去看条目。
    // 复刻把库做成真实体（db.knowledge.libs），问答带 libId；老数据已经迁到各层默认库里。
    libs: ((k.libs || [])).map((l) => {
      const rows = k.qa.filter((x) => (x.libId || '') === l.id);
      return { ...l, count: rows.length, enabled: rows.filter((x) => x.enabled !== false).length, hits: rows.reduce((n, x) => n + (x.hits || 0), 0) };
    }),
    // 首页「最近更新」：按更新时间倒序，带谁加的、挂在哪个岗位（原版这一块写「yibaijia001 新增「…」」）
    recent: k.qa.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 8).map((x) => ({
      id: x.id, q: x.q, by: String(x.source || '').split('·').pop().trim() || '—',
      positionId: x.positionId || '', at: x.updatedAt || '',
    })),
    // 左侧「同事 N 人」：原版知识库左栏底部有这个数
    team: { members: (db.members || []).length },
    // 问答挂岗位用：编辑器与卡片上的「挂到哪个岗位」读这里，只列还在的岗位
    positions: (db.positions || []).map((p) => ({ id: p.id, title: p.title, status: p.status || '' })),
  };
});

// 知识库三层：公司 / 团队 / 我的。原版是全公司一份公司库、组里一份团队库、自己一份个人库；
// 复刻就把归属做成 qa.layer 一个字段，页面按层分组、能单条挪层。
const KN_LAYER_META = [
  { key: 'company', label: '公司知识库', hint: '全公司通用，谁都能看' },
  { key: 'team', label: '团队知识库', hint: '这个组的人一起用' },
  { key: 'mine', label: '我的知识库', hint: '只有你自己在用' },
];
const KN_LAYER_KEYS = KN_LAYER_META.map((x) => x.key);
const qaLayer = (x) => (x && KN_LAYER_KEYS.includes(x.layer) ? x.layer : 'mine');
// 「库」：一条问答属于某一层的某个库；没指定就落这一层的第一个库（迁移后每层都有一个默认库）
function knLibOf(id) { return (((db.knowledge || {}).libs) || []).find((l) => l.id === String(id || '')) || null; }
function knDefaultLib(layer) { return (((db.knowledge || {}).libs) || []).find((l) => l.layer === layer) || null; }
// 问答挂到哪个岗位：只认还在的岗位，其他当没挂（删岗位后不会留下悬空绑定）
function qaPosId(v) {
  const id = String(v || '');
  if (!id) return '';
  return (db.positions || []).some((p) => p.id === id) ? id : '';
}
// 我的岗位沉淀：岗位上沉下来多少条问答；已删岗位也要能看到（原版是「停招·已删 1 个」）
function sedimentRows() {
  const qa = (db.knowledge && db.knowledge.qa) || [];
  const rows = (db.positions || []).map((p) => ({
    id: p.id, title: p.title, status: p.status || '', hiring: p.status === '招聘中',
    qa: qa.filter((x) => x.positionId === p.id).length,
    updatedAt: qa.filter((x) => x.positionId === p.id).reduce((t, x) => {
      const at = [x.updatedAt, x.sedimentAt, x.lastHitAt].filter(Boolean).sort().pop() || '';
      return at > t ? at : t;
    }, ''),
  }));
  const hiring = rows.filter((r) => r.hiring).length;
  const stopped = rows.filter((r) => !r.hiring).length;
  const orphan = qa.filter((x) => x.positionId && !(db.positions || []).some((p) => p.id === x.positionId)).length;
  return { rows, hiring, stopped, orphan, total: qa.filter((x) => x.positionId).length };
}

// 知识缺口：AI 没答上来的问题（按问过几次排）。这里不做「自动编答案」，
// 只把问题按次数沉下来——补什么、怎么补，得人来定。
route('GET', /^\/api\/knowledge\/gaps$/, (m, req, url) => {
  const days = Math.max(1, Math.min(90, Number(url.searchParams.get('days')) || 30));
  const rows = gapRows(days);
  return {
    days,
    total: rows.length,
    asked: rows.reduce((n, r) => n + (r.count || 0), 0),
    recentAsked: rows.reduce((n, r) => n + (r.recent || 0), 0),
    gaps: rows,
    // 相似问法并成组：不并的话，同一件事会以 6 张卡的形式各占一行，补起来还得读 6 遍
    clusters: gapClusters(rows),
  };
});

// AI 回复被人工「纠正」：把这句话连同改法沉成一条待补缺口。
// 原来的路径只有「AI 自己没答上」才记缺口，人看出来答错却没有地方落笔。
route('POST', /^\/api\/knowledge\/review$/, async (m, req) => {
  const body = await readBody(req);
  const said = String(body.said || '').trim().slice(0, 300);
  if (!said) return [400, { error: '这条回复是空的' }];
  const c = (db.candidates || []).find((x) => x.id === String(body.candidateId || ''));
  const p = c ? positionOf(c.positionId) : null;
  const note = String(body.note || '').trim().slice(0, 200);
  let g = noteGap(said, c, p);
  if (!g) {
    // 不像「问题」的句子（比如一句说错的待遇）也要能落下来，单独给一个 key 前缀
    const key = 'fix:' + gapKey(said).slice(0, 12);
    const list = gapStore();
    g = list.find((x) => x.key === key && !x.resolved);
    if (!g) {
      g = { key, question: said.slice(0, 40), count: 0, firstAt: nowISO(), lastAt: nowISO(), pid: p ? p.id : '', samples: [], dismissed: false, kind: 'reply' };
      list.push(g);
    }
    g.count = (g.count || 0) + 1;
    g.lastAt = nowISO();
    g.samples = [{ q: said.slice(0, 60), at: nowISO(), candidateId: c ? c.id : '', name: c ? c.name : '' }].concat(g.samples || []).slice(0, 5);
  }
  if (note) {
    if (!Array.isArray(g.fixes)) g.fixes = [];
    g.fixes.unshift({ at: nowISO(), by: actorName(), note, said: said.slice(0, 80) });
    g.fixes = g.fixes.slice(0, 5);
  }
  saveDB();
  logline('[纠正] ' + (c ? c.name : '候选人') + ' 的 AI 回复被标了：' + said.slice(0, 30));
  return { ok: true, key: g.key, open: gapsOpen().length };
});

route('POST', /^\/api\/knowledge\/gaps$/, async (m, req) => {
  const body = await readBody(req);
  const g = gapStore().find((x) => x.key === String(body.key || '') && !x.resolved);
  if (!g) return [404, { error: '这条缺口已经不在了' }];
  if (body.action === 'dismiss') { g.dismissed = true; g.dismissedAt = nowISO(); }
  else if (body.action === 'reopen') { g.dismissed = false; }
  else return [400, { error: '不认识的动作' }];
  saveDB();
  return { ok: true, open: gapsOpen().length };
});

// 某一条问答被 AI 引用过的历史：谁、什么时候、问的什么
route('GET', /^\/api\/knowledge\/hits$/, (m, req, url) => {
  const kind = url.searchParams.get('kind') || '';
  const id = url.searchParams.get('id') || '';
  const q = url.searchParams.get('q') || '';
  const pid = url.searchParams.get('pid') || '';
  const same = (r) => {
    if (!r) return false;
    if (kind && r.kind !== kind) return false;
    if (q && r.q !== q) return false;
    if (id && r.id !== id) return false;
    // 同一句问题在不同岗位下是不同的答案，岗位问答要按岗位分开看
    if (pid && r.positionId !== pid) return false;
    return true;
  };
  const items = (db.messages || [])
    .filter((x) => x && x.qaRef && same(x.qaRef))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, 50)
    .map((x) => {
      const c = candidateOf(x.candidateId);
      return {
        at: x.at,
        candidateId: x.candidateId,
        name: c ? c.name : '—',
        positionId: c ? c.positionId : null,
        positionTitle: c ? c.positionTitle : '',
        q: x.qaRef.q,
        kind: x.qaRef.kind,
        text: String(x.text || '').slice(0, 80),
      };
    });
  return { ok: true, count: items.length, items, keep: MSG_KEEP, archived: Object.values(db.trimmed || {}).reduce((n, t) => n + (t.msgs || 0), 0) };
});

// 分组实体：按名字取，没有就建一个（站点保存时顺手调用，省得前端先建组再存地址）
function ensureGroup(name) {
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [], groups: [] });
  if (!Array.isArray(k.groups)) k.groups = [];
  const n = String(name || '').trim() || '未分组';
  let g = k.groups.find((x) => x.name === n);
  if (!g) {
    g = { id: 'g' + Date.now().toString(36), name: n, customer: '', posIds: [], note: '' };
    k.groups.push(g);
  }
  return g;
}

route('POST', /^\/api\/knowledge\/group\/save$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [], groups: [] });
  if (!Array.isArray(k.groups)) k.groups = [];
  const name = String(body.name || '').trim();
  if (!name) return [400, { error: '分组要有个名字' }];
  let g = body.id ? k.groups.find((x) => x.id === body.id) : null;
  if (k.groups.some((x) => x.name === name && (!g || x.id !== g.id))) return [400, { error: `已经有叫「${name}」的分组了` }];
  const created = !g;
  if (created) {
    g = { id: 'g' + Date.now().toString(36), name, customer: '', posIds: [], note: '' };
    k.groups.push(g);
  }
  const oldName = g.name;
  g.name = name;
  if (body.customer !== undefined) g.customer = String(body.customer || '');
  if (Array.isArray(body.posIds)) g.posIds = body.posIds.map(String).filter(Boolean);
  if (body.note !== undefined) g.note = String(body.note || '');
  // 组名改了，底下的地址跟着改名——不然地址还挂在旧名字上，筛选和推送都会漏
  if (oldName && oldName !== name) {
    (k.sites || []).forEach((s) => { if ((s.group || '未分组') === oldName) s.group = name; });
  }
  logline(`[知识库] ${created ? '新建' : '更新'}招聘地址分组「${g.name}」（绑 ${(g.posIds || []).length} 个岗位）`);
  saveDB();
  return { ok: true, group: g, groups: k.groups };
});

route('POST', /^\/api\/knowledge\/group\/delete$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [], groups: [] });
  const groups = k.groups || [];
  const i = groups.findIndex((x) => x.id === body.id);
  if (i < 0) return [404, { error: '没有这个分组' }];
  if (groups.length <= 1) return [400, { error: '至少要留一个分组' }];
  const [gone] = groups.splice(i, 1);
  // 组删了地址不能跟着没：统一落到「未分组」，人再去改
  (k.sites || []).forEach((s) => { if ((s.group || '未分组') === gone.name) s.group = '未分组'; });
  ensureGroup('未分组');
  logline(`[知识库] 删除分组「${gone.name}」，组下地点移到未分组`);
  saveDB();
  return { ok: true, groups: k.groups };
});

route('POST', /^\/api\/knowledge\/sites\/confirm-all$/, async (m, req) => {
  // 今日全部确认：把当前所有招聘地点的 confirmedAt 刷成现在
  const body = (await readBody(req)) || {};
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [] });
  const rows = (k.sites || []).filter((s) => !body.group || (s.group || '未分组') === body.group);
  const at = nowISO();
  rows.forEach((s) => { s.confirmedAt = at; });
  logline(`[知识库] 今日全部确认 ${rows.length} 个招聘地点`);
  saveDB();
  return { ok: true, count: rows.length };
});

route('POST', /^\/api\/knowledge\/site$/, async (m, req) => {
  const body = await readBody(req);
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [] });
  const input = body.site || {};
  if (input.id) {
    const i = k.sites.findIndex(s => s.id === input.id);
    if (i < 0) return [404, { error: '站点不存在' }];
    k.sites[i] = { ...k.sites[i], ...input, confirmedAt: nowISO() };
    ensureGroup(k.sites[i].group);
    logline(`[知识库] 更新站点 ${k.sites[i].name}`);
    saveDB();
    return { ok: true, site: k.sites[i] };
  }
  if (!String(input.name || '').trim()) return [400, { error: '先写站点名称' }];
  const site = { id: 's' + Date.now().toString(36), hiring: true, headcount: 0, group: '未分组', posIds: [], ...input, confirmedAt: nowISO() };
  k.sites.unshift(site);
  ensureGroup(site.group);
  logline(`[知识库] 新增站点 ${site.name}`);
  saveDB();
  return { ok: true, site };
});

route('POST', /^\/api\/knowledge\/site\/delete$/, async (m, req) => {
  const body = await readBody(req);
  const k = db.knowledge || { sites: [], qa: [] };
  const i = k.sites.findIndex(s => s.id === body.id);
  if (i < 0) return [404, { error: '站点不存在' }];
  const [gone] = k.sites.splice(i, 1);
  logline(`[知识库] 删除站点 ${gone.name}`);
  saveDB();
  return { ok: true };
});

route('POST', /^\/api\/knowledge\/import-sites$/, async (m, req) => {
  const body = await readBody(req);
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [] });
  const res = importSites(body.text);
  if (body.confirm) {
    k.sites = res.rows.concat(k.sites);
    logline(`[知识库] 导入招聘地点 ${res.rows.length} 条`);
    saveDB();
  }
  return { ok: true, rows: res.rows, skipped: res.skipped, total: res.total };
});

route('POST', /^\/api\/knowledge\/qa$/, async (m, req) => {
  const body = await readBody(req);
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [] });
  const input = body.item || body;
  if (input.id) {
    const i = k.qa.findIndex(x => x.id === input.id);
    if (i < 0) return [404, { error: '条目不存在' }];
    const flagged = (k.qa[i].flags || []).length;
    const patch = { ...input };
    if ('positionId' in patch) patch.positionId = qaPosId(patch.positionId);
    if ('libId' in patch) { const l = knLibOf(patch.libId); patch.libId = l ? l.id : ''; if (l) patch.layer = l.layer; }
    k.qa[i] = { ...k.qa[i], ...patch, flags: [], fixedAt: flagged ? nowISO() : k.qa[i].fixedAt || null, updatedAt: nowISO() };
    saveDB();
    return { ok: true, item: k.qa[i], cleared: flagged };
  }
  if (!String(input.q || '').trim() || !String(input.a || '').trim()) return [400, { error: '问题和答案都要有' }];
  const item = {
    id: 'k' + Date.now().toString(36), q: String(input.q).trim(), a: String(input.a).trim(),
    source: input.source || '手工添加 · ' + actorName(), enabled: input.enabled !== false, hits: 0, updatedAt: nowISO(),
    layer: KN_LAYER_KEYS.includes(input.layer) ? input.layer : 'mine',
    positionId: qaPosId(input.positionId),
    libId: '',
  };
  const libPick = knLibOf(input.libId);
  if (libPick) { item.libId = libPick.id; item.layer = libPick.layer; }
  else { const def = knDefaultLib(item.layer); item.libId = def ? def.id : ''; }
  k.qa.unshift(item);
  // 这条问答如果正好是某个「答不上来」的问题，缺口就此收口
  if (resolveGapByQuestion(item.q)) logline(`[知识库] 缺口已补：「${item.q}」`);
  // 一条答案要收掉它所有的问法：「月休几天」「一个月有几天假」跟「一个月休息几天」
  // 是同一个问题，只补其中一条、剩下几条还挂在列表上，等于没补。
  const alsoClose = resolveGapsSimilar(item.q);
  if (alsoClose) logline(`[知识库] 顺带收掉 ${alsoClose} 条相似问法`);

  logline(`[知识库] 新增问答「${item.q}」`);
  saveDB();
  return { ok: true, item };
});

// 一条问答换层（公司 ⇄ 团队 ⇄ 我的）：归属填错了要能改，不能只能删了重建
route('POST', /^\/api\/knowledge\/qa\/layer$/, async (m, req) => {
  const body = await readBody(req);
  const k = db.knowledge || { qa: [] };
  const item = k.qa.find((x) => x.id === String(body.id || ''));
  if (!item) return [404, { error: '这条问答不在了' }];
  if (!KN_LAYER_KEYS.includes(body.layer)) return [400, { error: '只能放公司 / 团队 / 我的这三层' }];
  item.layer = body.layer;
  item.updatedAt = nowISO();
  saveDB();
  const label = (KN_LAYER_META.find((x) => x.key === body.layer) || {}).label || body.layer;
  logline('[知识库] 「' + item.q.slice(0, 20) + '」挪到' + label);
  return { ok: true, item, layers: KN_LAYER_META.map((L) => ({ key: L.key, label: L.label, count: k.qa.filter((x) => qaLayer(x) === L.key).length })) };
});

// 新建 / 改名一个「库」（§57）。原版每层下能建多个库，条目归库；库是归属，不是权限。
route('POST', /^\/api\/knowledge\/lib\/save$/, async (m, req) => {
  const body = await readBody(req);
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [], libs: [] });
  if (!Array.isArray(k.libs)) k.libs = [];
  const name = String(body.name || '').trim().slice(0, 40);
  if (body.id) {
    const lib = k.libs.find((l) => l.id === String(body.id));
    if (!lib) return [404, { error: '这个库不在了' }];
    if (!name) return [400, { error: '库名不能是空的' }];
    lib.name = name;
    lib.updatedAt = nowISO();
    saveDB();
    logline('[知识库] 库改名：' + name);
    return { ok: true, lib };
  }
  if (!KN_LAYER_KEYS.includes(body.layer)) return [400, { error: '新建库要说是哪一层（公司 / 团队 / 我的）' }];
  if (!name) return [400, { error: '库名不能是空的' }];
  if (k.libs.some((l) => l.layer === body.layer && l.name === name)) return [400, { error: '这一层已经有同名的库了' }];
  const lib = { id: 'lib' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, layer: body.layer, note: '', createdAt: nowISO() };
  k.libs.push(lib);
  saveDB();
  logline('[知识库] 新建库：' + name);
  return { ok: true, lib };
});

// 删库：库里有条目就不让删（先挪走或删条目），避免一条命令带走一堆答案。
route('POST', /^\/api\/knowledge\/lib\/delete$/, async (m, req) => {
  const body = await readBody(req);
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [], libs: [] });
  if (!Array.isArray(k.libs)) k.libs = [];
  const id = String(body.id || '');
  const i = k.libs.findIndex((l) => l.id === id);
  if (i < 0) return [404, { error: '这个库不在了' }];
  const n = k.qa.filter((x) => (x.libId || '') === id).length;
  if (n) return [400, { error: '这个库里还有 ' + n + ' 条问答，先把条目挪到别的库或删掉再删库' }];
  const lib = k.libs.splice(i, 1)[0];
  saveDB();
  logline('[知识库] 删掉空库：' + lib.name);
  return { ok: true, deleted: lib.id };
});

// 一条问答换挂的岗位（也可以取消挂靠）：岗位沉淀那一页靠这个字段算
route('POST', /^\/api\/knowledge\/qa\/position$/, async (m, req) => {
  const body = await readBody(req);
  const k = db.knowledge || { qa: [] };
  const item = k.qa.find((x) => x.id === String(body.id || ''));
  if (!item) return [404, { error: '这条问答不在了' }];
  const want = String(body.positionId || '');
  if (want && !(db.positions || []).some((p) => p.id === want)) return [400, { error: '岗位不在了，刷新一下再挂' }];
  item.positionId = want;
  item.updatedAt = nowISO();
  saveDB();
  const p = (db.positions || []).find((x) => x.id === want);
  logline('[知识库] 「' + item.q.slice(0, 20) + '」' + (p ? '挂到岗位「' + p.title.slice(0, 20) + '」' : '取消岗位挂靠'));
  return { ok: true, item, sediment: sedimentRows() };
});

// 缺口 → 写一条答案就收口：原版「写答案 / 去试聊 / 忽略」三选一，这是第一选。
// 写下去同时做三件事：建一条带层归属的问答、收掉这条缺口、顺带收掉相似问法。
route('POST', /^\/api\/knowledge\/gaps\/answer$/, async (m, req) => {
  const body = await readBody(req);
  const key = String(body.key || '');
  const a = String(body.a || '').trim();
  if (!a) return [400, { error: '答案不能为空——写一句能直接回候选人的话' }];
  const g = gapStore().find((x) => x.key === key && !x.resolved);
  if (!g) return [404, { error: '这条缺口已经不在了' }];
  const k = (db.knowledge = db.knowledge || { sites: [], qa: [] });
  const layer = KN_LAYER_KEYS.includes(body.layer) ? body.layer : 'mine';
  const q = String(body.q || g.question || '').trim().slice(0, 120);
  const item = {
    id: 'k' + Date.now().toString(36), q, a: a.slice(0, 600),
    source: '补自知识缺口 · ' + actorName(), enabled: true, hits: 0, updatedAt: nowISO(), layer,
    // 自动挂靠：缺口是在哪个岗位的聊天里没答上来的，补出来的答案就归那个岗位
    positionId: qaPosId(body.positionId || g.pid),
  };
  k.qa.unshift(item);
  g.resolved = true;
  g.resolvedAt = nowISO();
  g.answeredBy = actorName();
  g.answerId = item.id;
  const also = resolveGapsSimilar(q);
  logline('[知识库] 缺口已补（' + (KN_LAYER_META.find((x) => x.key === layer) || {}).label + '）：「' + q.slice(0, 30) + '」');
  saveDB();
  return { ok: true, item, closedSimilar: also || 0, open: gapsOpen().length, layers: KN_LAYER_META.map((L) => ({ key: L.key, label: L.label, count: k.qa.filter((x) => qaLayer(x) === L.key).length })) };
});

route('POST', /^\/api\/knowledge\/qa\/toggle$/, async (m, req) => {
  const body = await readBody(req);
  const k = db.knowledge || { sites: [], qa: [] };
  const it = k.qa.find(x => x.id === body.id);
  if (!it) return [404, { error: '条目不存在' }];
  it.enabled = body.enabled == null ? !it.enabled : !!body.enabled;
  it.updatedAt = nowISO();
  saveDB();
  return { ok: true, item: it };
});

route('POST', /^\/api\/knowledge\/qa\/skip-unused$/, async (m, req) => {
  const k = db.knowledge || { sites: [], qa: [] };
  const body = await readBody(req);
  // 只动「还在被引用、但一次都没被 AI 用过」的条目；已经跳过的不重复处理
  const targets = k.qa.filter((x) => x.enabled !== false && !(x.hits > 0) && !x.lastHitAt);
  if (body && body.dryRun) {
    return { ok: true, dryRun: true, count: targets.length, ids: targets.map((x) => x.id) };
  }
  const at = nowISO();
  targets.forEach((x) => { x.enabled = false; x.updatedAt = at; x.skippedBy = 'unused'; });
  if (targets.length) saveDB();
  return { ok: true, count: targets.length, ids: targets.map((x) => x.id), qa: k.qa };
});

// 翻看归档：从 data/archive/*.jsonl 里把某个人的老记录捞回来（只读）
route('GET', /^\/api\/archive$/, (m, req, url) => {
  const cid = url.searchParams.get('candidateId') || '';
  const kind = url.searchParams.get('kind') === 'followups' ? 'followups' : 'messages';
  if (!cid) return [400, { error: '要看谁的归档？' }];
  let files = [];
  try {
    files = fs.readdirSync(ARCHIVE_DIR).filter((f) => f.endsWith('.jsonl')).sort().reverse();
  } catch {
    files = [];
  }
  const rows = [];
  let total = 0;
  for (const f of files) {
    let text = '';
    try { text = fs.readFileSync(path.join(ARCHIVE_DIR, f), 'utf8'); } catch { continue; }
    text.split('\n').forEach((ln) => {
      if (!ln.trim()) return;
      let r;
      try { r = JSON.parse(ln); } catch { return; }
      if (!r || r.candidateId !== cid) return;
      const k = r.kind === 'followups' ? 'followups' : 'messages';
      if (k !== kind) return;
      total += 1;
      rows.push(r);
    });
  }
  rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const limit = Math.min(200, Number(url.searchParams.get('limit') || 60) || 60);
  return {
    ok: true,
    candidateId: cid,
    kind,
    total,
    months: files.map((f) => f.replace(/\.jsonl$/, '')),
    items: rows.slice(0, limit),
  };
});

route('POST', /^\/api\/knowledge\/qa\/flag$/, async (m, req) => {
  const body = await readBody(req);
  const kind = body.kind === 'position' ? 'position' : 'knowledge';
  const q = String(body.q || '').trim();
  let it = null;
  if (kind === 'position') {
    const p = positionOf(body.pid);
    if (!p) return [404, { error: '岗位不存在' }];
    it = (p.questions || []).find((x) => x.q === q) || null;
  } else {
    const k = db.knowledge || { qa: [] };
    it = k.qa.find((x) => x.id === body.id) || k.qa.find((x) => x.q === q) || null;
  }
  if (!it) return [404, { error: '这条问答找不到了' }];
  const at = nowISO();
  if (body.clear) {
    it.flags = [];
    it.fixedAt = at;
  } else {
    it.flags = [{ at, by: actorName(), candidateId: body.candidateId || null, answer: String(it.a || '').slice(0, 80) },
      ...(it.flags || [])].slice(0, 20);
    it.lastFlagAt = at;
  }
  saveDB();
  if (!body.clear) logline(`[知识库] 有人标「答得不好」：${q}`);
  return { ok: true, flags: (it.flags || []).length, item: it };
});

route('POST', /^\/api\/knowledge\/qa\/delete$/, async (m, req) => {
  const body = await readBody(req);
  const k = db.knowledge || { sites: [], qa: [] };
  const i = k.qa.findIndex(x => x.id === body.id);
  if (i < 0) return [404, { error: '条目不存在' }];
  k.qa.splice(i, 1);
  saveDB();
  return { ok: true };
});

route('POST', /^\/api\/knowledge\/parse$/, async (m, req) => {
  const body = await readBody(req);
  return { ok: true, ...parseQA(body.text) };
});

function queueSummary() {
  const { distinct, done } = todayQueue();
  return {
    work: distinct.length,
    platform: distinct.filter(t => t.group === '平台线索').length,
    bind: distinct.filter(t => t.group === '岗位绑定').length,
    done: done.length,
    minutes: Math.max(1, Math.round(distinct.length * TOTAL_EST_MIN)),
  };
}

// ---------- 自动招人（托管） / 一键开启 / 招聘模板 ----------

const SKIP_REASON = {
  already: '已托管',
  archived: '岗位已暂停',
  quota: '名额已满',
  noPlans: '还没配过计划',
  risk: '平台说这个账号被风控了',
  intercept: '页面落在了平台的拦截页',
  greeted: '本轮已招呼过这个人',
  offline: '候选人此刻不在线',
  continueChat: '平台按钮已是「继续沟通」',
  platformReject: '平台拒绝了这次招呼',
  privacy: '简历隐私设置',
  parse: '岗位解析失败',
  detail: '解析详情失败',
  store: '落库失败',
  storePending: '落库未确认',
};

/** 招呼分发跳过原因字典（对齐招乎 dispatch · 本机只展示不解闸） */
const DISPATCH_SKIP_HINTS = [
  { key: 'intercept', text: '页面落在了平台的拦截页' },
  { key: 'greeted', text: '本轮已招呼过这个人' },
  { key: 'offline', text: '候选人此刻不在线' },
  { key: 'notInList', text: '此刻列表上没有这个人' },
  { key: 'inList', text: '此刻列表上对上' },
  { key: 'continueChat', text: '平台按钮已是「继续沟通」' },
  { key: 'platformReject', text: '平台拒绝了这次招呼' },
  { key: 'confirmBox', text: '平台摆框要人确认' },
  { key: 'privacy', text: '简历隐私设置' },
  { key: 'noResume', text: '会话简历没听到' },
  { key: 'noDetail', text: '简历详情没听到' },
  { key: 'noCard', text: '没听到候选人发来的交换卡' },
  { key: 'noPage', text: '没有分页条' },
  { key: 'pageMiss', text: '翻不到第' },
  { key: 'interested', text: '对我感兴趣第' },
  { key: 'talked', text: '沟通过' },
  { key: 'tokenAgain', text: '换了令牌又出现' },
  { key: 'noEditTitle', text: '编辑页缺少标题或职位描述' },
  { key: 'noEditStore', text: '编辑页没听到这个岗位的已存资料' },
  { key: 'noExtra', text: '不另发起' },
  { key: 'bulkOn', text: '批量开启' },
  { key: 'gold', text: '黄金展位' },
  { key: 'goldPro', text: '黄金展位pro' },
  { key: 'goldPro2', text: '黄金Pro' },
  { key: 'platCode', text: '平台码' },
  { key: 'platDrop', text: '平台没收下' },
  { key: 'platDropMsg', text: '平台没收下这条' },
  { key: 'platDropCard', text: '平台没收下职位卡' },
  { key: 'platCharge', text: '平台要扣沟通权益' },
  { key: 'platConfirm', text: '平台要人确认' },
  { key: 'drvUnsupported', text: '驱动暂不支持' },
  { key: 'drvReadonly', text: '驱动只读招聘中、已关闭或审核中的职位' },
  { key: 'missPos', text: '缺少岗位号' },
  { key: 'missSessPos', text: '缺少会话或岗位' },
  { key: 'missSessMsg', text: '缺少会话或消息' },
  { key: 'missToken', text: '缺少简历令牌' },
  { key: 'missTokenPos', text: '缺少简历令牌或岗位' },
  { key: 'talentPage', text: '人才推荐第' },
  { key: 'talentNo', text: '人才推荐平台说不' },
  { key: 'layerUnknown', text: '认不出的层' },
  { key: 'recogFail', text: '认不回' },
  { key: 'recogUnsure', text: '认不准' },
  { key: 'filterMiss', text: '筛选没拨上' },
  { key: 'promoPage', text: '推广列表第' },
  { key: 'promoAck', text: '推广列表应答' },
  { key: 'promoLocate', text: '推广列表这几行没交定位' },
  { key: 'promoMode', text: '推广模式' },
  { key: 'recSessChanged', text: '推荐会话已变化' },
  { key: 'recRowGone', text: '推荐列表里没有这一行' },
  { key: 'noNewGreet', text: '未读到新招呼会话记录' },
  { key: 'posStateUnknown', text: '未取得本次职位状态，请重新同步' },
  { key: 'appendUnknown', text: '无法确认岗位追加消息设置' },
  { key: 'pageMissPull', text: '页没拉到' },
  { key: 'pageBlocked', text: '页面被别的层挡住' },
  { key: 'pageNoSubmit', text: '页面没让提交' },
  { key: 'pageDecide', text: '页面上的框要人拿主意' },
  { key: 'pageLeftList', text: '页面已不在那张列表上' },
  { key: 'pageAckBad', text: '页应答读不懂' },
  { key: 'clickMiss', text: '一下没点' },
  { key: 'onlineChat', text: '在线沟通' },
  { key: 'acctChanged', text: '账号已变化' },
  { key: 'greetNoSess', text: '招呼成了但没拿到会话号' },
  { key: 'greetUnknown', text: '招呼结果未知' },
  { key: 'posTalked', text: '这个岗位沟通过他了' },
  { key: 'tokenNotInList', text: '这个简历令牌不在此刻的列表上' },
  { key: 'personGone', text: '这个人不在此刻的列表里了' },
  { key: 'faceMiss', text: '这个人的样子没记下' },
  { key: 'rowLocateMiss', text: '这一行的定位没记下' },
  { key: 'jobListPage', text: '职位列表第' },
  { key: 'jobTotalChanged', text: '职位总数未知或读取期间已变化，请重新同步' },
  { key: 'slashTalked', text: '/沟通过' },
  { key: 'slashPrivacy', text: '/简历隐私' },
  { key: 'slashNoPage', text: '/没有分页条' },
  { key: 'slashPlatCode', text: '/平台码' },
  { key: 'noBox', text: '没说是哪个框' },
  { key: 'listReload', text: '列表已重新拉过' },
  { key: 'closedId', text: '目标编号只用于已关闭或审核中的职位核对' },
];

function hostingStore() {
  const h = (db.hosting = db.hosting || { cap: 5, greetLine: 60, items: {} });
  h.items = h.items || {};
  // 招呼数按「天」清：配额是每日的，跨天必须归零。
  // 之前 used 只加不清，第二天早上所有岗位都显示「今日 35/35 打满」——面板在说谎。
  const today = dayKey();
  Object.keys(h.items).forEach((k) => {
    const it = h.items[k];
    if (it && it.usedDay !== today) { it.usedDay = today; it.used = 0; }
  });
  return h;
}


/* ------------------------------------------------------------------
   设置真正生效：人设 / 话术 / 上班时段 / 额度 / 人工接管
   ------------------------------------------------------------------ */
function cfgNum(v, d, min) {
  const n = Number(v);
  const lo = min == null ? 1 : min;
  return Number.isFinite(n) && n >= lo ? n : d;
}

function configNow() {
  const s = db.settings || {};
  const p = s.persona || {};
  const sc = s.script || {};
  const w = s.work || {};
  const c = s.caps || {};
  const wd = Array.isArray(w.weekdays) ? w.weekdays.map(Number).filter((n) => n >= 1 && n <= 7) : [];
  const pc = s.pace || {};
  return {
    persona: {
      name: String(p.name || '小招').trim() || '小招',
      tone: String(p.tone || '').trim(),
      address: String(p.address || '你').trim() || '你',
      intro: String(p.intro || '').trim(),
      forbid: Array.isArray(p.forbid) ? p.forbid.map((x) => String(x || '').trim()).filter(Boolean) : [],
    },
    script: {
      greet: String(sc.greet || '').trim(),
      askAge: String(sc.askAge || '').trim(),
      askStart: String(sc.askStart || '').trim(),
      wechat: String(sc.wechat || '').trim(),
      offline: String(sc.offline || '').trim(),
    },
    work: {
      startMinute: Math.max(0, Math.min(1439, cfgNum(w.startMinute, 540, 0))),
      endMinute: Math.max(0, Math.min(1440, cfgNum(w.endMinute, 1290, 0))),
      weekdays: wd.length ? wd : [1, 2, 3, 4, 5, 6, 7],
      replyDelaySec: Array.isArray(w.replyDelaySec) && w.replyDelaySec.length === 2
        ? w.replyDelaySec.map((x) => cfgNum(x, 8, 0)) : [8, 25],
      humanYieldMinute: cfgNum(w.humanYieldMinute, 5, 0),
    },
    caps: {
      bossGreetPerDay: cfgNum(c.bossGreetPerDay, 120, 0),
      callPerDay: cfgNum(c.callPerDay, 30, 0),
      wechatPerDay: cfgNum(c.wechatPerDay, 20, 0),
      wechatIntervalMinute: cfgNum(c.wechatIntervalMinute, 8, 0),
      wechatWindow: Array.isArray(c.wechatWindow) && c.wechatWindow.length === 2
        ? c.wechatWindow.map((x) => cfgNum(x, 9, 0)) : [9, 20],
    },
    // 按天节奏：周末没人看消息，额度打光就是白打。100 = 按满额，40 = 打四折。
    pace: {
      on: !s.pace || pc.on !== false,
      wd: cfgNum(pc.wd, 100, 0),
      sat: cfgNum(pc.sat, 60, 0),
      sun: cfgNum(pc.sun, 30, 0),
    },
    auto: {
      hosting: !s.auto || s.auto.hosting !== false,
      reply: !s.auto || s.auto.reply !== false,
      wechatAdd: !!(s.auto && s.auto.wechatAdd),
    },
  };
}

function hhmm(min) {
  const m = Math.max(0, Math.min(1440, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// 上班时段：settings.work 是唯一来源（含 12:00–14:00 午休）
function workWindows(cfg) {
  const c = cfg || configNow();
  const a = c.work.startMinute;
  const b = c.work.endMinute;
  if (!(b > a)) return [];
  const lunchA = 12 * 60;
  const lunchB = 14 * 60;
  const wins = [];
  if (a < lunchA) wins.push({ start: hhmm(a), end: hhmm(Math.min(b, lunchA)) });
  if (b > lunchB) wins.push({ start: hhmm(Math.max(a, lunchB)), end: hhmm(b) });
  if (!wins.length) wins.push({ start: hhmm(a), end: hhmm(b) });
  return wins;
}

function workdayOn(cfg) {
  const c = cfg || configNow();
  const d = new Date().getDay() || 7; // 周日 = 7
  return c.work.weekdays.includes(d);
}

// 今天该打几折：平日按满额，周六周日按设置打折。
// 周末的线索本来就少人回，把额度全打光，下周一的账号权重反而更低。
function paceFactor(cfg) {
  const c = cfg || configNow();
  const pc = c.pace || {};
  if (pc.on === false) return 1;
  const d = new Date().getDay(); // 0=周日 6=周六
  const pct = d === 0 ? pc.sun : d === 6 ? pc.sat : pc.wd;
  const p = Math.max(0, Math.min(100, Number(pct == null ? 100 : pct)));
  return p / 100;
}

// 岗位当天额度 = min(岗位设定, 平台安全线) × 今天该打几折
function greetCap(it) {
  const c = configNow();
  const own = (it && it.greetPerDay) || 30;
  return Math.max(1, Math.floor(Math.min(own, c.caps.bossGreetPerDay) * paceFactor(c)));
}

function fillTpl(tpl, vars) {
  return String(tpl || '').replace(/\{([^{}]+)\}/g, (m0, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : m0));
}

// 岗位筛选规则 + 职位卖点（对齐原版的 screen-rules / job-points）
// 筛选在「打招呼之前」做：不合格的人连招呼都不该发，
// 因为他不但占掉一个招呼名额，还会把 AI 的回复率拉低。
const SCREEN_DEFAULT = { ageMin: 18, ageMax: 45, gender: '不限' };

function screenOf(p) {
  const s = (p && p.screen) || {};
  // 原版年龄两端都是下拉，第一项就是「不限」——所以这里允许 null 表示这一端不设限。
  const ageOf = (v, d) => {
    if (v === null || v === undefined || v === '' || v === '不限') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 16 && n <= 60 ? Math.round(n) : d;
  };
  let ageMin = ageOf(s.ageMin, SCREEN_DEFAULT.ageMin);
  let ageMax = ageOf(s.ageMax, SCREEN_DEFAULT.ageMax);
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) {
    const t = ageMin; ageMin = ageMax; ageMax = t;
  }
  const gender = ['男', '女'].includes(s.gender) ? s.gender : '不限';
  return { ageMin, ageMax, gender };
}

// 岗位级「招人计划」：对齐原版岗位详情 → 招聘设置里那张卡。
// 之前这些项只有托管全局一份（hostingStore），岗位页只能读一段字；
// 现在每个岗位自己带一份，改完立即落库，托管跑的时候也认它。
const HUNT_DEFAULT = {
  quota: 10,            // 每天主动招呼几个人
  mode: 'smart',        // smart=智能（按推荐节奏铺） | custom=自定义
  urgent: false,        // 急招
  greeting: '',         // 主动招呼话术；空=用话术模板里的招呼句
  filterLevel: '严格筛选', // 严格筛选 | 适当放宽 | 全部都要 | 自定义
  goal: '微信＋电话',     // 换微信 | 要电话 | 微信＋电话 | 要简历
  askAddWechat: false,  // 让对方主动添加微信
  wechatGuide: '',      // 引导话术（空=用原版那句默认话术）
  replyOn: true,        // 自动回复
  rechatOn: true,       // 复聊
  // —— 更多设置（原版「筛选与联系方式 → 更多设置」那一屏，§22）——
  eduMin: '不限',        // 学历区间左端
  eduMax: '不限',        // 学历区间右端
  colleague: '不限',     // 同事（原版只有一个「不限」下拉）
  statusFilter: '不限',  // 不限 | 离职/离校
  active: '仅在线',      // 活跃
  matchUnfit: false,    // 主动投递，不合适也聊
  otherReq: '',         // 其他要求（自由文本，原版平时显示「未设置」）
  exchangeTiming: '直接交换', // 智能判断 | 直接交换 | 提问模式（原版默认直接交换）
  rejectOtherExchange: false, // 不接受其他交换
  leadPost: false,      // 引流岗位
};
const HUNT_FILTERS = ['严格筛选', '适当放宽', '全部都要', '自定义'];
const HUNT_GOALS = ['换微信', '要电话', '微信＋电话', '要简历'];
// 以下三组都逐条读自原版下拉（第十六轮之后又补测了一次，见报告 §23）
const HUNT_EDU = ['不限', '大专', '本科', '硕士', '博士'];
const HUNT_COLLEAGUE = ['不限', '1天内聊过就跳过', '3天内聊过就跳过', '7天内聊过就跳过', '14天内聊过就跳过', '30天内聊过就跳过'];
const HUNT_STATUS = ['不限', '离职/离校'];
const HUNT_ACTIVE = ['不限', '仅在线', '刚刚活跃', '今日活跃', '3日内活跃', '本周活跃', '本月活跃'];
const HUNT_TIMING = ['智能判断', '直接交换', '提问模式'];

function huntOf(p) {
  const h = (p && p.hunt) || {};
  const hp = ((hostingStore().items) || {})[(p && p.id) || ''] || null;
  const quota = Number(h.quota);
  const fallbackQuota = (hp && Number(hp.greetPerDay)) || HUNT_DEFAULT.quota;
  return {
    quota: Number.isFinite(quota) && quota > 0 ? Math.min(60, Math.max(1, Math.round(quota))) : fallbackQuota,
    mode: h.mode === 'custom' ? 'custom' : 'smart',
    urgent: !!h.urgent,
    greeting: String(h.greeting || '').slice(0, 120),
    filterLevel: HUNT_FILTERS.includes(h.filterLevel) ? h.filterLevel : HUNT_DEFAULT.filterLevel,
    goal: HUNT_GOALS.includes(h.goal) ? h.goal : HUNT_DEFAULT.goal,
    askAddWechat: !!h.askAddWechat,
    wechatGuide: String(h.wechatGuide || '').slice(0, 120),
    replyOn: h.replyOn === undefined ? ((hp && hp.replyOn) !== false) : !!h.replyOn,
    rechatOn: h.rechatOn === undefined ? ((hp && hp.rechatOn) !== false) : !!h.rechatOn,
    eduMin: HUNT_EDU.includes(h.eduMin) ? h.eduMin : HUNT_DEFAULT.eduMin,
    eduMax: HUNT_EDU.includes(h.eduMax) ? h.eduMax : HUNT_DEFAULT.eduMax,
    colleague: HUNT_COLLEAGUE.includes(h.colleague) ? h.colleague : HUNT_DEFAULT.colleague,
    statusFilter: HUNT_STATUS.includes(h.statusFilter) ? h.statusFilter : HUNT_DEFAULT.statusFilter,
    active: HUNT_ACTIVE.includes(h.active) ? h.active : HUNT_DEFAULT.active,
    matchUnfit: !!h.matchUnfit,
    otherReq: String(h.otherReq || '').slice(0, 300),
    exchangeTiming: HUNT_TIMING.includes(h.exchangeTiming) ? h.exchangeTiming : HUNT_DEFAULT.exchangeTiming,
    rejectOtherExchange: !!h.rejectOtherExchange,
    leadPost: !!h.leadPost,
  };
}

// 返回 '' = 通过；否则一句「为什么不要他」
function screenReject(c, p) {
  const s = screenOf(p);
  const age = Number(c && c.age);
  if (Number.isFinite(age)) {
    if (s.ageMin !== null && age < s.ageMin) return `年龄 ${age} 岁，低于 ${s.ageMin}`;
    if (s.ageMax !== null && age > s.ageMax) return `年龄 ${age} 岁，超过 ${s.ageMax}`;
  }
  if (s.gender !== '不限' && c.gender && c.gender !== s.gender) return `只要${s.gender}，他是${c.gender}`;
  return '';
}

// ── §24 让「筛选与联系方式」真的挡人 ─────────────────────────────────────
// 原来只有 screenReject（年龄/性别）生效，学历/同事/状态/活跃四个下拉存了不干活的
// 字段。这里把四个都算进来：huntReject 返回 '' = 可以打；否则一句挡掉的理由。
// 「筛选程度」决定叠几层：全部都要=不筛；适当放宽=只留年龄/性别/状态；严格/自定义=全叠。
const EDU_RANK = { '初中': 1, '高中/中专': 2, '中专': 2, '技校': 2, '大专': 3, '本科': 4, '硕士': 5, '博士': 6 };
function eduRank(v) { return EDU_RANK[String(v || '').trim()] || 0; }
function daysSince(iso) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return (Date.now() - t) / 86400000;
}
// 活跃档（原版「活跃」下拉）：先看有没有在线标记，再看最后一次活跃离开多久
function activeReject(c, want) {
  if (!want || want === '不限') return '';
  if (want === '仅在线') return c.online === true ? '' : '不在线';
  const d = daysSince(c.activeAt || c.lastContactAt || c.createdAt);
  if (d === null) return '没有活跃记录';
  if (want === '刚刚活跃') return d * 24 <= 1 ? '' : `最后一次活跃 ${Math.floor(d * 24)} 小时前`;
  if (want === '今日活跃') return d < 1 ? '' : `最后一次活跃 ${Math.floor(d)} 天前`;
  const lim = want === '3日内活跃' ? 3 : want === '本周活跃' ? 7 : 30;
  return d <= lim ? '' : `最后一次活跃 ${Math.floor(d)} 天前，超过 ${lim} 天`;
}
function colleagueReject(c, want) {
  const m = /^(\d+)天内聊过就跳过$/.exec(String(want || ''));
  if (!m) return '';
  const n = Number(m[1]);
  const d = daysSince(c.lastContactAt);
  if (d === null || d >= n) return '';
  const ago = d * 24 < 1 ? '刚聊过' : d < 1 ? Math.floor(d * 24) + ' 小时前' : Math.floor(d) + ' 天前';
  return `${n} 天内聊过（${ago}），跳过`;
}
function huntReject(c, p) {
  const h = huntOf(p);
  if (h.filterLevel === '全部都要') return '';          // 来者不拒
  const sr = screenReject(c, p);
  if (sr) return sr;                                     // 年龄 / 性别（任何档都挡）
  if (h.statusFilter === '离职/离校' && c.employStatus !== '离职/离校') return `还是在职的，不要`;
  if (h.filterLevel === '适当放宽') return '';            // 放宽：学历 / 同事 / 活跃 先不管
  const r = eduRank(c.education);
  const lo = eduRank(h.eduMin);
  const hi = eduRank(h.eduMax);
  if (r && lo && r < lo) return `学历 ${c.education}，低于 ${h.eduMin}`;
  if (r && hi && r > hi) return `学历 ${c.education}，高于 ${h.eduMax}`;
  const cr = colleagueReject(c, h.colleague);
  if (cr) return cr;
  return activeReject(c, h.active);
}
// 在库这批人按现在这套规则能打几个、挡掉几个，各是什么理由（给人看的，不是给机器看的）
function screenPreview(p) {
  const rows = (db.candidates || []).filter((c) => c.positionId === p.id && !LOST_STAGES.includes(c.stage));
  const out = { total: rows.length, pass: 0, reject: 0, reasons: [], rules: [] };
  const by = new Map();
  rows.forEach((c) => {
    const why = huntReject(c, p);
    if (!why) { out.pass += 1; return; }
    out.reject += 1;
    const key = why.replace(/[0-9]+/g, 'N').replace(/[，,。].*$/, '');
    const cur = by.get(key) || { reason: why, key, count: 0 };
    cur.count += 1;
    by.set(key, cur);
  });
  out.reasons = Array.from(by.values()).sort((a, b) => b.count - a.count).slice(0, 4);
  const h = huntOf(p);
  const eduText = h.eduMin === '不限' && h.eduMax === '不限' ? '不限' : `${h.eduMin}–${h.eduMax}`;
  out.rules = [`筛选程度 ${h.filterLevel}`, `学历 ${eduText}`, `状态 ${h.statusFilter}`,
    `活跃 ${h.active}`, h.colleague === '不限' ? '同事 不限' : `同事 ${h.colleague}`];
  return out;
}

/* ------------------ 开口时机（§26）：交换时机 / 让对方主动加微信 / 引流岗位 ------------------
   这三项原版放在「联系规则」里，管的是「什么时候把联系方式说出来」，跟筛人不是一件事：
   - 智能判断：等他露出意向（问待遇 / 吃住 / 到岗 / 考虑）才开口
   - 直接交换：他回过第一句就开口
   - 提问模式：等他自己问「微信 / 电话 / 怎么联系」
   - 引流岗位：这个岗只做人流，不开口要联系方式
   - 让对方主动添加微信：不替他加，改为把引导话术发过去，请对方来加我们
   以前这几项只是存下来，托管跑起来照旧见谁都加；现在托管每轮按这套规则自己开口。
   ------------------------------------------------------------------ */
const ASK_INTENT_RE = /(工资|多少钱|待遇|几号发|包吃|包住|宿舍|住宿|吃住|上班时间|几点|两班倒|长白班|加班|到岗|什么时候|考虑|想去|还要人|招人|名额|年龄|体检|纹身|押金|靠谱)/;
const ASK_CONTACT_RE = /(微信|加你|加个|联系方式|电话|号码|手机号|怎么联系|联系你)/;

// 这个人现在该不该开口要联系方式：返回 { timing, due, why, done }
function askRule(c, p) {
  const h = p ? huntOf(p) : HUNT_DEFAULT;
  const timing = h.exchangeTiming || HUNT_DEFAULT.exchangeTiming;
  const out = { timing, due: false, why: '', done: false };
  if (h.leadPost) { out.why = '引流岗位：只把人引过去，不在这里要联系方式'; return out; }
  if (c.contactAt) { out.done = true; out.why = '已经换到了，不用再开口'; return out; }
  const said = (db.messages || []).filter((m) => m.candidateId === c.id && m.role === 'candidate')
    .map((m) => String(m.text || '')).join(' ').trim();
  if (timing === '直接交换') {
    out.due = !!said;
    out.why = said ? '直接交换：他回过话，现在就开口' : '直接交换：等他回第一句就开口';
    return out;
  }
  if (timing === '智能判断') {
    if (ASK_INTENT_RE.test(said)) { out.due = true; out.why = '智能判断：他问了待遇 / 吃住 / 到岗，算露出意向'; return out; }
    out.why = said ? '智能判断：聊过但还没露出意向，先聊岗位' : '智能判断：他还没回话';
    return out;
  }
  if (ASK_CONTACT_RE.test(said)) { out.due = true; out.why = '提问模式：他自己问到联系方式了'; return out; }
  out.why = said ? '提问模式：等他自己开口要微信 / 电话' : '提问模式：他还没回话';
  return out;
}

// 岗位页那一行「按现在的联系规则：在跟 N 人里几个现在就开口」
function askPreview(p) {
  const h = huntOf(p);
  const rows = (db.candidates || []).filter((c) => c.positionId === p.id && !LOST_STAGES.includes(c.stage) && c.stage !== '已入职');
  const out = { total: rows.length, due: 0, waiting: 0, done: 0, timing: h.exchangeTiming, askAddWechat: !!h.askAddWechat, leadPost: !!h.leadPost, hints: [], rules: [] };
  const by = new Map();
  rows.forEach((c) => {
    const r = askRule(c, p);
    if (r.done) { out.done += 1; return; }
    if (r.due) { out.due += 1; return; }
    out.waiting += 1;
    const key = r.why.replace(/[0-9]+/g, 'N');
    const cur = by.get(key) || { reason: r.why, count: 0 };
    cur.count += 1;
    by.set(key, cur);
  });
  out.hints = Array.from(by.values()).sort((a, b) => b.count - a.count).slice(0, 3);
  out.rules = ['交换时机 ' + h.exchangeTiming];
  if (h.askAddWechat) out.rules.push('让对方主动加微信');
  if (h.leadPost) out.rules.push('引流岗位（不开口）');
  if (h.rejectOtherExchange) out.rules.push('不接受其他交换');
  if (h.goal) out.rules.push('获取目标 ' + h.goal);
  return out;
}

/* ------------------ 岗位知识（§25）：岗位类型 / 候选人常问覆盖 / 招聘地址 / 关联知识库 ------------------ */
// 原版「岗位知识」页是四块：岗位类型、候选人常问（哪几条答得上、哪几条还缺）、招聘地址、
// 关联的知识库 + 这个岗位的 AI 知道。复刻这边不另起一套数据：常问覆盖是从
// 岗位问答、知识库问答、岗位资料三处回读出来的；缺口写答案直接落进知识库（带 positionId），
// 所以补完一条，「这个岗位的 AI 知道」和常问表的命中数会当场一起变。
const POS_KIND_OPTS = ['工厂普工', '仓库物流', '电子组装', '客服文员', '其他'];
function posKindAuto(p) {
  const t = [p.title, (p.requirements || []).join(' '), p.customer].filter(Boolean).join(' ');
  if (/仓|拣货|理货|物流|配送|叉车/.test(t)) return '仓库物流';
  if (/客服|文员|前台|售后|话务/.test(t)) return '客服文员';
  if (/组装|装配|焊|注塑|贴片/.test(t)) return '电子组装';
  return '工厂普工';
}
function posKind(p) {
  const auto = posKindAuto(p);
  const value = POS_KIND_OPTS.includes(p.kind) ? p.kind : '';
  return { auto, value, label: value || ('自动判定：' + auto), options: POS_KIND_OPTS };
}
// 七个常问，跟原版那张表一一对应：工资多少 / 怎么结算 / 上班安排 / 包吃住吗 / 报名条件 / 工作内容 / 在哪上班
const KQ_ROWS = [
  { key: 'pay', q: '工资多少', re: /(工资|时薪|多少钱|薪资|工价|一小时|日结|月结|单价)/,
    example: '示例 19 元/小时 + 全勤 300，打卡满 3 天按 20 元算。填写' },
  { key: 'settle', q: '怎么结算', re: /(结算|发工资|几号发|月结|日结|借支|压工资|工资怎么发)/,
    example: '示例 每月 15 号发工资，做满 7 天可以借支。填写' },
  { key: 'shift', q: '上班安排', re: /(上班|班次|两班倒|长白班|坐班|站班|加班|几点|工时|休息|夜班|白班)/,
    example: '示例 两班倒，半个月一换，夜班补贴 8 元/天。填写' },
  { key: 'dorm', q: '包吃住吗', re: /(包吃|包住|宿舍|住宿|食堂|饭卡|餐补|水电|公寓)/,
    example: '示例 企业提供饭卡（先吃后扣），公寓式宿舍 6 人间，水电平摊。填写' },
  { key: 'cond', q: '报名条件', re: /(条件|周岁|年龄|男女|要求|多大|几岁|学历)/,
    example: '示例 18 到 38 岁，男女不限，纹身小面积可以。填写' },
  { key: 'work', q: '工作内容', re: /(做什么|工作内容|岗位职责|流水线|站班|坐班|干什么|生产|操作)/,
    example: '示例 包装和削皮，站班为主，部分车间可以带手机。填写' },
  { key: 'place', q: '在哪上班', re: /(在哪|地址|厂址|地点|哪里上班|厂区|园区)/,
    example: '示例 深圳龙华富泰华工业园，面试在西门招聘中心。填写' },
];
function knowListEnabled() {
  return (((db.knowledge || {}).qa) || []).filter((x) => x.enabled !== false && String(x.q || '').trim());
}
// 一条常问的答案：岗位自己的问答 → 挂在这个岗位上的知识库条目 → 全公司知识库 → 岗位资料原文。
// 四层都是真实数据，读不到就老实标成「待补充」并给一句示例，绝不编一个答案糊上去。
function kqRowsFor(p) {
  const site = (placesForPosIds([p.id]).sites || [])[0] || null;
  const qa = knowListEnabled();
  const gaps = posGaps(p);
  const rows = KQ_ROWS.map((row) => {
    const pq = (p.questions || []).find((x) => row.re.test(String(x.q || '')) && String(x.a || '').trim());
    if (pq) return { key: row.key, q: row.q, a: String(pq.a).slice(0, 90), status: 'matched', source: '岗位问答' };
    const mine = qa.filter((x) => row.re.test(String(x.q || '')));
    const own = mine.find((x) => x.positionId === p.id) || null;
    if (own) return { key: row.key, q: row.q, a: String(own.a || '').slice(0, 90), status: 'matched', source: '知识库 · 本岗位', qaId: own.id };
    if (mine.length) return { key: row.key, q: row.q, a: String(mine[0].a || '').slice(0, 90), status: 'matched', source: '知识库 · 公司', qaId: mine[0].id };
    if (row.key === 'pay' && (p.pay || p.salary)) return { key: row.key, q: row.q, a: String(p.pay || p.salary), status: 'matched', source: '岗位资料' };
    if (row.key === 'place') {
      const where = (site && (site.address || (site.city || '') + (site.district || ''))) || p.customer || p.city || '';
      if (where) return { key: row.key, q: row.q, a: String(where).slice(0, 90), status: 'matched', source: site ? '招聘地址' : '岗位资料' };
    }
    const hit = (p.requirements || []).find((t) => row.re.test(t));
    if (hit) return { key: row.key, q: row.q, a: String(hit).slice(0, 90), status: 'matched', source: '岗位资料' };
    return { key: row.key, q: row.q, a: '', status: 'missing', source: '', example: row.example };
  });
  // §27 已匹配的行也可能被问到更细的点：把缺口次数挂上去，提示「这条答过，但可能没答到这个点」
  return rows.map((r) => {
    const gs = gaps.filter((g) => g.rowKey === r.key);
    if (!gs.length) return r;
    return Object.assign({}, r, {
      gap: { count: gs.reduce((n, g) => n + g.count, 0), lastAt: gs[0].lastAt, keys: gs.map((g) => g.key), name: gs[0].name || '' },
    });
  });
}
// 招聘地址：一个岗位只挂一个招聘地点（跟原版「选择招聘地点」一致），挂上以后 AI 推地点就认它
function posAddress(p) {
  const bound = (placesForPosIds([p.id]).sites || [])[0] || null;
  const sites = (((db.knowledge || {}).sites) || []).map((s) => ({
    id: s.id, name: s.name, city: s.city || '', district: s.district || '',
    address: s.address || '', hiring: s.hiring !== false,
    bound: !!(bound && bound.id === s.id),
  }));
  return {
    bound: bound ? { id: bound.id, name: bound.name, address: bound.address || '', district: bound.district || '', city: bound.city || '', via: bound.via } : null,
    options: sites,
    groups: (((db.knowledge || {}).groups) || []).map((g) => ({ id: g.id, name: g.name, bound: (g.posIds || []).map(String).includes(String(p.id)) })),
  };
}
// 关联的知识库：分组级绑定（整组岗位共用一套地点/问答），跟原版「关联的知识库 · N 个」对齐
function posLibs(p) {
  return (((db.knowledge || {}).groups) || [])
    .filter((g) => (g.posIds || []).map(String).includes(String(p.id)))
    .map((g) => ({ id: g.id, name: g.name, customer: g.customer || '', posCount: (g.posIds || []).length }));
}
// 这个岗位的 AI 知道：岗位问答 + 挂到这个岗位上的知识库条目
function posKnows(p) {
  const items = [];
  (p.questions || []).forEach((x) => {
    if (String(x.q || '').trim() && String(x.a || '').trim()) items.push({ q: x.q, a: x.a, from: '岗位问答' });
  });
  knowListEnabled().filter((x) => x.positionId === p.id).forEach((x) => items.push({ q: x.q, a: x.a, from: '知识库', id: x.id }));
  return { total: items.length, items };
}
// 缺口一本账（§27）：知识库页「答不上来的问题」和岗位知识 tab 的「待补缺口」本来是同一份数据，
// 之前两边各算各的——岗位页只数 7 行常问，知识库页数全公司。现在按 pid 归到岗位，
// 7 行常问里对得上的挂到那一行上（显示「候选人问过 N 次」），对不上的单列在表下面。
function gapMatchesRow(row, q) {
  return row.re.test(String(q || ''));
}
// 缺口归哪个岗位：记了 pid 就用；没记的老缺口，按最近一次提问的人现在在跟哪个岗位归过去。
// 这样知识库页和岗位页是同一本账——一边改，另一边立刻跟着变。
function gapPidOf(x) {
  if (x && x.pid) return x.pid;
  const who = (x && x.samples || [])[0] || null;
  const c = who && who.candidateId ? (db.candidates || []).find((y) => y.id === who.candidateId) : null;
  return (c && c.positionId) || '';
}
function posGaps(p) {
  return gapsOpen()
    .filter((x) => gapPidOf(x) === p.id)
    .map((x) => {
      const row = KQ_ROWS.find((r) => gapMatchesRow(r, x.question));
      const who = (x.samples || [])[0] || null;
      return {
        key: x.key, question: x.question, count: x.count || 0,
        lastAt: x.lastAt, firstAt: x.firstAt,
        rowKey: row ? row.key : '', rowLabel: row ? row.q : '',
        name: who && who.name ? who.name : '',
        candidateId: who && who.candidateId ? who.candidateId : '',
        kind: x.kind || '',
      };
    })
    .sort((a, b) => (b.count - a.count) || String(b.lastAt).localeCompare(String(a.lastAt)));
}
function posKnowledge(p) {
  const rows = kqRowsFor(p);
  const gaps = posGaps(p);
  const missing = rows.filter((r) => r.status === 'missing');
  const uncovered = gaps.filter((g) => !g.rowKey);
  // 一本账：待补缺口 = 7 行里没答案的行 + 落不到任何行的真问题 +
  // 落在「已匹配」行上、但那个点其实没答到的真问题（比如答了吃住，只说了食堂没说宿舍）。
  const missKeys = new Set(missing.map((r) => r.key));
  const onMatched = gaps.filter((g) => g.rowKey && !missKeys.has(g.rowKey));
  return {
    kind: posKind(p),
    common: rows,
    missing: missing.length,
    missingTotal: missing.length + uncovered.length + onMatched.length,
    uncoveredCount: uncovered.length + onMatched.length,
    gaps,
    uncovered,
    address: posAddress(p),
    libs: posLibs(p),
    knows: posKnows(p),
  };
}

// 岗位上写死的年龄要求（「年龄 18-38 岁」这种），比 screen 更早、更真：
// screen 是我们后来加的筛人规则，requirements 是客户给的原始条件。
function posAgeRange(p) {
  const t = [(p && p.requirements) || '', (p && p.title) || '', (p && p.points || []).map((x) => x.text || '').join(' ')].join(' ');
  const m = /(\d{2})\s*[-–~～至到]\s*(\d{2})\s*岁/.exec(t);
  if (!m) return null;
  const a = Number(m[1]); const b = Number(m[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}
// 他嘴上提过什么（住宿/吃饭/工资/班次），从备注和意向里读，读不到就不算
function needsOf(c) {
  const t = [c && c.note, c && c.intent].filter(Boolean).join(' ');
  return {
    dorm: /住宿|宿舍|住哪|几个人一(间|屋)|包住/.test(t),
    meal: /吃|饭|食堂|餐/.test(t),
    night: /夜班|两班|白班|班次/.test(t),
    money: /工资|多少钱|月薪|待遇|几个小时|小时/.test(t),
  };
}
// 人 → 岗位：给「他更适合去哪」一个能解释的答案，而不是一个分数
function matchFor(c, limit) {
  const cur = c && c.positionId ? positionOf(c.positionId) : null;
  const need = needsOf(c);
  const rows = [];
  for (const p of db.positions || []) {
    if (!p || p.id === (c && c.positionId)) continue;
    const hard = []; // 明确不合规：年龄、性别、岗位停了、名额满
    const soft = []; // 只是「没提」，不是不能去
    const good = [];
    if (p.status !== '招聘中') hard.push('这个岗位暂停了');
    const sr = screenReject(c, p);
    if (sr) hard.push(sr);
    const ar = posAgeRange(p);
    const age = Number(c && c.age);
    if (ar && Number.isFinite(age)) {
      if (age < ar.min || age > ar.max) {
        if (!sr) hard.push(`岗位要求 ${ar.min}–${ar.max} 岁，他 ${age} 岁`);
      } else if (!sr) good.push(`${age} 岁在 ${ar.min}–${ar.max} 岁里`);
    }
    const s = screenOf(p);
    if (!sr && s.gender !== '不限' && c.gender === s.gender) good.push(`只要${s.gender}，正好是`);
    // 需求余量：差得多说明还在大量招，差得少说明快满了
    const hired = Number(p.onboarded) || 0;
    const want = Number(p.headcount) || 0;
    const left = Math.max(0, want - hired);
    if (want) {
      if (left <= 0) hard.push(`名额已满（${hired}/${want}）`);
      else if (left <= 3) good.push(`只差 ${left} 人，比较急`);
      else good.push(`还差 ${left} 人`);
    }
    // 他问过的事，这个岗位能接住吗
    const blob = [(p.title || ''), (p.salary || ''), (p.customer || ''), (p.requirements || ''), (pointsOf(p).map((x) => x.text).join(' '))].join(' ');
    if (need.dorm) {
      if (/宿舍|包住|住宿|公寓/.test(blob)) good.push('他问过住宿，这个岗位有宿舍');
      else soft.push('他问过住宿，这个岗位没提宿舍');
    }
    if (need.meal && /吃|饭|食堂|餐/.test(blob)) good.push('他问过吃饭，这个岗位有饭');
    // 同一个客户/园区：换岗成本最低，人选也熟悉
    if (cur && p.customer && cur.customer && p.customer === cur.customer) good.push(`同客户（${p.customer}）`);
    // 「没提宿舍」不该判死刑：那只是要去问一句，不是不能去
    let fit = '可以试';
    if (hard.length) fit = '不合适';
    else if (!soft.length && good.length >= 2) fit = '推荐';
    rows.push({
      positionId: p.id, title: p.title, customer: p.customer || '', salary: p.salary || '',
      left, fit, good: good.slice(0, 3), bad: hard.concat(soft).slice(0, 2),
      score: (hard.length ? 0 : 60) + good.length * 8 - soft.length * 4,
    });
  }
  return rows
    .sort((a, b) => (b.score - a.score) || (b.left - a.left))
    .slice(0, limit || 3);
}

function pointsOf(p) {
  return ((p && p.points) || []).filter((x) => x && x.text).slice(0, 8);
}

// 招呼里要讲的卖点：按「被 AI 用过几次」升序——没讲过的优先，别每次都念同一条
function pointLine(p) {
  const list = pointsOf(p).slice().sort((a, b) => (a.used || 0) - (b.used || 0));
  if (!list.length) return '';
  return '，' + list.slice(0, 2).map((x) => x.text).join('，');
}

function posVars(p) {
  const reqs = (p && p.requirements) || [];
  const ageLine = reqs.find((r) => String(r).includes('年龄')) || '';
  const age = (String(ageLine).match(/\d{2}\s*[-–~至]\s*\d{2}/) || [''])[0] || '18-45 岁';
  return {
    岗位: p ? String(p.title).slice(0, 14) : '这边的岗位',
    薪资: p ? p.salary || '待遇面谈' : '待遇面谈',
    亮点: p ? p.pay || '' : '',
    年龄: String(age).replace(/\s+/g, '') || '18-45 岁',
    卖点: pointLine(p),
  };
}

// 在知识库里找最贴合的问答（只认明确问句里的关键词）
function pickQa(text, pos) {
  const q = String(text || '');
  if (!q) return null;
  // 打分：候选人不会照着知识库的标题念。他问「住宿几个人一间」，库里写的是「住宿怎么安排？」，
  // 以前按整段关键词比对，差一个字就不算命中，AI 只能回兜底话术，问答永远用不上。
  // 现在按「问句里真正在问的那个词」比：去掉疑问词/语气词以后，看两边最长的公共片段 + 公共二字组。
  const QW = /[吗呢吧啊呀哦嘛么了得很非常那这我你您你们他的地得请问一下要不要能不能可不可以有没有怎么什么哪多少几时个位]/g;
  const core = (s) => String(s || '').replace(/[\s，。！？、,.!?「」【】（）()《》"'：:；;~～…·]/g, '').replace(QW, '');
  const lcs = (a, b) => {
    if (!a || !b) return 0;
    let best = 0;
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        let n = 0;
        while (i + n < a.length && j + n < b.length && a[i + n] === b[j + n]) n++;
        if (n > best) best = n;
      }
    }
    return best;
  };
  const grams = (s) => {
    const out = new Set();
    for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
    return out;
  };
  const qCore = core(q);
  const qGrams = grams(qCore);
  const score1 = (list) => {
    let best = null;
    let score = 0;
    for (const x of list) {
      const c = core(x.q);
      if (!c || !qCore) continue;
      const l = lcs(qCore, c);
      let shared = 0;
      for (const g of grams(c)) if (qGrams.has(g)) shared += 1;
      const sc = l * 2 + shared;
      // 至少要有两个字是「同一件事」才敢答：否则宁可记缺口，也别答错岗位
      if (l >= 2 && sc > score) { score = sc; best = x; }
    }
    return score >= 4 ? best : null;
  };
  // 命中的那条自己记一笔：命中数、最近命中时间（谁在用一目了然）
  const hit = (x, kind) => {
    if (!x) return null;
    x.hits = (x.hits || 0) + 1;
    x.lastHitAt = nowISO();
    return { item: x, kind };
  };
  // 岗位自己的问答优先：同一个问题，这个岗位的说法比知识库的通版更准
  return hit(score1(((pos && pos.questions) || []).filter((x) => x && x.q)), 'position')
    || hit(score1(((db.knowledge && db.knowledge.qa) || []).filter((x) => x.enabled !== false)), 'knowledge');
}

// 知识缺口：AI 没答上来的问题要沉下来，不然「补知识库」永远凭感觉。
// 只记「像问题」的话——「好的」「嗯」「在吗」不算缺口，记下来只会淹掉真信号。
const GAP_SKIP = /^(好|好的|嗯|嗯嗯|行|可以|谢谢|收到|在吗|你好|hi|hello|ok|OK)$/i;
function gapKey(q) {
  return String(q || '').replace(/[\s，,。.、!！?？~～…·"'"'（）()【】\[\]]/g, '').slice(0, 16);
}
function looksLikeQuestion(q) {
  const t = String(q || '').trim();
  if (t.length < 3 || GAP_SKIP.test(t)) return false;
  return /[?？吗呢]|几|多少|多久|能不能|可不可以|有没有|要不要|包不包|怎么|什么|哪/.test(t);
}
function gapStore() {
  if (!Array.isArray(db.gaps)) db.gaps = [];
  return db.gaps;
}
function noteGap(said, c, p) {
  const q = String(said || '').trim();
  if (!looksLikeQuestion(q)) return null;
  const key = gapKey(q);
  if (!key) return null;
  const list = gapStore();
  let it = list.find((x) => x.key === key && !x.resolved);
  if (!it) {
    it = { key, question: q, count: 0, firstAt: nowISO(), lastAt: nowISO(), pid: '', samples: [], dismissed: false };
    list.push(it);
  }
  it.count = (it.count || 0) + 1;
  it.lastAt = nowISO();
  // 留下更短的那个写法：「有夜班吗」比「你们这边到底有没有夜班啊」更像标准问法
  if (q.length < String(it.question || '').length) it.question = q;
  it.pid = it.pid || ((p && p.id) || '');
  it.samples = [{ q, at: nowISO(), candidateId: (c && c.id) || '', name: (c && c.name) || '' }]
    .concat(it.samples || []).slice(0, 5);
  return it;
}
function gapsOpen() {
  return gapStore().filter((x) => !x.resolved && !x.dismissed);
}
function gapRows(days) {
  const from = Date.now() - (days || 30) * 86400000;
  return gapsOpen().map((x) => {
    const pid = gapPidOf(x);
    const pos = pid ? positionOf(pid) : null;
    const recent = (x.samples || []).filter((y) => new Date(y.at).getTime() >= from).length;
    return {
      key: x.key, question: x.question, count: x.count || 0, recent,
      firstAt: x.firstAt, lastAt: x.lastAt, pid,
      positionTitle: pos ? pos.title : '', samples: (x.samples || []).slice(0, 5),
    };
  }).sort((a, b) => (b.count - a.count) || String(b.lastAt).localeCompare(String(a.lastAt)));
}
// 同一件事会被人用不同的话问：这 6 种问法其实只要写一条。
// 用字符二元组的 Jaccard 相似度：不用词典、不用中文分词，短句够用。
// 只收「同一个东西的不同叫法」，不是同义词大全：
// 厂里人说「班车」，候选人说「厂车」「接送」，这是同一件事。
const GAP_SYN = [
  [/厂车|厂里车|接送车|包接送/g, '班车'],
  [/宿舍|住宿/g, '宿舍'],
  [/有没有|有没/g, '有'],
];
function gapNorm(str) {
  let out = String(str || '');
  GAP_SYN.forEach(([re, to]) => { out = out.replace(re, to); });
  return out;
}
function gapBigrams(str) {
  const clean = gapNorm(str).replace(/[\s，。！？、,.!?「」【】（）()《》"'：:；;]/g, '');
  const out = new Set();
  for (let i = 0; i < clean.length - 1; i++) out.add(clean.slice(i, i + 2));
  return out;
}
function gapSim(a, b) {
  const A = gapBigrams(a);
  const B = gapBigrams(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  A.forEach((x) => { if (B.has(x)) hit += 1; });
  // 用「重叠系数」而不是 Jaccard：短句和长句说的是一件事时，
  // Jaccard 会被长短差拉低（「月休几天」vs「一个月休息几天」只有 0.29），
  // 按「短的那句有几分之几被包含」算才抓得到（0.67）。
  return hit / Math.min(A.size, B.size);
}
// 把相似缺口并成一组。只返回「≥2 条」的组——一条不成组，没必要多一层界面。
function gapClusters(rows) {
  const used = new Set();
  const out = [];
  rows.forEach((g) => {
    if (used.has(g.key)) return;
    const group = [g];
    used.add(g.key);
    rows.forEach((h) => {
      if (used.has(h.key)) return;
      if (gapSim(g.question, h.question) >= 0.45) { group.push(h); used.add(h.key); }
    });
    if (group.length < 2) return;
    // 拿「问得最多的那句」当代表，其次是最短的（最短那句通常最干净）
    const head = group.slice().sort((a, b) => (b.count - a.count) || (a.question.length - b.question.length))[0];
    out.push({
      key: head.key,
      question: head.question,
      count: group.reduce((n, x) => n + x.count, 0),
      members: group.map((x) => ({ key: x.key, question: x.question, count: x.count })),
      positionTitle: head.positionTitle,
      lastAt: group.map((x) => x.lastAt).sort().pop(),
    });
  });
  return out.sort((a, b) => b.count - a.count);
}

// 新写的一条答案，把所有「问法不同、问的是同一件事」的未闭合缺口一起收掉。
function resolveGapsSimilar(q) {
  const text = String(q || '').trim();
  if (!text) return 0;
  let n = 0;
  gapsOpen().forEach((g) => {
    if (gapSim(text, g.question) < 0.45) return;
    g.resolved = true;
    g.resolvedAt = nowISO();
    g.resolvedBy = 'similar';
    n += 1;
  });
  return n;
}

// 补完一条问答，对应缺口自动收口——不用再点一次「知道了」
function resolveGapByQuestion(q) {
  const key = gapKey(q);
  if (!key) return false;
  const it = gapStore().find((x) => (x.key === key || gapKey(x.question) === key) && !x.resolved);
  if (!it) return false;
  it.resolved = true;
  it.resolvedAt = nowISO();
  return true;
}

// 候选人问「在哪上班 / 地址 / 怎么去」时，按这个岗位现取招聘地点。
// 知识库里那条「在哪上班」是写给某一个岗位的，多个岗位混跑时会答到别的厂去，
// 所以地点类问题先走招聘地点表（分组整组绑的也算），表里没有才回落到知识库。
function placeAnswer(p, said) {
  if (!p) return null;
  if (!/在哪(上班|工作|面试|儿|里)?|哪个位置|什么位置|地址|地点|怎么去|怎么走|坐车|厂在哪|面试在哪|工作地点|离我远不远/.test(said)) return null;
  const { sites } = placesForPosIds([p.id]);
  if (!sites.length) return null;
  // 同岗位挂多个地点时，先推最近确认过的那个（地址刚核对过的最可信）
  const s = sites.slice().sort((a, b) => String(b.confirmedAt || '').localeCompare(String(a.confirmedAt || '')))[0];
  const where = `${s.city || ''}${s.district || ''}`;
  const text = `${s.name}，在${where}${s.address ? '，' + s.address : ''}。面试走${s.interviewAddr || '厂区招聘处'}。你从哪边过来？`;
  return { text, site: s };
}

// 用「人设 + 话术 + 知识库 + 岗位」生成一句 AI 回复
function aiSay(c, text) {
  const cfg = configNow();
  const p = c && c.positionId ? positionOf(c.positionId) : null;
  const vars = posVars(p);
  vars['称呼'] = cfg.persona.address;
  const said = String(text || '').trim();
  const sc = cfg.script;
  const place = placeAnswer(p, said);
  const hit = place ? null : pickQa(said, p);
  const qa = hit && hit.item;
  // 自动归档：这条问答要是还没挂岗位，就归到这位候选人所在的岗位上。
  // 岗位沉淀的「N 条」本来就该是「被这个岗位的候选人问过、AI 真用来答过」的条数，
  // 不是人手一条条挂上去的——手动挂只是补救入口。
  if (qa && hit.kind === 'knowledge' && !qa.positionId && p && p.id) {
    qa.positionId = p.id;
    qa.sedimentAt = nowISO();
    logline(`[知识库] 「${String(qa.q || '').slice(0, 18)}」被 AI 用在「${p.title}」上，自动归到岗位沉淀`);
  }
  let body = '';
  let missed = false; // 走的是兜底回复 = 知识库里没有这条
  if (place) {
    body = place.text;
  } else if (qa) {
    body = String(qa.a || '').trim();
  } else if (/你们是|中介|什么公司|哪个公司|干什么的/.test(said) && cfg.persona.intro) {
    body = `${cfg.persona.intro} 我是${cfg.persona.name}，有问题随时问我。`;
  } else if (/年龄|多大|几岁/.test(said) && sc.askAge) {
    body = fillTpl(sc.askAge, vars);
  } else if (/几号|多久|什么时候|到岗|入职/.test(said) && sc.askStart) {
    body = fillTpl(sc.askStart, vars);
  } else if (/微信|加个|vx|VX|联系方式/.test(said) && sc.wechat) {
    body = fillTpl(sc.wechat, vars);
  } else if (/算了|不考虑|再看看|不用了/.test(said) && sc.offline) {
    body = fillTpl(sc.offline, vars);
  } else if (/简短/.test(cfg.persona.tone)) {
    body = `好的，${vars.称呼}说的我记下了，还有想了解的随时问我。`;
    missed = true;
  } else {
    body = `好的，${vars.称呼}说的我记下了。上面说的都按厂里实际走，你看什么时候方便过来看看？`;
    missed = true;
  }
  if (/亲和|真人|温和/.test(cfg.persona.tone) && !/[？?]$/.test(body)) body += ' 有什么想问的直接说就行。';
  if (/专业|正式/.test(cfg.persona.tone)) body = body.replace(/就行|啦|呀|哈|呗/g, '');
  const forbidHit = cfg.persona.forbid.some((f) => {
    const k = f.replace(/^(不要|别说|不能说|不要发)+/, '').replace(/[“”"'「」]/g, '').trim();
    return k && body.includes(k.slice(0, Math.min(6, k.length)));
  });
  if (forbidHit) body = '这块我确认一下再回你，稍等。';
  // 把「这句是照哪条问答说的」带出去，前端标在气泡下面，事后能追到源头
  // 地点类回复挂到招聘地点条目上（kind: place），事后能追到具体站点去核对地址
  const ref = forbidHit ? null
    : (place ? { kind: 'place', id: place.site.id, q: place.site.name, positionId: p ? p.id : null }
      : (qa ? { kind: hit.kind, id: qa.id || null, q: qa.q, positionId: p ? p.id : null } : null));
  // 没答上来的问题记进「知识缺口」：这是下一步最该补的内容，不是我们凭空想的
  if (missed && !forbidHit) noteGap(said, c, p);
  return { text: body, ref };
}

function hostingState() {
  const h = hostingStore();
  const items = h.items;
  const used = Object.keys(items).filter((id) => items[id].on).length;
  const positions = db.positions.map((p) => {
    const it = items[p.id];
    const on = !!(it && it.on);
    const paused = p.status === '暂停';
    // 细化状态（对齐原版故障状态机）：深夜硬闸 / 风控暂停优先于常规计算
    let state = 'off';
    if (on) {
      state = paused ? 'faulted'
        : ((it.used || 0) >= greetCap(it) ? 'capped' : planWindow(it.plan).state);
      if (it.state === 'night' || it.state === 'risk') state = it.state;
    }
    return {
      id: p.id,
      title: p.title,
      customer: p.customer,
      city: p.city,
      status: p.status,
      platforms: p.platforms || [],
      platformsLabel: (p.platforms || []).map((x) => PLATFORM_LABEL[x] || x).join(' / '),
      hosted: on,
      paused,
      state,
      stateLabel: STATE_LABEL[state] || state,
      // 模板引用徽标（对齐原版 tplRefBadge/tplRefDriftBadge）
      templateRef: (() => {
        const ref = templateRefs()[p.id];
        if (!ref) return null;
        const tpl = (db.templates || []).find((t) => t.id === ref.templateId);
        return tpl ? { id: tpl.id, name: tpl.name, drifted: !!ref.driftAt, appliedAt: ref.appliedAt } : null;
      })(),
      window: on ? planWindow(it.plan) : null,
      used: it ? (it.used || 0) : 0,
      greetPerDay: it ? greetCap(it) : null,
      ownCap: it ? (it.greetPerDay || 30) : null,
      replyOn: it ? !!it.replyOn : false,
      mode: it ? it.mode : null,
      windows: (it && it.plan && Array.isArray(it.plan.windows) && it.plan.windows.length)
        ? it.plan.windows : workWindows(),
      since: it ? it.since : null,
    };
  });
  return {
    cap: h.cap,
    greetLine: h.greetLine,
    used,
    left: Math.max(0, h.cap - used),
    positions,
    templates: (db.templates || []).length,
  };
}

/* ------------------------------------------------------------------
   托管按上班时段自己跑 + 线索回收
   - 上班时段内：每 PACE_MIN 分钟产出一条线索（受当天额度约束）
   - 时段之间：休息中；全天时段结束：已下班
   - 线索回收：任何未能及时处理的跟进任务，超过 RETRY_HOURS 就回到队首重试，最多 2 次
   ------------------------------------------------------------------ */
const PACE_MIN = 3;          // 托管每几分钟打一个
const RETRY_HOURS = 24;      // 多久没跟就跟回队首
const RETRY_MAX = 2;         // 最多回收几次
const TICK_MS = 30 * 1000;

function minutesOf(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// 现在的本地分钟数
function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

// 落在哪个时段 / 下一次几点开始（岗位自定义 windows 优先，否则用「聊天设置 → 上班时段」）
function planWindow(plan, cfg) {
  const c = cfg || configNow();
  const custom = plan && Array.isArray(plan.windows) && plan.windows.length ? plan.windows : null;
  if (!workdayOn(c)) return { state: 'off', next: null };
  const wins = custom || workWindows(c);
  const now = nowMinutes();
  for (const w of wins) {
    const a = minutesOf(w.start), b = minutesOf(w.end);
    if (a == null || b == null) continue;
    if (now >= a && now < b) return { state: 'running', until: w.end };
  }
  // 还没到今天第一段 / 正在两段之间
  let next = null;
  for (const w of wins) {
    const a = minutesOf(w.start);
    if (a == null) continue;
    if (a > now && (next == null || a < next)) next = a;
  }
  if (next == null) return { state: 'off', next: null };
  return { state: 'sleeping', next: `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}` };
}

const ASK_PER_TICK = 2; // 一轮托管最多自动开口要几个人的联系方式
let _bridgePauseAnnounced = false;
function bridgeWriteBlocked() {
  const on = fs.existsSync(path.join(ROOT, 'bridge', 'PAUSED'));
  if (!on) { _bridgePauseAnnounced = false; return false; }
  if (!_bridgePauseAnnounced) {
    _bridgePauseAnnounced = true;
    console.log('[bridge] PAUSED 总闸仍在，自动打招呼 / 复聊 / 加友 / 外呼 / 平台补采本轮跳过');
  }
  return true;
}

function hostingTick() {
  if (bridgeWriteBlocked()) return { produced: 0, recycles: 0, asks: 0, paused: true };
  const h = hostingStore();
  let touched = false;
  const now = Date.now();
  // 深夜硬闸（对齐原版 quiet hours）：0 点到 6 点不对平台做任何自动操作，
  // 深夜打出去的招呼没人接，账号权重反而更差；6 点后自动恢复。
  const quietNight = new Date().getHours() < 6;
  // 风控暂停（模拟）：平台判定账号行为异常时挂起 riskUntil，到点自动恢复
  if (h.riskUntil) {
    if (now >= h.riskUntil) {
      delete h.riskUntil;
      logline('[ah:risk] 风控暂停到期，托管自动恢复');
      touched = true;
    } else {
      for (const [id, it] of Object.entries(h.items)) {
        if (!it || !it.on) continue;
        if (it.state !== 'risk') { it.state = 'risk'; touched = true; }
      }
      return { produced: 0, recycles: 0, riskUntil: h.riskUntil };
    }
  }
  // 不是「跑托管的那几天」或深夜就整体停手：周六日没人守，打出去的招呼没人接，
  // 账号权重反而更差。这里停得比「额度打光」更早、更彻底。
  const onDuty = !quietNight && workdayOn();
  // §65 G5：上下班按原版的记法记一条（今天几点到几点），只在状态翻转时记
  const wl = workWindows();
  const dutyA = wl[0] ? wl[0].start : '08:55';
  const dutyB = wl[wl.length - 1] ? wl[wl.length - 1].end : '21:50';
  if (onDuty && h.duty !== 'on') {
    h.duty = 'on'; touched = true;
    platLog('duty-on', 'BOSS 上班了，今天 ' + dutyA + '-' + dutyB + ' 自动招人');
  } else if (!onDuty && h.duty === 'on') {
    h.duty = 'off'; touched = true;
    platLog('duty-off', 'BOSS 下班了（今天 ' + dutyA + '-' + dutyB + '），明天上班前不再自动操作（自动回复也停）');
  }
  if (onDuty) platLog('login-boss', 'BOSS 招聘浏览器还没接登录态，读不到平台新消息；接上之后自动继续（本机这轮按演示数据跑）', 'warn');
  for (const [id, it] of Object.entries(h.items)) {
    if (!it || !it.on) continue;
    const p = positionOf(id);
    if (!p) continue;
    if (!onDuty) {
      const next = quietNight ? 'night' : 'off';
      if (it.state !== next) { it.state = next; touched = true; }
      continue;
    }
    if (p.status === '暂停') { if (it.state !== 'faulted') { it.state = 'faulted'; touched = true; } continue; }
    // 平台侧没开放/停招：招呼打不出去，先不为它找新人（对齐原版这句口径）
    if (p.platformStatus && String(p.platformStatus).indexOf('停招') >= 0) {
      if (platLog('closed-' + id, '「' + p.title + '」在平台后台还是停招/没开放，招呼打不出去，先不为它找新人（自动回复不受影响）—— 请去后台把职位开放', 'warn')) touched = true;
    }
    const w = planWindow(it.plan);
    if (w.state !== 'running') {
      const next = w.state === 'sleeping' ? 'sleeping' : 'off';
      if (it.state !== next) { it.state = next; touched = true; }
      continue;
    }
    if ((it.used || 0) >= greetCap(it)) {
      if (it.state !== 'capped') { it.state = 'capped'; touched = true; }
      if (platLog('cap-' + id, '今日推荐招呼预算已用完（' + (it.used || 0) + '/' + greetCap(it) + '）—— 暂停找新人；有结转/共享余额会自动续上，否则明日 0 点恢复（自动回复不受影响）', 'warn')) touched = true;
      continue;
    }
    if (it.state !== 'running') { it.state = 'running'; touched = true; }
    const last = it.lastProducedAt ? new Date(it.lastProducedAt).getTime() : 0;
    if (now - last >= PACE_MIN * 60 * 1000) {
      const made = produceLeads(id, 1);
      if (made.length) {
        touched = true;
        const cur = h.items[id] || it;
        logline(`[ah:cycle] ${p.title.slice(0, 8)}… 打了 1 个（今日 ${cur.used || 0}/${greetCap(cur)}）`);
        // 风控模拟（对齐原版「账号可能触发风控」）：当天打出 3 个以后小概率触发，
        // 挂起 riskUntil，全部托管腿停手，2 小时后自动恢复
        if ((cur.used || 0) >= 3 && Math.random() < 0.05) {
          h.riskUntil = now + 2 * 3600 * 1000;
          logline('[ah:risk] 平台疑似风控，托管暂停 2 小时（到点自动恢复）');
        }
      }
    }
  }
  // 开口时机（§26）：托管按岗位的「交换时机」自己开口要联系方式。
  // 每轮最多 2 个，只对「已经回过话、还没换到联系方式、也没有在途加友」的人动手；
  // 额度仍走 contactEnqueue 那一套，打满了就自然停手（不是绕过限流）。
  let asks = 0;
  if (onDuty) {
    for (const [id, it] of Object.entries(h.items)) {
      if (!it || !it.on || asks >= ASK_PER_TICK) continue;
      // 只有「这个岗位现在确实在干活」才替它开口：不在上班时段 / 已停手 / 风控 都不发；
      // 招呼额度打满（capped）不影响开口要联系方式——招呼打完了，跟进还要继续。
      if (planWindow(it.plan).state !== 'running') continue;
      const pos = positionOf(id);
      if (!pos) continue;
      const pool = (db.candidates || []).filter((c) => c.positionId === id && !LOST_STAGES.includes(c.stage) && c.stage !== '已入职' && !c.contactAt);
      for (const c of pool) {
        if (asks >= ASK_PER_TICK) break;
        if ((db.contacts || []).some((x) => x.candidateId === c.id && ['queued', 'requested', 'added'].includes(x.stage))) continue;
        const rule = askRule(c, pos);
        if (!rule.due) continue;
        const res = contactEnqueue(c, { source: 'timing' });
        if (!res.ok) { logline('[wx:timing] 开口没发出去：' + res.error); break; }
        asks += 1;
        touched = true;
        logline('[wx:timing] ' + c.name + ' 按「' + rule.timing + '」开口（' + rule.why + '）');
      }
    }
  }
  // 线索回收：久未处理的跟进回到队首
  const recycles = [];
  for (const t of db.tasks) {
    if (t.handled) continue;
    const born = new Date(t.retriedAt || t.createdAt || now).getTime();
    const age = now - born;
    if (age >= RETRY_HOURS * 3600 * 1000 && (t.retries || 0) < RETRY_MAX) {
      t.retries = (t.retries || 0) + 1;
      t.retriedAt = nowISO();
      t.urgent = true;
      recycles.push(t);
    }
  }
  if (recycles.length) {
    const ids = new Set(recycles.map((t) => t.id));
    const rest = db.tasks.filter((t) => !ids.has(t.id));
    db.tasks = recycles.concat(rest);
    logline(`[ah:reply] ${recycles.length} 条线索超过 ${RETRY_HOURS} 小时没跟上，已回收排到队首`);
    touched = true;
  }
  if (touched) saveDB();
  return { produced: Object.keys(h.items).filter((k) => h.items[k].on).length, recycles: recycles.length, asks };
}

/* ------------------------------------------------------------------
   复聊（对齐原版 auto-hosting-recontact）
   - 只捞「我方打过招呼、候选人从头到尾一条没回」的会话
   - 超过 RECONTACT_AFTER_HOURS 才捞；recontactCount 每人只捞一次
   - 按消息是否已读分「未读未回 / 已读未回」两套话术（原版按平台 read_state 分）
   - 跳过人工让位期（正在聊的不是失联）与关闭托管的候选人
   ------------------------------------------------------------------ */
const RECONTACT_AFTER_HOURS = 24;

function recontactTick() {
  if (bridgeWriteBlocked()) return { sent: 0, paused: true };
  const cfg = configNow();
  if (!cfg.auto.reply) return { sent: 0 };
  const now = Date.now();
  let sent = 0;
  // 模拟已读回执：发出超过 6 小时的我方消息，每轮有 30% 概率被「对方看过」
  for (const m of db.messages) {
    if ((m.role === 'me' || m.role === 'ai') && m.read !== true
      && now - new Date(m.at).getTime() > 6 * 3600 * 1000 && Math.random() < 0.3) m.read = true;
  }
  for (const c of db.candidates) {
    if (LOST_STAGES.includes(c.stage) || c.stage === '已入职') continue;
    if (c.recontactCount) continue;                               // 每人只捞一次
    if (c.aiHosting === false) continue;                          // 托管关了的不碰
    if (c.aiPausedUntil && new Date(c.aiPausedUntil).getTime() > now) continue; // 人工让位期
    if (unfitCooling(c)) continue;                                // §78 刚标过「不合适」，6 小时内不复聊
    const msgs = db.messages.filter((m) => m.candidateId === c.id).sort((a, b) => a.at.localeCompare(b.at));
    const last = msgs[msgs.length - 1];
    if (!last || (last.role !== 'me' && last.role !== 'ai')) continue; // 最后一条必须是我方说的
    if (msgs.some((m) => m.role === 'candidate')) continue;       // 对方回过话就不算失联
    const age = now - new Date(last.at).getTime();
    if (age < RECONTACT_AFTER_HOURS * 3600 * 1000) continue;
    const read = last.read === true;
    const text = read
      ? '看您之前看过消息了，还在考虑这个岗位吗？有疑问随时问我，我都在。'
      : '之前发的岗位信息您方便时看一下，不合适也没关系，有需要随时找我。';
    const stamp = Date.now() + Math.floor(Math.random() * 999);
    db.messages.push({
      id: 'm' + stamp, candidateId: c.id, role: 'ai', corrected: false,
      text, at: nowISO(), by: cfg.persona.name, recontact: read ? '已读未回' : '未读未回',
    });
    db.followups.push({
      id: 'f' + stamp, candidateId: c.id, at: nowISO(), by: cfg.persona.name,
      text: `AI 复聊（${read ? '已读未回' : '未读未回'}）：自动二次触达一条`,
      auto: true,
    });
    c.recontactCount = 1;
    c.recontactAt = nowISO();
    logline(`[ah:recontact] ${c.name}（${read ? '已读未回' : '未读未回'}）复聊一条`);
    sent += 1;
  }
  if (sent) { trimHistory(); saveDB(); }
  return { sent };
}


// AI 托管接话：候选人最后一句是他问的、而且还没被回过，就用知识库真回一条。
// 这一条是「岗位沉淀自动归档」的上游——只有真回话，问答才会真的被用上、才会带 qaRef 和命中数。
// 节奏限制：每轮最多 3 条、同一个人 6 小时内只自动回一次，避免把演示数据刷成一片。
const AI_REPLY_PER_TICK = 3;
const AI_REPLY_GAP_MS = 6 * 3600 * 1000;
function aiReplyTick() {
  if (bridgeWriteBlocked()) return { sent: 0, paused: true };
  const cfg = configNow();
  if (!cfg.auto.reply) return { sent: 0 };
  const now = Date.now();
  const pending = [];
  for (const c of db.candidates || []) {
    if (LOST_STAGES.includes(c.stage) || c.stage === '已入职') continue;
    if (c.aiHosting === false) continue;                       // 托管关了的不替人接话
    if (c.aiOn === false) continue;                            // §54 会话页上把「AI 托管」关掉的人，机器人不再插话
    if (c.aiPausedUntil && new Date(c.aiPausedUntil).getTime() > now) continue; // 人工让位期
    if (unfitCooling(c)) continue;                                // §78 刚标过「不合适」，6 小时内不替他接话
    if (c.aiAutoReplyAt && now - new Date(c.aiAutoReplyAt).getTime() < AI_REPLY_GAP_MS) continue;
    const msgs = (db.messages || []).filter((m) => m.candidateId === c.id).sort((a, b) => a.at.localeCompare(b.at));
    const last = msgs[msgs.length - 1];
    if (!last || last.role !== 'candidate') continue;           // 只有「他最后问了一句」才接
    pending.push({ c, last, at: new Date(last.at).getTime() });
  }
  // 等他最久的先接（跟「卡住的对话」那个排序一个道理）
  pending.sort((a, b) => a.at - b.at);
  let sent = 0;
  for (const { c, last } of pending.slice(0, AI_REPLY_PER_TICK)) {
    const say = aiSay(c, last.text);
    if (!say || !say.text) continue;
    const stamp = Date.now() + Math.floor(Math.random() * 999);
    db.messages.push({
      id: 'm' + stamp, candidateId: c.id, role: 'ai', corrected: false,
      text: say.text, qaRef: say.ref || null, at: nowISO(), by: cfg.persona.name,
    });
    c.aiAutoReplyAt = nowISO();
    const ref = say.ref;
    logline(`[ai-reply] 回了 ${c.name}${ref ? `（命中${ref.kind === 'place' ? '招聘地点' : '知识库'}「${String(ref.q || '').slice(0, 14)}」）` : '（兜底话术）'}`);
    sent += 1;
  }
  if (sent) { trimHistory(); saveDB(); }
  return { sent };
}

// 手动跑一轮：验收和「让 AI 现在接一句」都用这个入口，不用等 30 秒的 tick
route('POST', /^\/api\/ai-reply\/tick$/, () => {
  const r = aiReplyTick();
  return { ok: true, sent: r.sent, paused: !!r.paused, knowledge: { hits: ((db.knowledge || {}).qa || []).reduce((n, x) => n + (x.hits || 0), 0) } };
});

function hostingOneDecimal(v, d) {
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0) return d;
  return (Math.round(x * 10) / 10).toFixed(1);
}
function hostingClockPlus(hhmm, add) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return '';
  let mins = Number(m[1]) * 60 + Number(m[2]) + add;
  mins = ((mins % 1440) + 1440) % 1440;
  return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
}
function hostingRuntimeView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = {
    ok: true,
    paused,
    timers: 14,
    sends: false,
    message: paused
      ? 'bridge/PAUSED 仍在，托管循环只记状态，不打开平台、不发消息。'
      : '这里只读运行状态，不打开平台、不发消息。',
  };
  const n = (v, d = 0) => {
    const x = Number(v);
    return Number.isFinite(x) && x >= 0 ? Math.floor(x) : d;
  };
  if (q.scene === 'backoff-open') {
    const step = String(q.step || '') === '2' ? 2 : 1;
    const minutes = step === 2 ? 30 : 15;
    const until = hostingClockPlus(q.opened, minutes);
    const message = until
      ? ('boss auth 退避开窗 → 暂停到 ' + until)
      : ('boss auth 退避开窗 → 暂停 ' + minutes + ' 分钟');
    return { ...base, hold: 'ladder', bucket: 'auth', minutes, step, message: step === 2 ? (message + '。上一扇到点后再失败，阶梯加到 30 分钟。') : message };
  }
  if (q.scene === 'backoff-expired') {
    return { ...base, message: '退避窗到点自行结束，没有手动撤除。回复自己继续，不连着重算定时器。这里不打开会话。' };
  }
  if (q.scene === 'backoff-clear') {
    return {
      ...base,
      hold: 'ladder',
      bucket: 'auth',
      greet: 'inflight',
      message: '退避窗撤除 reason=manual bucket=auth risk_kind=- hold=ladder opened=' + String(q.opened || ''),
      note: '招呼还在跑时只排队再跑一轮。定时器重算保持 14 个。',
      triggers: [
        'triggerNow ▶ auto-hosting-reply',
        'triggerNow ▶ auto-hosting-boss-greet (inflight, rerun queued)',
        'triggerNow ▶ auto-hosting-boss-recontact',
        'triggerNow ▶ auto-hosting-smart-boss-recontact',
      ],
    };
  }
  if (q.scene === 'queue-oldest') {
    const pending = n(q.pending);
    const waitMin = n(q.waitMin);
    const fresh = n(q.fresh);
    const stale = q.stale == null || q.stale === '' ? pending : n(q.stale);
    const bucket = waitMin >= 120 ? '2 小时以上' : (waitMin >= 10 ? '10 分钟~2 小时' : '10 分钟以内');
    return {
      ...base,
      fresh,
      stale,
      message: '来信队列: 等最久的先回(已等 ' + waitMin + ' 分钟),待处理 ' + pending + ' 个会话,等了 ' + bucket + '的 ' + stale + ' 个',
      line: 'reply ▶ 1 conv(s) (fresh=' + fresh + ', stale=' + stale + ')',
    };
  }
  if (q.scene === 'queue-wait-65') {
    return { ...base, message: '20:43 那一轮来信队列已等 65 分钟，待处理仍是 8 个，都在 10 分钟到 2 小时。这里不打开会话。' };
  }
  if (q.scene === 'queue-wait-70') {
    return { ...base, message: '20:48 那一轮来信队列已等 70 分钟，待处理仍是 8 个，都在 10 分钟到 2 小时。这里不打开会话。' };
  }
  if (q.scene === 'queue-newest') {
    const pending = n(q.pending);
    const fresh = n(q.fresh);
    const stale = n(q.stale);
    return {
      ...base,
      message: '来信队列: 最新优先,待处理 ' + pending + ' 个会话',
      line: 'reply ▶ 1 conv(s) (fresh=' + fresh + ', stale=' + stale + ')',
    };
  }
  if (q.scene === 'fail-open') {
    return { ...base, attempt: '0/5', message: '打开会话即失败，重试 0/5，命令未执行。登录退避重新打开，仍是 15 分钟，阶梯不加长。' };
  }
  if (q.scene === 'fail-open-wait') {
    const queueSec = hostingOneDecimal(q.queueSec, '0.0');
    const execSec = hostingOneDecimal(q.execSec, '0.0');
    return { ...base, attempt: '0/5', message: '打开会话未执行，重试 0/5。排队 ' + queueSec + ' 秒 + 执行 ' + execSec + ' 秒。登录退避重新打开，仍是 15 分钟，阶梯不加长。' };
  }
  if (q.scene === 'fail-open-step') {
    const queueSec = hostingOneDecimal(q.queueSec, '0.0');
    const execSec = hostingOneDecimal(q.execSec, '0.0');
    return { ...base, attempt: '0/5', minutes: 30, message: '打开会话未执行，重试 0/5。排队 ' + queueSec + ' 秒 + 执行 ' + execSec + ' 秒。上一扇到点后再失败，登录退避加到 30 分钟。' };
  }
  if (q.scene === 'retry-same') {
    return { ...base, attempt: '0/5', message: '同一封隔了一扇退避又被挑中。上次命令没执行，尝试次数仍是 0/5，不累加。这里不打开会话。' };
  }
  if (q.scene === 'behavior') {
    return { ...base, logged: false, message: '本地行为读取结论是否，耗时 2.0 毫秒，平台请求 0 次。这笔不写进主日志。' };
  }
  if (q.scene === 'fault-during') {
    return { ...base, message: '登录退避开着时，招呼和打开会话停下。故障扫描仍每 30 秒记一轮，不探平台，也不等这扇窗结束。' };
  }
  if (q.scene === 'greet-clock') {
    const every = q.every == null || q.every === '' ? 20 : n(q.every);
    return { ...base, every, message: '招呼循环按自己的钟走，大约 ' + every + ' 分钟看一眼，不跟着退避窗的到点走。登录退避开着也照点看。窗口内没有可招呼的岗位就结束，不打开平台。' };
  }
  if (q.scene === 'greet-ten') {
    return { ...base, every: 10, message: '招呼循环大约每 10 分钟看一眼。窗口内没有可招呼的岗位就结束，不打开平台。' };
  }
  if (q.scene === 'greet-glance') {
    return { ...base, every: 10, message: '招呼循环大约每 10 分钟看一眼。21:03 这一眼窗口内没有可招呼的岗位，不打开平台。' };
  }
  if (q.scene === 'greet-glance-prior') {
    return { ...base, every: 10, message: '20:53 那一眼同样没有可招呼的岗位，和 21:03 隔了大约 10 分钟。不打开平台。' };
  }
  if (q.scene === 'greet-glance-2043') {
    return { ...base, every: 10, message: '20:43 那一眼同样没有可招呼的岗位，和 20:53 隔了大约 10 分钟。不打开平台。' };
  }
  if (q.scene === 'greet-glance-2033') {
    return { ...base, every: 10, message: '20:33 那一眼同样没有可招呼的岗位，和 20:43 隔了大约 10 分钟。不打开平台。' };
  }
  if (q.scene === 'greet-glance-2023') {
    return { ...base, every: 10, message: '20:23 那一眼同样没有可招呼的岗位，和 20:33 隔了大约 10 分钟。不打开平台。' };
  }
  if (q.scene === 'hold-keeps') {
    return { ...base, message: '收件箱 ' + n(q.count) + ' 条挂起已放开，已挂 ' + n(q.held) + ' 分钟，尝试 ' + n(q.attempts) + ' 次。这不撤登录退避，也不开始回复。这里不打开会话。' };
  }
  if (q.scene === 'hold-identity') {
    return { ...base, message: '两封挂起放开了，身份对不上。一封挂了 57 分钟，一封挂了 58 分钟，都试过 4 次。这不撤登录退避，也不开始回复。这里不打开会话。' };
  }
  if (q.scene === 'hold-deferred') {
    return { ...base, login: 'login_required', message: '两封身份还没齐，这一轮先放下。就绪 0，停放 0。登录失效，命令未执行。这不开始回复，也不打开会话。' };
  }
  if (q.scene === 'unpark-idle') {
    return { ...base, message: '空闲捎带取出 7 个，还停着 193 个。随后只归档，不触发回复。这里不打开会话。' };
  }
  if (q.scene === 'unpark-archived') {
    return { ...base, message: '捎带取出之后，来信队列是 7 个待处理会话。这 7 封只归档，待处理从 61 收到 54。不触发回复。这里不打开会话。' };
  }
  if (q.scene === 'minute-open') {
    return { ...base, message: '这一分钟 ' + n(q.windowSec) + ' 秒里只有打开会话 ' + n(q.open) + ' 次、失败 ' + n(q.openFail) + ' 次，没有发消息。汇总晚于那次失败写下。这里不补发。' };
  }
  if (q.scene === 'minute-auth') {
    return { ...base, message: '这一分钟 50 秒里只有打开会话 1 次、失败 1 次，耗时 32 毫秒，是登录失效，没有发消息。这里不补发。' };
  }
  if (q.scene === 'minute-auth-wait') {
    return { ...base, message: '这一分钟 45 秒里只有打开会话 1 次、失败 1 次，耗时 4983 毫秒，是登录失效，没有发消息。这里不补发。' };
  }
  if (q.scene === 'minute-list') {
    return { ...base, message: '这一分钟 50 秒里只有会话列表 1 次、失败 1 次，耗时 15 毫秒，是登录失效，没有发消息。这里不补发。' };
  }
  if (q.scene === 'minute-min') {
    return { ...base, restores: false, message: '这一分钟 52 秒里只有打开会话 1 次、失败 1 次，耗时 32 毫秒，是窗口最小化，没有发消息。这里不补发，也不还原窗口。' };
  }
  if (q.scene === 'fail-partial') {
    return { ...base, attempt: '1/5', message: '发到一半，已发 1/2，重试 1/5。' };
  }
  if (q.scene === 'recontact-fault') {
    return { ...base, message: '扫描跳过，没有符合条件的岗位，' + n(q.count) + ' 个岗位都是平台故障。30 秒后再记一轮，不探平台。' };
  }
  if (q.scene === 'recontact-live') {
    return { ...base, message: '实扫 0 页，停止原因是收件箱优先，覆盖未核实。今日 BOSS 额度 0/200。没有可复聊的，空闲 10 分钟。' };
  }
  if (q.scene === 'login-logout') return { ...base, login: 'login_required', message: '退出返回成功，仍记为需要登录。' };
  if (q.scene === 'logout-keeps') return { ...base, login: 'login_required', minutes: 30, message: '退出返回成功，仍记为需要登录。这不撤掉这扇 30 分钟退避，也不重新登录，不打开会话。' };
  if (q.scene === 'login-agreement') return { ...base, login: 'login_required', message: '当前登录状态已失效。' };
  if (q.scene === 'login-expired-keeps') return { ...base, login: 'login_required', minutes: 30, message: '当前登录状态已失效。这不撤掉这扇 30 分钟退避，也不重新登录，不打开会话。' };
  if (q.scene === 'login-unknown') return { ...base, login: 'unknown', message: '登录状态未知。' };
  if (q.scene === 'login-null') return { ...base, login: 'unknown', message: '登录状态未知，原因是空的。这不撤掉登录退避，也不重新登录，不打开会话。' };
  if (q.scene === 'im-unknown') return { ...base, im: 'unknown', message: '聊天连接从被踢变成未知，尚未观察到当前账号的聊天连接。' };
  if (q.scene === 'hold-release') {
    return { ...base, message: '收件箱 ' + n(q.count) + ' 条挂起已放开，已挂 ' + n(q.held) + ' 分钟，尝试 ' + n(q.attempts) + ' 次。' };
  }
  if (q.scene === 'cli-idle') return { ...base, spawns: false, message: '出网工具空闲 30 分钟后自己退出，这里不拉起它。' };
  if (q.scene === 'cli-ensure') return { ...base, spawns: false, message: '出网工具空闲 30 分钟后自己退出。下一次调用本来会把它拉起来。这里不拉起它，也不打开会话。' };
  if (q.scene === 'window-min') return { ...base, restores: false, message: '浏览器窗口最小化着。这里不还原窗口，这一轮推荐招呼跳过，不发。环境退避按自动撤除记，不打开会话。' };
  if (q.scene === 'outside-window') {
    const raw = q.delay == null ? '' : String(q.delay).trim();
    if (!raw) return { ...base, probes: false, message: '接管复聊排到了窗口外面，故障扫描这一轮停下。这里不打开会话，不探平台。' };
    if (!/^\d{1,6}$/.test(raw)) return { ...base, probes: false, message: '延后秒数未识别，这一轮不跑。这里不打开会话，不探平台。' };
    return { ...base, delay: Number(raw), probes: false, message: '接管复聊排到了窗口外面，故障扫描这一轮停下，下一轮延后 ' + raw + ' 秒。这里不打开会话，不探平台。' };
  }
  if (q.scene === 'recontact-parked') {
    return { ...base, delay: 47814, probes: false, message: '接管复聊排到了窗口外面，故障扫描这一轮停下，下一轮延后 47814 秒。这里不打开会话，不探平台。' };
  }
  if (q.scene === 'pace-due') {
    const raw = q.due == null ? '' : String(q.due).trim();
    if (!raw) return { ...base, sent: 0, message: '这一段招呼额度到期，已发 0。窗口内没有可招呼的岗位，不打开平台。' };
    if (!/^\d{1,3}$/.test(raw)) return { ...base, sent: 0, message: '应付个数未识别，已发 0。这里不打开平台。' };
    return { ...base, due: Number(raw), sent: 0, message: '这一段招呼额度到期，应付 ' + raw + ' 个，已发 0。窗口内没有可招呼的岗位，不打开平台。' };
  }
  if (q.scene === 'backoff-env') {
    const until = hostingClockPlus(q.opened, 5);
    const head = until ? ('boss env 退避开窗 → 暂停到 ' + until) : 'boss env 退避开窗 → 暂停 5 分钟';
    return { ...base, hold: 'env', minutes: 5, restores: false, attempt: '0/5', message: head + '。窗口还最小化着，这里不还原。这一轮回复 0/1，失败记 0，重试仍是 0/5。排队 0.0 秒 + 执行 0.0 秒。这里不打开会话。' };
  }
  if (q.scene === 'env-clear') {
    const raw = String(q.opened || '').trim();
    const opened = raw ? hostingClockPlus(raw, 0) : '';
    const head = opened ? ('环境退避在 ' + opened + ' 打开，还没到 5 分钟就按自动撤除。') : '环境退避还没到 5 分钟就按自动撤除。';
    return { ...base, hold: 'ladder', restores: false, message: head + '阶梯保持不变。这里不还原窗口，不打开会话。' };
  }
  if (q.scene === 'fail-login') {
    const until = hostingClockPlus(q.opened, 15);
    const head = until
      ? ('登录失效，命令未执行。登录退避重新打开，仍是 15 分钟，到 ' + until + '。')
      : '登录失效，命令未执行。登录退避重新打开，仍是 15 分钟。';
    return { ...base, login: 'login_required', minutes: 15, attempt: '0/5', message: head + '这一轮回复 0/1，失败记 1，重试仍是 0/5。排队 0.0 秒 + 执行 0.0 秒。这里不重新登录，不打开会话。' };
  }
  if (q.scene === 'fail-login-step') {
    const until = hostingClockPlus(q.opened, 30);
    const head = until
      ? ('登录失效，命令未执行。上一扇到点后再失败，登录退避加到 30 分钟，到 ' + until + '。')
      : '登录失效，命令未执行。上一扇到点后再失败，登录退避加到 30 分钟。';
    return { ...base, login: 'login_required', minutes: 30, attempt: '0/5', message: head + '这一轮回复 0/1，失败记 1，重试仍是 0/5。排队 0.0 秒 + 执行 5.0 秒。这里不重新登录，不打开会话。' };
  }
  if (q.scene === 'archive') return { ...base, message: '仅归档事件，不触发回复。' };
  if (q.scene === 'recalibrate') return { ...base, message: '托管定时器重算，数量仍是 14，不接着触发循环。' };
  if (q.scene === 'recalibrate-quiet') return { ...base, probes: false, message: '托管定时器重算，数量仍是 14，不接着触发循环。这里不打开会话，不探平台。' };
  if (q.scene === 'greet-empty') return { ...base, message: '窗口内没有可招呼的岗位。' };
  if (q.scene === 'priority-cleared') return { ...base, message: '回复不再占优先级之后，接管扫描和复聊恢复。' };
  return base;
}
route('GET', /^\/api\/hosting\/runtime$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return hostingRuntimeView({
    scene: q.get('scene') || '',
    opened: q.get('opened') || '',
    pending: q.get('pending'),
    waitMin: q.get('waitMin'),
    fresh: q.get('fresh'),
    stale: q.get('stale'),
    count: q.get('count'),
    queueSec: q.get('queueSec'),
    execSec: q.get('execSec'),
    held: q.get('held'),
    attempts: q.get('attempts'),
    step: q.get('step'),
    windowSec: q.get('windowSec'),
    open: q.get('open'),
    openFail: q.get('openFail'),
    every: q.get('every'),
    delay: q.get('delay'),
    due: q.get('due'),
  });
});

function leadStageView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false, advances: false };
  const known = [
    ['greeted', '已打招呼'],
    ['replied', '已回复'],
    ['qualifying', '资格确认中'],
    ['qualified', '已合格'],
    ['converted', '已转化'],
    ['rejected', '已拒绝'],
    ['manual', '转人工'],
  ];
  const raw = String(q.stage || '').trim();
  if (!raw) {
    return { ...base, message: '线索阶段只记账：已打招呼、已回复、资格确认中、已合格，然后是已转化、已拒绝或转人工。这里不推进，不收集手机号或微信号，不打开会话。' };
  }
  const low = raw.toLowerCase();
  const hit = known.find(([key, label]) => low === key || raw === label);
  if (!hit) return { ...base, message: '阶段未识别，不推进。' };
  return { ...base, stage: hit[0], label: hit[1], message: '这条线索记为' + hit[1] + '。不推进到下一段，不收集手机号或微信号，不打开会话。' };
}
route('GET', /^\/api\/hosting\/stage$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return leadStageView({ stage: q.get('stage') || '' });
});

function dayPaceMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}
function dayPaceView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false };
  if (q.scene === 'park') {
    const cap = Math.max(1, syncCommitNum(q.cap) || 200);
    const after = q.after == null || q.after === '' ? syncCommitNum(q.parked) : syncCommitNum(q.after);
    return { ...base, message: '停放已满 ' + cap + '。捎带取出后剩 ' + after + '。已完成的会话可以再入队，待处理数不必单调下降。' };
  }
  const jobs = syncCommitNum(q.jobs);
  const quota = q.quota == null || q.quota === '' ? 10 : syncCommitNum(q.quota);
  const sent = syncCommitNum(q.sent);
  const target = jobs * quota;
  const tail = jobs + ' 个岗位各 ' + quota + '，目标 ' + target + '，已发 ' + sent + '。招呼和回复开着，复聊和扫人关着。';
  const now = dayPaceMinutes(q.now);
  const spans = String(q.windows || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const parts = s.split('-');
    return { raw: s, start: dayPaceMinutes(parts[0]), end: dayPaceMinutes(parts[1]) };
  }).filter((s) => s.start != null && s.end != null);
  if (now == null || !spans.length) {
    return { ...base, target, message: '没有可判断的时段，不把额度排进窗口。' + tail };
  }
  const open = spans.filter((s) => s.end > now);
  if (!open.length) {
    const label = spans.map((s) => s.raw.replace('-', ' 到 ')).join('、');
    return { ...base, target, placed: false, message: '今天只有' + (spans.length > 1 ? '这些时段' : '一段') + ' ' + label + '，现在已经过了，整天额度排不下。' + tail + '窗口内没有可招呼的岗位。' };
  }
  return { ...base, target, placed: true, message: '还有时段可排。' + tail };
}
route('GET', /^\/api\/hosting\/pace$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return dayPaceView({
    scene: q.get('scene') || '',
    windows: q.get('windows') || '',
    now: q.get('now') || '',
    jobs: q.get('jobs'),
    quota: q.get('quota'),
    sent: q.get('sent'),
    cap: q.get('cap'),
    parked: q.get('parked'),
    after: q.get('after'),
  });
});

function laneLeaseView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false, lane: 'one-at-a-time' };
  if (q.scene === 'done') {
    const replied = syncCommitNum(q.replied);
    const total = Math.max(1, q.total == null || q.total === '' ? 1 : syncCommitNum(q.total));
    const failed = syncCommitNum(q.failed);
    const cli = syncCommitNum(q.cli);
    const queueSec = hostingOneDecimal(q.queueSec, '0.0');
    const execSec = hostingOneDecimal(q.execSec, '0.0');
    return { ...base, message: '本轮回复 ' + replied + '/' + total + '，失败 ' + failed + '。命令 ' + cli + ' 次：排队 ' + queueSec + ' 秒 + 执行 ' + execSec + ' 秒。' };
  }
  const priority = q.priority == null || q.priority === '' ? 1 : syncCommitNum(q.priority);
  const wait = hostingOneDecimal(q.waitSec, '0.0');
  if (q.busy === '1' || q.busy === 'true') {
    return { ...base, granted: false, message: '同一条招聘通道一次只处理一个会话。通道忙，这次等了 ' + wait + ' 秒还没拿到，优先级 ' + priority + '。这里不打开会话。' };
  }
  if (Number(wait) > 0) {
    return { ...base, granted: true, message: '同一条招聘通道一次只处理一个会话。等了 ' + wait + ' 秒后拿到，优先级 ' + priority + '。这里不打开会话。' };
  }
  return { ...base, granted: true, message: '同一条招聘通道一次只处理一个会话。通道空着，不用等，优先级 ' + priority + '。这里不打开会话。' };
}
route('GET', /^\/api\/hosting\/lane$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return laneLeaseView({
    scene: q.get('scene') || '',
    busy: q.get('busy') || '',
    waitSec: q.get('waitSec'),
    priority: q.get('priority'),
    replied: q.get('replied'),
    total: q.get('total'),
    failed: q.get('failed'),
    cli: q.get('cli'),
    queueSec: q.get('queueSec'),
    execSec: q.get('execSec'),
  });
});

const TRACE_EDU = ['高中', '大专', '本科', '中专/中技'];
function replyTraceView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false };
  if (q.scene === 'stages') {
    const view = hostingOneDecimal(q.viewSec, '0.0');
    const turns = hostingOneDecimal(q.turnsSec, '0.0');
    const send = hostingOneDecimal(q.sendSec, '0.0');
    return { ...base, message: '回复按打开、闸门、筛选、附上、回合、发送这六步记时。打开 ' + view + ' 秒，回合 ' + turns + ' 秒，发送 ' + send + ' 秒。这里不发送。' };
  }
  if (q.scene === 'unbound') return { ...base, message: '这封还没绑到岗位，按未绑定流程记一笔。这里不发送。' };
  if (q.scene === 'platform-default') return { ...base, message: '按平台默认流程记一笔回复。这里不发送。' };
  if (q.scene === 'pick') return { ...base, message: '硬筛挑了年龄。邀请动作只记账，这里不发出。' };
  if (q.scene === 'edu') {
    const level = TRACE_EDU.includes(q.level) ? q.level : '';
    return { ...base, message: level ? ('学历回填记为' + level + '。不记学校。') : '学历未识别，不回填。' };
  }
  if (q.scene === 'register') return { ...base, stage: '沟通中', message: '硬筛通过后做零模型的粗登记，来源是会话，阶段停在沟通中。这里不发送。' };
  return { ...base, message: '还没有这封回复的过程记录。这里不发送。' };
}
route('GET', /^\/api\/hosting\/trace$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return replyTraceView({
    scene: q.get('scene') || '',
    viewSec: q.get('viewSec'),
    turnsSec: q.get('turnsSec'),
    sendSec: q.get('sendSec'),
    level: q.get('level') || '',
  });
});

function replyPrepView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false };
  if (q.scene === 'archive') {
    const msgs = syncCommitNum(q.msgs);
    const said = syncCommitNum(q.said);
    return { ...base, message: '生成下一句之前，先把已有聊天归档，这次收进 ' + msgs + ' 条，再数这一轮对方说了 ' + said + ' 句。归档本身不触发回复。' };
  }
  if (q.scene === 'deliver') {
    const choice = q.choice === 'wechat' ? '换微信' : '';
    return { ...base, message: choice ? '交付首选换微信，只记这个选择。这里不发出。' : '交付选择未识别，不发出。' };
  }
  if (q.scene === 'minute') {
    const windowSec = syncCommitNum(q.windowSec);
    const send = syncCommitNum(q.send);
    const sendFail = syncCommitNum(q.sendFail);
    const open = syncCommitNum(q.open);
    const openFail = syncCommitNum(q.openFail);
    return { ...base, message: '这一分钟 ' + windowSec + ' 秒里，发消息 ' + send + ' 次、失败 ' + sendFail + ' 次，打开会话 ' + open + ' 次、失败 ' + openFail + ' 次。这里不补发。' };
  }
  return { ...base, message: '还没有生成前的准备记录。这里不发送。' };
}
route('GET', /^\/api\/hosting\/prep$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return replyPrepView({
    scene: q.get('scene') || '',
    msgs: q.get('msgs'),
    said: q.get('said'),
    choice: q.get('choice') || '',
    windowSec: q.get('windowSec'),
    send: q.get('send'),
    sendFail: q.get('sendFail'),
    open: q.get('open'),
    openFail: q.get('openFail'),
  });
});

function replyConfirmView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false, writesPlatform: false };
  if (q.scene === 'greeting') {
    const wait = hostingOneDecimal(q.waitSec, '0.0');
    return { ...base, message: '招呼语已记到岗位，状态是确认写下。接着等通道 ' + wait + ' 秒。这里不写到平台，也不列平台会话。' };
  }
  if (q.scene === 'contact') return { ...base, message: '联系方式这一轮还是待定，问题清单是空的，不追问。' };
  if (q.scene === 'resume') return { ...base, message: '这一轮没有要简历。' };
  if (q.scene === 'scope') return { ...base, message: '入站范围停在这个岗位，不扩到别的岗位。' };
  if (q.scene === 'kicked') return { ...base, login: 'login_required', message: '账号登录异常，请重新登录。聊天被踢下线。这里不重新登录。' };
  return { ...base, message: '还没有这封的确认记录。这里不写到平台。' };
}
route('GET', /^\/api\/hosting\/confirm$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return replyConfirmView({
    scene: q.get('scene') || '',
    waitSec: q.get('waitSec'),
  });
});

function dutyShiftView(input) {
  const q = input || {};
  const paused = bridgeWriteBlocked();
  const base = { ok: true, paused, sends: false, replyLatched: false, lanes: ['zhipin', 'wuba', 'yupao'] };
  const tail = '通道挂上智联、58、鱼泡，回复锁是关的。这里不因为上班就回复。';
  const now = dayPaceMinutes(q.now);
  if (now == null) return { ...base, message: '没有给出时间，不判断今天上不上班。' + tail };
  const start = dayPaceMinutes('08:50');
  const bossEnd = dayPaceMinutes('21:35');
  const wubaEnd = dayPaceMinutes('21:42');
  if (now < start) return { ...base, boss: false, wuba: false, message: 'BOSS 和 58 都还没上班。' + tail };
  const boss = now <= bossEnd;
  const wuba = now <= wubaEnd;
  let head = 'BOSS 和 58 都已下班。';
  if (boss && wuba) head = 'BOSS 上班(今天 08:50–21:35)。58 上班(今天 08:50–21:42)。';
  else if (!boss && wuba) head = 'BOSS 已下班。58 还在上班(今天 08:50–21:42)。';
  return { ...base, boss, wuba, message: head + tail };
}
route('GET', /^\/api\/hosting\/duty$/, (m, req, url) => {
  const q = url && url.searchParams ? url.searchParams : new URLSearchParams();
  return dutyShiftView({ now: q.get('now') || '' });
});

route('POST', /^\/api\/hosting\/tick$/, () => {
  const r = hostingTick();
  const rc = recontactTick();
  const ct = contactTick();
  return { ok: true, ...r, recontact: rc.sent, contact: ct, hosting: hostingState(), boot: { remaining: todayQueue().distinct.length } };
});

/* ------------------------------------------------------------------
   联系方式交换状态机（对齐原版 wx 状态机，模拟层）
   - 阶段：queued（排队）→ requested（申请已发出）→ added（已添加）/ failed（没加上）
   - 加友走 24h 滚动额度（settings.caps.wechatPerDay）
   - added 后播报一条 AI 消息（对齐原版 auto-hosting-add-notify）
   ------------------------------------------------------------------ */
const CONTACT_STAGE_LABEL = { queued: '排队中', requested: '等待求职者通过', added: '已添加', failed: '没加上' };

function contactToday() {
  const k = dayKey();
  if (!db.contactDaily || db.contactDaily.date !== k) db.contactDaily = { date: k, count: 0 };
  return db.contactDaily;
}

function contactTick() {
  if (bridgeWriteBlocked()) return { requested: 0, added: 0, failed: 0, paused: true };
  const now = Date.now();
  const out = { requested: 0, added: 0, failed: 0 };
  const contacts = db.contacts || [];
  for (const ct of contacts) {
    const c = candidateOf(ct.candidateId);
    if (!c || LOST_STAGES.includes(c.stage)) continue;
    // 排队 → 申请发出（下一轮自动走，模拟进入加友队列）
    if (ct.stage === 'queued') {
      ct.stage = 'requested'; ct.requestedAt = nowISO(); out.requested += 1;
      // 「让对方主动添加微信」：不替他加，改为把引导话术发过去，请对方来加我们
      if (ct.passive) {
        const guide = String(ct.guide || HUNT_GUIDE_DEFAULT_TEXT).trim();
        const stamp = Date.now() + Math.floor(Math.random() * 999);
        db.messages.push({ id: 'm' + stamp, candidateId: c.id, role: 'ai', corrected: false, text: guide, at: nowISO(), by: configNow().persona.name, notify: '请他主动加微信' });
        logline('[wx:passive] 已请 ' + c.name + ' 主动加微信（引导话术：' + guide.slice(0, 20) + '…）');
      }
      continue;
    }
    // 申请发出 10 分钟后出结果：70% 通过，没通过的标失败（模拟对方不通过 / 号被限流）
    if (ct.stage === 'requested') {
      const age = now - new Date(ct.requestedAt || ct.at).getTime();
      if (age >= 10 * 60 * 1000) {
        if (Math.random() < 0.7) {
          ct.stage = 'added'; ct.addedAt = nowISO(); out.added += 1;
          c.contactAdded = true;
          // 换到了联系方式：以前只写 contactAdded，于是「今天换到几个」永远对不上；
          // §26 起在这里一并写 contactAt / contactVia，统计口径才跟加友状态机对齐。
          c.contactAt = ct.addedAt || nowISO();
          c.contactVia = 'wechat';
          const stamp = Date.now() + Math.floor(Math.random() * 999);
          db.messages.push({
            id: 'm' + stamp, candidateId: c.id, role: 'ai', corrected: false,
            text: '微信已经加上了，岗位细节我发您看看，有问题随时说。',
            at: nowISO(), by: configNow().persona.name, notify: '加友结果播报',
          });
          db.followups.push({
            id: 'f' + stamp, candidateId: c.id, at: nowISO(), by: configNow().persona.name,
            text: '微信已添加（自动加友成功）', auto: true,
          });
          logline(`[ah:add-notify] ${c.name} 微信已加上，已回平台会话播报`);
        } else {
          ct.stage = 'failed'; ct.failedAt = nowISO(); out.failed += 1;
          db.followups.push({
            id: 'f' + Date.now() + Math.floor(Math.random() * 999), candidateId: c.id,
            at: nowISO(), by: configNow().persona.name, text: '加微信没成功（对方未通过），可以电话联系', auto: true,
          });
        }
      }
    }
  }
  if (out.requested || out.added || out.failed) saveDB();
  return out;
}

// 把候选人放进加友队列：手动点「要微信」和托管按「交换时机」自动开口都走这里，
// 额度、选号线、去重只写一份，免得两边口径打架。
const HUNT_GUIDE_DEFAULT_TEXT = '那你加我下哈，我这加好友数量上限了';
function contactEnqueue(c, opts) {
  const o = opts || {};
  const caps = db.settings.caps;
  const today = contactToday();
  const going = (db.contacts || []).find((x) => x.candidateId === c.id && ['queued', 'requested'].includes(x.stage));
  if (going) return { ok: true, contact: going, note: '已经在加友队列里了', already: true };
  const todayKey = dayKey();
  const sentOnLine = (id) => (db.contacts || []).filter((ct) => ct.lineId === id && localDay(ct.requestedAt || ct.at) === todayKey).length;
  const pickLine = () => {
    if (o.lineId) return lineList().find((x) => x.id === o.lineId) || null;
    let best = null;
    let bestSent = Infinity;
    for (const ln of activeLines()) {
      const sent = sentOnLine(ln.id);
      if (sent < lineCapOf(ln).perDay && sent < bestSent) { best = ln; bestSent = sent; }
    }
    return best || activeLines()[0] || null;
  };
  const ln = pickLine();
  const totalCap = lineTotalCap() || caps.wechatPerDay;
  const lineCap = ln ? lineCapOf(ln).perDay : totalCap;
  const lineSent = ln ? sentOnLine(ln.id) : today.count;
  if (lineSent >= lineCap) {
    return { ok: false, error: '「' + (ln ? ln.name : '默认号线') + '」今天的加友额度已用尽（' + lineSent + '/' + lineCap + '），换条号线或等明天' };
  }
  if (today.count >= totalCap) {
    return { ok: false, error: '今天加友总额度已用尽（' + today.count + '/' + totalCap + '），额度滚动恢复后再发' };
  }
  const p = positionOf(c.positionId);
  const h = p ? huntOf(p) : null;
  const ct = { id: 'ct' + Date.now(), candidateId: c.id, kind: 'wechat', stage: 'queued', at: nowISO(), lineId: ln ? ln.id : undefined };
  if (o.source === 'timing') ct.askedBy = 'timing';
  if (h && h.askAddWechat) {
    ct.passive = true;
    ct.guide = String(h.wechatGuide || HUNT_GUIDE_DEFAULT_TEXT).trim();
  }
  db.contacts = db.contacts || [];
  db.contacts.push(ct);
  today.count += 1;
  logline('[wx] ' + c.name + ' 加入加友队列（' + (ln ? ln.name : '默认号线') + ' · 今日该号 ' + (lineSent + 1) + '/' + lineCap + ' · 全号累计 ' + today.count + '/' + totalCap + '）' + (ct.passive ? ' · 请他主动加我' : ''));
  saveDB();
  return { ok: true, contact: ct, quota: { used: today.count, cap: totalCap, line: ln ? { id: ln.id, name: ln.name, used: lineSent + 1, cap: lineCap } : null } };
}
route('POST', /^\/api\/candidates\/([\w-]+)\/contact$/, async (m, req) => {
  const body = await readBody(req);
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不加友' }];
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '没有这个候选人' }];
  if (LOST_STAGES.includes(c.stage) || c.stage === '已入职') return [400, { error: '这个人已经不在流程里了' }];
  const action = String(body.action || 'request');
  if (action === 'request') {
    const p = positionOf(c.positionId);
    const rule = askRule(c, p);
    const res = contactEnqueue(c, { lineId: body.lineId, source: 'manual' });
    if (!res.ok) return [400, { error: res.error }];
    if (!res.already && !rule.due) logline('[wx:manual] ' + c.name + ' 人工提前开口（' + rule.timing + '：' + rule.why + '）');
    return [200, Object.assign({ ok: true }, res, { ask: rule })];
  }
  return [400, { error: '不认识这个操作' }];
});

/* ------------------------------------------------------------------
   AI 电话外呼（对齐原版 AI 外呼，模拟层）
   - POST /api/candidates/:id/callout 发起，30 秒内出结果
   - 70% 接通：按 30–120 秒通话 + 随机意向；否则标「没接通」
   - 结果写跟进流水，团队页/日报能看到
   ------------------------------------------------------------------ */
const CALL_INTENTS = ['有意向', '再考虑一下', '暂不考虑'];

route('POST', /^\/api\/candidates\/([\w-]+)\/callout$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不外呼' }];
  const c = candidateOf(m[1]);
  if (!c) return [404, { error: '没有这个候选人' }];
  if (!c.phone) return [400, { error: '这个人没有手机号，外呼打不了' }];
  if (LOST_STAGES.includes(c.stage) || c.stage === '已入职') return [400, { error: '这个人已经不在流程里了' }];
  const going = (db.calls || []).find((x) => x.candidateId === c.id && x.stage === 'calling');
  if (going) return [200, { ok: true, call: going, note: '已经在呼叫中' }];
  db.calls = db.calls || [];
  const call = { id: 'cl' + Date.now(), candidateId: c.id, phone: c.phone, stage: 'calling', at: nowISO() };
  db.calls.push(call);
  logline(`[call:ai] AI 外呼 ${c.name}（${c.phone}）`);
  saveDB();
  return [200, { ok: true, call }];
});

function calloutTick() {
  if (bridgeWriteBlocked()) return { done: 0, paused: true };
  const now = Date.now();
  let done = 0;
  for (const call of db.calls || []) {
    if (call.stage !== 'calling') continue;
    const age = now - new Date(call.at).getTime();
    if (age < 30 * 1000) continue; // 模拟响铃
    const c = candidateOf(call.candidateId);
    const stamp = Date.now() + Math.floor(Math.random() * 999);
    if (c && Math.random() < 0.7) {
      const sec = 30 + Math.floor(Math.random() * 90);
      const intent = CALL_INTENTS[Math.floor(Math.random() * CALL_INTENTS.length)];
      call.stage = 'connected'; call.durationSec = sec; call.intent = intent; call.doneAt = nowISO();
      db.followups.push({
        id: 'f' + stamp, candidateId: c.id, at: nowISO(), by: configNow().persona.name,
        text: `AI 外呼，已接通（约 ${Math.round(sec / 60) || 1} 分钟）：意向=${intent}`, auto: true,
      });
      logline(`[call:ai] ${c.name} 接通 ${sec}s，意向=${intent}`);
    } else {
      call.stage = 'no-answer'; call.doneAt = nowISO();
      if (c) db.followups.push({
        id: 'f' + stamp, candidateId: c.id, at: nowISO(), by: configNow().persona.name,
        text: 'AI 外呼，没接通，稍后可再试一次', auto: true,
      });
      logline(`[call:ai] ${c ? c.name : call.candidateId} 没接通`);
    }
    done += 1;
  }
  if (done) saveDB();
  return { done };
}

function hostingOn(id, mode, greetPerDay, replyOn) {
  const h = hostingStore();
  const it = h.items[id] || {};
  h.items[id] = {
    ...it,
    on: true,
    since: it.since || nowISO(),
    mode: mode || it.mode || 'smart',
    greetPerDay: greetPerDay != null ? greetPerDay : (it.greetPerDay || 30),
    replyOn: replyOn != null ? !!replyOn : (it.replyOn !== false),
    used: it.used || 0,
    state: it.state || 'running',
    plan: it.plan || { windows: [] },
  };
  // 模板 drift（对齐原版「已单独改过」）：岗位关联过模板、又在模板之外改了配置，就记下改动时间
  markTemplateDrift(id, h.items[id]);
  return h.items[id];
}

// §67 L4：岗位停招时托管会被关掉（hostingOff 只把 on 置 false，配置还在 items 里）。
// 但「恢复招聘」之后要人记得回来手动再开一次——这里把停招那一刻的托管配置留一份，
// 恢复时拿它问一句「按原样接回吗」，而不是让人凭记忆重配。
function posResumeStore() { db.posResume = db.posResume || {}; return db.posResume; }

// 岗位的模板引用记录：appliedAt 是最后一次应用时间，driftAt 是之后被单独改过的时间
function templateRefs() { db.templateRefs = db.templateRefs || {}; return db.templateRefs; }

function markTemplateDrift(posId, item) {
  const refs = templateRefs();
  const ref = refs[posId];
  if (!ref) return;
  const tpl = (db.templates || []).find((t) => t.id === ref.templateId);
  if (!tpl) return;
  const drift = item.mode !== tpl.payload.mode
    || Number(item.greetPerDay) !== Number(tpl.payload.greetPerDay)
    || !!item.replyOn !== !!tpl.payload.replyOn;
  if (drift && !ref.driftAt) {
    ref.driftAt = nowISO();
    logline(`[模板] 岗位 ${item.title || posId} 在模板「${tpl.name}」之外被单独改过，已标「已单独改过」`);
  }
}

function hostingOff(id) {
  const h = hostingStore();
  if (h.items[id]) {
    h.items[id].on = false;
    h.items[id].state = 'off';
    h.items[id].stoppedAt = nowISO();
  }
}

route('GET', /^\/api\/hosting$/, () => hostingState());


// §67 L4：停招→恢复之后，把托管按停招前的样子接回（额度 / 模式 / 回复开关照旧）。
route('POST', /^\/api\/positions\/([\w-]+)\/resume-hosting$/, async (m, req) => {
  const p = db.positions.find((x) => x.id === m[1]);
  if (!p) return [404, { error: '岗位不存在' }];
  const store = posResumeStore();
  const off = store[p.id];
  if (!off) return { ok: false, error: '没有停招前的托管可接回' };
  if (p.status !== '招聘中') return [400, { error: '岗位还在停招，先恢复招聘再开托管' }];
  const h = hostingStore();
  const cur = Object.keys(h.items).filter((k) => h.items[k].on).length;
  if (!(h.items[p.id] && h.items[p.id].on) && cur >= h.cap) {
    return [400, { error: `同时自动招人的岗位数已达上限（最多 ${h.cap} 个）。要给这个岗位开，请先关掉一个。`, capped: true, cap: h.cap, used: cur }];
  }
  const it = hostingOn(p.id, off.mode, off.greetPerDay, off.replyOn);
  if (typeof off.rechatOn === 'boolean') it.rechatOn = off.rechatOn;
  // 同一天接着算：停招前已经用掉的额度不重置，否则等于白送一轮
  if (off.usedDay && off.usedDay === dayKey()) it.used = Math.max(Number(it.used) || 0, Number(off.used) || 0);
  delete store[p.id];
  saveDB();
  logline(`[hosting] 按停招前的配置接回 ${p.title}（每天 ${off.greetPerDay} 个招呼${off.mode === 'smart' ? ' · 智能' : ' · 自定义'}${off.replyOn ? ' · 自动回复开' : ''}）`);
  return { ok: true, hosting: hostingState(), position: positionSummary(p.id) };
});

// 先不接：把这份留底的托管扔掉（人自己决定重配，或者这一轮就不开）
route('POST', /^\/api\/positions\/([\w-]+)\/resume-dismiss$/, async (m) => {
  const p = db.positions.find((x) => x.id === m[1]);
  if (!p) return [404, { error: '岗位不存在' }];
  const store = posResumeStore();
  const had = !!store[p.id];
  delete store[p.id];
  saveDB();
  if (had) logline(`[hosting] ${p.title}：停招前的托管先不接回（留底已清掉）`);
  return { ok: true, cleared: had };
});

route('POST', /^\/api\/hosting\/toggle$/, async (m, req) => {
  const body = await readBody(req);
  const p = db.positions.find((x) => x.id === body.id);
  if (!p) return [404, { error: '岗位不存在' }];
  const h = hostingStore();
  const on = !!body.on;
  if (on) {
    if (p.status === '暂停') return [400, { error: '岗位已暂停，先恢复招聘再开' }];
    const cur = Object.keys(h.items).filter((k) => h.items[k].on).length;
    if (!(h.items[p.id] && h.items[p.id].on) && cur >= h.cap) {
      return [400, {
        error: `同时自动招人的岗位数已达上限（最多 ${h.cap} 个）。要给新岗位开，请先关掉一个。`,
        capped: true, cap: h.cap, used: cur,
      }];
    }
    hostingOn(p.id);
    delete posResumeStore()[p.id];
    logline(`[hosting] 打开 ${p.title}`);
  } else {
    hostingOff(p.id);
    logline(`[hosting] 关闭 ${p.title}`);
  }
  saveDB();
  return { ok: true, hosting: hostingState() };
});

route('POST', /^\/api\/hosting\/bulk$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  const on = !!body.on;
  const h = hostingStore();
  let ok = 0; let fail = 0; const skipped = [];
  for (const id of ids) {
    const p = db.positions.find((x) => x.id === id);
    if (!p) { fail++; skipped.push({ id, reason: '不存在' }); continue; }
    if (on) {
      if (p.status === '暂停') { fail++; skipped.push({ id, title: p.title, reason: '已停招' }); continue; }
      const already = h.items[p.id] && h.items[p.id].on;
      const cur = Object.keys(h.items).filter((k) => h.items[k].on).length;
      if (!already && cur >= h.cap) { fail++; skipped.push({ id, title: p.title, reason: '名额已满' }); continue; }
      hostingOn(p.id);
      delete posResumeStore()[p.id];
      ok++;
    } else {
      hostingOff(p.id);
      ok++;
    }
  }
  saveDB();
  logline('[hosting] 批量' + (on ? '打开' : '关闭') + ' 成功 ' + ok + ' 个，跳过 ' + fail + ' 个');
  return { ok: true, opened: ok, failed: fail, skipped, hosting: hostingState() };
});
route('POST', /^\/api\/hosting\/all$/, async (m, req) => {
  const body = await readBody(req);
  const on = !!body.on;
  const h = hostingStore();
  let ok = 0; let fail = 0;
  if (on) {
    for (const p of db.positions) {
      if (p.status === '暂停') { fail++; continue; }
      const already = h.items[p.id] && h.items[p.id].on;
      const cur = Object.keys(h.items).filter((k) => h.items[k].on).length;
      if (!already && cur >= h.cap) { fail++; continue; }
      hostingOn(p.id);
      ok++;
    }
  } else {
    for (const p of db.positions) {
      if (h.items[p.id] && h.items[p.id].on) { hostingOff(p.id); ok++; }
    }
  }
  logline(`[hosting] ${on ? '全部打开' : '全部关闭'} 成功 ${ok} 个，没动 ${fail} 个`);
  saveDB();
  return { ok, fail, hosting: hostingState() };
});

route('POST', /^\/api\/one-click\/preflight$/, async (m, req) => {
  const body = await readBody(req);
  const ids = Array.isArray(body.ids) ? body.ids : [];
  const h = hostingStore();
  const used = Object.keys(h.items).filter((k) => h.items[k].on).length;
  const picked = db.positions.filter((p) => ids.includes(p.id));
  const paused = picked.filter((p) => p.status === '暂停');
  const already = picked.filter((p) => h.items[p.id] && h.items[p.id].on);
  const left = Math.max(0, h.cap - used);
  const noPlans = picked.filter((p) => !h.items[p.id]);
  const wxList = Array.isArray(db.wxAccounts) ? db.wxAccounts : [];
  const wxCap = wxList.reduce((s, x) => s + (Number(x.todayCap) || 0), 0);
  const hasWxSlot = wxList.length > 0 && wxList.some((x) => x.account && x.account !== '未分配微信号');
  const knOk = !!(db.knowledge && ((db.knowledge.sites || []).length || (db.knowledge.qa || []).length));
  const locGroups = (db.knowledge && Array.isArray(db.knowledge.groups) ? db.knowledge.groups : []) || [];
  const unbound = picked.filter((p) => {
    if (!Array.isArray(locGroups) || !locGroups.length) return false;
    return !locGroups.some((g) => (g.posIds || []).includes(p.id));
  });
  const platformsMissing = picked.filter((p) => !(p.platformsLabel || (p.platforms && p.platforms.length)));
  const bossLogin = platLoginOf('boss');
  let accountLevel = 'warn';
  let accountBody = '还没报过 BOSS 登录态 · 演示可开，真跑前请先扫码登录';
  if (bossLogin.known && bossLogin.ok && !bossLogin.stale) {
    accountLevel = 'ok';
    accountBody = '已登录 · ' + (bossLogin.ageText ? bossLogin.ageText + '前报的' : '刚报的');
  } else if (bossLogin.known && bossLogin.ok && bossLogin.stale) {
    accountLevel = 'warn';
    accountBody = '上次报已登录 · ' + bossLogin.ageText + '前（可能过期），建议重新扫码';
  } else if (bossLogin.known && !bossLogin.ok) {
    accountLevel = 'block';
    accountBody = '采集器报 BOSS 掉线 · 请先扫码登录再开启';
  }
  const riskOn = !!(db.platformRisk && db.platformRisk.demo);
  const checks = [
    { key: 'account', level: accountLevel, title: 'BOSS直聘账号', body: accountBody },
    // §89：这一格原来写死「Chrome 157 · 已连接 3 个标签页」，既不是真实内核版本、也虚构了标签页数。
    // 现在按 §88 的真进程状态如实呈现：在跑就报 ego + CDP 端口，没跑就直说没启动。
    {
      key: 'browser',
      level: browserAlive() ? 'ok' : 'warn',
      title: '招聘浏览器',
      body: browserAlive()
        ? 'ego 受控浏览器在跑 · CDP ' + BROWSER_CDP
        : '受控浏览器没启动（设置 → 招聘 里点〔打开浏览器〕）',
    },
    {
      key: 'knowledge',
      level: knOk ? 'ok' : 'warn',
      title: '知识库',
      body: knOk ? '已读取站点 / 问答知识' : '知识库还较空，开启后可用默认话术，建议先补招聘问答',
    },
    {
      key: 'location',
      level: unbound.length ? 'warn' : 'ok',
      title: '招聘地点',
      body: unbound.length
        ? `${unbound.length} 个岗位未绑招聘地址组（locationUnbound）`
        : (locGroups.length ? '岗位与招聘地点绑定正常' : '本机暂无地址组，不影响演示开启'),
    },
    {
      key: 'wx',
      level: hasWxSlot ? 'ok' : 'warn',
      title: '托管微信号',
      body: hasWxSlot
        ? `已分配微信号 · 今日额度合计 ${wxCap}`
        : '还没有分配微信号（wxNoSlot）——私域加友需接号；平台托管仍可演示开启',
    },
    {
      key: 'platform',
      level: platformsMissing.length ? 'warn' : 'ok',
      title: '平台绑定',
      body: platformsMissing.length
        ? `${platformsMissing.length} 个岗位缺少平台标记（platformsMissing）`
        : '所选岗位已标记招聘平台',
    },
    {
      key: 'quota',
      level: left > 0 ? 'ok' : 'block',
      title: '托管名额',
      body: `已开 ${used} / 最多 ${h.cap} 个${left > 0 ? `，这次最多再开 ${left} 个` : '，先关掉一些岗位再开'}`,
    },
    {
      key: 'plans',
      level: 'ok',
      title: '打招呼计划',
      body: noPlans.length
        ? `${noPlans.length} 个岗位还没配过计划，开启时会按智能节奏给它们配一份`
        : '这些岗位都已经配好计划，直接按计划跑',
    },
  ];
  if (paused.length) {
    checks.push({ key: 'paused', level: 'warn', title: '岗位状态', body: `${paused.length} 个岗位已暂停，会被跳过：${paused.map((p) => p.title).join('、')}` });
  }
  if (already.length) {
    checks.push({ key: 'already', level: 'warn', title: '已在托管', body: `${already.length} 个岗位已经在招人，不会重复开` });
  }
  const hour = new Date().getHours();
  const nightActive = hour >= 0 && hour < 6;
  checks.push({
    key: 'night',
    level: nightActive ? 'warn' : 'ok',
    title: '深夜闸',
    body: nightActive
      ? '深夜硬闸生效中：0 点到 6 点不对平台做自动操作，6 点后自动恢复'
      : '当前不在深夜闸内；深夜硬闸前后托管不跑自动操作',
  });
  if (riskOn) {
    checks.push({
      key: 'risk',
      level: 'block',
      title: '平台风控 / 拦截页',
      body: '演示风控开关已打开：页面落在了平台的拦截页，或疑似风控退避，暂不可一键开启（本机模拟，不解闸）',
    });
  }
  return {
    checks, cap: h.cap, used, left,
    picked: picked.map((p) => p.id),
    paused: paused.map((p) => p.id),
    already: already.map((p) => p.id),
    title: '开启前检查',
    riskDemo: riskOn,
    dispatchSkipHints: DISPATCH_SKIP_HINTS,
  };
});
route('POST', /^\/api\/platform-risk\/demo$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  if (!db.platformRisk || typeof db.platformRisk !== 'object') db.platformRisk = {};
  db.platformRisk.demo = !!body.on;
  db.platformRisk.at = nowISO();
  saveDB();
  return { ok: true, demo: !!db.platformRisk.demo, at: db.platformRisk.at };
});
route('GET', /^\/api\/platform-risk\/demo$/, () => ({
  ok: true,
  demo: !!(db.platformRisk && db.platformRisk.demo),
  at: (db.platformRisk && db.platformRisk.at) || '',
}));

/* ------------------------------------------------------------------
   托管产出：托管跑起来之后「从平台拉回线索」——新候选人 + 今日跟进任务
   这是 托管 ↔ 今日跟进 的唯一接缝，两个页面的数字从这里对上。
   ------------------------------------------------------------------ */
const LEAD_NAMES = ['刘志远', '陈美玲', '赵国强', '何小燕', '吴建华', '林晓婷', '黄伟成', '周丽娟', '徐海涛', '谢雨欣', '郭明辉', '邓秋月', '马文斌', '曾梦琪', '罗俊杰', '曹雪莲', '梁志豪', '潘丽华'];
// 名字分男女：筛选规则一旦「只要男」，还从混着女名的池子里取，就会出现「陈美玲 · 30 岁 · 男」这种假数据。
const LEAD_NAMES_M = ['刘志远', '赵国强', '吴建华', '黄伟成', '徐海涛', '郭明辉', '马文斌', '罗俊杰', '梁志豪', '郑大喜', '陈志强'];
const LEAD_NAMES_F = ['陈美玲', '何小燕', '林晓婷', '周丽娟', '谢雨欣', '邓秋月', '曾梦琪', '曹雪莲', '潘丽华', '罗小凤', '黄竹兰'];
const LEAD_CITIES = ['广西贵港', '湖南邵阳', '广东梅州', '贵州遵义', '江西吉安', '河南南阳', '四川达州', '云南曲靖'];
// 学历分布按招聘现场的真实样子摆：初中 / 高中中专最多，本科以上少见（§24 给人看筛选挡了谁）
const LEAD_EDU = ['初中', '高中/中专', '初中', '中专', '高中/中专', '大专', '初中', '本科', '大专', '硕士'];
const LEAD_AGE = [19, 21, 23, 24, 26, 28, 30, 32, 35, 38];

// ── 加微信 / 打电话的每日配额与节奏（聊天设置 → 额度与节奏）──────────────
// 以前这几个字段只在助手回答里被念一遍，实际不拦任何事。规矩是：
//   新线索要不要派「加微信」，取决于 ①自动加微信开着 ②在加微信时段内
//   ③今天加微信名额没用完 ④距上一单加微信任务过了最小间隔；
//   任一条不满足就降级派「打电话」，打电话自己也有每日上限，满了就不再产出。
function minuteOfDay(d) {
  const x = d || new Date();
  return x.getHours() * 60 + x.getMinutes();
}

function wechatWindowState(cfg) {
  const w = cfg.caps.wechatWindow || [9, 20];
  const from = Math.max(0, Math.min(23, w[0])) * 60;
  const to = Math.max(0, Math.min(24, w[1])) * 60;
  const now = minuteOfDay();
  const open = now >= from && now < to;
  return { open, from: hhmm(from), to: hhmm(to) };
}

/* ------------------ 微信号（号线）：加微信节奏按号控频 ------------------ */
// 号线里 perDay / intervalMinute / window 留空（null）表示沿用 caps 的默认值，
// 这样老账号只配全局额度也能跑，加了第二条线才需要分别调。
function seedLines() {
  return [{ id: 'ln-main', name: '主号线', wechatId: '', enabled: true, perDay: null, intervalMinute: null, window: null, fallbackFirst: '', note: '' }];
}

function lineList() {
  if (!Array.isArray(db.settings.lines) || !db.settings.lines.length) db.settings.lines = seedLines();
  return db.settings.lines;
}

function lineCapOf(ln) {
  const caps = db.settings.caps || {};
  const num = (v, d) => (v == null || v === '' ? d : Math.max(0, Number(v) || 0));
  return {
    perDay: num(ln.perDay, caps.wechatPerDay || 0),
    intervalMinute: num(ln.intervalMinute, caps.wechatIntervalMinute || 0),
    window: Array.isArray(ln.window) && ln.window.length === 2 ? ln.window : (caps.wechatWindow || [9, 20]),
  };
}

function activeLines() {
  return lineList().filter((ln) => ln.enabled !== false);
}

// 总加友额度 = 各条启用线自己的每日上限之和（没单独配置的算默认值）
function lineTotalCap() {
  return activeLines().reduce((n, ln) => n + lineCapOf(ln).perDay, 0);
}

function newLineId() {
  return 'ln' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

// 号线实时统计：近 2 小时已发出申请 / 今日已发 / 累计加上（老记录没标 lineId 的算第一条线）
function withLineStats(settings) {
  const src = (settings && Array.isArray(settings.lines) && settings.lines.length) ? settings.lines : seedLines();
  const lines = src.map((ln) => ({ ...ln }));
  const fallbackId = lines[0] ? lines[0].id : 'ln-main';
  const twoHoursAgo = Date.now() - 2 * 3600 * 1000;
  const contacts = db.contacts || [];
  const today = dayKey();
  for (const ln of lines) {
    const mine = contacts.filter((ct) => (ct.lineId || fallbackId) === ln.id);
    ln.recent2h = mine.filter((ct) => new Date(ct.requestedAt || ct.at || 0).getTime() >= twoHoursAgo).length;
    ln.todaySent = mine.filter((ct) => localDay(ct.requestedAt || ct.at) === today).length;
    ln.addedTotal = mine.filter((ct) => ct.stage === 'added').length;
    ln.effective = lineCapOf(ln);
  }
  return { ...settings, lines };
}

function leadCaps() {
  const cfg = configNow();
  const today = dayKey();
  const todays = (db.tasks || []).filter((t) => (t.fromHosting ? localDay(t.createdAt) === today : false));
  const wechatUsed = todays.filter((t) => t.kind === 'wechat').length;
  const callUsed = todays.filter((t) => t.kind === 'call').length;
  const w = wechatWindowState(cfg);
  // 加友总额度按号线加总：两条号各 1 个/天就是 2 个/天，比只写一个全局数更贴近实际
  const totalCap = lineTotalCap() || cfg.caps.wechatPerDay;
  return {
    cfg,
    wechat: {
      used: wechatUsed,
      cap: totalCap,
      left: Math.max(0, totalCap - wechatUsed),
      window: `${w.from}–${w.to}`,
      open: w.open,
      enabled: cfg.auto.wechatAdd,
      interval: cfg.caps.wechatIntervalMinute,
    },
    call: {
      used: callUsed,
      cap: cfg.caps.callPerDay,
      left: Math.max(0, cfg.caps.callPerDay - callUsed),
    },
  };
}

function lastWechatLeadAt() {
  const list = (db.tasks || []).filter((t) => t.kind === 'wechat' && t.fromHosting && t.createdAt);
  if (!list.length) return 0;
  return Math.max(...list.map((t) => new Date(t.createdAt).getTime()));
}

// 这一单能不能派加微信？不能就返回降级原因，方便提示用户为什么变打电话了
function wechatGate(caps) {
  const c = caps || leadCaps();
  if (!c.wechat.enabled) return { ok: false, why: '自动加微信关着' };
  if (!c.wechat.open) return { ok: false, why: `现在不在加微信时段（${c.wechat.window}）` };
  if (c.wechat.left <= 0) return { ok: false, why: `今天加微信名额用完了（${c.wechat.used}/${c.wechat.cap}）` };
  const gapMin = c.wechat.interval;
  if (gapMin > 0) {
    const last = lastWechatLeadAt();
    if (last && (Date.now() - last) < gapMin * 60000) {
      const wait = Math.ceil((gapMin * 60000 - (Date.now() - last)) / 60000);
      return { ok: false, why: `距上一单加微信还没到 ${gapMin} 分钟（还要 ${wait} 分钟）` };
    }
  }
  return { ok: true };
}

/* ------------------ 今日拉人诊断（§28 A，只读） ------------------ */
// 端到端演练发现：默认配置下「从平台拉人」会被几道门同时挡住，用户只在点击失败后
// 才看到一句综合报错，事前看不出是哪一项卡住。这里把 leadCaps() 与 wechatGate()
// 的同一套判定摊开成逐项状态，供设置页如实展示。
// 约束：只读，不写库、不改 produceLeads 的判定、不替用户放开任何一道门；
// 结论与 produceLeads 第 9706 行的 callFull 条件同源，避免「页面说能拉、点了却报 400」。
function leadsReadiness() {
  const caps = leadCaps();
  const gate = wechatGate(caps);
  const now = new Date();
  const nowText = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const gapMin = caps.wechat.interval || 0;
  const last = lastWechatLeadAt();
  const gapOk = !(gapMin > 0 && last && (Date.now() - last) < gapMin * 60000);
  const callOk = caps.call.left > 0;
  // 产不出新人的唯一条件：电话额度见底，且加微信那道门也不放行。
  const canProduce = callOk || gate.ok;
  const gates = [
    {
      key: 'wechatAdd', label: '自动加微信开关', ok: !!caps.wechat.enabled,
      detail: caps.wechat.enabled ? '已开启' : '已关闭，托管拉回的新线索只会派「打电话」',
    },
    {
      key: 'window', label: '加微信时段', ok: !!caps.wechat.open,
      detail: `现在 ${nowText}，允许 ${caps.wechat.window}${caps.wechat.open ? '，在时段内' : '，不在时段内'}`,
    },
    {
      key: 'quota', label: '今日加微信名额', ok: caps.wechat.left > 0,
      detail: `已用 ${caps.wechat.used} / 上限 ${caps.wechat.cap}，剩 ${caps.wechat.left} 个`,
    },
    {
      key: 'interval', label: '加微信间隔', ok: gapOk,
      detail: gapMin > 0
        ? (gapOk ? `每 ${gapMin} 分钟一个，当前间隔已满足` : `每 ${gapMin} 分钟一个，还没到下一单时间`)
        : '未设间隔',
    },
  ];
  const advice = [];
  if (!caps.wechat.enabled) advice.push('在「聊天设置 → 额度与节奏」里打开「自动加微信」');
  if (!caps.wechat.open) advice.push('把「加微信时段」调到覆盖当前时间');
  if (caps.call.left <= 0) advice.push('调大本分栏的「今日跟进里，每天给你排多少个新电话」');
  if (!gapOk) advice.push('调小加微信间隔，或等够间隔时间');
  let reason;
  if (!canProduce) reason = `今天拉不到新人：电话名额 ${caps.call.used}/${caps.call.cap} 已用完，加微信那条线也过不了（${gate.why}）。`;
  else if (gate.ok) reason = '今天能拉到人：加微信和打电话两条线都可用。';
  else reason = `今天还能拉到人，但只会派「打电话」：${gate.why}。`;
  return {
    checkedAt: nowISO(), nowText, canProduce,
    wechatGateOk: !!gate.ok, wechatGateWhy: gate.why || '',
    reason,
    call: { ok: callOk, used: caps.call.used, cap: caps.call.cap, left: caps.call.left },
    gates,
    advice,
    scope: '这是本机配置与今日计数的诊断，不是 BOSS直聘／58同城／微信的真实状态；平台真实额度要等采集通道上报后才看得到。',
  };
}

// 名字池只有几十个，库到 60+ 人时老写法会退化成「刘志远·1」这种带编号的名字。
// 这里改成：池子用完就现拼一个没被占用的姓名（姓氏 × 名字），拼不出来才退回编号。
const LEAD_SURNAMES = ['刘', '陈', '赵', '何', '吴', '林', '黄', '周', '徐', '谢', '郭', '邓', '马', '曾', '罗', '曹', '梁', '潘', '宋', '郑', '田', '董', '袁', '蒋', '蔡', '余', '杜', '叶', '程', '苏', '魏', '吕', '卢', '姚', '沈', '钟', '姜', '崔', '谭', '陆', '范', '汪', '廖', '石', '金', '韦', '贾', '夏', '付', '方', '邹', '熊', '白', '孟', '秦', '邱', '侯', '江', '尹', '薛', '闫', '段', '雷', '龙', '黎', '史', '陶', '贺', '毛', '郝', '顾', '龚', '邵', '万', '钱', '严', '覃', '武', '戴', '莫', '孔', '向', '汤'];
const LEAD_GIVEN_M = ['志远', '国强', '建华', '伟成', '海涛', '明辉', '文斌', '俊杰', '志豪', '大喜', '志强', '家乐', '浩然', '子轩', '俊豪', '天赐', '宏伟', '永强', '德胜', '振华', '立新', '长顺', '春生', '有福', '建军', '海军', '鹏', '磊', '涛', '勇', '军', '强', '斌', '杰', '峰', '波', '辉', '刚', '飞', '超', '亮', '旭', '凯', '龙', '宁', '广', '晓东', '晓明', '建华'];
const LEAD_GIVEN_F = ['美玲', '小燕', '晓婷', '丽娟', '雨欣', '秋月', '梦琪', '雪莲', '丽华', '小凤', '竹兰', '佳怡', '思颖', '雅琴', '梦莹', '诗涵', '晓燕', '小丽', '海燕', '秀英', '春梅', '桂芳', '玉兰', '红梅', '芳', '娟', '敏', '静', '霞', '燕', '玲', '婷', '雪', '梅', '兰', '萍', '红', '云', '慧', '娜', '洁', '琳', '倩', '颖', '丹', '晴', '瑶', '小雨'];

function pickLeadName(namePool, pool2, taken, tries) {
  if (pool2.length && tries < pool2.length) return pool2[tries];
  const female = namePool === LEAD_NAMES_F;
  const male = namePool === LEAD_NAMES_M;
  const given = female ? LEAD_GIVEN_F : male ? LEAD_GIVEN_M : LEAD_GIVEN_M.concat(LEAD_GIVEN_F);
  // 先按「姓 + 名」随机拼一个没被占用的（§63.3 修）：早先按笛卡尔积的固定步进走，
  // 一批人里会连续出现「田志远 / 袁志远 / 蒋志远」——同一个名字铺满人才库，一眼就是造的数据。
  // 现在随机取自 80 个姓 × 50 个名，撞名就重摇；摇 80 次还撞才退回笛卡尔积，最后才用序号。
  for (let i = 0; i < 80; i += 1) {
    const s = LEAD_SURNAMES[Math.floor(Math.random() * LEAD_SURNAMES.length)];
    const g = given[Math.floor(Math.random() * given.length)];
    const n = s + g;
    if (!taken.has(n)) return n;
  }
  const total = LEAD_SURNAMES.length * given.length;
  for (let i = 0; i < total; i += 1) {
    const k = Math.floor(Math.random() * total);
    const s = LEAD_SURNAMES[k % LEAD_SURNAMES.length];
    const g = given[Math.floor(k / LEAD_SURNAMES.length) % given.length];
    const n = s + g;
    if (!taken.has(n)) return n;
  }
  return namePool[tries % namePool.length] + '·' + (tries + 1);
}

function produceLeads(posId, n) {
  const p = positionOf(posId);
  if (!p) return [];
  const h = hostingStore();
  const it = h.items[posId] || {};
  const usedBefore = it.used || 0;
  const capDay = greetCap(it);
  const left = Math.max(0, capDay - usedBefore);
  const want = Math.max(0, Math.min(Math.round(n), left));
  if (!want) return [];
  const stamp = Date.now().toString(36);
  const created = [];
  let degradeWhy = '';
  let screened = 0;
  // 被规则挡掉的人不占用今天的招呼名额：他连招呼都没收到
  for (let i = 0, tries = 0; created.length < want && tries < want * 6; tries++) {
    const wantG = screenOf(p).gender;
    const male = wantG === '男' ? true : wantG === '女' ? false : tries % 2 === 0;
    const taken = new Set((db.candidates || []).map((x) => x.name));
    const namePool = wantG === '男' ? LEAD_NAMES_M : wantG === '女' ? LEAD_NAMES_F : LEAD_NAMES;
    const pool2 = namePool.filter((x) => !taken.has(x));
    const name = pickLeadName(namePool, pool2, taken, tries);
    // 加微信要过配额与节奏的门；过不了就降级打电话，打电话满了就不再产
    const caps = leadCaps();
    const gate = wechatGate(caps);
    let hasWechat = false;
    // §80 X3b：电话额度见底时这里是 break，但外层原来只会说「招呼名额打满」，容易误导——记下真实原因
    if (caps.call.used + created.length >= caps.call.cap && !gate.ok) { created.callFull = true; created.callCap = caps.call.cap; break; }
    if (gate.ok && caps.call.used + i < caps.call.cap) hasWechat = (usedBefore + tries) % 3 !== 2;
    if (!hasWechat && !gate.ok && !degradeWhy) degradeWhy = gate.why;
    const platform = (p.platforms && p.platforms[(usedBefore + created.length) % p.platforms.length]) || 'boss';
    // §83 修根因：以前用 created.length 拼 id，被规则挡掉的人 continue 时这个数不变，
    // 下一个人会拿到同一个 id（存量数据里已撞了 4 组）。改用每轮都自增的 tries，保证批内唯一。
    const cid = 'c' + stamp + '_' + tries;
    // 拿到联系方式：和「平台简历里本来就带号」是两件事。
    // contactAt/contactVia 记的是「我们真的从这个人手里换到了电话/微信」的时刻，
    // 个人数据/团队数据的「已获联系方式」、助手顶部三卡、漏斗的「联系方式」都只认这个字段——
    // 否则会出现「23 份简历 = 23 个电话」「卡片 23 vs 漏斗 4」这种自相矛盾。
    const gotPhone = !hasWechat && (usedBefore + tries) % 4 === 1;
    const gotContact = hasWechat || gotPhone;
    const cand = {
      id: cid,
      name,
      gender: male ? '男' : '女',
      age: LEAD_AGE[(usedBefore + tries) % LEAD_AGE.length],
      phone: '1' + ['3', '5', '8'][(usedBefore + i) % 3] + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'),
      wechat: hasWechat ? 'wx_' + stamp + created.length : null,
      contactAt: gotContact ? nowISO() : null,
      contactVia: gotContact ? (hasWechat ? 'wechat' : 'phone') : null,
      platform,
      positionId: posId,
      stage: '平台线索',
      intent: hasWechat ? '加微信' : '打电话',
      source: '平台线索',
      owner: db.user.account,
      createdAt: nowISO(),
      lastContactAt: nowISO(),
      unread: 1,
      note: `托管自动打招呼（${p.title.slice(0, 10)}…）`,
      hometown: LEAD_CITIES[(usedBefore + tries) % LEAD_CITIES.length],
      // §24 筛选真正吃到的四个字段：学历 / 在职还是离职 / 最后活跃 / 是否在线
      education: LEAD_EDU[(usedBefore + tries) % LEAD_EDU.length],
      employStatus: (usedBefore + tries) % 10 < 4 ? '离职/离校' : '在职',
      activeAt: nowISO(),
      online: (usedBefore + tries) % 10 !== 0,
      fromHosting: true,
    };
    const rejected = huntReject(cand, p);
    if (rejected) { screened += 1; huntSkipPush(cand, p, rejected); continue; }
    const pool = (db.members || []).filter((m) => m.online);
    if (pool.length) cand.owner = pool[(usedBefore + created.length) % pool.length].name;
    db.candidates.push(cand);
    const task = {
      id: 't' + stamp + '_' + tries,
      candidateId: cid,
      positionId: posId,
      kind: hasWechat ? 'wechat' : 'call',
      group: '平台线索',
      bucket: hasWechat ? '有微信的' : '有电话的',
      handled: false,
      dueAt: new Date(endOfDayTs(nowISO())).toISOString(), // 今天的线索今天做完：过了今天 23:59 才算逾期
      createdAt: nowISO(),
      fromHosting: true,
    };
    db.tasks.push(task);
    // 首次招呼：用「聊天设置 → 话术模板 → 开场招呼」，占位符按岗位填
    const cfgGreet = configNow();
    const greetTpl = cfgGreet.script.greet
      || '你好，看到你在找工作，我们这边{岗位}在招，{薪资}，考虑吗？';
    db.messages.push({
      id: 'm' + stamp + 'g' + tries,
      candidateId: cid,
      role: 'ai',
      text: fillTpl(greetTpl, posVars(p)),
      at: nowISO(),
      corrected: false,
      by: cfgGreet.persona.name,
      fromHosting: true,
    });
    // 对方常会顺口问一句（原版平台上就是这个样子：先回一句问吃住/工资，再决定要不要加微信）。
    // 这一句是后面 AI 接话的入口：他问了，AI 才用得上知识库，岗位沉淀才数得出来。
    const askPool = ((db.knowledge || {}).qa || []).filter((x) => x.enabled !== false && String(x.q || '').trim());
    if (askPool.length && Math.random() < 0.6) {
      const own = askPool.filter((x) => x.positionId === posId);
      const from = own.length && Math.random() < 0.7 ? own : askPool;
      const ask = from[Math.floor(Math.random() * from.length)];
      if (ask) {
        db.messages.push({ id: 'm' + stamp + 'q' + created.length, candidateId: cid, role: 'candidate', text: String(ask.q), at: nowISO() });
        cand.unread = 2;
      }
    }
    created.push(cand);
  }
  h.items[posId] = {
    ...it,
    on: it.on !== false,
    used: usedBefore + created.length,
    lastProducedAt: nowISO(),
  };
  // 记账时把「为什么这一条变成了打电话」带上，前端 toast 直接显示
  created.degradeWhy = degradeWhy;
  created.screened = screened;
  // 讲过哪条卖点，记一次：下次优先讲没讲过的，不然每次都是同一句
  if (created.length && pointsOf(p).length) {
    const used = pointsOf(p).slice().sort((a, b) => (a.used || 0) - (b.used || 0))[0];
    if (used) used.used = (used.used || 0) + 1;
  }
  trimHistory();
  logline(`[wb-queue] 从 ${(p.platforms || []).map((x) => PLATFORM_LABEL[x] || x).join('/') || '平台'} 托管拉回 ${created.length} 条平台线索，已排进今日跟进`);
  return created;
}

// 「获取线索」页：今天从平台上拉回来的人，现在卡在哪个节点。
// 和托管面板的差别是——它按「人」看，不按「额度」看：谁已经拿到微信、谁只有电话、谁还没回。
function leadsOverview() {
  const today = dayKey();
  const hosting = hostingStore();
  const replied = new Set((db.messages || []).filter((m) => m.role === 'candidate').map((m) => m.candidateId));
  const mine = (db.candidates || []).filter((c) => c.fromHosting && localDay(c.createdAt) === today);
  const groups = (db.positions || []).map((p) => {
    const it = (hosting.items || {})[p.id] || {};
    const cap = greetCap(it);
    const used = it.used || 0;
    const list = mine.filter((c) => c.positionId === p.id);
    return {
      positionId: p.id,
      title: p.title,
      paused: p.status === '暂停',
      on: it.on !== false,
      platforms: (p.platforms || []).map((x) => PLATFORM_LABEL[x] || x),
      fetched: list.length,
      nodes: {
        queued: list.filter((c) => c.stage === '平台线索').length,
        wechat: list.filter((c) => c.wechat).length,
        phone: list.filter((c) => c.phone).length,
        replied: list.filter((c) => replied.has(c.id)).length,
      },
      used,
      cap,
      left: Math.max(0, cap - used),
      people: list.map((c) => ({
        candidateId: c.id,
        name: c.name,
        phone: c.phone || '',
        wechat: c.wechat || '',
        stage: c.stage,
        owner: c.owner || '',
        intent: c.intent || '',
        replied: replied.has(c.id),
      })),
    };
  }).filter((g) => g.fetched || g.on);
  const sum = (k) => groups.reduce((n, g) => n + (g.nodes[k] || 0), 0);
  return {
    day: today,
    groups,
    total: { fetched: mine.length, queued: sum('queued'), wechat: sum('wechat'), phone: sum('phone'), replied: sum('replied') },
  };
}

/* ------------------------------ 群运营 ------------------------------ */
// 微信群是招聘的主战场之一，但「往群里发一条招聘」原来是手打：
// 岗位名、薪资、要求、上班时间、联系方式，一条一条抄，抄漏一条就是群友问半天。
// 这里做三件事：挑群 → 生成一条能直接发的文案 → 记下今天发过哪个群（避免同一个群一天刷三遍）。
// §70 O2：群接口还没接，页面已回到原版两栏空态（§69 删了复刻自加的本地群发工具），
//          演示群也清空了。这个存储和 /api/groups 接口留着——微信接口接通后真群直接写进 db.groups，页面不用改。
function groupStore() {
  if (!Array.isArray(db.groups)) db.groups = [];
  if (!Array.isArray(db.groupPushes)) db.groupPushes = [];
  return db.groups;
}
function groupPushText(group, p) {
  const req = String(p.requirements || '').split(/[\n,、;；]+/).map(x => x.trim()).filter(Boolean).slice(0, 3);
  const pts = pointsOf(p).map(x => x.text).slice(0, 2);
  const lines = [
    `【${p.customer || '本厂'} · 招聘】${p.title}`,
    `工作地：${p.city || '深圳'}　综合月薪：${p.salary || '面议'}`,
    p.pay ? `工价：${p.pay}` : '',
    req.length ? `要求：${req.join('；')}` : '',
    pts.length ? pointsOf(p).slice(0, 2).map(x => '· ' + x.text).join('\n') : '',
    '想来的直接回我：姓名 + 年龄 + 电话，我这边安排面试。',
  ].filter(Boolean);
  if (group && group.note) lines.push(`（${group.note}）`);
  return lines.join('\n');
}
function groupsOverview() {
  const gs = groupStore();
  const day = dayKey();
  const todayPushes = db.groupPushes.filter(x => localDay(x.at) === day);
  return {
    day,
    groups: gs.map(g => ({
      ...g,
      lastPushAt: (db.groupPushes.find(x => x.groupId === g.id) || {}).at || g.lastPushAt || '',
      today: todayPushes.filter(x => x.groupId === g.id).length,
    })),
    todayPushes: todayPushes.slice(0, 10),
    total: gs.length,
    pushedToday: todayPushes.length,
  };
}
route('GET', /^\/api\/groups$/, () => groupsOverview());

/* §1.1.19 GroupOps 模拟：bluetalk-groups + wx-report（本机台账，不真发） */
function bluetalkStore() {
  if (!db.bluetalk) {
    db.bluetalk = { demo: false, groups: [], history: [], tasks: [], reportConfigs: {} };
  }
  if (!Array.isArray(db.bluetalk.groups)) db.bluetalk.groups = [];
  if (!Array.isArray(db.bluetalk.history)) db.bluetalk.history = [];
  if (!Array.isArray(db.bluetalk.tasks)) db.bluetalk.tasks = [];
  if (!db.bluetalk.reportConfigs || typeof db.bluetalk.reportConfigs !== 'object') db.bluetalk.reportConfigs = {};
  return db.bluetalk;
}
const DEFAULT_REPORT_FORMAT = '报备候选人：{{姓名}}\n手机号：{{手机号}}\n意向岗位：{{岗位}}\n站点地址：{{站点地址}}';
function reportConfigOf(groupId) {
  const bt = bluetalkStore();
  const cur = bt.reportConfigs[groupId];
  if (cur) {
    return {
      timing: '加微信成功报备',
      reportWx: '',
      broadcastMode: 'manual',
      broadcastWhat: '属主名下全部实招岗',
      methods: [],
      enabled: true,
      postCount: 3,
      pendingBroadcast: 1,
      schedStatus: 'waiting',
      ...cur,
    };
  }
  return {
    groupId,
    format: DEFAULT_REPORT_FORMAT,
    preview: '报备候选人：张三\n手机号：13800000000\n意向岗位：包装工\n站点地址：龙华清湖',
    pendingTasks: 0,
    updatedAt: '',
    timing: '加微信成功报备',
    reportWx: '',
    broadcastMode: 'manual',
    broadcastWhat: '属主名下全部实招岗',
    methods: [],
    enabled: true,
    postCount: 3,
    pendingBroadcast: 1,
    schedStatus: 'waiting',
  };
}
function seedBluetalkDemo() {
  const bt = bluetalkStore();
  bt.demo = true;
  const defaults = [
    { id: 'bg-report-1', name: '龙华报到报备群', kind: 'report', assistant: '演示助手', note: '报到 / 离职报备', demo: true, lastBroadcastAt: '', todayBroadcasts: 0, reportCount: 2 },
    { id: 'bg-host-1', name: '观澜招工托管群', kind: 'hosted', assistant: '演示助手', note: '限次群播 · 引流岗不参与', demo: true, lastBroadcastAt: '', todayBroadcasts: 0 },
    { id: 'bg-host-2', name: '坂田普工引流群', kind: 'hosted', assistant: '演示助手', note: '天内不重播', demo: true, lastBroadcastAt: '', todayBroadcasts: 0 },
    { id: 'bg-host-3', name: '松江仓储蓝领交流群', kind: 'hosted', assistant: '演示助手', note: '仓储蓝领 · 演示', demo: true, lastBroadcastAt: '', todayBroadcasts: 0 },
  ];
  if (!Array.isArray(bt.groups)) bt.groups = [];
  for (const g of defaults) {
    if (!bt.groups.some((x) => x.id === g.id)) bt.groups.push({ ...g });
  }
  if (!Array.isArray(bt.history)) bt.history = [];
  const hasVerify = bt.history.some((h) => h && (h.type === 'verify' || /核验/.test(h.reason || '')));
  if (!hasVerify) {
    bt.history.unshift(
      { at: nowISO(), groupId: 'bg-report-1', groupName: '龙华报到报备群', type: 'verify', job_number: 'vf-demo-1', reason: '待核验' },
      { at: nowISO(), groupId: 'bg-report-1', groupName: '龙华报到报备群', type: 'verify', job_number: 'vf-demo-2', reason: '核验出站记录' },
    );
  }
  return bt;
}
function bluetalkOverview() {
  const bt = bluetalkStore();
  const day = dayKey();
  const todayHist = (bt.history || []).filter((x) => localDay(x.at) === day);
  return {
    groups: (bt.groups || []).map((g) => ({
      ...g,
      todayBroadcasts: todayHist.filter((h) => h.groupId === g.id && h.type === 'broadcast').length,
    })),
    history: (bt.history || []).slice(0, 30),
    tasks: (bt.tasks || []).slice(0, 30),
    capability: {
      enabled: !!bt.demo,
      demo: !!bt.demo,
      reason: bt.demo
        ? '本机演示台账已开启（不接真实微信群发）'
        : '本租户未开通「私域群运营」能力，请联系运营在平台后台开通；也可开启本机演示台账。',
    },
  };
}
route('GET', /^\/api\/bluetalk-groups\/?$/, () => bluetalkOverview());
route('POST', /^\/api\/bluetalk-groups\/demo$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const bt = bluetalkStore();
  if (body.on === false) {
    bt.demo = false;
    saveDB();
    return bluetalkOverview();
  }
  seedBluetalkDemo();
  saveDB();
  return bluetalkOverview();
});
route('POST', /^\/api\/bluetalk-groups\/demo\/register$/, async (m, req) => {
  const bt = bluetalkStore();
  if (!bt.demo) return [403, { error: '未开通此功能或无访问权限', ok: false }];
  const body = (await readBody(req)) || {};
  const name = String(body.name || '').trim();
  if (!name) return [400, { error: '请先搜索并确认微信群', ok: false }];
  const kind = body.kind === 'report' ? 'report' : 'hosted';
  const exist = (bt.groups || []).find((g) => g.name === name && (g.kind || 'hosted') === kind);
  if (exist) {
    return { ok: true, group: exist, reused: true, tip: '登记后不可修改；换号请移出后重新加群' };
  }
  const g = {
    id: 'bg-' + kind.slice(0, 3) + '-' + Date.now().toString(36),
    name,
    kind,
    assistant: '演示助手',
    note: kind === 'report' ? '登记并配置 · 演示' : '匹配微信群 · 演示托管',
    demo: true,
    lastBroadcastAt: '',
    todayBroadcasts: 0,
    registeredAt: nowISO(),
  };
  bt.groups.push(g);
  bt.history.unshift({
    at: nowISO(), groupId: g.id, groupName: g.name,
    type: 'config', job_number: 'reg-' + Date.now().toString(36),
    reason: '已登记，接着配' + (kind === 'report' ? '报备方式' : '播什么'),
  });
  saveDB();
  return { ok: true, group: g, tip: '登记后不可修改；换号请移出后重新加群', ...bluetalkOverview() };
});
route('PUT', /^\/api\/bluetalk-groups\/?$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const bt = bluetalkStore();
  if (Array.isArray(body.groups)) bt.groups = body.groups;
  saveDB();
  return { ok: true, ...bluetalkOverview() };
});
route('POST', /^\/api\/bluetalk-groups\/demo\/([^/]+)\/broadcast$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不群播' }];
  const bt = bluetalkStore();
  if (!bt.demo) return [403, { error: '未开通此功能或无访问权限', ok: false }];
  const id = decodeURIComponent(m[1]);
  const g = (bt.groups || []).find((x) => x.id === id);
  if (!g) return [404, { error: '群不存在', ok: false }];
  const body = (await readBody(req)) || {};
  const text = String(body.text || '').trim();
  if (!text) return [400, { error: '消息格式不能为空，且不能超过 2000 字', ok: false }];
  if (text.length > 2000) return [400, { error: '消息格式不能为空，且不能超过 2000 字', ok: false }];
  const day = dayKey();
  const todaySame = (bt.history || []).filter((h) => h.groupId === id && h.type === 'broadcast' && localDay(h.at) === day);
  if (todaySame.length >= 3) {
    const fail = { at: nowISO(), groupId: id, groupName: g.name, type: 'broadcast', job_number: '', reason: '群播失败：今日已达演示播发上限（天内不重播）', text: text.slice(0, 80) };
    bt.history.unshift(fail);
    saveDB();
    return { ok: false, error: '群播失败：今日已达演示播发上限（天内不重播）', job_number: '', reason: fail.reason };
  }
  const cfg = reportConfigOf(id);
  if (cfg.broadcastWhat === '勾选实招岗' && !Array.isArray(body.positionIds)) {
    const fail = { at: nowISO(), groupId: id, groupName: g.name, type: 'broadcast', job_number: '', reason: '群播失败：没有实招岗位', text: text.slice(0, 80) };
    bt.history.unshift(fail);
    saveDB();
    return { ok: false, error: '群播失败：没有实招岗位', job_number: '', reason: fail.reason };
  }
  const job = 'demo-job-' + Date.now().toString(36);
  const rec = { at: nowISO(), groupId: id, groupName: g.name, type: 'broadcast', job_number: job, reason: '演示记账', text: text.slice(0, 200) };
  bt.history.unshift(rec);
  g.lastBroadcastAt = rec.at;
  saveDB();
  return { ok: true, job_number: job, reason: '' };
});
route('GET', /^\/api\/b\/wx-report\/groups$/, () => {
  const ov = bluetalkOverview();
  return { ok: true, groups: ov.groups.filter((g) => g.kind === 'report'), capability: ov.capability };
});
route('POST', /^\/api\/b\/wx-report\/groups\/([^/]+)\/tasks$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不建报备任务' }];
  const bt = bluetalkStore();
  const id = decodeURIComponent(m[1]);
  const g = (bt.groups || []).find((x) => x.id === id);
  if (!g) return [404, { error: '群不存在', ok: false }];
  const body = (await readBody(req)) || {};
  const intervalMin = Math.max(0, Math.min(24 * 60, Number(body.intervalMin) || 0));
  const task = {
    id: 'wrt' + Date.now().toString(36),
    groupId: id,
    groupName: g.name,
    type: String(body.type || 'report'),
    text: String(body.text || '').trim().slice(0, 2000),
    cron: String(body.cron || '').trim(),
    intervalMin,
    paused: false,
    at: nowISO(),
    ok: true,
  };
  bt.tasks.unshift(task);
  bt.history.unshift({
    at: task.at, groupId: id, groupName: g.name,
    type: task.type === 'schedule' ? 'schedule' : 'report',
    job_number: task.id, reason: '演示任务已记',
  });
  saveDB();
  return { ok: true, task, history: bt.history.slice(0, 20) };
});
route('PATCH', /^\/api\/b\/wx-report\/tasks\/([^/]+)$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  if (bridgeWriteBlocked() && body.paused !== true) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不恢复定时群播' }];
  const bt = bluetalkStore();
  const id = decodeURIComponent(m[1]);
  const task = (bt.tasks || []).find((t) => t.id === id);
  if (!task) return [404, { error: '任务不存在', ok: false }];
  if (body.paused != null) task.paused = !!body.paused;
  if (body.intervalMin != null) task.intervalMin = Math.max(0, Math.min(24 * 60, Number(body.intervalMin) || 0));
  bt.history.unshift({
    at: nowISO(), groupId: task.groupId, groupName: task.groupName,
    type: 'schedule', job_number: task.id,
    reason: task.paused ? '定时群播已关' : '已恢复定时群播',
  });
  saveDB();
  return {
    ok: true,
    task,
    tasks: (bt.tasks || []).filter((t) => t.groupId === task.groupId).slice(0, 20),
    history: (bt.history || []).filter((h) => h.groupId === task.groupId).slice(0, 50),
  };
});
route('DELETE', /^\/api\/b\/wx-report\/tasks\/([^/]+)$/, (m) => {
  const bt = bluetalkStore();
  const id = decodeURIComponent(m[1]);
  const task = (bt.tasks || []).find((t) => t.id === id);
  if (!task) return [404, { error: '任务不存在', ok: false }];
  bt.tasks = (bt.tasks || []).filter((t) => t.id !== id);
  bt.history.unshift({
    at: nowISO(), groupId: task.groupId, groupName: task.groupName,
    type: 'cancel', job_number: task.id, reason: '已取消此任务的全部剩余轮次',
  });
  saveDB();
  return {
    ok: true,
    tasks: (bt.tasks || []).filter((t) => t.groupId === task.groupId).slice(0, 20),
    history: (bt.history || []).filter((h) => h.groupId === task.groupId).slice(0, 50),
  };
});
route('GET', /^\/api\/b\/wx-report\/groups\/([^/]+)\/history$/, (m) => {
  const id = decodeURIComponent(m[1]);
  const bt = bluetalkStore();
  return {
    ok: true,
    list: (bt.history || []).filter((h) => h.groupId === id).slice(0, 50),
    tasks: (bt.tasks || []).filter((t) => t.groupId === id).slice(0, 20),
    config: reportConfigOf(id),
  };
});
route('GET', /^\/api\/b\/wx-report\/groups\/([^/]+)\/configs$/, (m) => {
  const id = decodeURIComponent(m[1]);
  const g = (bluetalkStore().groups || []).find((x) => x.id === id);
  if (!g) return [404, { error: '群不存在', ok: false }];
  return { ok: true, group: g, config: reportConfigOf(id) };
});
route('PATCH', /^\/api\/b\/wx-report\/groups\/([^/]+)\/configs$/, async (m, req) => {
  const id = decodeURIComponent(m[1]);
  const bt = bluetalkStore();
  const g = (bt.groups || []).find((x) => x.id === id);
  if (!g) return [404, { error: '群不存在', ok: false }];
  const body = (await readBody(req)) || {};
  const prev = reportConfigOf(id);
  const saveKind = String(body.saveKind || 'method');
  if (body.note != null) g.note = String(body.note).trim();
  if (body.name != null && String(body.name).trim()) g.name = String(body.name).trim();
  if (saveKind === 'delete-method') {
    const mid = String(body.methodId || '').trim();
    const methods = (Array.isArray(prev.methods) ? prev.methods : []).filter((m) => m.id !== mid);
    const cfg = { ...prev, groupId: id, methods, updatedAt: nowISO() };
    bt.reportConfigs[id] = cfg;
    bt.history.unshift({
      at: cfg.updatedAt, groupId: id, groupName: g.name,
      type: 'config', job_number: 'cfg-' + Date.now().toString(36), reason: '已删除报备方式',
    });
    saveDB();
    return { ok: true, config: cfg, group: g };
  }
  if (saveKind === 'info' || saveKind === 'host') {
    let reportWx = body.reportWx != null ? String(body.reportWx).trim() : (prev.reportWx || '');
    const reportWxManual = body.reportWxManual != null ? String(body.reportWxManual).trim() : (prev.reportWxManual || '');
    if (reportWx === '__manual__' && reportWxManual) reportWx = '__manual__';
    const cfg = {
      ...prev,
      groupId: id,
      timing: body.timing != null ? String(body.timing).trim() : (prev.timing || '加微信成功报备'),
      reportWx,
      reportWxManual,
      broadcastMode: body.broadcastMode != null ? String(body.broadcastMode) : (prev.broadcastMode || 'manual'),
      broadcastWhat: body.broadcastWhat != null ? String(body.broadcastWhat).trim() : (prev.broadcastWhat || '属主名下全部实招岗'),
      enabled: body.enabled != null ? (body.enabled === true || body.enabled === '1' || body.enabled === 'on') : (prev.enabled !== false),
      updatedAt: nowISO(),
    };
    bt.reportConfigs[id] = cfg;
    bt.history.unshift({
      at: cfg.updatedAt, groupId: id, groupName: g.name,
      type: 'config', job_number: 'cfg-' + Date.now().toString(36),
      reason: saveKind === 'host' ? '群播设置已保存' : '群信息已保存',
    });
    saveDB();
    return { ok: true, config: cfg, group: g };
  }
  const format = String(body.format || prev.format || '').trim();
  if (!format) return [400, { error: '报备消息格式不能为空，且不能超过 2000 字', ok: false }];
  if (format.length > 2000) return [400, { error: '报备消息格式不能为空，且不能超过 2000 字', ok: false }];
  const timingNow = String(body.timing || prev.timing || '加微信成功报备');
  if ((format.includes('{{面试时间}}') || format.includes('{{岗位地址}}')) && timingNow !== '面试意向报备') {
    return [400, { ok: false, error: '岗位地址和面试时间字段仅用于面试意向报备' }];
  }
  const need = ['{{姓名}}', '{{手机号}}', '{{岗位}}', '{{站点地址}}'];
  const missing = need.filter((t) => !format.includes(t));
  if (missing.length) {
    return [400, { error: '请保留占位符：' + missing.join(' '), ok: false }];
  }
  const phoneMask = body.phoneMask === false || body.phoneMask === '0' || body.phoneMask === 'false'
    ? false
    : !(body.phoneMask == null && prev.phoneMask === false);
  const methods = Array.isArray(prev.methods) ? prev.methods.slice() : [];
  const methodTitle = String(body.methodTitle || '').trim() || '报备方式';
  if (saveKind === 'create-method' || body.createMethod) {
    methods.push({
      id: 'rm' + Date.now().toString(36),
      title: methodTitle,
      timing: String(body.timing || prev.timing || '加微信成功报备'),
      format,
      createdAt: nowISO(),
    });
  }
  const postTitle = body.postTitle != null ? String(body.postTitle).trim() : (prev.postTitle || '');
  const siteAddr = body.siteAddr != null ? String(body.siteAddr).trim() : (prev.siteAddr || '');
  const cfg = {
    ...prev,
    groupId: id,
    format,
    phoneMask,
    preview: format
      .replace(/\{\{姓名\}\}/g, '张三')
      .replace(/\{\{手机号\}\}/g, phoneMask ? maskPhone('13800000000') : '13800000000')
      .replace(/\{\{岗位\}\}/g, '包装工')
      .replace(/\{\{站点地址\}\}/g, siteAddr || '龙华清湖')
      .replace(/\{\{岗位地址\}\}/g, siteAddr || '龙华清湖')
      .replace(/\{\{面试时间\}\}/g, '12月4日下午'),
    pendingTasks: Number(body.pendingTasks) || 0,
    timing: body.timing != null ? String(body.timing).trim() : (prev.timing || '加微信成功报备'),
    reportWx: body.reportWx != null ? String(body.reportWx).trim() : (prev.reportWx || ''),
    postTitle,
    siteAddr,
    postHint: postTitle ? ('本次报备对应帖子：' + postTitle) : '没有匹配的在招帖子',
    methods,
    updatedAt: nowISO(),
  };
  bt.reportConfigs[id] = cfg;
  bt.history.unshift({
    at: cfg.updatedAt, groupId: id, groupName: g.name,
    type: 'config', job_number: 'cfg-' + Date.now().toString(36),
    reason: saveKind === 'create-method' ? '已创建报备方式' : (postTitle ? '报备方式已保存' : '报备方式已保存 · 没有匹配的在招帖子'),
  });
  saveDB();
  return { ok: true, config: cfg, group: g };
});
route('DELETE', /^\/api\/bluetalk-groups\/demo\/([^/]+)$/, (m) => {
  const bt = bluetalkStore();
  if (!bt.demo) return [403, { error: '未开通此功能或无访问权限', ok: false }];
  const id = decodeURIComponent(m[1]);
  const before = bt.groups.length;
  bt.groups = (bt.groups || []).filter((g) => g.id !== id);
  if (bt.groups.length === before) return [404, { error: '群不存在', ok: false }];
  delete bt.reportConfigs[id];
  saveDB();
  return { ok: true, ...bluetalkOverview() };
});

/* §1.1.19 对齐：私域岗位 / 外部导入 / 托管微信号 —— 本机模拟层，不假装已开通真实微信通道 */
function privatePosStore() {
  if (!Array.isArray(db.privatePositions)) db.privatePositions = [];
  return db.privatePositions;
}
function externalImportStore() {
  if (!Array.isArray(db.externalImports)) db.externalImports = [];
  return db.externalImports;
}
function externalImportTaskStore() {
  if (!Array.isArray(db.externalImportTasks)) db.externalImportTasks = [];
  return db.externalImportTasks;
}
function wxAccountStore() {
  if (!Array.isArray(db.wxAccounts)) {
    const slot = (db.user && db.user.wechatSlot) || '未分配微信号';
    db.wxAccounts = [{
      id: 'wx-demo-1',
      alias: '主号线 · 演示',
      account: slot,
      status: 'demo',
      todaySent: 0,
      todayCap: 20,
      window: '9–20 点',
      privatePosId: '',
      defaultAddrGroup: '',
      note: '本机演示号：没接 wx-line-agent，加好友与群运营不会真发',
    }];
  }
  for (const row of db.wxAccounts) {
    if (row.privatePosId == null) row.privatePosId = '';
    if (row.defaultAddrGroup == null) row.defaultAddrGroup = '';
    if (row.intervalMin == null) row.intervalMin = 3;
  }
  return db.wxAccounts;
}
function privatePosBrief() {
  return privatePosStore().map((x) => ({
    id: x.id, place: x.place, title: x.title, city: x.city, status: x.status,
  }));
}
function parseCsvRows(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).map((line) => {
    const cells = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells.map((c) => String(c || '').trim());
  }).filter((r) => r.some((c) => c));
}
function locationGroupOptions() {
  const groups = (db.knowledge && Array.isArray(db.knowledge.groups)) ? db.knowledge.groups : [];
  const names = groups.map((g) => String(g.name || '').trim()).filter(Boolean);
  if (names.length) return names;
  const fromSites = [...new Set(((db.knowledge && db.knowledge.sites) || []).map((s) => s.group || '未分组'))];
  return fromSites.filter(Boolean);
}
function privatePosKey(place, city, region) {
  return [place, city || '', region || ''].map((x) => String(x).trim().toLowerCase()).join('|');
}
route('GET', /^\/api\/private-positions$/, () => {
  const list = privatePosStore();
  const opts = locationGroupOptions();
  return {
    list,
    total: list.length,
    hiring: list.filter((x) => x.status !== '停招').length,
    locationGroupOptions: opts,
    demo: true,
    tip: '对齐招乎 1.1.19「私域岗位」：招聘地址组对接知识库分组；支持模版 / CSV upsert；真加好友需接微信通道。',
  };
});
route('GET', /^\/api\/private-positions\/template$/, () => {
  const opts = locationGroupOptions();
  const sampleGroup = opts[0] || '龙华一组';
  const rows = [
    ['地点名称', '城市', '区域', '岗位', '薪酬说明', '招聘地址组', '是否在招', '备注', '详细地址', '面试联系人', '面试联系电话', '面试地点'],
    ['龙华富士康', '深圳', '龙华', '岗位：包装工', '长白班，8小时，包吃住，18-45岁', sampleGroup, '在招', '示例行可删；同地点+城市+区域再导会更新', '龙华清湖工业园', '李姐', '13800000000', '门卫室'],
  ];
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return { __file: { name: '私域岗位导入模版.csv', body: csv, type: 'text/csv; charset=utf-8' } };
});
route('POST', /^\/api\/private-positions$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const place = String(body.place || body.name || '').trim();
  if (!place) return [400, { error: '地点名称必填' }];
  const addrGroup = String(body.addrGroup || body.addressGroup || '').trim();
  const opts = locationGroupOptions();
  if (addrGroup && opts.length && !opts.includes(addrGroup)) {
    return [400, { error: '招聘地址组不在知识库分组里：' + opts.slice(0, 8).join('、') + (opts.length > 8 ? '…' : '') }];
  }
  const row = {
    id: 'pp' + Date.now().toString(36),
    place,
    city: String(body.city || '').trim(),
    region: String(body.region || '').trim(),
    title: String(body.title || '').trim() || place,
    status: body.status === '停招' ? '停招' : '在招',
    salary: String(body.salary || '').trim(),
    addrGroup,
    address: String(body.address || '').trim(),
    contact: String(body.contact || '').trim(),
    note: String(body.note || '').trim(),
    createdAt: nowISO(),
  };
  privatePosStore().unshift(row);
  saveDB();
  return { ok: true, item: row, list: privatePosStore(), locationGroupOptions: opts };
});
route('PATCH', /^\/api\/private-positions\/([^/]+)$/, async (m, req) => {
  const id = decodeURIComponent(m[1]);
  const row = privatePosStore().find((x) => x.id === id);
  if (!row) return [404, { error: '私域岗位不存在' }];
  const body = (await readBody(req)) || {};
  const opts = locationGroupOptions();
  if (body.place != null) row.place = String(body.place).trim() || row.place;
  if (body.city != null) row.city = String(body.city).trim();
  if (body.region != null) row.region = String(body.region).trim();
  if (body.title != null) row.title = String(body.title).trim() || row.title;
  if (body.salary != null) row.salary = String(body.salary).trim();
  if (body.status != null) row.status = body.status === '停招' ? '停招' : '在招';
  if (body.note != null) row.note = String(body.note).trim();
  if (body.address != null) row.address = String(body.address).trim();
  if (body.contact != null) row.contact = String(body.contact).trim();
  if (body.addrGroup != null) {
    const ag = String(body.addrGroup).trim();
    if (ag && opts.length && !opts.includes(ag)) {
      return [400, { error: '招聘地址组不在知识库分组里' }];
    }
    row.addrGroup = ag;
  }
  row.updatedAt = nowISO();
  saveDB();
  return { ok: true, item: row, list: privatePosStore(), locationGroupOptions: opts };
});
route('POST', /^\/api\/private-positions\/import$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const rows = Array.isArray(body.rows) ? body.rows : parseCsvRows(body.csv || body.text || '');
  if (!rows.length) return [400, { error: '没有可导入的行' }];
  const header = rows[0].map((h) => String(h || '').trim());
  const looksHeader = /地点|城市|岗位|名称/.test(header.join(''));
  const dataRows = looksHeader ? rows.slice(1) : rows;
  const idx = (names) => {
    for (const n of names) {
      const i = header.findIndex((h) => h === n || h.includes(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const iPlace = looksHeader ? idx(['地点名称', '地点', '名称']) : 0;
  const iCity = looksHeader ? idx(['城市']) : 1;
  const iRegion = looksHeader ? idx(['区域']) : 2;
  const iTitle = looksHeader ? idx(['岗位', '职位']) : 3;
  const iSalary = looksHeader ? idx(['薪酬说明', '薪酬', '薪资']) : 4;
  const iAddr = looksHeader ? idx(['招聘地址组', '地址组']) : 5;
  const iStatus = looksHeader ? idx(['是否在招', '状态']) : 6;
  const iNote = looksHeader ? idx(['备注']) : 7;
  const iAddress = looksHeader ? idx(['详细地址', '地址']) : 8;
  const iContact = looksHeader ? idx(['面试联系人', '面试联系', '联系']) : 9;
  const iContactPhone = looksHeader ? idx(['面试联系电话', '联系电话']) : -1;
  const iInterview = looksHeader ? idx(['面试地点']) : -1;
  const opts = locationGroupOptions();
  const store = privatePosStore();
  const byKey = new Map(store.map((x) => [privatePosKey(x.place, x.city, x.region), x]));
  let imported = 0;
  let updated = 0;
  for (const r of dataRows) {
    const place = String((iPlace >= 0 ? r[iPlace] : r[0]) || '').trim();
    if (!place) continue;
    const city = String((iCity >= 0 ? r[iCity] : '') || '').trim();
    const region = String((iRegion >= 0 ? r[iRegion] : '') || '').trim();
    const stRaw = String((iStatus >= 0 ? r[iStatus] : '') || '').trim();
    let addrGroup = String((iAddr >= 0 ? r[iAddr] : '') || '').trim();
    if (addrGroup && opts.length && !opts.includes(addrGroup)) {
      // 导入时未知组名仍落库，但记入 note 提醒（避免整批失败）
      const tip = '地址组「' + addrGroup + '」不在知识库';
      const noteExtra = String((iNote >= 0 ? r[iNote] : '') || '').trim();
      r[iNote >= 0 ? iNote : 7] = noteExtra ? (noteExtra + '；' + tip) : tip;
    }
    const patch = {
      place, city, region,
      title: String((iTitle >= 0 ? r[iTitle] : '') || '').trim() || place,
      salary: String((iSalary >= 0 ? r[iSalary] : '') || '').trim(),
      addrGroup,
      status: /停/.test(stRaw) ? '停招' : '在招',
      note: String((iNote >= 0 ? r[iNote] : '') || '').trim(),
      address: String((iAddress >= 0 ? r[iAddress] : '') || '').trim(),
      contact: [String((iContact >= 0 ? r[iContact] : '') || '').trim(), String((iContactPhone >= 0 ? r[iContactPhone] : '') || '').trim()].filter(Boolean).join(' '),
      interviewPlace: String((iInterview >= 0 ? r[iInterview] : '') || '').trim(),
    };
    const key = privatePosKey(place, city, region);
    const exist = byKey.get(key);
    if (exist) {
      Object.assign(exist, patch, { updatedAt: nowISO() });
      updated++;
    } else {
      const row = { id: 'pp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ...patch, createdAt: nowISO() };
      store.unshift(row);
      byKey.set(key, row);
      imported++;
    }
  }
  if (!imported && !updated) return [400, { error: '没有有效行（地点名称必填）' }];
  saveDB();
  return { ok: true, imported, updated, list: privatePosStore(), locationGroupOptions: opts };
});
function externalImportCapability() {
  if (!db.externalImportMeta || typeof db.externalImportMeta !== 'object') {
    db.externalImportMeta = { demo: true };
  }
  const demo = !!db.externalImportMeta.demo;
  return {
    enabled: demo,
    demo,
    reason: demo
      ? '本机演示台账已开启（不发起真实好友申请）'
      : '当前账号未开通外部导入；请联系运营开通，或开启本机演示台账。',
  };
}
function externalImportOverview() {
  const list = externalImportStore();
  const tasks = externalImportTaskStore();
  const wx = wxAccountStore();
  const cap = wx.reduce((s, x) => s + (Number(x.todayCap) || 0), 0);
  const sent = wx.reduce((s, x) => s + (Number(x.todaySent) || 0), 0);
  const ch = wechatChannel();
  const capability = externalImportCapability();
  return {
    list: capability.demo ? list : [],
    tasks: capability.demo ? tasks : [],
    privatePositions: privatePosBrief(),
    wxAccounts: wx,
    quota: { todayCap: cap, todaySent: sent, remain: Math.max(0, cap - sent), todayPass: Math.min(sent, Math.floor(sent * 0.4)) },
    total: capability.demo ? list.length : 0,
    pending: capability.demo ? list.filter((x) => x.status === '待发' || x.status === '待核对').length : 0,
    demo: capability.demo,
    capability,
    channel: ch,
    tip: '对齐招乎 1.1.19「外部导入」：日期与文件 → 执行设置 → 确认 → 任务列表；本机只记账，不真发好友申请。',
  };
}
route('GET', /^\/api\/external-import$/, (m, req, url) => {
  const q = String((url && url.searchParams && url.searchParams.get('q')) || '').trim().toLowerCase();
  const ov = externalImportOverview();
  if (!q) return ov;
  const hit = (s) => String(s || '').toLowerCase().includes(q);
  ov.list = (ov.list || []).filter((x) => hit(x.name) || hit(x.phone) || hit(x.wechat) || hit(x.tag));
  ov.tasks = (ov.tasks || []).filter((t) => hit(t.title) || hit(t.note) || hit(t.status));
  ov.filtered = true;
  ov.q = q;
  return ov;
});
route('POST', /^\/api\/external-import\/demo$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  if (!db.externalImportMeta || typeof db.externalImportMeta !== 'object') db.externalImportMeta = { demo: true };
  db.externalImportMeta.demo = body.on !== false;
  saveDB();
  return externalImportOverview();
});
route('GET', /^\/api\/external-import\/export$/, (m, req, url) => {
  const q = String((url && url.searchParams && url.searchParams.get('q')) || '').trim().toLowerCase();
  const taskId = String((url && url.searchParams && url.searchParams.get('taskId')) || '').trim();
  const hit = (s) => !q || String(s || '').toLowerCase().includes(q);
  let rows = [['姓名', '手机号', '微信号', '标签', '私域岗位ID', '状态', '任务']];
  const task = taskId ? externalImportTaskStore().find((t) => t.id === taskId) : null;
  const list = externalImportStore().filter((x) => hit(x.name) || hit(x.phone) || hit(x.wechat) || hit(x.tag) || hit(x.status));
  for (const x of list) {
    rows.push([x.name || '', x.phone || '', x.wechat || '', x.tag || '', x.privatePosId || '', x.status || '', (task && task.title) || '']);
  }
  if (task && !list.length) {
    rows.push(['（任务无关联名单样本）', '', '', '', '', task.status || '', task.title || '']);
  }
  const csv = String.fromCharCode(0xfeff) + rows.map((r) => r.map(csvCell).join(',')).join(String.fromCharCode(13, 10)) + String.fromCharCode(13, 10);
  return { __file: { name: '外部导入筛选导出.csv', body: csv, type: 'text/csv; charset=utf-8' } };
});
route('GET', /^\/api\/external-import\/template$/, () => {
  const rows = [
    ['姓名', '手机号', '微信号', '标签', '私域岗位ID'],
    ['张三', '13800000000', '', '外部名单', ''],
  ];
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return { __file: { name: '外部导入固定模板.csv', body: csv, type: 'text/csv; charset=utf-8' } };
});
route('POST', /^\/api\/external-import$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不加入待发名单' }];
  const body = (await readBody(req)) || {};
  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').replace(/\D/g, '');
  const wechat = String(body.wechat || '').trim();
  if (!name) return [400, { error: '姓名必填' }];
  if (!phone && !wechat) return [400, { error: '手机号和微信号至少填一项' }];
  const row = {
    id: 'ei' + Date.now().toString(36),
    name,
    phone: phone || '',
    wechat,
    tag: String(body.tag || '').trim(),
    deviceNote: String(body.deviceNote || '').trim(),
    privatePosId: String(body.privatePosId || '').trim(),
    status: '待发',
    createdAt: nowISO(),
  };
  externalImportStore().unshift(row);
  saveDB();
  return { ok: true, item: row, list: externalImportStore() };
});
route('POST', /^\/api\/external-import\/import$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不导入待发名单' }];
  const body = (await readBody(req)) || {};
  const rows = Array.isArray(body.rows) ? body.rows : parseCsvRows(body.csv || body.text || '');
  if (!rows.length) return [400, { error: '没有可导入的行' }];
  const header = rows[0].map((h) => String(h || '').trim());
  const looksHeader = /姓名|手机|微信/.test(header.join(''));
  const dataRows = looksHeader ? rows.slice(1) : rows;
  const idx = (names) => {
    for (const n of names) {
      const i = header.findIndex((h) => h === n || h.includes(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const iName = looksHeader ? idx(['姓名', '名字']) : 0;
  const iPhone = looksHeader ? idx(['手机号', '手机', '电话']) : 1;
  const iWx = looksHeader ? idx(['微信号', '微信']) : 2;
  const iTag = looksHeader ? idx(['标签']) : 3;
  const iPos = looksHeader ? idx(['报名岗位', '私域岗位ID', '私域岗位', '岗位']) : 4;
  const iNote = looksHeader ? idx(['人工备注', '备注']) : -1;
  const store = externalImportStore();
  const added = [];
  let updated = 0;
  for (const r of dataRows) {
    const name = String((iName >= 0 ? r[iName] : r[0]) || '').trim();
    const phone = String((iPhone >= 0 ? r[iPhone] : '') || '').replace(/\D/g, '');
    const wechat = String((iWx >= 0 ? r[iWx] : '') || '').trim();
    if (!name || (!phone && !wechat)) continue;
    const tag = String((iTag >= 0 ? r[iTag] : '') || '').trim() || '表格导入';
    const privatePosId = String((iPos >= 0 ? r[iPos] : '') || '').trim();
    const noteIn = iNote >= 0 ? String(r[iNote] || '').trim() : '';
    const exist = store.find((x) => (phone && x.phone === phone) || (wechat && x.wechat === wechat));
    if (exist) {
      exist.name = name;
      if (phone) exist.phone = phone;
      if (wechat) exist.wechat = wechat;
      exist.tag = tag;
      if (privatePosId) exist.privatePosId = privatePosId;
      // 保留已有人工备注：表格备注为空时不覆盖
      if (noteIn) exist.note = noteIn;
      exist.updatedAt = nowISO();
      updated++;
      added.push(exist);
      continue;
    }
    const row = {
      id: 'ei' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name, phone, wechat, tag, privatePosId,
      note: noteIn,
      status: '待发',
      createdAt: nowISO(),
    };
    store.unshift(row);
    added.push(row);
  }
  if (!added.length) return [400, { error: '没有有效行（姓名必填，手机/微信至少一项）' }];
  saveDB();
  return { ok: true, imported: added.length - updated, updated, keepNotes: true, tip: '保留已有人工备注', list: externalImportStore() };
});
route('POST', /^\/api\/external-import\/tasks$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不新建导入任务' }];
  const body = (await readBody(req)) || {};
  const title = String(body.title || body.name || '').trim() || ('导入任务 ' + new Date().toLocaleString('zh-CN', { hour12: false }));
  const pending = externalImportStore().filter((x) => x.status === '待发' || x.status === '待核对');
  if (!pending.length) return [400, { error: '没有待发名单，请先导入或手工加入' }];
  let wxId = String(body.wxAccountId || (wxAccountStore()[0] && wxAccountStore()[0].id) || '').trim();
  const allWx = wxId === '__all__';
  if (allWx) wxId = (wxAccountStore()[0] && wxAccountStore()[0].id) || '';
  const dailyCap = Math.max(1, Math.min(100, Number(body.dailyCap) || 20));
  const intervalMin = Math.max(1, Math.min(120, Number(body.intervalMin) || 3));
  const deviceNote = String(body.deviceNote || '').trim();
  const task = {
    id: 'eit' + Date.now().toString(36),
    title,
    batch: title,
    wxAccountId: wxId,
    allWx,
    privatePosId: String(body.privatePosId || '').trim(),
    dailyCap,
    intervalMin,
    deviceNote,
    applyScript: String(body.applyScript || '你好，看了你的简历，方便加个微信详聊岗位吗？').trim(),
    firstMsg: String(body.firstMsg || '已通过，这是岗位说明，有空看看。').trim(),
    status: '演示排队',
    total: pending.length,
    done: 0,
    createdAt: nowISO(),
    note: allWx
      ? ('全部执行微信 · 拟设备注 ' + (deviceNote || '—') + ' · 本机演示不真发')
      : ('本机演示任务：不发起真实好友申请；接通微信通道后才会真跑。' + (deviceNote ? ' · 拟设备注 ' + deviceNote : '')),
  };
  externalImportTaskStore().unshift(task);
  saveDB();
  return { ok: true, item: task, tasks: externalImportTaskStore() };
});
route('GET', /^\/api\/external-import\/tasks\/([^/]+)$/, (m) => {
  const id = decodeURIComponent(m[1]);
  const task = externalImportTaskStore().find((x) => x.id === id);
  if (!task) return [404, { error: '任务不存在' }];
  const list = externalImportStore().filter((x) => x.status === '待发' || x.status === '待核对' || x.status === '演示中');
  const wx = wxAccountStore().find((w) => w.id === task.wxAccountId);
  const pos = privatePosBrief().find((p) => p.id === task.privatePosId);
  return {
    ok: true,
    item: task,
    wxAccount: wx ? { id: wx.id, alias: wx.alias || wx.account, todayCap: wx.todayCap, todaySent: wx.todaySent } : null,
    privatePos: pos || null,
    sample: list.slice(0, 8).map((x) => ({ id: x.id, name: x.name, phone: x.phone, wechat: x.wechat, status: x.status })),
  };
});
route('POST', /^\/api\/external-import\/tasks\/([^/]+)\/tick$/, (m) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不推进导入任务' }];
  const id = decodeURIComponent(m[1]);
  const task = externalImportTaskStore().find((x) => x.id === id);
  if (!task) return [404, { error: '任务不存在' }];
  const step = Math.max(1, Math.min(5, Number(task.intervalMin) ? 1 : 1));
  task.done = Math.min(task.total || 0, (task.done || 0) + step);
  if (task.done >= (task.total || 0)) {
    task.status = '演示完成';
    task.finishedAt = nowISO();
  } else {
    task.status = '演示推进中';
  }
  saveDB();
  return { ok: true, item: task, tasks: externalImportTaskStore() };
});
route('GET', /^\/api\/wx-accounts$/, () => {
  const list = wxAccountStore();
  const posMap = Object.fromEntries(privatePosBrief().map((p) => [p.id, p]));
  const opts = locationGroupOptions();
  return {
    list: list.map((x) => ({
      ...x,
      privatePosLabel: x.privatePosId && posMap[x.privatePosId]
        ? ((posMap[x.privatePosId].place || '') + (posMap[x.privatePosId].title ? ' · ' + posMap[x.privatePosId].title : ''))
        : '',
    })),
    privatePositions: privatePosBrief(),
    locationGroupOptions: opts,
    total: list.length,
    demo: true,
    tip: '对齐招乎 1.1.19「托管微信号」：可绑私域岗 / 招聘地址组，并调每日上限与时段；真上号需 wx-line-agent。',
  };
});
route('PATCH', /^\/api\/wx-accounts\/([^/]+)$/, async (m, req) => {
  const id = decodeURIComponent(m[1]);
  const row = wxAccountStore().find((x) => x.id === id);
  if (!row) return [404, { error: '微信号不存在' }];
  const body = (await readBody(req)) || {};
  if (body.alias != null) row.alias = String(body.alias).trim() || row.alias;
  if (body.todayCap != null) row.todayCap = Math.max(0, Math.min(200, Number(body.todayCap) || 0));
  if (body.window != null) row.window = String(body.window).trim() || row.window;
  if (body.intervalMin != null) row.intervalMin = Math.max(1, Math.min(120, Number(body.intervalMin) || 3));
  if (body.note != null) row.note = String(body.note).trim();
  if (body.privatePosId != null) {
    const pid = String(body.privatePosId).trim();
    if (pid && !privatePosStore().some((p) => p.id === pid)) return [400, { error: '绑定的私域岗位不存在' }];
    row.privatePosId = pid;
  }
  if (body.defaultAddrGroup != null) {
    const ag = String(body.defaultAddrGroup).trim();
    const opts = locationGroupOptions();
    if (ag && opts.length && !opts.includes(ag)) return [400, { error: '招聘地址组不在知识库分组里' }];
    row.defaultAddrGroup = ag;
  }
  saveDB();
  return { ok: true, item: row, list: wxAccountStore() };
});
route('GET', /^\/api\/b\/wx\/private-overview$/, () => {
  const list = externalImportStore();
  const pending = list.filter((x) => x.status === '待发' || x.status === '待核对');
  const tasks = externalImportTaskStore();
  const wx = wxAccountStore();
  const platform_pending = pending.slice(0, 30).map((x) => ({
    queue_id: x.id,
    name: x.name,
    phone: x.phone,
    wechat: x.wechat,
    tag: x.tag,
    privatePosId: x.privatePosId,
    status: x.status,
    source: 'external-import',
  }));
  const needs_human_by_device = wx.map((x) => ({
    device_id: x.id,
    alias: x.alias,
    account: x.account,
    pending: Math.max(0, (Number(x.todayCap) || 0) - (Number(x.todaySent) || 0) > 0 ? Math.min(3, pending.length) : pending.length ? 1 : 0),
    todaySent: x.todaySent || 0,
    todayCap: x.todayCap || 0,
    window: x.window,
    status: x.status,
  }));
  return {
    demo: true,
    tip: '对齐招乎 1.1.19 PrivateOverview：加友队列 / 按设备待人工；本机演示聚合，不接真实微信。',
    platform_pending,
    needs_human_by_device,
    stats: {
      pendingFriends: pending.length,
      tasks: tasks.length,
      privatePositions: privatePosStore().length,
      wxAccounts: wx.length,
      groups: (Array.isArray(db.groups) ? db.groups.length : 0),
    },
    links: {
      externalImport: '#/external-import',
      privatePositions: '#/private-positions',
      wxAccounts: '#/wx-accounts',
      groups: '#/groups',
      privateChat: '#/private-chat',
    },
  };
});

route('POST', /^\/api\/groups$/, async (m, req) => {
  const body = await readBody(req);
  const name = String(body.name || '').trim();
  if (!name) return [400, { error: '群名不能为空' }];
  if (groupStore().some(g => g.name === name)) return [409, { error: '这个群已经在列表里了' }];
  const g = { id: 'g' + Date.now().toString(36), name, note: String(body.note || '').trim(), createdAt: nowISO() };
  groupStore().push(g);
  saveDB();
  logline(`[群运营] 新增群「${name}」`);
  return { ok: true, groups: groupsOverview() };
});
route('POST', /^\/api\/groups\/push$/, async (m, req) => {
  const body = await readBody(req);
  if (!body.dryRun && bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不记账群发' }];
  const g = groupStore().find(x => x.id === body.groupId);
  const p = positionOf(body.positionId) || positionOf(db.user.mainPositionId) || db.positions[0];
  if (!g) return [404, { error: '群不存在' }];
  if (!p) return [400, { error: '还没有岗位可以发' }];
  const text = String(body.text || '').trim() || groupPushText(g, p);
  // 只用来看一眼文案（生成 → 复制），不记账：干发不记是错的，
  // 但「只是打开看看」也不该算今天发过。
  if (body.dryRun) return { ok: true, text, groups: groupsOverview() };
  const rec = { id: 'gp' + Date.now().toString(36), groupId: g.id, groupName: g.name, positionId: p.id, text, at: nowISO() };
  db.groupPushes.unshift(rec);
  if (db.groupPushes.length > 200) db.groupPushes.length = 200;
  g.lastPushAt = rec.at;
  saveDB();
  logline(`[群运营] 往「${g.name}」发了「${p.title}」`);
  return { ok: true, push: rec, text, groups: groupsOverview() };
});

route('GET', /^\/api\/leads$/, () => leadsOverview());

// §28 A：独立只读端点，便于回归脚本单独核对诊断；不写库、不改判定。
route('GET', /^\/api\/leads\/readiness$/, () => leadsReadiness());

// 「再来 10 条」：和托管同一个产线索函数，只是由人手动点，不受「有没有到点」的限制
route('POST', /^\/api\/leads\/fetch$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不产新招呼' }];
  const body = await readBody(req);
  const p = positionOf(body.positionId);
  if (!p) return [404, { error: '岗位不存在' }];
  if (p.status === '暂停') return [400, { error: '这个岗位暂停了，先恢复招聘' }];
  const h = hostingStore();
  if (!(h.items[body.positionId] && h.items[body.positionId].on)) {
    return [400, { error: '这个岗位没开自动招人，先在岗位管理里打开' }];
  }
  const n = Math.max(1, Math.min(10, Number(body.n) || 10));
  const created = produceLeads(body.positionId, n);
  saveDB();
  if (!created.length) {
    // 一个都没产出来，有两种完全不同的原因：名额打满，和「按规则全被挡了」。
    // 说成同一句话会让人以为今天没得打了，其实是规则太紧。
    if (created.screened) return [400, { error: `按现在的筛选规则，平台回来的 ${created.screened} 个人全被挡了，一个都没打——先把筛选放宽` }];
    // §80 X3b：电话额度用完 ≠ 招呼名额打满，两件事说清楚
    if (created.callFull) return [400, { error: `今天的电话额度已经用完了（上限 ${created.callCap} 个），自动加微信那条线又关着，所以产不出新人——把电话额度调大，或者把「自动加微信」打开` }];
    return [400, { error: '今天这个岗位的招呼名额已经打满了，明天再来' }];
  }
  const wx = created.filter((c) => c.intent === '加微信').length;
  return { ok: true, produced: created.length, wechat: wx, call: created.length - wx, why: created.degradeWhy || '', leads: leadsOverview() };
});

route('POST', /^\/api\/hosting\/produce$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不产新招呼' }];
  const body = await readBody(req);
  const p = positionOf(body.id);
  if (!p) return [404, { error: '岗位不存在' }];
  if (p.status === '暂停') return [400, { error: '岗位已暂停，先恢复招聘再开' }];
  const h = hostingStore();
  if (!(h.items[body.id] && h.items[body.id].on)) return [400, { error: '这个岗位没开自动招人' }];
  const n = Math.max(1, Math.min(5, Number(body.n) || 3));
  const before = (h.items[body.id].used || 0);
  const created = produceLeads(body.id, n);
  saveDB();
  if (!created.length) {
    if (created.screened) return [400, { error: `按现在的筛选规则，平台回来的 ${created.screened} 个人全被挡了，一个都没打——先把筛选放宽` }];
    return [400, { error: `今天的 ${h.items[body.id].greetPerDay || 30} 个已经打满了，明天再打` }];
  }
  const wxCount = created.filter((c) => c.intent === '加微信').length;
  const callCount = created.length - wxCount;
  return {
    ok: true,
    produced: created.length,
    wechat: wxCount,
    call: callCount,
    why: created.degradeWhy || '',
    usedBefore: before,
    candidates: created.map((c) => ({ id: c.id, name: c.name, intent: c.intent })),
    hosting: hostingState(),
    caps: leadCaps(),
  };
});

route('POST', /^\/api\/one-click\/enable$/, async (m, req) => {
  const body = await readBody(req);
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  const mode = body.mode === 'advanced' ? 'advanced' : 'smart';
  const greetPerDay = Math.max(1, Math.min(200, Number(body.greetPerDay) || 30));
  if (!ids.length) return [400, { error: '先选要开的岗位' }];
  const h = hostingStore();
  const picked = ids.filter((id) => db.positions.some((p) => p.id === id));
  const opened = [];
  const skipped = [];
  for (const id of ids) {
    if (!db.positions.some((p) => p.id === id)) {
      skipped.push({ positionId: id, reason: 'parse', text: SKIP_REASON.parse });
    }
  }
  let recLeads = 0;
  for (const id of picked) {
    const p = db.positions.find((x) => x.id === id);
    if (!p) { skipped.push({ positionId: id, reason: 'detail', text: SKIP_REASON.detail }); continue; }
    if (!String(p.title || '').trim() && !String(p.customer || '').trim()) {
      skipped.push({ positionId: id, reason: 'detail', text: SKIP_REASON.detail });
      continue;
    }
    const cur = Object.keys(h.items).filter((k) => h.items[k].on).length;
    if (h.items[id] && h.items[id].on) { skipped.push({ positionId: id, reason: 'already', text: SKIP_REASON.already }); continue; }
    if (p.status === '暂停') { skipped.push({ positionId: id, reason: 'archived', text: '岗位已暂停，先恢复招聘再开' }); continue; }
    if (db.platformRisk && db.platformRisk.demo) {
      skipped.push({
        positionId: id,
        reason: 'intercept',
        text: SKIP_REASON.intercept + ' · ' + SKIP_REASON.risk,
      });
      continue;
    }
    if (cur >= h.cap) { skipped.push({ positionId: id, reason: 'quota', text: `托管名额已满（最多 ${h.cap} 个），没开` }); continue; }
    try {
      hostingOn(id, mode, greetPerDay, true);
      // 总闸在时只记下「已开启」，不顺手产线索。
      const fresh = bridgeWriteBlocked() ? [] : produceLeads(id, 2);
      opened.push(id);
      if (fresh.length) recLeads = (recLeads || 0) + fresh.length;
    } catch (err) {
      skipped.push({ positionId: id, reason: 'store', text: SKIP_REASON.store + '：' + (err.message || '未知') });
    }
  }
  const rec = {
    id: 'oc' + Date.now().toString(36),
    at: nowISO(),
    mode,
    greetPerDay,
    picked,
    opened,
    skipped,
    cap: h.cap,
    leads: recLeads || 0,
    syncSim: '资料同步完成',
    note: '本机模拟开启；不解闸自动打招呼',
  };
  db.oneClick = [rec].concat(db.oneClick || []).slice(0, 20);
  logline(`[one-click] 开启 ${opened.length} 个，跳过 ${skipped.length} 个，拉回线索 ${recLeads || 0} 条`);
  saveDB();
  return { ok: true, record: rec, hosting: hostingState() };
});

route('GET', /^\/api\/one-click$/, () => {
  const st = hostingState();
  const byId = {};
  for (const p of st.positions) byId[p.id] = p;
  const decorate = (rec) => rec ? {
    ...rec,
    openedDetail: (rec.opened || []).map((id) => byId[id]).filter(Boolean),
    skippedDetail: (rec.skipped || []).map((s) => ({ ...s, position: byId[s.positionId] || null })),
  } : null;
  const list = db.oneClick || [];
  return {
    last: decorate(list[0]),
    history: list.slice(0, 10).map((r) => ({
      id: r.id, at: r.at, mode: r.mode,
      opened: (r.opened || []).length, skipped: (r.skipped || []).length,
      leads: r.leads || 0, syncSim: r.syncSim || '资料同步完成',
      skippedReasons: (r.skipped || []).map((s) => s.reason).filter(Boolean),
    })),
    hosting: st,
  };
});

function templatesPayload() {
  const items = (db.templates || []).slice();
  const mine = String(actorName());
  const refs = templateRefs();
  const mapped = items.map((t) => ({
    ...t,
    visibility: t.scope === 'company' ? 'company' : 'personal',
    isMine: t.author === mine,
    refCount: Object.values(refs).filter((r) => r.templateId === t.id).length,
    driftCount: Object.values(refs).filter((r) => r.templateId === t.id && r.driftAt).length,
  }));
  return {
    items: mapped,
    capabilities: { personal_templates: true },
    counts: { hot: items.length, mine: items.filter((t) => t.author === mine).length },
  };
}
const GREET_CAP = { boss: 100, zhilian: 500, wuba: 40, yupao: 100 };
const GREET_TITLE = { boss: 'BOSS直聘', zhilian: '智联招聘', wuba: '58同城', yupao: '鱼泡' };
function platformKeyOf(x) {
  const s = String(x || '').toLowerCase();
  if (/boss|直聘/.test(s)) return 'boss';
  if (/zhilian|智联/.test(s)) return 'zhilian';
  if (/wuba|58/.test(s)) return 'wuba';
  if (/yupao|鱼泡/.test(s)) return 'yupao';
  return '';
}
function templatePlatformKeys(p) {
  const raw = [].concat(p.platforms || [], Object.keys(p.greetingsByPlatform || {}));
  const keys = [...new Set(raw.map(platformKeyOf).filter(Boolean))];
  if (!keys.length && (Array.isArray(p.greetings) || Array.isArray(p.bossGreetings))) keys.push('boss');
  return keys;
}
function templateGreetLines(p, key) {
  const by = p.greetingsByPlatform;
  if (by && Array.isArray(by[key])) return by[key].map((x) => String(x));
  if (key === 'boss' && Array.isArray(p.bossGreetings)) return p.bossGreetings.map((x) => String(x));
  if (Array.isArray(p.greetings)) return p.greetings.map((x) => String(x));
  if (p.greeting != null && String(p.greeting).trim()) return [String(p.greeting)];
  return null;
}
function templateHasSettings(p) {
  if (String(p.greeting || '').trim()) return true;
  if (Array.isArray(p.greetings) && p.greetings.length) return true;
  if (Array.isArray(p.bossGreetings) && p.bossGreetings.length) return true;
  if (p.greetingsByPlatform && Object.keys(p.greetingsByPlatform).length) return true;
  if (p.assistantId) return true;
  if (Array.isArray(p.jobPoints) && p.jobPoints.length) return true;
  if (String(p.manualStation || p.manual_station || '').trim()) return true;
  if (p.mode) return true;
  if (p.greetPerDay != null && p.greetPerDay !== '') return true;
  if (Array.isArray(p.platforms) && p.platforms.length) return true;
  return false;
}
function validateHostingTemplatePayload(payload) {
  const p = payload || {};
  const greeting = String(p.greeting || '').trim();
  if (p.assistantId) {
    const asst = (db.settings && db.settings.assistants || []).find((a) => a.id === p.assistantId);
    if (!asst || asst.enabled === false) return '模板绑定的聊天助手不可用，请先修复模板';
  }
  const keys = templatePlatformKeys(p);
  for (const key of keys) {
    const lines = templateGreetLines(p, key);
    if (!lines) continue;
    const trimmed = lines.map((s) => String(s).trim());
    const title = (p.platformTitles && p.platformTitles[key]) || GREET_TITLE[key] || key;
    if (key !== 'boss' && trimmed.length > 1) return '只有 BOSS 支持多条招呼语';
    if (trimmed.length > 5 || new Set(trimmed).size !== trimmed.length || trimmed.some((e) => !e)) {
      return title + '：模板招呼语条数、空行或重复内容有误';
    }
    const cap = GREET_CAP[key] || 40;
    if (trimmed.some((e) => [...e].length > cap)) return title + '：模板首次招呼语超出该平台字数上限';
  }
  if (!keys.length && greeting.length > 200) return '首次招呼语回读不一致';
  if (p.manual === false && (greeting || (Array.isArray(p.greetings) && p.greetings.length) || (Array.isArray(p.bossGreetings) && p.bossGreetings.length))) {
    return '首次招呼语未保存';
  }
  const job = p.jobSettings || p.job_settings || p.businessSettings;
  if (job && typeof job === 'object' && !Array.isArray(job) && Object.keys(job).length) {
    return '聊天助手或岗位业务设置未完整保存';
  }
  if ((p.locationMode || p.location_mode) === 'manual' && !String(p.manualStation || p.manual_station || '').trim()) {
    return '手填招聘地址未完整保存';
  }
  if (!String(p.wechatId || p.hostWx || '').trim() && !templateHasSettings(p)) {
    return '未分配托管微信号，模板里没有其他可应用的设置';
  }
  return null;
}
function saveHostingTemplate(body) {
  const name = String(body.name || '').trim();
  if (!name) return [400, { error: '先起个模板名称' }];
  const visibility = body.visibility === 'company' || body.scope === 'company' ? 'company' : 'personal';
  const payload = body.payload || {};
  const err = validateHostingTemplatePayload(payload);
  if (err) return [400, { error: err }];
  const items = (db.templates = db.templates || []);
  if (items.some((t) => t.name === name && (t.scope === visibility))) {
    return [409, { error: '你已有同名模板，换个名称再存。' }];
  }
  const greeting = String(payload.greeting || '').trim();
  const keys = templatePlatformKeys(payload);
  const bossLines = keys.includes('boss') ? templateGreetLines(payload, 'boss') : null;
  const greetings = bossLines ? bossLines.map((s) => String(s).trim()).filter(Boolean) : [];
  const station = String(payload.manualStation || payload.manual_station || '').trim();
  const tpl = {
    id: 't' + Date.now().toString(36),
    name,
    scope: visibility,
    visibility,
    author: String(actorName()),
    applications: 0,
    createdAt: nowISO(),
    sourcePositionId: body.positionId || body.sourcePositionId || '',
    sourceTitle: body.sourceTitle || '',
    payload: {
      mode: payload.mode || 'smart',
      greetPerDay: Number(payload.greetPerDay) || 30,
      replyOn: payload.replyOn !== false,
      greeting: greetings[0] || greeting || '你好，看到你在找工作，方便聊聊吗？',
      greetings,
      assistantId: payload.assistantId || '',
      jobPoints: payload.jobPoints || [],
      platforms: payload.platforms || [],
      locationMode: (payload.locationMode || payload.location_mode) === 'manual' ? 'manual' : '',
      manualStation: station,
      recontactCapHint: keys.includes('wuba') ? '58 每日复聊上限沿用「58平台设置」' : '',
    },
  };
  items.unshift(tpl);
  saveDB();
  return { ok: true, item: tpl, template: tpl, ...templatesPayload() };
}
route('GET', /^\/api\/templates$/, () => templatesPayload());
/* 招乎 1.1.19 HostingTemplateDialog 契约别名 */
route('GET', /^\/api\/b\/hosting-templates\/?$/, () => templatesPayload());
route('POST', /^\/api\/b\/hosting-templates\/?$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  return saveHostingTemplate(body);
});

// 模板与岗位当前配置的字段级对比（对齐原版 tplDiff：配置项 / 模板原值 / 当前岗位值）
route('POST', /^\/api\/templates\/([\w-]+)\/diff$/, async (m, req) => {
  const body = await readBody(req);
  const tpl = (db.templates || []).find((t) => t.id === m[1]);
  if (!tpl) return [404, { error: '模板不存在' }];
  const pos = db.positions.find((p) => p.id === body.positionId);
  if (!pos) return [404, { error: '岗位不存在' }];
  const h = hostingStore();
  const it = h.items[pos.id] || {};
  const fields = [
    { key: 'mode', label: '托管模式', map: (v) => (v === 'smart' ? '智能' : v === 'custom' ? '自定义' : String(v)) },
    { key: 'greetPerDay', label: '每天打招呼上限' },
    { key: 'replyOn', label: '自动回复', map: (v) => (v ? '开启' : '关闭') },
  ];
  const rows = fields.map((f) => {
    const tplVal = f.map ? f.map(tpl.payload[f.key]) : tpl.payload[f.key];
    const posVal = f.map ? f.map(it[f.key]) : it[f.key];
    return { field: f.label, before: tplVal, after: posVal == null ? '未设置' : posVal, same: String(tplVal) === String(posVal == null ? '' : posVal) };
  });
  return { ok: true, template: { id: tpl.id, name: tpl.name }, position: { id: pos.id, title: pos.title }, rows, changed: rows.some((r) => !r.same) };
});

route('POST', /^\/api\/templates$/, async (m, req) => {
  const body = (await readBody(req)) || {};
  const pos = db.positions.find((p) => p.id === body.positionId);
  if (!pos && !body.payload) return [404, { error: '岗位不存在' }];
  const h = hostingStore();
  const it = (pos && h.items[pos.id]) || {};
  const payload = body.payload || {
    mode: it.mode || 'smart',
    greetPerDay: it.greetPerDay || 30,
    replyOn: it.replyOn !== false,
    greeting: fillTpl(configNow().script.greet || '你好，看到你在找工作，我们这边{岗位}在招，{薪资}，考虑吗？', posVars(pos)),
    platforms: (pos && pos.platforms) || [],
  };
  const r = saveHostingTemplate({
    name: body.name,
    scope: body.scope,
    visibility: body.visibility || body.scope,
    positionId: pos ? pos.id : body.positionId,
    sourceTitle: pos ? pos.title : body.sourceTitle,
    payload,
  });
  if (Array.isArray(r)) return r;
  logline(`[模板] 保存模板「${body.name}」`);
  return r;
});

route('POST', /^\/api\/templates\/apply$/, async (m, req) => {
  const body = await readBody(req);
  const tpl = (db.templates || []).find((t) => t.id === body.id);
  if (!tpl) return [404, { error: '模板不存在' }];
  const ids = (Array.isArray(body.ids) ? body.ids : []).filter((id) => db.positions.some((p) => p.id === id));
  if (!ids.length) return [400, { error: '先选要应用的岗位' }];
  const h = hostingStore();
  for (const id of ids) {
    const it = h.items[id] || {};
    h.items[id] = {
      ...it,
      plan: it.plan || { windows: [] },
      mode: tpl.payload.mode,
      greetPerDay: tpl.payload.greetPerDay,
      replyOn: !!tpl.payload.replyOn,
      used: it.used || 0,
      state: it.on ? 'running' : 'off',
      templateId: tpl.id,
    };
    // 记录岗位的模板引用；重新应用会覆盖之前的「已单独改过」标记
    templateRefs()[id] = { templateId: tpl.id, appliedAt: nowISO(), driftAt: null };
  }
  tpl.applications = (tpl.applications || 0) + 1;
  tpl.appliedAt = nowISO();
  logline(`[模板] 应用「${tpl.name}」到 ${ids.length} 个岗位`);
  saveDB();
  return { ok: true, applied: ids.length, hosting: hostingState() };
});

route('POST', /^\/api\/templates\/delete$/, async (m, req) => {
  const body = await readBody(req);
  const items = (db.templates = db.templates || []);
  const i = items.findIndex((t) => t.id === body.id);
  if (i < 0) return [404, { error: '模板不存在' }];
  const [gone] = items.splice(i, 1);
  logline(`[模板] 删除模板「${gone.name}」`);
  saveDB();
  return { ok: true };
});

function deepMerge(a, b) {
  if (Array.isArray(a) || typeof a !== 'object' || a === null) return b === undefined ? a : b;
  const out = { ...a };
  for (const k of Object.keys(b || {})) {
    out[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) ? deepMerge(a[k] || {}, b[k]) : b[k];
  }
  return out;
}

/* ------------------ 简历分享：给厂里/同事看的一页 ------------------ */
// 分享页不登录也能看，所以只放「厂里决定要不要人」需要的信息；
// 手机号默认打码——要联系人是招聘这边的事，不是把号码丢到外网。
function maskPhone(ph) {
  const d = String(ph || '').replace(/\D/g, '');
  if (d.length < 7) return '';
  return d.slice(0, 3) + '****' + d.slice(-4);
}
// 备注等自由文本里的 PII 打码：手机号按前3后4，连续 7 位以上数字串同样前3后4
function maskPiiText(text) {
  return String(text == null ? '' : text)
    .replace(/1[3-9]\d{9}/g, (s) => s.slice(0, 3) + '****' + s.slice(-4))
    .replace(/\d{7,}/g, (s) => s.slice(0, 3) + '****' + s.slice(-4));
}
function shareStore() {
  db.shares = db.shares || [];
  return db.shares;
}
function shareCreate(c, receivers) {
  const store = shareStore();
  const token = crypto.randomBytes(16).toString('hex');
  const item = {
    token, candidateId: c.id, at: nowISO(),
    expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    views: 0, lastViewAt: '',
    // §83 F：同步简历向导会把「发给谁」一起记下来（原版这一步就是选接收人）
    receivers: Array.isArray(receivers) ? receivers.slice(0, 30) : [],
  };
  store.unshift(item);
  db.shares = store.slice(0, 200);
  saveDB();
  return item;
}
/* §83 F：同步简历两步向导的数据源
   —— 原版这张表是「平台获取到的简历清单」：候选人 / 来源员工 / 来源 / 获取时间 / 分享时间。
      复刻本地没有平台简历库，最接近的真实口径就是「本账号在库里收到的候选人」，
      获取时间取 contactAt（真拿到联系方式的那一刻），没有就退回 createdAt，分享时间取最近一次 share。 */
function resumeShareRows() {
  const cands = (db.candidates || []).slice();
  const depts = db.departments || [];
  const members = db.members || [];
  const memberDept = (name) => {
    if (!name) return '';
    const hit = depts.find((d) => (d.members || []).includes(name)
      || (d.memberIds || []).some((id) => { const m = members.find((x) => x.id === id); return m && m.name === name; }));
    return hit ? hit.name : '';
  };
  const lastShare = new Map();
  (db.shares || []).forEach((x) => {
    const cur = lastShare.get(x.candidateId);
    if (!cur || new Date(x.at) > new Date(cur)) lastShare.set(x.candidateId, x.at);
  });
  const rows = cands.map((c) => ({
    candidateId: c.id,
    name: c.name || '',
    owner: c.owner || '',
    dept: memberDept(c.owner || ''),
    platform: c.platform || '',
    platformLabel: (typeof PLATFORM_LABEL !== 'undefined' && PLATFORM_LABEL[c.platform]) || c.platform || '—',
    gotAt: c.contactAt || c.createdAt || '',
    sharedAt: lastShare.get(c.id) || '',
    hasWechat: !!c.wechat || c.contactVia === 'wechat',
    hasPhone: !!c.phone,
    phone: c.phone || '',
    wechat: c.wechat || '',
  })).sort((a, b) => new Date(b.gotAt || 0) - new Date(a.gotAt || 0));
  return {
    rows,
    receivers: members.map((m) => ({ id: m.id, name: m.name, dept: memberDept(m.name) || '未分部门' })),
    depts: depts.map((d) => ({ id: d.id, name: d.name })),
  };
}
route('GET', /^\/api\/resume-share$/, () => resumeShareRows());
route('POST', /^\/api\/resume-share$/, async (m, req) => {
  if (bridgeWriteBlocked()) return [409, { ok: false, paused: true, error: 'bridge/PAUSED 仍在，不分享简历' }];
  const body = await readBody(req);
  const ids = Array.isArray(body.candidateIds) ? body.candidateIds.filter(Boolean) : [];
  const recv = Array.isArray(body.receivers) ? body.receivers.filter(Boolean) : [];
  if (!ids.length) return [400, { error: '还没选简历' }];
  if (!recv.length) return [400, { error: '还没选接收人' }];
  const created = [];
  ids.forEach((id) => { const c = candidateOf(id); if (c) created.push(shareCreate(c, recv)); });
  return { ok: true, created: created.length, receivers: recv.length, links: created.map((x) => '/s/' + x.token) };
});

function shareFind(token) {
  const it = shareStore().find((x) => x.token === token);
  if (!it) return null;
  if (new Date(it.expiresAt).getTime() < Date.now()) return null;
  return it;
}
// /s/ 浏览计数落盘节流：内存计数照常累加，距上次落盘超过 60 秒才 saveDB，避免每次访问都写库
let _shareViewLastSaveAt = 0;
function shareView(token, count) {
  const it = shareFind(token);
  if (!it) return null;
  if (count) {
    it.views = (it.views || 0) + 1; it.lastViewAt = nowISO();
    const now = Date.now();
    if (now - _shareViewLastSaveAt > 60000) { _shareViewLastSaveAt = now; saveDB(); }
  }
  const c = (db.candidates || []).find((x) => x.id === it.candidateId);
  if (!c) return null;
  const p = c.positionId ? positionOf(c.positionId) : null;
  return {
    name: c.name, age: c.age, gender: c.gender, phone: maskPhone(c.phone),
    platform: c.platform, stage: c.stage, note: maskPiiText(c.note || ''),
    position: p ? { title: p.title, customer: p.customer, city: p.city, salary: p.salary, pay: p.pay, requirements: p.requirements } : null,
    createdAt: c.createdAt, expiresAt: it.expiresAt,
  };
}
function sharePageHtml(token) {
  const d = shareView(token, true);
  if (!d) {
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>链接已失效</title>
<body style="font:15px/1.7 -apple-system,'Microsoft YaHei',sans-serif;padding:60px;color:#333">
<div style="max-width:520px;margin:0 auto">
  <h2 style="font-size:18px">这个链接不能看了</h2>
  <p style="color:#666">要么已经过期（分享出去 7 天有效），要么这条分享被撤掉了。让对方再发一次就行。</p>
</div></body></html>`;
  }
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"]/g, (q) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[q]));
  const reqLines = String((d.position && d.position.requirements) || '').split(/[\n,、;；]+/).map((x) => x.trim()).filter(Boolean);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(d.name)} 的候选人资料</title></head>
<body style="margin:0;background:#f5f6f8;font:15px/1.75 -apple-system,'Microsoft YaHei',sans-serif;color:#1f2530">
<div style="max-width:640px;margin:0 auto;padding:22px 16px 40px">
  <div style="background:#fff;border-radius:14px;padding:24px 22px;box-shadow:0 1px 3px rgba(0,0,0,.06)">
    <div style="font-size:12px;color:#8a93a3;letter-spacing:.4px">亿招通 · 候选人资料</div>
    <div style="font-size:24px;font-weight:700;margin:6px 0 2px">${esc(d.name)}</div>
    <div style="color:#5b6472">${esc(d.gender || '')}${d.age ? ' · ' + esc(d.age) + ' 岁' : ''}${d.platform ? ' · 来自 ' + esc(PLATFORM_LABEL[d.platform] || d.platform) : ''}</div>
    ${d.position ? `<div style="margin-top:14px;padding:12px 14px;background:#f3f7ff;border-radius:10px">
      <div style="font-weight:600">${esc(d.position.title)}</div>
      <div style="color:#5b6472;font-size:13.5px">${esc([d.position.customer, d.position.city].filter(Boolean).join(' · '))}</div>
      <div style="color:#5b6472;font-size:13.5px">${esc([d.position.salary, d.position.pay].filter(Boolean).join(' · '))}</div>
    </div>` : ''}
    <table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:14px">
      <tr><td style="color:#8a93a3;width:90px;padding:6px 0">手机号</td><td>${esc(d.phone)} <span style="color:#a3abba;font-size:12px">（中间已隐去）</span></td></tr>
      <tr><td style="color:#8a93a3;padding:6px 0">当前阶段</td><td>${esc(d.stage)}</td></tr>
      <tr><td style="color:#8a93a3;padding:6px 0">入库时间</td><td>${esc(String(d.createdAt || '').slice(0, 10))}</td></tr>
      ${d.note ? `<tr><td style="color:#8a93a3;padding:6px 0;vertical-align:top">备注</td><td>${esc(d.note)}</td></tr>` : ''}
    </table>
    ${reqLines.length ? `<div style="margin-top:18px">
      <div style="font-weight:600;margin-bottom:6px">这个岗位的要求</div>
      <ul style="margin:0;padding-left:18px;color:#5b6472;font-size:14px">${reqLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    </div>` : ''}
    <div style="margin-top:22px;color:#a3abba;font-size:12px">这个页面 ${esc(String(d.expiresAt).slice(0, 10))} 之后打不开；号码要找招聘这边要。</div>
  </div>
</div></body></html>`;
}

// 首次配置页：凭服务端日志里的一次性 SETUP_TOKEN 创建首位管理员（自包含，不需要登录）
function setupPageHtml() {
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const already = (db.users || []).length > 0;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>亿招通 · 首次配置</title>
<style>
*{box-sizing:border-box}body{font:15px/1.7 -apple-system,"Microsoft YaHei",sans-serif;background:#f4f5f7;color:#1f2733;margin:0;padding:40px 16px}
.card{max-width:420px;margin:0 auto;background:#fff;border:1px solid #e7ebf0;border-radius:14px;padding:30px 30px 24px;box-shadow:0 8px 28px rgba(24,39,60,.07)}
h1{font-size:20px;margin:0 0 4px}.sub{color:#8a93a3;font-size:13px;margin-bottom:20px}
label{display:block;font-size:13px;color:#5b6472;margin:12px 0 5px}
input{width:100%;padding:9px 11px;border:1px solid #d8dde5;border-radius:9px;font-size:14px;outline:none}
input:focus{border-color:#d85a70}
button{width:100%;margin-top:18px;padding:10px;border:0;border-radius:9px;background:#d85a70;color:#fff;font-size:14px;cursor:pointer}
button:disabled{background:#e6a8b3;cursor:not-allowed}
.msg{margin-top:14px;font-size:13px;padding:9px 11px;border-radius:8px;display:none}
.msg.err{display:block;background:#fef0f0;color:#c0392b;border:1px solid #f3c7c3}
.msg.ok{display:block;background:#edf9f0;color:#1f8a4c;border:1px solid #bfe6c8}
.hint{background:#fff7ed;border:1px solid #fed7aa;border-radius:9px;padding:10px 12px;font-size:12.5px;color:#9a3412;margin-bottom:14px}
code{background:#f1f3f6;padding:1px 5px;border-radius:4px;font-size:12.5px}
.back{display:block;text-align:center;margin-top:16px;font-size:13px;color:#8a93a3;text-decoration:none}
</style></head><body><div class="card">
<h1>${already ? '新增管理员' : '创建首位管理员'}</h1>
<div class="sub">亿招通团队版 · ${already ? '由当前管理员添加' : '首次启动配置'}</div>
${already ? '' : '<div class="hint">请输入服务端日志里打印的 <code>SETUP_TOKEN</code>，创建后该 token 立即失效。</div>'}
<form id="f" autocomplete="off">
<label>SETUP_TOKEN</label><input name="token" placeholder="服务端日志里那串 token" ${already ? 'disabled' : ''} required>
<label>邮箱（登录账号）</label><input name="email" type="email" placeholder="you@company.com" required>
<label>姓名</label><input name="name" placeholder="显示名称">
<label>密码</label><input name="password" type="password" placeholder="至少 6 位" required>
<label>确认密码</label><input name="password2" type="password" required>
<button id="btn" type="submit">创建并登录</button>
</form>
<div id="msg" class="msg"></div>
<a class="back" href="/">返回登录</a>
</div>
<script>
const f=document.getElementById('f'),btn=document.getElementById('btn'),msg=document.getElementById('msg');
function show(t,cls){msg.textContent=t;msg.className='msg '+cls;}
f.addEventListener('submit',async(e)=>{e.preventDefault();
 const d=Object.fromEntries(new FormData(f));
 if(d.password!==d.password2){show('两次密码不一致','err');return;}
 btn.disabled=true;show('创建中…','');
 try{const r=await fetch('/api/auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(d)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){show((j&&j.error)||('失败 '+r.status),'err');btn.disabled=false;return;}
  show('创建成功，正在进入…','ok');setTimeout(()=>location.href='/',500);
 }catch(err){show('网络错误：'+err,'err');btn.disabled=false;}
});
</script></body></html>`;
}

// 团队成员管理页（仅管理员可用，数据走 /api/users，未登录/非管理员会被接口拦下并给出提示）
function teamUsersPageHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>亿招通 · 成员管理</title>
<style>
*{box-sizing:border-box}body{font:14px/1.7 -apple-system,"Microsoft YaHei",sans-serif;background:#f4f5f7;color:#1f2733;margin:0;padding:28px 16px}
.wrap{max-width:1020px;margin:0 auto}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
h1{font-size:19px;margin:0}a{color:#d85a70;text-decoration:none;font-size:13px}
.card{background:#fff;border:1px solid #e7ebf0;border-radius:12px;padding:20px 22px;box-shadow:0 4px 18px rgba(24,39,60,.05);margin-bottom:16px}
table{width:100%;border-collapse:collapse;font-size:13.5px}th,td{text-align:left;padding:9px 8px;border-bottom:1px solid #eef0f3}th{color:#8a93a3;font-weight:500;font-size:12.5px}
.tag{display:inline-block;padding:2px 9px;border-radius:999px;font-size:12px}
.tag.admin{background:#eef2ff;color:#3b4fc9}.tag.recruiter{background:#ecfdf3;color:#1f8a4c}.tag.viewer{background:#f4f5f7;color:#6b7280}.tag.disabled{background:#fef0f0;color:#c0392b}.tag.leader{background:#fff7ed;color:#b45309}
.btns button{background:#fff;border:1px solid #d8dde5;border-radius:7px;padding:4px 10px;font-size:12.5px;cursor:pointer;margin-right:6px}
.btns button.danger{color:#c0392b;border-color:#f3c7c3}
form.add{display:grid;grid-template-columns:1fr .9fr .9fr .8fr 1.1fr auto;gap:8px;align-items:end}
label{font-size:12px;color:#5b6472}input,select{padding:7px 9px;border:1px solid #d8dde5;border-radius:7px;font-size:13px;width:100%}
button.primary{background:#d85a70;color:#fff;border:0;border-radius:7px;padding:8px 14px;cursor:pointer;font-size:13px}
.msg{margin-top:10px;font-size:13px;color:#c0392b;min-height:18px}
.empty{color:#8a93a3;padding:20px;text-align:center}
.dept-sel{min-width:110px}
.sec-title{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.sec-title h2{font-size:15px;margin:0}.sec-title .muted{color:#8a93a3;font-size:12.5px}
.act-a{color:#3b4fc9}.act-r{color:#1f8a4c}.act-s{color:#6b7280}.act-d{color:#c0392b}.act-p{color:#b45309}.act-dept{color:#047857}
</style></head><body><div class="wrap">
<div class="top"><h1>团队成员管理</h1><div><a href="/">← 返回工作台</a> &nbsp; <a href="#" id="logout">退出登录</a></div></div>
<div class="card">
<div class="sec-title"><h2>新增成员</h2></div>
<form class="add" id="addF">
<label>工号<input name="employeeNo" placeholder="如 H258353"></label>
<label>手机号<input name="phone" type="tel" placeholder="11 位手机号" maxlength="11"></label>
<label>姓名<input name="name" placeholder="显示名"></label>
<label>角色<select name="role"><option value="recruiter">招聘成员</option><option value="admin">管理员</option><option value="viewer">只读成员</option></select></label>
<label>初始密码<input name="password" type="password" placeholder="≥6位，如 123456" required></label>
<button class="primary" type="submit">新增成员</button>
</form>
<div class="msg" id="msg"></div>
</div>
<div class="card">
<div class="sec-title"><h2>成员列表</h2><span class="muted">部门来自组织架构（可在工作台「人效表」→「组织架构」里增删）</span></div>
<table><thead><tr><th>登录账号</th><th>姓名</th><th>角色</th><th>部门</th><th>状态</th><th>最后登录</th><th>操作</th></tr></thead><tbody id="tb"></tbody></table>
</div>
<div class="card">
<div class="sec-title"><h2>数据健康</h2><span class="muted">只读诊断 · 重复线索与断链引用</span></div>
<div id="health" class="muted" style="font-size:13px">正在检查…</div>
</div>
<div class="card">
<div class="sec-title"><h2>数据备份</h2><span class="muted">全量导出当前团队数据，用于迁移或灾备</span></div>
<p style="font-size:13px;color:#5b6472;margin:0 0 10px">导出的 JSON 包含岗位、候选人、聊天与跟进等全部业务集合。出于安全考虑，文件里的账号不含密码哈希，恢复后需要重置成员密码。</p>
<a class="primary" href="/api/admin/backup" download style="display:inline-block;text-decoration:none">下载全量备份</a>
<div class="muted" id="bkLast" style="margin-top:8px;font-size:12.5px">正在读取备份记录…</div>
<div style="margin-top:12px;padding-top:10px;border-top:1px dashed #dde1e7">
<div style="font-size:13px;color:#5b6472;margin-bottom:6px">恢复预演：选一个备份文件，只看计划，不写数据。</div>
<input type="file" id="bkFile" accept=".json,application/json" style="font-size:12px">
<button type="button" id="bkPreview" style="font-size:12px;margin-left:6px">预演恢复</button>
<div class="muted" id="bkPlan" style="margin-top:6px;font-size:12.5px"></div>
</div>
</div>
<div class="card">
<div class="sec-title"><h2>操作审计</h2><span class="muted">最近 30 条 · 留痕不可擦除</span></div>
<table><thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>目标</th><th>详情</th></tr></thead><tbody id="ab"></tbody></table>
</div>
</div>
<script>
const tb=document.getElementById('tb'),ab=document.getElementById('ab'),msg=document.getElementById('msg');
const L={admin:'管理员',recruiter:'招聘成员',viewer:'只读成员'};
const A={
 'user.create':['新增成员','act-a'],
 'user.phone':['改手机号','act-a'],
 'user.employeeNo':['改工号','act-a'],
 'user.role':['改角色','act-a'],
 'user.status':['停用/启用','act-s'],
 'user.delete':['删除成员','act-d'],
 'user.password':['重置密码','act-p'],
 'user.dept':['改部门','act-dept'],
 'auth.login':['登录','act-r'],
 'auth.logout':['退出登录','act-s'],
 'auth.lock':['登录锁定','act-p'],
 'auth.password':['修改密码','act-p'],
 'admin.backup':['导出全量备份','act-dept'],
 'candidate.merge':['合并重复候选人','act-p'],
 'candidate.unmerge':['撤销候选人合并','act-warn'],
 'user.logoutAll':['强制下线','act-warn'],
 'settings.followup':['调整跟进阈值','act-warn'],
 'admin.healthCsv':['导出健康清单','act-p'],
};
function flash(t){msg.textContent=t||'';if(t)setTimeout(function(){if(msg.textContent===t)msg.textContent=''},4000);}
function fmtB(n){n=Number(n)||0;if(n>=1048576)return (n/1048576).toFixed(1)+' MB';if(n>=1024)return Math.round(n/1024)+' KB';return n+' B';}
async function loadLastBackup(){
 const el=document.getElementById('bkLast');
 try{
  const b=await api('/api/admin/backup/last');
  const x=b.last;
  if(!x){el.textContent='还没有导出过备份，建议现在就导出一份';el.style.color='#c0392b';return;}
  const age=Number(x.ageDays)||0;
  el.textContent='上次导出：'+((x.at||'').slice(0,16).replace('T',' '))+' · '+((x.collections||0)+' 个集合 · ')+fmtB(x.bytes)+(age>=7?(' · 已 '+age+' 天未备份，建议立即导出'):'');
  el.style.color=age>=7?'#c07f00':'';
 }catch(e){el.textContent='备份记录读取失败';}
}
async function previewRestore(){
 const box=document.getElementById('bkPlan');
 const f=document.getElementById('bkFile').files[0];
 if(!f){box.textContent='请先选择一个备份文件';return;}
 box.textContent='正在预演…';
 try{
  const text=await f.text();
  const r=await api('/api/admin/restore/preview',{method:'POST',body:JSON.stringify({text})});
  let html='导出时间：'+esc(r.exportedAt||'未知')+'<br>';
  r.plan.forEach(function(p){
   html+=esc(p.collection)+'：'+esc(p.action)+' · 备份 '+(p.incoming||0)+' 条 · 现有 '+(p.current||0)+' 条';
   if(p.collection==='users'){html+=' · 匹配 '+p.matched+'，跳过 '+p.skippedUsers;}
   else{html+=' · 新增 '+p.added+'，将移除 '+p.removed;}
   html+='<br>';
  });
  html+='忽略集合：'+esc((r.skipped||[]).join('、')||'无')+' · 合计 '+r.totalIncoming+' 条<br>';
  if(r.warnings&&r.warnings.length){html+='提示：'+r.warnings.map(function(w){return esc(w);}).join('；')+'<br>';}
  html+='<span style="color:#c07f00">这只是预演，没有写入任何数据。</span>';
  box.innerHTML=html;
 }catch(e){box.textContent='预演失败：'+e.message;}
}
document.getElementById('bkPreview').onclick=previewRestore;
let healthDupGroups=[];
let healthWxGroups=[];
let healthMerges=[];
function undoMerge(i){
 const x=healthMerges[i]; if(!x) return;
 if(!confirm('把 '+(x.name||x.id)+' 从 '+(x.keepName||x.mergedInto)+' 的合并中还原？聊天、待办、跟进会迁回，补齐的字段会撤回。')) return;
 api('/api/candidates/unmerge',{method:'POST',body:JSON.stringify({id:x.id,confirm:'撤销合并'})})
  .then(function(r){flash('已还原 '+(x.name||r.restored));loadHealth();loadLastBackup();})
  .catch(function(e){flash(e.message);});
}
function candLink(x){
 return '<a href="/#/candidates/'+encodeURIComponent(x.id)+'" target="_blank" rel="noopener">'+esc(x.name||x.id)+'</a>';
}
function setFollowup(cur){
 const v=prompt('多久算超期未跟进（1–90 天）',String(cur||7));
 if(v===null) return;
 const n=Number(v);
 if(!Number.isInteger(n)||n<1||n>90){flash('请输入 1–90 的整数');return;}
 api('/api/admin/followup',{method:'POST',body:JSON.stringify({days:n})}).then(function(){flash('已改为 '+n+' 天');loadHealth();}).catch(function(e){flash(e.message);});
}
// 重复号码和重复微信号共用同一套合并流程，只是取组的数组不同
function doMerge(keep,others){
 if(!keep||!others||!others.length) return;
 if(!confirm('把 '+others.map(function(p){return p.name||p.id;}).join('、')+' 合并到 '+(keep.name||keep.id)+'？\\n聊天、待办、跟进会一起转移，被合并者会归档。')) return;
 api('/api/candidates/merge',{method:'POST',body:JSON.stringify({keepId:keep.id,mergeIds:others.map(function(p){return p.id;}),confirm:'合并'})})
  .then(function(r){flash('已合并 '+r.merged+' 人');loadHealth();loadLastBackup();})
  .catch(function(e){flash(e.message);});
}
function mergeKeep(gi,pi){
 const g=healthDupGroups[gi]; if(!g||!g.people) return;
 const keep=g.people[pi]; if(!keep) return;
 doMerge(keep,g.people.filter(function(_,i){return i!==pi;}));
}
function mergeKeepWx(gi,pi){
 const g=healthWxGroups[gi]; if(!g||!g.people) return;
 const keep=g.people[pi]; if(!keep) return;
 doMerge(keep,g.people.filter(function(_,i){return i!==pi;}));
}
async function loadHealth(){
 const el=document.getElementById('health');
 try{
  const h=await api('/api/admin/health');
  const d=h.issues.duplicatePhones,wx=h.issues.duplicateWechats,dn=h.issues.duplicateNames,st=h.issues.staleCandidates,nc=h.issues.neverContacted,oc=h.issues.orphanCandidates,ot=h.issues.orphanTasks,om=h.issues.orphanMessages;
  healthDupGroups=d.items||[];
  healthWxGroups=wx.items||[];
  healthMerges=h.recentMerges||[];
  let html='<div style="margin-bottom:6px">候选人 '+h.counts.candidates+' · 岗位 '+h.counts.positions+' · 消息 '+h.counts.messages+' · 待办 '+h.counts.tasks+'</div>';
  html+='<div style="margin-bottom:8px">重复号码组：<b>'+d.groups+'</b> · 重复微信号组：<b>'+wx.groups+'</b> · 同名同龄组：<b>'+dn.groups+'</b> · 超 7 天未跟进：<b>'+st.count+'</b> · 从未联系：<b>'+nc.count+'</b> · 断链候选人：<b>'+oc.count+'</b> · 断链待办：<b>'+ot.count+'</b> · 断链消息：<b>'+om.count+'</b></div>';
  html+='<div style="margin-bottom:6px">跟进阈值：<b>'+st.days+'</b> 天 <button type="button" style="font-size:12px;padding:1px 6px" onclick="setFollowup('+st.days+')">调整</button> <a href="/api/admin/health.csv" style="margin-left:8px">下载清单</a></div>';
  if(d.items&&d.items.length){
   html+='<div style="margin-bottom:4px">重复号码（最多显示 10 组，点人名可保留该人并合并其余）：</div><ul style="margin:0 0 8px 18px;padding:0">';
   d.items.forEach(function(g,gi){
    html+='<li>'+esc(g.phone)+' · '+g.count+' 人：';
    html+=g.people.map(function(p,pi){
     const label=esc(p.name||p.id)+'（'+esc(p.platform||'未知平台')+'）';
     if(g.count===g.people.length){
      return '<button type="button" style="font-size:12px;padding:1px 6px;margin:0 4px 2px 0" onclick="mergeKeep('+gi+','+pi+')">保留 '+label+'</button>';
     }
     return label;
    }).join('、');
    if(g.count!==g.people.length) html+='（超过 5 人，请分开处理）';
    html+='</li>';
   });
   html+='</ul>';
  }
  if(wx.items&&wx.items.length){
   html+='<div style="margin-bottom:4px">重复微信号（最多显示 10 组，点人名可保留该人并合并其余）：</div><ul style="margin:0 0 8px 18px;padding:0">';
   wx.items.forEach(function(g,gi){
    html+='<li>'+esc(g.wechat)+' · '+g.count+' 人：';
    html+=g.people.map(function(p,pi){
     const label=esc(p.name||p.id)+(p.platform?('（'+esc(p.platform)+'）'):'');
     if(g.count===g.people.length){
      return '<button type="button" style="font-size:12px;padding:1px 6px;margin:0 4px 2px 0" onclick="mergeKeepWx('+gi+','+pi+')">保留 '+label+'</button>';
     }
     return candLink(p);
    }).join('、');
    if(g.count!==g.people.length) html+='（超过 5 人，请分开处理）';
    html+='</li>';
   });
   html+='</ul>';
  }
  if(dn.items&&dn.items.length){
   html+='<div style="margin-bottom:4px">同名同龄（号码不同，最多显示 10 组）：</div><ul style="margin:0 0 8px 18px;padding:0">';
   dn.items.forEach(function(g){
    html+='<li>'+esc(g.name)+' · '+g.age+' 岁 · '+g.count+' 人：'+g.people.map(function(p){return esc(p.phone||'无电话')+'（'+esc(p.platform||'未知平台')+'）';}).join('、')+'</li>';
   });
   html+='</ul>';
  }
  if(st.items&&st.items.length){
   html+='<div style="margin-bottom:8px">超过 '+st.days+' 天未跟进（最多显示 10 人）：'+st.items.map(function(x){return candLink(x)+'（'+esc(x.stage||'未标注')+' · '+x.days+' 天'+(x.owner?(' · '+esc(x.owner)):'')+'）';}).join('、')+'</div>';
  }
  if(nc.items&&nc.items.length){
   html+='<div style="margin-bottom:8px">创建超过 '+nc.days+' 天但从未联系（最多显示 10 人）：'+nc.items.map(function(x){return candLink(x)+'（'+esc(x.stage||'未标注')+' · '+x.days+' 天'+(x.owner?(' · '+esc(x.owner)):'')+'）';}).join('、')+'</div>';
  }
  if(oc.items&&oc.items.length){
   html+='<div>断链候选人：'+oc.items.map(function(x){return candLink(x);}).join('、')+'</div>';
  }
  if(h.recentMerges&&h.recentMerges.length){
   html+='<div style="margin-top:8px">最近合并（可撤销）：</div><ul style="margin:0 0 4px 18px;padding:0">';
   h.recentMerges.forEach(function(x,i){
    html+='<li>'+esc(x.name||x.id)+' → '+esc(x.keepName||x.mergedInto)+' · '+esc((x.mergedAt||'').slice(0,16).replace('T',' '));
    if(x.undoable) html+=' <button type="button" style="font-size:12px;padding:1px 6px" onclick="undoMerge('+i+')">撤销</button>';
    html+='</li>';
   });
   html+='</ul>';
  }
  el.innerHTML=html;
 }catch(e){el.textContent='数据健康检查失败：'+e.message;}
}
function api(path,opts){return fetch(path,Object.assign({credentials:'same-origin',headers:{'Content-Type':'application/json'}},opts||{})).then(function(r){return r.json().catch(function(){return {};}).then(function(j){if(r.status===401){location.href='/#/login';throw new Error('未登录');}if(!r.ok)throw new Error((j&&j.error)||('失败 '+r.status));return j;});});}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');}
function findDept(u,depts){
 // 账号 id 优先；老数据里只有姓名时按姓名兜底
 const id=(u&&u.id)||'',name=(u&&u.name)||'';
 for(const d of depts||[]){
  if(id&&(d.memberIds||[]).includes(id))return d;
  if(name&&(d.members||[]).includes(name))return d;
 }
 return null;
}
function roleClass(r){return({admin:'admin',recruiter:'recruiter',viewer:'viewer'}[r]||'viewer');}
function statusHtml(u){return u.status==='active'?'正常':'<span class="tag disabled">已停用</span>';}
function deptSelectHtml(u,depts){
 const cur=findDept(u,depts);
 let opts='<option value="">— 不分 —</option>';
 (depts||[]).forEach(function(d){
  opts+='<option value="'+esc(d.id)+'"'+(cur&&cur.id===d.id?' selected':'')+'>'+esc((d.name||'')+(d.parentId?' · 子':''))+'</option>';
 });
 return '<select class="dept-sel" data-act="dept-change" data-id="'+esc(u.id)+'">'+opts+'</select>';
}
async function load(){
 let users={list:[],me:{}},depts={list:[]};
 try{users=await api('/api/users');}catch(e){tb.innerHTML='<tr><td colspan=7 class=empty>'+esc(e.message||'加载成员失败')+'</td></tr>';return;}
 try{depts=await api('/api/departments');}catch(e){}
 tb.innerHTML=users.list.length?'':'';
 tb.innerHTML=users.list.map(function(u){
  const me=users.me&&users.me.id===u.id;
  const leadIds=(depts.list||[]).map(function(d){return d.leaderId;}).filter(Boolean);
  const isLead=leadIds.indexOf(u.id)>=0;
  const delBtn=me?'':'<button class=danger onclick="del(&quot;'+esc(u.id)+'&quot;)">删除</button>';
  const kickBtn=me?'':'<button onclick="kick(&quot;'+esc(u.id)+'&quot;)">强制下线</button> ';
  return '<tr><td>'+(esc(u.employeeNo||'')||esc(u.phone||'')||esc(u.email||'—'))+'</td><td>'+esc(u.name||'')+(isLead?' <span class="tag leader">主管</span>':'')+'</td>'
   +'<td><span class="tag '+roleClass(u.role)+'">'+esc(L[u.role]||u.role)+'</span></td>'
   +'<td>'+deptSelectHtml(u,depts.list)+'</td>'
   +'<td>'+statusHtml(u)+'</td>'
   +'<td>'+esc(((u.lastLoginAt||'').slice(0,16).replace('T',' ')||'—'))+'</td>'
   +'<td class=btns>'
   +'<button onclick="chRole(&quot;'+esc(u.id)+'&quot;,'+JSON.stringify(u.role)+')">改角色</button> '
   +'<button onclick="chStatus(&quot;'+esc(u.id)+'&quot;)">'+(u.status==='active'?'停用':'启用')+'</button> '
   +'<button onclick="setAccount(&quot;'+esc(u.id)+'&quot;)">改账号</button> '
   +'<button onclick="resetPwd(&quot;'+esc(u.id)+'&quot;)">重置密码</button> '
   +kickBtn
   +delBtn
   +'</td></tr>';
 }).join('');
 document.querySelectorAll('select[data-act=dept-change]').forEach(function(sel){
  sel.addEventListener('change',async function(){
   const userId=this.dataset.id,deptId=this.value;
   try{await api('/api/departments/assign',{method:'POST',body:JSON.stringify({member:userId,deptId})});flash('已保存');}
   catch(e){flash(e.message);this.selectedIndex=-1;}
  });
 });
 try{const a=await api('/api/audit?limit=30');renderAudit(a);}catch(e){ab.innerHTML='<tr><td colspan=5 class=empty>'+esc(e.message)+'</td></tr>';}
}
function renderAudit(a){
 if(!a.list||!a.list.length){ab.innerHTML='<tr><td colspan=5 class=empty>还没有操作记录</td></tr>';return;}
 ab.innerHTML=a.list.map(function(x){
  const act=A[x.action]||[x.action,'act-r'];
  const d=x.detail||{};
  let detail='';
  if(d.role)detail='角色：'+(L[d.role]||d.role);
  if(d.targetEmail)detail=(detail?detail+' · ':'')+(d.targetEmail||'');
  if(d.from&&d.to)detail=(detail?detail+' · ':'')+(L[d.from]||d.from)+' → '+(L[d.to]||d.to);
  return '<tr><td>'+esc((x.at||'').slice(0,19).replace('T',' '))+'</td>'
   +'<td>'+esc(x.actorName||x.actorEmail||'—')+'</td>'
   +'<td><span class="tag '+act[1]+'">'+act[0]+'</span></td>'
   +'<td>'+esc(d.targetEmail||x.targetId||'—')+'</td>'
   +'<td>'+esc(detail)+'</td></tr>';
 }).join('');
}
function chRole(id,cur){const opts=[['recruiter','招聘成员'],['viewer','只读成员']];if(cur==='admin')opts.unshift(['admin','管理员']);let pick=prompt('新角色：recruiter / viewer（当前 '+cur+'）','recruiter');if(!pick)return;api('/api/users/'+id,{method:'PATCH',body:JSON.stringify({role:pick})}).then(load).catch(function(e){flash(e.message);});}
function chStatus(id){api('/api/users').then(function(j){var u=j.list.find(function(x){return x.id===id;});return api('/api/users/'+id,{method:'PATCH',body:JSON.stringify({status:u.status==='active'?'disabled':'active'})});}).then(load).catch(function(e){flash(e.message);});}
function setAccount(id){
 var no=prompt('登录工号（留空表示不设工号）');
 if(no===null)return;
 var ph=prompt('登录手机号（11 位，留空表示不设手机号）');
 if(ph===null)return;
 api('/api/users/'+id,{method:'PATCH',body:JSON.stringify({employeeNo:no.trim(),phone:ph.trim()})}).then(function(){flash('登录账号已更新');load();}).catch(function(e){flash(e.message);});
}
function resetPwd(id){var p=prompt('新密码（至少 6 位）');if(!p)return;api('/api/users/'+id+'/password',{method:'POST',body:JSON.stringify({password:p})}).then(function(){flash('已重置');}).catch(function(e){flash(e.message);});}
function kick(id){if(!confirm('让该成员在所有设备上退出登录？账号本身不会被停用。'))return;api('/api/users/'+id+'/logout-all',{method:'POST'}).then(function(){flash('已强制下线');}).catch(function(e){flash(e.message);});}
function del(id){if(!confirm('确定删除该成员？'))return;api('/api/users/'+id,{method:'DELETE'}).then(load).catch(function(e){flash(e.message);});}
document.getElementById('addF').addEventListener('submit',function(e){e.preventDefault();var d=Object.fromEntries(new FormData(e.target));api('/api/users',{method:'POST',body:JSON.stringify(d)}).then(function(){e.target.reset();load();}).catch(function(err){flash(err.message);});});
document.getElementById('logout').onclick=function(e){e.preventDefault();api('/api/auth/logout',{method:'POST'}).then(function(){location.href='/';});};
load();
loadLastBackup();
loadHealth();
</script></body></html>`;
}

// Host 头校验（防 DNS rebinding）：默认只绑回环时，Host 的主机名必须是回环（端口任意）；
// HOST=0.0.0.0 或其它显式值属于有意对外暴露，跳过校验。
const HOST_LOOPBACK_OK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
function hostHeaderOk(req) {
  if (BIND_HOST !== '127.0.0.1' && BIND_HOST !== 'localhost') return true;
  const raw = String((req.headers && req.headers.host) || '').trim();
  if (!raw) {
    // Host 缺失：仅当远端地址是回环才放行
    const ra = String((req.socket && req.socket.remoteAddress) || '');
    return ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1';
  }
  let host;
  if (raw[0] === '[') { // IPv6 字面量 [::1]:8799
    const end = raw.indexOf(']');
    host = end > 0 ? raw.slice(0, end + 1) : raw;
  } else {
    host = raw.split(':')[0];
  }
  return HOST_LOOPBACK_OK.has(host.toLowerCase());
}

const server = http.createServer((req, res) => {
  if (!hostHeaderOk(req)) return json(res, 403, { error: 'Host 头不在允许范围（本机服务只认回环地址）' });
  // 穿越守卫必须查原始请求串：new URL()（WHATWG）会先把 /../、/%2e%2e/ 等归一化掉，
  // 归一化后再查 .. 永远是死代码。这里在归一化前对原始路径（含编码变体）直接 400。
  const rawPath = String(req.url || '').split(/[?#]/)[0];
  let rawDecoded;
  try { rawDecoded = decodeURIComponent(rawPath); }
  catch { res.writeHead(400); return res.end('bad request'); }
  if (rawPath.includes('\\') || rawDecoded.includes('\\')
    || rawDecoded.split('/').includes('..')
    || /%2e/i.test(rawPath)) { res.writeHead(400); return res.end('bad request'); }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { res.writeHead(400); return res.end('bad request'); }
  if (pathname.split('/').includes('..')) { res.writeHead(400); return res.end('bad request'); }
  // 团队模式：先解析当前登录人，放入请求上下文（async_hooks），整条调用链都能取到
  const reqUser = TEAM_MODE ? sessionUser(req) : null;
  return requestScope.run({ user: reqUser, req, res }, async () => {

  // 手机扫码打开的只读页：同样不走 /api/
  if (/^\/b\/[a-z0-9]{4,}$/.test(pathname)) {
    const html = pairPageHtml(pathname.slice(3));
    const buf = Buffer.from(html, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex',
      'Content-Length': buf.length,
    });
    return res.end(buf);
  }

  if (pathname.startsWith('/api/')) {
    const isIntegration = pathname.startsWith('/api/integrations/');
    // 团队模式：除白名单接口外一律要登录；只读成员只能 GET，写操作直接 403
    if (TEAM_MODE) {
      // /api/integrations/ 是机器对机器桥接通道：放行到内层 integrationAuthOk 判定
      // （必须带有效 BRIDGE_TOKEN），否则带 token 的桥接会在外层就被 401，通道不可用
      if (!reqUser && !TEAM_API_OPEN.test(pathname) && !isIntegration) {
        return json(res, 401, { error: '未登录', code: 'AUTH_REQUIRED' });
      }
      if (reqUser && reqUser.role === ROLE_VIEWER && req.method !== 'GET' && !TEAM_SELF_WRITE.test(pathname)) {
        return json(res, 403, { error: '只读成员没有操作权限', code: 'FORBIDDEN' });
      }
    } else if (authStore().enabled && !sessionValid(req)) {
      // 本地模式：启用登录后，除会话查询/登录/登出外，所有接口都要有效会话。
      // integrations 不再无条件免认证：仅当携带有效 BRIDGE_TOKEN 时放行（与 integrationAuthOk 同口径）
      const bridgeOk = isIntegration && process.env.BRIDGE_TOKEN
        && timingSafeStrEqual((req.headers['x-bridge-token'] || req.headers['x-bridge-auth'] || ''), process.env.BRIDGE_TOKEN);
      if (!AUTH_OPEN.test(pathname) || (isIntegration && !bridgeOk)) {
        return json(res, 401, { error: '未登录', code: 'AUTH_REQUIRED' });
      }
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(pathname);
      if (!m) continue;
      try {
        const out = await r.fn(m, req, url, res);
        const [code, body] = Array.isArray(out) && typeof out[0] === 'number' ? out : [200, out];
        if (body && body.__file) {
          const buf = Buffer.from(body.__file.body, 'utf8');
          res.writeHead(200, {
            'Content-Type': body.__file.type || 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(body.__file.name)}`,
            'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
            'Content-Length': buf.length,
          });
          return res.end(buf);
        }
        if (code === 200 && req.method !== 'GET') { /* saved by handlers */ }
        return json(res, code, body);
      } catch (e) {
        // readBody 抛出的 400（非法 JSON）/ 413（超限）按原状态码返回，其余仍 500
        const code = (e && (e.statusCode === 400 || e.statusCode === 413)) ? e.statusCode : 500;
        if (code === 500) console.error(e);
        if (res.writableEnded || res.destroyed) return;
        return json(res, code, { error: String(e && e.message || e) });
      }
    }
    return json(res, 404, { error: 'no such api' });
  }

  // 分享页：不登录也能看，所以不走 /api/，单独处理
  if (/^\/s\/[a-z0-9]+$/.test(pathname)) {
    const html = sharePageHtml(pathname.slice(3));
    const buf = Buffer.from(html, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Length': buf.length });
    return res.end(buf);
  }

  // §88 W2：受控浏览器打开的本地引导页（不走 /api/，避免与会话 Cookie 冲突）
  if (pathname === '/browser-guide') {
    const pf = String(url.searchParams.get('platform') || '').trim();
    const mode = String(url.searchParams.get('mode') || 'open').trim();
    const label = PLATFORM_LABEL[pf] || '招聘平台';
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>受控浏览器 · 登录引导</title>
<style>body{font:15px/1.8 -apple-system,"Microsoft YaHei",sans-serif;background:#f7f8fa;color:#1f2733;margin:0;padding:48px 28px}
.card{max-width:620px;margin:0 auto;background:#fff;border:1px solid #e7ebf0;border-radius:14px;padding:28px 30px;box-shadow:0 6px 24px rgba(24,39,60,.06)}
h1{font-size:20px;margin:0 0 6px}.muted{color:#8a939f;font-size:13px}ol{padding-left:20px;margin:18px 0}
.warn{background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:12px 14px;font-size:13.5px;color:#9a3412;margin:16px 0}
a.btn{display:inline-block;background:#d85a70;color:#fff;text-decoration:none;padding:9px 18px;border-radius:9px;font-size:14px;margin-top:8px}
code{background:#f1f3f6;padding:1px 5px;border-radius:4px;font-size:13px}</style></head><body><div class="card">
<h1>受控浏览器 · ${label}</h1><div class="muted">由亿招通本地服务启动 · 独立配置目录 · CDP 端口 9333</div>
<p>这台浏览器已经真正启动，和你平时用的浏览器是<strong>相互独立的两个配置</strong>，登录状态不会串。${mode === 'scan' ? '你现在要做的，是在这台浏览器里完成本人扫码登录。' : '你可以用它打开招聘平台，检查账号状态。'}</p>
<ol><li>在这个浏览器窗口里，自己打开 ${label} 的登录页；</li><li>由本人扫码或输入账号完成登录；</li><li>回到亿招通窗口，在「设置 → 招聘 → 招聘浏览器」或「团队运行 → 组件状态」点〔我已完成登录〕。</li></ol>
<div class="warn"><strong>能力边界（如实说明）：</strong>亿招通不会替你自动登录 ${label}，也不会保存你的平台账号密码。扫码必须由本人在这台受控浏览器里完成；完成后本地只记录一个「已登录 / 未登录」状态位，用于组件状态与提醒。</div>
<div class="muted">本机服务：<code>http://127.0.0.1:${PORT}</code></div>
<a class="btn" href="http://127.0.0.1:${PORT}/#/team-runtime">回到亿招通</a>
</div></body></html>`;
    const buf = Buffer.from(html, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Content-Length': buf.length });
    return res.end(buf);
  }

  // 首次配置页 / 团队成员管理页：独立于 SPA 的页面壳，权限由各自的数据接口兜底
  if (pathname === '/setup' || pathname === '/team/users') {
    const html = pathname === '/setup' ? setupPageHtml() : teamUsersPageHtml();
    const buf = Buffer.from(html, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': buf.length });
    return res.end(buf);
  }

  // 静态文件
  let file = pathname === '/' ? '/index.html' : pathname;
  const abs = path.join(WEB, path.normalize(file).replace(/^(\.\.[\/\\])+/, ''));
  if (!abs.startsWith(WEB)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(abs, (err, buf) => {
    if (err) {
      // SPA 兜底
      fs.readFile(path.join(WEB, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(html);
      });
      return;
    }
    const ext = path.extname(abs);
    // HTML 里的 __V__ 换成启动时刻：改完 js/css 重启一次，浏览器就不会拿旧的
    if (ext === '.html') {
      const html = buf.toString('utf8').replace(/__V__/g, String(BUILD_V));
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(html);
    }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
  }); // 结束 requestScope.run
});

server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('');
    console.error(`  端口 ${PORT} 已经被占用。`);
    console.error('  换一个端口启动：  set PORT=8801 && node server.js');
    console.error('');
    process.exit(1);
  }
  throw e;
});

// 启动流程：先把数据加载好（本地文件或 PostgreSQL），团队模式下再确保有管理员，然后才对外监听
(async () => {
  try {
    await loadDB();
    await ensureInitialAdmin();
  } catch (e) {
    console.error('');
    console.error('  启动失败：' + (e && e.message));
    console.error(e);
    process.exit(1);
  }
  // 托管调度：每 30 秒跑一轮（按上班时段产线索、回收久未跟进的线索）
  setInterval(() => {
    try { hostingTick(); } catch (e) { console.log('[tick] 跳过一轮：' + (e && e.message)); }
    try { recontactTick(); } catch (e) { console.log('[tick] 复聊跳过：' + (e && e.message)); }
    try { aiReplyTick(); } catch (e) { console.log('[tick] AI 接话跳过：' + (e && e.message)); }
    try { contactTick(); calloutTick(); } catch (e) { console.log('[tick] 加友/外呼跳过：' + (e && e.message)); }
    try { syncDueTasks(); } catch (e) { console.log('[tick] 待跟进同步跳过：' + (e && e.message)); }
    try {
      platAutoTick().catch((e) => console.log('[tick] 平台原值自动补采跳过：' + (e && e.message)));
    } catch (e) { console.log('[tick] 平台原值自动补采跳过：' + (e && e.message)); }
  }, TICK_MS).unref();

  // 本机跑绑 127.0.0.1 更安全；云端发布（superun 沙箱）注入 HOST=0.0.0.0 + PORT 即可对外
  const HOST = BIND_HOST;
  server.listen(PORT, HOST, () => {
    console.log('');
    const localAuthOn = !TEAM_MODE && !!(authStore().enabled);
    console.log('  亿招通已启动 · ' + (TEAM_MODE
      ? '团队版（PostgreSQL 共享存储 + 强制登录）'
      : (localAuthOn ? '本地版（已启用本地登录）' : '本地版（免登录演示，可在设置里开启本地登录）')));
    console.log(`  http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
    if (TEAM_MODE) {
      let pgHost = '';
      try { pgHost = new URL(process.env.DATABASE_URL).host; } catch {}
      console.log('  数据存储：PostgreSQL @ ' + (pgHost || process.env.DATABASE_URL));
    } else {
      console.log('  数据文件：' + DB_FILE);
      if (localAuthOn && db.user && db.user.phone) console.log('  本地账号手机号：' + db.user.phone);
    }
    console.log('');
    // 启动后先补一次：停机期间没采的天，不用等第一个 30 秒 tick（跨重启可续）
    setTimeout(() => {
      platAutoTick().catch((e) => console.log('[boot] 平台原值补采跳过：' + (e && e.message)));
    }, 4000).unref();
  });
})();

// HTTP 就绪后立即启动 bridge 内嵌调度（跟独立的 daily-run daemon 双保险）
// 默认 BRIDGE_HOUR=2 BRIDGE_MIN=0 每天凌晨跑一轮
setTimeout(() => {
  try { startBridgeScheduler(); } catch (e) { console.log('[bridgeScheduler] 启动失败: ' + e.message); }
}, 1500); // 等 1.5s 让 HTTP 监听完全就绪

// §88 W2：服务退出时把受控浏览器一起收掉，避免留孤儿进程占着 9333 端口
function browserCleanup() { if (browserAlive()) browserStop(); }
process.on('exit', browserCleanup);
process.on('SIGINT', () => { browserCleanup(); process.exit(0); });

/* ---------- §93 W4：外部渠道 bridge 内嵌调度（跟 daemon 双保险） ---------- */
// 为什么每天定时跑：BOSS/鱼泡 配额每天凌晨刷新；避开招聘高峰（8:00-20:00）
// 为什么用原生 setTimeout 递归：不引新依赖（package.json 只有 pg），跟 daily-run daemon 同款模式
let _bridgeScheduledTimer = null;
let _bridgeChild = null;
function startBridgeScheduler() {
  // 风控期可暂停自动打招呼：db.prefs.bridgeAuto === false 时不启动调度（默认 undefined 视为开启）。
  // bridge/PAUSED 比配置更硬：文件在就不排日跑，也不提供解开的入口。
  if (fs.existsSync(path.join(ROOT, 'bridge', 'PAUSED'))) {
    console.log('[bridgeScheduler] bridge/PAUSED 仍在，不排 daily-run');
    return;
  }
  if (db && db.prefs && db.prefs.bridgeAuto === false) {
    console.log('[bridgeScheduler] 已按配置暂停自动打招呼（db.prefs.bridgeAuto=false）');
    return;
  }
  const bridgeScript = path.join(ROOT, 'bridge', 'daily-run.mjs');
  const hour = Number(process.env.BRIDGE_HOUR || 2);
  const min  = Number(process.env.BRIDGE_MIN  || 0);
  const maxBoss = Number(process.env.BRIDGE_MAX_BOSS  || 10);
  const maxYupao = Number(process.env.BRIDGE_MAX_YUPAO || 2);
  const maxWechat = Number(process.env.BRIDGE_MAX_WECHAT || 3);

  function scheduleNext() {
    const now = new Date();
    const target = new Date(now);
    target.setHours(hour, min, 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    const waitMs = target.getTime() - now.getTime() + Math.floor(Math.random() * 5000); // 5s 抖动
    console.log('[bridgeScheduler] 下一次触发: ' + target.toLocaleString('zh-CN')
      + ' (等待 ' + Math.round(waitMs / 3600000 * 10) / 10 + 'h)');
    _bridgeScheduledTimer = setTimeout(runAndReschedule, waitMs);
  }

  async function runAndReschedule() {
    const t0 = Date.now();
    console.log('[bridgeScheduler] ⚡ 触发，spawn daily-run.mjs --run-now');
    try {
      const { spawn } = require('child_process');
      _bridgeChild = spawn(process.execPath, [
        bridgeScript, '--run-now', '--platform=all',
        '--max-boss=' + maxBoss,
        '--max-yupao=' + maxYupao,
        '--max-wechat=' + maxWechat,
      ], {
        cwd: ROOT,
        stdio: ['ignore', 'inherit', 'inherit'],
        env: { ...process.env, CDP: 'http://127.0.0.1:9333', YZT: 'http://127.0.0.1:' + PORT, PATH: process.env.PATH },
      });
      _bridgeChild.on('close', (code) => {
        const dur = ((Date.now() - t0) / 1000).toFixed(1);
        console.log('[bridgeScheduler] daily-run 退出 code=' + code + ' 耗时=' + dur + 's');
        _bridgeChild = null;
        scheduleNext();
      });
      _bridgeChild.on('error', (e) => {
        console.log('[bridgeScheduler] spawn 错误: ' + e.message);
        _bridgeChild = null;
        scheduleNext();
      });
    } catch (e) {
      console.log('[bridgeScheduler] 异常: ' + e.message);
      scheduleNext();
    }
  }

  // 退出钩子：清掉定时器、杀掉正在跑的 daily-run
  process.on('exit', () => { if (_bridgeScheduledTimer) clearTimeout(_bridgeScheduledTimer); });
  process.on('SIGINT', () => { if (_bridgeChild) _bridgeChild.kill(); if (_bridgeScheduledTimer) clearTimeout(_bridgeScheduledTimer); });
  process.on('uncaughtException', () => { if (_bridgeScheduledTimer) clearTimeout(_bridgeScheduledTimer); });

  scheduleNext();
}

module.exports = { server };
