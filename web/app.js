'use strict';
/* ===================================================================
   亿招通 前端
   单文件、无框架：hash 路由 + 手写渲染
   =================================================================== */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PLATFORM = { boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘', yupao: '鱼泡' };
const PF_CLASS = { boss: '', '58': 'w58', liepin: 'liepin', zhaopin: 'zhaopin', yupao: 'yupao' };
// 联系方式交换状态机的可读文案（与后端 CONTACT_STAGE_LABEL 对齐）
const CONTACT_LABEL = { queued: '排队中', requested: '等待通过', added: '已添加', failed: '没加上' };
// 托管状态徽标文案（与后端 STATE_LABEL 对齐，深夜/风控为模拟层新增）
const HOST_STATE_LABEL = {
  off: '未启动', running: '等下一轮', sleeping: '休息中', capped: '额度已满',
  faulted: '已暂停', night: '深夜停手', risk: '已暂停', queued: '等下一轮',
};
const STAGES = ['平台线索', '跟进中', '已邀约', '已到面', '待入职', '已入职', '不合适', '人才库', '流失'];
const stageClass = (s) => 's' + Math.max(0, STAGES.indexOf(s)) % 9;
// 展示层术语映射：存储/后端判断沿用本地词，界面标签对齐原版词表（未回复/平台回复细分依赖回话标志贯通，本地暂缺，记为缺口）
const STAGE_LABEL_MAP = { '已入职': '在职', '不合适': '已淘汰', '人才库': '已淘汰（人才库）', '平台线索': '获取线索' };
const stageLabel = (c) => { const s = (c && c.stage) || ''; return STAGE_LABEL_MAP[s] || s; };
// 筛选口径按「显示名」分组：不合适 + 人才库 都算淘汰，合成一列/一个选项，
// 免得界面上出现两个「已淘汰」（存阶段的时候仍然分开，那是两件事）。
const STAGE_GROUPS = [
  { key: '平台线索', stages: ['平台线索'] },
  { key: '跟进中', stages: ['跟进中'] },
  { key: '已邀约', stages: ['已邀约'] },
  { key: '已到面', stages: ['已到面'] },
  { key: '待入职', stages: ['待入职'] },
  { key: '已入职', stages: ['已入职'] },
  { key: '不合适|人才库', stages: ['不合适', '人才库'], label: '已淘汰' },
  { key: '流失', stages: ['流失'] },
];
const stageGroupLabel = (g) => g.label || stageLabel({ stage: g.key });
const stageGroupCount = (src, g) => (g ? g.stages.reduce((n, s) => n + (Number(src && src[s]) || 0), 0) : 0);
const OUTCOME_LABEL = {
  invalid: '空号 / 错号', no_answer: '没接通', unfit: '不合适', following: '跟进中',
  invited: '已邀约', arrived: '已到面', pending_onboard: '待入职', onboarded: '已入职',
  later: '明天再说', skip: '跳过',
};

const ICON = {
  check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  users: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/></svg>',
  chart: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  layers: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/></svg>',
  activity: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3 8 4-16 3 8h4"/></svg>',
  spark: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg>',
  wechat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8.7 3C4.9 3 1.9 5.6 1.9 8.8c0 1.8 1 3.4 2.6 4.5l-.6 2 2.3-1.2c.8.2 1.6.3 2.5.3h.4a5.5 5.5 0 0 1-.2-1.5c0-3.1 2.9-5.6 6.5-5.6h.5C15.2 4.6 12.3 3 8.7 3Zm-2.4 3a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Zm4.9 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Z"/><path d="M22.1 12.9c0-2.7-2.5-4.9-5.6-4.9s-5.6 2.2-5.6 4.9 2.5 4.9 5.6 4.9c.7 0 1.3-.1 1.9-.2l1.9 1-.5-1.7c1.4-.9 2.3-2.3 2.3-4Zm-7.4-1.3a.8.8 0 1 1 0 1.5.8.8 0 0 1 0-1.5Zm3.7 0a.8.8 0 1 1 0 1.5.8.8 0 0 1 0-1.5Z"/></svg>',
  caret: '<svg class="caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  phone: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"/></svg>',
  copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  mail: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  brief: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M2 13h20"/></svg>',
  monitor: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  wrench: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0 5 5l-9.4 9.4a2.1 2.1 0 0 1-3-3l9.4-9.4Z"/><path d="M14.7 6.3 17.5 3.5"/></svg>',
  info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.8"/></svg>',
  send: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
  // §87：个人中心密码框的眼睛按钮（对齐原版 aria-label「显示密码」的眼睛图标，lucide eye / eye-off 同款形状）
  eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M2 2l20 20"/></svg>',
};

/* ------------------------------ 数据层 ------------------------------ */
const api = {
  async req(method, url, body) {
    const opt = { method, headers: {} };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const r = await fetch(url, opt);
    // §88 W4：会话失效时统一切到登录页，不让各页面各自处理 401
    if (r.status === 401) {
      let msg = '未登录';
      try { const j = JSON.parse(await r.text()); if (j && j.error) msg = j.error; } catch (e) { /* 纯文本 */ }
      requireLogin(msg);
      throw new Error(msg);
    }
    // 团队版：只读成员等越权写操作返回 403，弹个提示留在当前页，不踢回登录
    if (r.status === 403) {
      let msg = '没有操作权限';
      try { const j = JSON.parse(await r.text()); if (j && j.error) msg = j.error; } catch (e) { /* 纯文本 */ }
      toast(msg);
      throw new Error(msg);
    }
    if (!r.ok) throw new Error((await r.text()) || r.statusText);
    return r.json();
  },
  get: (u) => api.req('GET', u),
  post: (u, b) => api.req('POST', u, b || {}),
  put: (u, b) => api.req('PUT', u, b || {}),
  patch: (u, b) => api.req('PATCH', u, b || {}),
};

/* §88 W4：登录页（全屏覆盖）。本地模式只在启用本地登录后出现；团队版（TEAM_MODE）始终出现。
   团队版要显示「邮箱 + 密码」，还没建管理员时引导去 /setup。 */
function requireLogin(msg) {
  const prev = S.auth || {};
  S.auth = { enabled: true, loggedIn: false, hasPassword: true, teamMode: !!prev.teamMode, needSetup: !!prev.needSetup, message: String(msg || '') };
  const box = document.getElementById('app');
  if (box) box.innerHTML = renderLogin();
  // 再拉一次会话状态，确认是不是团队版、要不要先 setup，避免表单显示错。
  // #30：只有确认仍未登录才重画登录页；若期间已恢复登录（含单机免登录态），走正常启动，不再画登录页
  fetch('/api/auth/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => {
    if (s && typeof s === 'object') {
      S.auth = Object.assign({}, s, { message: String(msg || '') });
      if (!s.enabled || s.loggedIn) { boot(); return; }
      const b = document.getElementById('app');
      if (b) b.innerHTML = renderLogin();
    }
  }).catch(() => { /* 保持当前登录页 */ });
}
function renderLogin() {
  const a = S.auth || {};
  const team = !!a.teamMode;
  if (team && a.needSetup) {
    return `<div class="login-wrap"><div class="login-card">
      <div class="login-brand">亿招通 <span>· 亿佰佳人力</span></div>
      <h1>团队版 · 首次配置</h1>
      <p class="muted">还没有创建管理员。请到服务端日志里取出一次性 <code>SETUP_TOKEN</code>，在配置页创建首位管理员。</p>
      ${a.message ? `<div class="login-err">${esc(a.message)}</div>` : ''}
      <div class="row-end mt8"><a class="btn primary" href="/setup">创建首位管理员</a></div>
      <p class="muted login-foot">创建后会自动登录，再回到这里即可正常使用。</p>
    </div></div>`;
  }
  return `<div class="login-wrap"><div class="login-card">
    <div class="login-brand">亿招通 <span>· 亿佰佳人力</span></div>
    <h1>${team ? '团队登录' : '本地登录'}</h1>
    <p class="muted">${team ? '请输入你的工号（或手机号、邮箱）和密码。' : '这台机器已启用本地登录。密码只以哈希形式存在本机数据文件里，不会上传到任何地方。'}${(!team && a.phone) ? `<br>本机账号手机号：<b>${esc(a.phone)}</b>（本地登录仍只验密码）。` : ''}</p>
    ${a.message ? `<div class="login-err">${esc(a.message)}</div>` : ''}
    ${team ? `<div class="pc-in mt8"><span class="pc-ic">${ICON.users}</span><input id="login-account" type="text" placeholder="工号 / 手机号 / 邮箱" autocomplete="username"></div>` : ''}
    <div class="pc-in mt8"><span class="pc-ic">${ICON.lock}</span><input id="login-pwd" type="password" placeholder="${team ? '密码' : '输入本地登录密码'}" autocomplete="current-password"></div>
    <div class="row-end mt8"><button class="btn primary" data-act="auth-login">进入亿招通</button></div>
    <p class="muted login-foot">${team ? '没有账号？联系管理员在「成员管理」里添加。' : '忘记密码：本机服务可在数据目录里重置；这是单机版，不提供邮箱找回。'}</p>
  </div></div>`;
}

/* 会失败的 POST：把后端 {error} 文案原样带出来，不抛异常 */
async function postSafe(url, body) {
  try {
    const d = await api.post(url, body);
    // 成功时把 payload 的字段也摊平到返回值上（老代码读 .data 也照旧），这样 toast 能读到 cleared / imported 这类数
    return Object.assign({ ok: true, data: d }, (d && typeof d === 'object' && !Array.isArray(d)) ? d : {});
  } catch (err) {
    let msg = String((err && err.message) || err);
    try { const j = JSON.parse(msg); if (j && j.error) msg = j.error; } catch (e) { /* 纯文本 */ }
    return { ok: false, error: msg };
  }
}

// 与 server.js 的 STAGE_LIST / LOST_STAGES / LOST_REASONS 保持一致
const STAGE_LIST = ['平台线索', '跟进中', '已邀约', '已到面', '待入职', '已入职', '不合适', '人才库', '流失'];
const LOST_STAGES = ['不合适', '流失'];
const LOST_REASONS = ['年龄不合适', '嫌工资低', '已找到工作', '要求包吃包住', '距离太远', '空号或错号', '联系不上', '其他'];

/* ===== §84 C：界面语言（i18n 外壳层）=====
   原版切 English 是整站真变英文；复刻这一轮先做「外壳层」——顶栏、左栏、页面标题、账号菜单、
   设置抽屉的导航类文案，切了立刻变。业务数据（候选人姓名、岗位名、跟进记录原文）保持中文：
   那些是数据不是界面，原版英文界面下这些字段也还是中文。
   没覆盖到的界面文案，设置里如实写明覆盖范围，不假装整站已英文化。 */
const I18N_EN = {
  '招乎一下，人就来了': 'Hire at a tap',
  '亿招通助手': 'Assistant',
  '工作台': 'Workbench',
  '岗位管理': 'Positions',
  '聊天设置': 'Chat settings',
  '今日跟进': 'Today',
  '人才库': 'Talent pool',
  '微信': 'WeChat',
  '个人数据': 'My stats',
  '团队数据': 'Team stats',
  '团队运行': 'Team runtime',
  '个人中心': 'Profile',
  '设置': 'Settings',
  '退出登录': 'Sign out',
  '资料、邮箱、手机号、密码': 'Profile, email, phone, password',
  '招聘、显示、维护、关于': 'Recruiting, display, maintenance, about',
  '本地版没有登录体系': 'No sign-in in this local build',
  '同步简历': 'Share resumes',
  '个人资料': 'My profile',
  '关于亿招通': 'About',
  '一键开启托管': 'Turn on autopilot',
  '招聘': 'Recruiting',
  '显示': 'Display',
  '维护': 'Maintenance',
  '关于': 'About',
  '界面语言': 'Language',
  '关闭窗口时': 'When closing the window',
  '简体中文': '简体中文',
  // §90 #3：全站异常横幅的静态文案跟随界面语言；detail 是后端真实错误原文，保持中文
  '招聘浏览器打不开': 'Recruitment browser failed to start',
  '招聘浏览器意外退出': 'Recruitment browser quit unexpectedly',
  '重新启动浏览器': 'Restart browser',
};
function uiLang() {
  const d = (S.boot && S.boot.settings && S.boot.settings.display) || {};
  return d.language === 'en-US' ? 'en-US' : 'zh-CN';
}
// t() 只翻界面外壳；查不到就原样返回中文，宁可留中文也不显示一个 key
function t(zh) {
  if (uiLang() !== 'en-US') return zh;
  return I18N_EN[zh] || zh;
}

const S = {
  boot: null,
  browserAlert: null,     // §90 #3：全站异常横幅状态，由 bootstrap 初始化 + /api/browser/alert 轮询刷新
  statsRange: 'day',
  statsCustom: null,      // #31 个人数据「自选区间」的起止（{from,to}）
  statsCustomOpen: false, // 自选区间的输入条是否展开
  filter: '全部',
  selTask: null,
  detail: null,
  doneOpen: false,
  candDetail: null,
  candTab: 'resume',  // 候选人详情：简历 / 消息 两个 tab
  candFix: null,      // 「纠正」这条 AI 回复时正在写的那句
  posDelArm: null,    // 岗位删除的二次确认（{id, at}）
  shareBox: null,
  ocrBox: null,
  assistant: [],
  followCard: null,
  posLostRange: 'all',   // 岗位页「历史流失」看全部还是近 7 天
  posLostFor: null,      // 这个切换属于哪个岗位，换岗位就回默认
  settingsTab: '',
  pc: null,          // 个人中心弹窗：{mode:'view'|'pwd'}
  setOpen: false,    // 设置弹窗
  setTab: 'recruit', // 招聘 | 显示 | 维护 | 关于
  setData: null,     // 打开设置时抓的 maintenance 数据
maintSel: {},      // 维护 tab 里勾了哪几类（全选 / 清掉选中的）
  userMenu: false,   // 右上角头像下拉是否展开
  profile: null, appInfo: null,
  saving: false,
};

// §72：render 之后 DOM 可能还差一两拍才换完（换 hash 自己也会再渲染一次），
// 所以「滚到某个元素 + 闪一下」要等它连着两次都是同一个节点，再把高亮加在那上面
async function flashSel(sel, tries = 40) {
  let prev = null;
  for (let i = 0; i < tries; i += 1) {
    const cur = document.querySelector(sel);
    if (cur && cur === prev) {
      cur.scrollIntoView({ block: 'center', behavior: 'smooth' });
      cur.classList.add('rk-flash');
      setTimeout(() => cur.classList.remove('rk-flash'), 1600);
      return true;
    }
    prev = cur;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
}
// #28：第二参 kind（'warn'/'ok'）此前被忽略；按 kind 加 class，现有调用点即刻生效
function toast(text, kind) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.remove('warn', 'ok');
  if (kind === 'warn' || kind === 'ok') t.classList.add(kind);
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 1800);
}

// 复制到剪贴板：优先用 Clipboard API（localhost 算安全上下文），
// 不行就退回老办法——驻厂电脑上出问题的往往正是这一步
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* 落到下面的兜底 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (e) {
    return false;
  }
}

function hhmm(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same ? hhmm(iso) : `${d.getMonth() + 1}-${d.getDate()} ${hhmm(iso)}`;
}
// 「多久以前」——原版把动作和时长印在一起（打电话 · 1 天前），光看阶段看不出该动谁
function agoText(iso) {
  const t = new Date(iso).getTime();
  if (!t || Number.isNaN(t)) return '—';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}
// 联系方式两列的口径：有号 ≠ 换到号。平台简历自带手机号，只有 exchange 过才算「拿到」。
// 原版这两列是双行——第一行状态（没有电话 / 未加微信），第二行说明（还没拿到号 / 只留了微信 / 号）。
function phoneCell(c, compact) {
  const gotPhone = !!(c.contactAt && c.contactVia !== 'wechat');
  // 有号就给拨打/复制入口：平台简历带回来的号虽然还没「换到」，但本来就能直接打，
  // 之前只写「未交换」，等于把可用的号藏起来了（对齐原版「还没打 152… 拨打电话 复制号码」）。
  if (c.phone) {
    const digits = String(c.phone).replace(/[^\d+]/g, '');
    const tag = gotPhone ? `已换到 · ${dayLabel(c.contactAt)}`
      : (c.contactVia === 'wechat' ? `微信留的 · ${dayLabel(c.contactAt)}` : '平台简历号 · 未交换');
    return `<b class="num">${esc(maskPhone(c.phone))}</b><div class="muted" style="font-size:11px">${esc(tag)} · <button class="cell-act" data-act="call-phone" data-phone="${esc(c.phone)}" title="复制号码，可用手机拨打">拨打</button> · <button class="cell-act" data-act="copy-phone" data-phone="${esc(c.phone)}" title="复制号码">复制</button></div>`;
  }
  let why = '还没拿到号';
  if (c.contactAt) why = `只留了微信 · ${dayLabel(c.contactAt)}`;
  else if (c.wechat) why = '只留了微信';
  return `<span class="muted">没有电话</span><div class="muted" style="font-size:11px">${esc(why)}</div>`;
}
function wechatCell(c) {
  const gotWx = !!(c.contactAt && c.contactVia === 'wechat') || !!c.contactAdded;
  if (c.wechat) return `<span style="color:${gotWx ? 'rgb(var(--c-brand-500))' : 'inherit'}">${gotWx ? '已加微信' : '未加微信'}</span><div class="muted num" style="font-size:11px">${esc(c.wechat)}</div>`;
  return `<span class="muted">未加微信</span><div class="muted num" style="font-size:11px">—</div>`;
}
function nextBit(c) {
  if (!c.next) return '';
  return `<div class="muted num" style="font-size:11px;margin-top:2px">${esc(c.next.label)} · ${esc(agoText(c.next.at))}</div>`;
}
// 跳到某条问答的编辑界面（知识库 / 岗位问答共用）
async function openQaEdit({ kind, id, pid, q }) {
  // 「引自招聘地点」：跳到知识库的招聘地点表，高亮这条站点去核对地址
  if (kind === 'place' && id) {
    kn.tab = 'sites'; kn.q = ''; kn.district = ''; kn.group = ''; kn.hl = id;
    if (location.hash !== '#/knowledge') { location.hash = '#/knowledge'; return; }
    await render();
    scrollToHl('tr.hl');
    return;
  }
  if (kind === 'position' && pid) {
    let p = (S.boot.positions || []).find((x) => x.id === pid);
    if (!p) { await reloadPositions(); p = (S.boot.positions || []).find((x) => x.id === pid); }
    const detail = await api.get('/api/positions/' + pid).catch(() => null);
    const src = (detail && Array.isArray(detail.questions)) ? detail : p;
    if (!src) { toast('这个岗位找不到了', 'warn'); return; }
    const list = (src.questions || []).map((it) => ({ q: it.q || '', a: it.a || '', hits: it.hits || 0, lastHitAt: it.lastHitAt || null, flags: it.flags || [] }));
    host.posQa = { open: true, id: pid, title: src.title || pid, error: '', saving: false, list: list.length ? list : [{ q: '', a: '' }], hl: q };
    if (location.hash !== '#/positions/' + pid) { location.hash = '#/positions/' + pid; return; }
    await render({ keepCand: true });
    scrollToHl('.qa-row.hl');
    return;
  }
  kn.tab = 'qa';
  kn.sort = 'default';
  kn.hl = id || q;
  kn.q = String(q || '').replace(/[？?。！!，,、\s]+$/, '');
  if (location.hash !== '#/knowledge') { location.hash = '#/knowledge'; return; }
  refreshKnList();
  scrollToHl('.kn-card.hl');
}

function scrollToHl(sel) {
  const el = document.querySelector(sel);
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ------------------------------ 路由 ------------------------------ */
function parseHash() {
  const raw = (location.hash || '#/today').replace(/^#/, '');
  const [pathPart, queryPart] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  return { name: parts[0] || 'today', id: parts[1] || null, params: new URLSearchParams(queryPart || '') };
}

// 路由切换时关掉所有已打开的弹窗，避免详情/设置弹窗叠到新页面下层（X1）
// §84 A：候选人详情是唯一的例外——原版实测切到个人数据/工作台/岗位管理时浮层都保持打开，
// 只有回到人才库列表（#/candidates 不带 id）才会关。所以这里用 keepCand 把它的清理让出去。
function closeAllModals(keepCand) {
  S.pc = null; S.setOpen = false; S.ocrBox = null;
  S.followCard = null; S.memberCard = null;
  S.promiseCard = null; S.lostReasonCard = null;
  host.panel = null; host.oc = null; host.tpl = null;
  host.posEdit = null; host.posQa = null; host.posNew = null;
  kn.modal = null;
  if (!keepCand) { S.candDetail = null; S.shareBox = null; S.candTab = 'resume'; S.candFix = null; }
}
// A 项：进岗位详情前记住「来源页」，详情底部〔返回来源〕用它回到来的那一屏（原版行为）
let lastHash = location.hash || '#/today';
const isPosDetailHash = (h) => /^#\/positions\/[^/?#]+/.test(h || '');
window.addEventListener('hashchange', () => {
  const now = location.hash;
  if (isPosDetailHash(now) && !isPosDetailHash(lastHash)) {
    S.posSrc = (lastHash && !/^#\/positions\/?$/.test(lastHash)) ? lastHash : '#/positions';
    S.posMore = false;
  }
  lastHash = now;
  S.userMenu = false;
  // §84 A：只有「落到人才库列表」才关掉候选人详情，其余路由一律保持（同原版浮层行为）
  const toCandList = /^#\/candidates\/?(\?.*)?$/.test(now);
  closeAllModals(!toCandList && !!S.candDetail);
  S._navAnim = true; // 标记本次为路由切换，渲染后给主视图加一次淡入动画
  render({ keepCand: toCandList && !!S.candDetail }).catch((err) => {
    console.error('[render/hashchange]', err);
    toast('页面加载失败，刷新重试', 'warn');
  });
});

/* ------------------------------ 框架 ------------------------------ */
function navActive(name) {
  if (['today', 'leads', 'candidates', 'wechat', 'stats', 'team', 'team-runtime'].includes(name)) return 'work';
  // §85：#/sync 与岗位管理同源（原版两侧 rail 完全一致），顶栏也高亮「岗位管理」
  if (name === 'positions' || name === 'position' || name === 'sync') return 'positions';
  if (name === 'knowledge' || name === 'chat-settings') return 'settings';
  if (name === 'assistant') return 'assistant';
  return '';
}

// §90 #3：全局异常横幅。原版形态是「招聘浏览器打不开 / 重启招乎试试，还不行就重启电脑 /〔重启招乎〕」，
// 所有页面常驻。复刻的按钮对应「重新启动受控浏览器」，三级处置写进 detail，不虚构「重启整个程序」能力。
function browserAlertHtml(a) {
  if (!a || !a.show) return '';
  return `<div class="brow-alert" role="alert">
    <span class="ba-ico" aria-hidden="true">!</span>
    <b>${esc(t(a.title))}</b>
    <span class="ba-detail">${esc(a.detail)}</span>
    <button class="btn sm" data-act="brow-alert-retry">${esc(t('重新启动浏览器'))}</button>
  </div>`;
}
// 只更新横幅这一小块 DOM，不整页重渲染，避免打断正在输入的弹层或表单。
async function refreshBrowserAlert() {
  let a;
  try { a = await api.get('/api/browser/alert'); } catch (e) { return; }
  S.browserAlert = a || { show: false, title: '', detail: '' };
  const host = document.getElementById('brow-alert-host');
  if (!host) return;
  host.innerHTML = browserAlertHtml(S.browserAlert);
  const shell = document.querySelector('.shell');
  if (shell) shell.classList.toggle('has-alert', !!(S.browserAlert && S.browserAlert.show));
}
function renderShell() {
  const b = S.boot;
  const user = b.user;
  document.title = uiLang() === 'en-US' ? 'Yizhaotong — Recruiting workbench' : '亿招通 — 亿佰佳人力 · 招聘工作台';
  return `
  <div class="topbar">
    <div class="brand">
      <div class="brand-logo"><img src="/assets/logo.png" alt="亿招通" /></div>
      <div class="brand-tag" title="亿招通 · 一招就到位">${esc(t('招乎一下，人就来了'))}</div>
    </div>
    <nav class="topnav">
      <a href="#/assistant" data-nav="assistant"><span class="nav-ico">${ICON.spark}</span>${esc(t('亿招通助手'))}</a>
      <a href="#/today" data-nav="work"><span>${esc(t('工作台'))}</span></a>
      <a href="#/positions" data-nav="positions">${esc(t('岗位管理'))}</a>
      <a href="#/chat-settings" data-nav="settings">${esc(t('聊天设置'))}</a>
    </nav>
    <div class="topbar-right">
      <span class="wxslot demo" title="平台对接与微信通道为本机模拟；真自动化见 bridge/（当前 PAUSED）">演示数据</span>
      <button class="iconbtn tmsg" id="topmsg" data-act="top-msg" title="消息：${esc(b.wechat.slot)} · 未读 ${esc(String((b.wechat && b.wechat.unread) || 0))} 条 · 本机是演示数据">${ICON.wechat}${(b.wechat && b.wechat.unread) ? '<span class="tmsg-dot" aria-hidden="true"></span>' : ''}</button>
      <div class="user-menu">
        <button class="userbtn" id="userbtn" data-act="user-menu">
          <span class="avatar">${esc(user.name.slice(0, 1).toUpperCase())}</span>
          <span class="name">${esc(user.displayName || user.name)}</span>
          <span class="caret">${ICON.caret}</span>
        </button>
        ${S.userMenu ? `<div class="umenu">
          <div class="um-head">
            <span class="avatar lg">${esc(user.name.slice(0, 1).toUpperCase())}</span>
            <div class="um-who"><b>${esc(user.displayName || user.name)}</b><span>@${esc(user.name)}${user.teamRole ? ' · ' + esc(({ admin: '管理员', recruiter: '招聘成员', viewer: '只读成员' }[user.teamRole]) || user.teamRole) : ''}</span></div>
            <kbd class="um-kbd">⌘K</kbd>
          </div>
          <button class="umi" data-act="open-pc"><b>${esc(t('个人中心'))}</b><span>${esc(t('资料、邮箱、手机号、密码'))}</span></button>
          <button class="umi" data-act="open-set"><b>${esc(t('设置'))}</b><span>${esc(t('招聘、显示、维护、关于'))}</span></button>
          <a class="umi" href="#/private-overview"><b>私域工作区</b><span>总览 · 加友队列 · 对齐 1.1.19</span></a>
          <a class="umi" href="#/wx-accounts"><b>托管微信号</b><span>额度与时段 · 本机演示</span></a>
          <a class="umi" href="#/external-import"><b>外部导入</b><span>模板 / 任务 / 额度</span></a>
          <a class="umi" href="#/private-positions"><b>私域岗位</b><span>模版导入 · 本机</span></a>
          <a class="umi" href="#/groups"><b>群运营</b><span>报备群 / 托管群</span></a>
          ${(user && user.teamRole === 'admin') ? `<a class="umi" href="/team/users" target="_blank" rel="noopener"><b>成员管理</b><span>新增 / 停用成员、重置密码</span></a>` : ''}
          <button class="umi" data-act="logout"><b>${esc(t('退出登录'))}</b><span>${esc(user.teamRole ? '退出当前团队账号' : ((S.auth && S.auth.enabled) ? '退出本地登录' : t('本地版没有登录体系')))}</span></button>
          <div class="um-foot">未读消息 ${esc(String((b.wechat && b.wechat.unread) || 0))} 条 · 微信号 ${esc(b.wechat.slot)} · 本机是演示数据（平台对接与微信通道为模拟）</div>
        </div>` : ''}
      </div>
    </div>
  </div>`;
}

function renderSidebar(active) {
  const b = S.boot;
  const items = [
    // 侧栏按原版招乎的 6 项排：今日跟进 / 人才库 / 微信 / 个人数据 / 团队数据 / 团队运行
    { k: 'today', label: '今日跟进', ico: ICON.check, badge: b.remaining || 0 },
    { k: 'candidates', label: '人才库', ico: ICON.users },
    { k: 'wechat', label: '微信', ico: ICON.wechat },
    { k: 'stats', label: '个人数据', ico: ICON.chart },
    { k: 'team', label: '团队数据', ico: ICON.layers },
    { k: 'team-runtime', label: '团队运行', ico: ICON.activity },
  ];
  return `<aside class="sidebar">
    ${items.map((it) => `
      <a class="item ${active === it.k ? 'active' : ''}" href="#/${it.k}">
        <span class="ico">${it.ico}</span><span>${esc(t(it.label))}</span>
        ${it.badge ? `<span class="badge">${it.badge}</span>` : ''}
      </a>`).join('')}
  </aside>`;
}

/* ------------------------------ 今日跟进 ------------------------------ */
function countsNow() {
  return S.boot.counts;
}

// 一句话日报：昨天做了什么、流失最多为什么、今天等着什么
function lateText(min) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `已过 ${m} 分钟`;
  const h = Math.round(m / 60);
  if (h < 24) return `已过 ${h} 小时`;
  return `已过 ${Math.round(h / 24)} 天`;
}

// 「静了」的胶囊：同一个「5 天前」，在已邀约身上是事故，在待入职身上刚过线，
// 所以标签要带上阶段和该阶段「几天算静」，否则用户没法判断为什么这个人上榜
function staleChip(x) {
  const days = x.staleDays || 3;
  const daysBit = x.idleDays === null ? '库里没记录' : `${x.idleDays} 天前`;
  return `<button class="brief-chip stale" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="打开 ${esc(x.name)} 的跟进记录（${esc(stageLabel(x))}，该 ${days} 天跟一次）">${esc(x.name)}<i>${esc(stageLabel(x))} · ${daysBit}</i></button>`;
}

let LAST_BRIEF = null;
let LAST_CARD_BRIEF = null; // 刚渲染的那份日报（「复制」按钮用） // 最近一次渲染的日报（弹窗要拿里面的名单，不想再请求一遍接口）

// 句子里那句「最多是「年龄不合适」N 人」是整句话里最想点的地方——
// 今日跟进、团队数据、亿招通助手的回答三处都走这一个函数，才不会「同一个答案，
// 换个地方就读不到细处」。门槛跟句子一致：≥2 人才是链接（一个人不叫「最多」）。
function inlineReasonLink(html, brief, mid) {
  if (!html) return html;
  const yTop = (brief && brief.yesterday) || {};
  const reason = yTop.topReason;
  const count = yTop.topCount || 0;
  if (!reason || count < 2) return html;
  if (!((brief && brief.lostReasons) || []).some((x) => x.reason === reason)) return html;
  const needle = esc('「' + reason + '」');
  if (!html.includes(needle)) return html;
  // 助手页没有「日报卡」，LAST_BRIEF 可能是空的——所以带上消息序号，
  // 点的时候直接去那条回答里取名单，不依赖「之前看过今天页」
  const midAttr = (mid === undefined || mid === null) ? '' : ` data-mid="${mid}"`;
  return html.replace(needle,
    `<button class="brief-inline" data-act="brief-lost-reason" data-reason="${esc(reason)}"${midAttr} title="看「${esc(reason)}」走的 ${count} 个人">${needle}</button>`);
}

function briefLine(brief) {
  if (!brief || !brief.text) return '';
  LAST_BRIEF = brief;
  // 「复制这段话」要复制的是刚渲染出来的这一份，所以顺手记一下
  if (brief.lines && brief.lines.length) LAST_CARD_BRIEF = brief;
  const t = brief.today || {};
  const hot = (t.overdue || 0) > 0;
  const todo = brief.todo || [];
  // 面试时间过了还没确认的：单独一行，标出过了多久（点开就能改期或确认结果）
  const late = (brief.late || []).map((x) =>
    `<button class="brief-chip overdue" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="打开 ${esc(x.name)} 的跟进记录，改期或确认面试结果">${esc(x.name)}<i>${lateText(x.minutesLate)}</i></button>`).join('');
  const chips = todo.filter((x) => x.kind !== 'overdue').map((x) =>
    `<button class="brief-chip ${x.kind}" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="打开 ${esc(x.name)} 的跟进记录">${esc(x.name)}<i>今天面试</i></button>`).join('');
  // 「比上一段少了 5 条」是谁少的：句子已经点了名，这里再给可点的（点开是这个人名下的候选人）
  const drops = ((brief.yesterday || {}).drops || []).map((x) =>
    `<button class="brief-chip drop" data-act="brief-member" data-name="${esc(x.name)}" title="看 ${esc(x.name)} 名下在跟的候选人，确认是不是真少了">${esc(x.name)}<i>${x.prev - x.cur} 条没了</i></button>`).join('');
  const idle = (brief.idle || []).map((m) =>
    `<button class="brief-chip idle" data-act="brief-member" data-name="${esc(m.name)}" title="看 ${esc(m.name)} 名下在跟的 ${m.following} 个候选人">${esc(m.name)}<i>${m.following} 个在跟</i></button>`).join('');
  const lost = (brief.lost || []).map((x) => (x.gone
    ? `<span class="brief-chip lost gone" title="${esc(x.name)} 的档案不在库里了，只剩这条流失记录">${esc(x.name)}<i>${esc(x.reason)}</i></span>`
    : `<button class="brief-chip lost" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="看 ${esc(x.name)} 为什么走（${esc(x.reason)}）">${esc(x.name)}<i>${esc(x.reason)}</i></button>`)).join('');
  // 谁入职了：这是这句话里唯一的好消息，一个人一个胶囊，点开是这人的详情
  const hires = (brief.hires || []).map((x) =>
    `<button class="brief-chip hire" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="看 ${esc(x.name)} 的档案和跟进记录">${esc(x.name)}<i>入职</i></button>`).join('');
  // 「没到」的人：约好了却没来，点开就能看是谁、约的几点
  const noshow = (((brief.iv || {}).missedList) || []).map((x) =>
    `<button class="brief-chip noshow${x.cold ? ' cold' : ''}" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="${x.cold ? `约完之后没再联系过他，点开看是不是漏了跟进` : `看 ${esc(x.name)} 的档案，确认是没来还是没记`}">${esc(x.name)}<i>${x.cold ? '没到·断线' : '没到'}</i></button>`).join('');
  // 卡在流程里、太久没动的：名单能看出谁静了，但得有人主动点进来，
  // 所以这句话自己带着名单，一进页面就知道该催谁（阈值按阶段，见 staleChip）
  const stale = (brief.stale || []).map(staleChip).join('');
  // 组里在跟的人：句子里的「N 个在跟」就是入口
  const fo = brief.following;
  const follow = fo && fo.total
    ? `<button class="brief-chip follow" data-act="brief-follow" title="看组里在跟的 ${fo.total} 个人，按阶段排">组里 ${fo.total} 个在跟</button>`
    : '';
  // 「最多是「年龄不合适」N 人」是一句结论，点不开就看不出是哪些人走的
  const lostReasons = (brief.lostReasons || []).map((x) =>
    `<button class="brief-chip lost" data-act="brief-lost-reason" data-reason="${esc(x.reason)}" title="看「${esc(x.reason)}」走的 ${x.count} 个人">${esc(x.reason)}<i>${x.count} 人</i></button>`).join('');
  // 句子里那句「其中 2 人在「某岗位」」是纯文本，点不开——岗位才是指向要改的东西的地方，
  // 所以同一份数据再给一行能点的（门槛和句子一致：能归到岗位、且 ≥2 人）
  // 答应客户的事：跟着客户走，做完之前每周都会出现——周报如果只写「这周发生了什么」，答应过的事会蒸发
  const promises = (brief.promises || []).map((x) => {
    const t = String(x.text || '');
    const short = t.length > 16 ? t.slice(0, 16) + '…' : t;
    return `<button class="brief-chip promise${x.late ? ' late' : ''}" data-act="promise-open" title="${esc((x.customer || '未标客户') + ' · ' + t)}">${esc(short)}<i>${esc(x.customer || '')}${x.customer ? ' · ' : ''}${x.days === 0 ? '今天' : x.days + ' 天前'}</i></button>`;
  }).join('');
  const lostPos = (brief.lostPositions || []).filter((x) => x.count >= 2).map((x) =>
    `<button class="brief-chip lost" data-act="brief-pos" data-id="${esc(x.positionId)}" title="去「${esc(x.title)}」看这个岗位的历史流失">${esc(x.title)}<i>${x.count} 人</i></button>`).join('');
  const acts = (follow ? `<span class="brief-todo"><span class="brief-lb">在跟</span>${follow}</span>` : '')
    + (late ? `<span class="brief-todo"><span class="brief-lb">待确认</span>${late}</span>` : '')
    + (chips ? `<span class="brief-todo"><span class="brief-lb">去处理</span>${chips}</span>` : '')
    + (stale ? `<span class="brief-todo"><span class="brief-lb">静了</span>${stale}</span>` : '')
    + (drops ? `<span class="brief-todo"><span class="brief-lb">少做</span>${drops}</span>` : '')
    + (idle ? `<span class="brief-todo"><span class="brief-lb">没动手</span>${idle}</span>` : '')
    + (lost ? `<span class="brief-todo"><span class="brief-lb">流失</span>${lost}</span>` : '')
    + (hires ? `<span class="brief-todo"><span class="brief-lb">入职</span>${hires}</span>` : '')
    + (noshow ? `<span class="brief-todo"><span class="brief-lb">没到</span>${noshow}</span>` : '')
    + (lostReasons ? `<span class="brief-todo"><span class="brief-lb">流失原因</span>${lostReasons}</span>` : '')
    + (lostPos ? `<span class="brief-todo"><span class="brief-lb">流失岗位</span>${lostPos}</span>` : '')
    // 团队页用胶囊行；「今天」这一页用下面那条 promiseStrip（一条一行、能直接点掉），两处不重复
    + (brief.scope === 'team'
      ? `<span class="brief-todo"><span class="brief-lb">承诺</span>${promises || '<span class="muted">还没记过</span>'}<button class="brief-chip" data-act="promise-new" title="记一条答应客户的事，做完之前每周都会带出来">＋ 记一条</button></span>`
      : '');
  // 句子里那半句「最多是「年龄不合适」2 人」最想点的就是那个原因：
  // 把这一小段包成可点片段，点开就是这 N 个人（复用「流失原因」那张表，不重写）
  const sentence = inlineReasonLink(esc(brief.text), brief);
  // 这一整段是给人看的；但周报要发到群里，所以给一个「复制」把同样的内容变成能粘贴的文字
  const copyBtn = (brief.lines && brief.lines.length)
    ? `<button class="brief-copy" data-act="brief-copy" title="复制成一段可以直接贴到群里的文字">复制</button>`
    : '';
  // 管着几个厂的人，发周报是要分开讲的；只有一个岗位时这个按钮没有意义，干脆不出现
  const copyGroups = ((brief.groups || []).length >= 2)
    ? `<button class="brief-copy" data-act="brief-copy" data-mode="groups" title="按客户分段复制，每个厂一段">按客户</button>`
    : '';
  return `<div class="brief${hot ? ' warn' : ''}">${ICON.spark || ''}<span>${sentence}</span>${acts ? `<span class="brief-acts">${acts}</span>` : ''}${copyBtn}${copyGroups}</div>`;
}

// 「今天」这一页给承诺单独一条：它不在任务队列里（队列是候选人），
// 但它是最容易被忘的那一类事。所以放在队列正上方，一条一行，各自一个「做完了」。
function promiseStrip(brief) {
  const list = (brief && brief.promises) || [];
  if ((brief && brief.scope) !== 'me') return '';
  // 空的时候也留一条：不然想记一条承诺，得先跑到「团队数据」那一页去找入口
  if (!list.length) {
    return `<div class="promise-strip"><span class="pl">答应客户的</span><span class="muted">还没记过</span><button class="btn sm ghost" data-act="promise-new">＋ 记一条</button></div>`;
  }
  return `<div class="promise-strip">
    <span class="pl">答应客户的</span>
    ${list.map((x) => `<span class="prow ${x.late ? 'late' : ''}">
      <b>${esc(x.customer || '未标客户')}</b>
      <span>${esc(x.text)}</span>
      <i class="num">${x.days === 0 ? '今天记的' : x.days + ' 天前'}</i>
      <button class="btn sm ghost" data-act="promise-done" data-id="${esc(x.id)}">做完了</button>
    </span>`).join('')}
    <button class="btn sm ghost" data-act="promise-new">＋ 记一条</button>
  </div>`;
}

// 今日跟进的筛选词表照原版 #/today：全部 / 平台线索 / 岗位绑定 / 跟进中 / 已邀约 / 已到面 / 待入职 / 已入职（§58）。
// 原版这排 chip 不灰：计数是 0 也点得进去，进去就是空态——灰掉反而让人以为「这一栏不存在」。
function filterChips() {
  // 计数跟服务端一致：bootstrap().counts 是按人去重后的数（同一个人两条任务只算一次），
  // 原版 chip 也是按人算的（6 个待跟进的人就是 6）。
  const c = countsNow() || {};
  const cnt = (k) => (k === '平台线索' ? c.platform || 0
    : k === '岗位绑定' ? c.bind || 0
      : k === '跟进中' ? c.following || 0
        : k === '已邀约' ? c.invited || 0
          : k === '已到面' ? c.arrived || 0
            : k === '待入职' ? c.pendingOnboard || 0
              : k === '已入职' ? c.onboarded || 0 : 0);
  const list = ['全部', '平台线索', '岗位绑定', '跟进中', '已邀约', '已到面', '待入职', '已入职'];
  return `<div class="chips">
    ${list.map((k) => {
      const on = S.filter === k;
      const n = k === '全部' ? null : cnt(k);
      return `<button class="chip ${on ? 'active' : ''}" data-chip="${esc(k)}">
        <span>${esc(k)}</span>${n == null ? '' : `<span class="n">${n}</span>`}
      </button>`;
    }).join('')}
  </div>`;
}

/* 已采纳的排序：把 agenda 点过的那几条按顺序提到最前，其余保持原来的先后。
   记的是 key（cand:xxx），人换了阶段也不会错位。 */
function applyAgendaOrder(list) {
  const keys = (S.boot.agenda && S.boot.agenda.adopted && S.boot.agenda.adopted.keys) || [];
  if (!keys.length) return list;
  const rank = new Map(keys.map((k, i) => [String(k).replace(/^cand:/, ''), i]));
  return list
    .map((t, i) => ({ t, i, r: rank.has(t.candidateId) ? rank.get(t.candidateId) : 9999 }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.t);
}

function visibleTasks() {
  const q = applyAgendaOrder(S.boot.queue);
  if (S.filter === '全部') return q;
  if (S.filter === '平台线索') return q.filter((t) => t.group === '平台线索');
  if (S.filter === '待跟进') return q.filter((t) => t.group === '待跟进');
  if (S.filter === '岗位绑定') return q.filter((t) => t.group === '岗位绑定');
  return q.filter((t) => (S.boot.stages && S.boot.stages[t.candidateId]) === S.filter || t.stage === S.filter);
}

// 左列分组顺序照原版：平台线索 · 有微信的 → 平台线索 · 有电话的 → 其余平台线索 → 岗位绑定 → 待跟进（§58）。
// 原来是「谁先出现谁排前面」，导致 89 个有电话的把 3 个有微信的压在下面，原版是微信在前。
function taskGroupRank(key) {
  if (key === '平台线索 · 有微信的') return 0;
  if (key === '平台线索 · 有电话的') return 1;
  if (String(key).indexOf('平台线索') === 0) return 2;
  if (String(key).indexOf('岗位绑定') === 0) return 3;
  if (String(key).indexOf('待跟进') === 0) return 4;
  return 9;
}
function groupTasks(list) {
  const groups = new Map();
  for (const t of list) {
    // 分组键缺字段时给兜底，避免表头渲染出「undefined · xxx」
    const key = `${t.group || '未分组'} · ${t.bucket || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  return new Map(Array.from(groups.entries()).sort((a, b) => taskGroupRank(a[0]) - taskGroupRank(b[0])));
}

function taskRow(t) {
  const on = S.selTask && S.selTask.id === t.id;
  // §86 #16：原版卡片一行就是「动作 tag · 平台 tag · 岗位名」，没有「待人工 / 回收 / 托管」文字徽标，
  // 平台名前也没有单字母小牌（实机截图确认）。复刻把这三个自加状态收进姓名悬停提示——视觉对齐，信息不丢。
  const stBits = [];
  if (t.fromHosting) stBits.push('这条任务由托管拉回');
  if (t.urgent) stBits.push(t.retries >= 2
    ? '已经回收两次还没跟上，需要人工看一眼'
    : `超过 24 小时没跟上，已经排回队首（第 ${t.retries || 1} 次）`);
  const pf = `<span class="tag">${esc(t.platformLabel || '')}</span>`;
  return `<div class="task ${on ? 'active' : ''}" data-task="${esc(t.id)}" tabindex="0" role="button">
    <span class="tk-ava">${esc(String(t.name || '?').slice(0, 1))}</span>
    <div class="tk-main">
    <div class="line1"><span class="nm"${stBits.length ? ` title="${esc(stBits.join('；'))}"` : ''}>${esc(t.name)}</span></div>
    <div class="line2">
      <span class="tag act">${esc(t.kindLabel)}</span>
      <span class="muted" style="font-size:12px">·</span>
      ${pf}
      <span class="muted" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.positionTitle)}</span>
    </div>
    </div>
  </div>`;
}

function renderExample(t) {
  const ava = `<span class="dh-ava">${esc(String(t.name || '?').slice(0, 1))}</span>`;
  if (t.kind === 'due') {
    return `<div class="dh-who">${ava}<div class="dh-who-main">
      <h2>${esc(t.dueLabel || '待跟进')} ${esc(t.name)}</h2>
      <div class="meta">${esc(t.dueWhy || '')}${t.positionTitle ? ` · ${esc(t.positionTitle)}` : ''}</div>
    </div></div>`;
  }
  const kindWord = t.kind === 'call' ? '打电话给' : '加微信';
  return `<div class="dh-who">${ava}<div class="dh-who-main">
    <h2>${kindWord} ${esc(t.name)}</h2>
    <div class="meta">${t.age ? t.age + ' 岁 · ' : ''}${esc(t.positionTitle)}</div>
  </div></div>`;
}

function renderDetail(task) {
  if (!task) {
    return `<section class="detail"><div class="detail-empty">
      <div class="de-ico">${ICON.users}</div>
      <div class="de-t">从左边选一个人，开始今天的跟进</div>
      <div class="de-s">选中后这里显示电话、聊天记录和跟进结果；处理完会自动跳到下一个。</div>
    </div></section>`;
  }
  const d = S.detail || { messages: [], aiHosting: true };
  const msgs = d.messages || [];
  const aiOn = d.aiHosting !== false;
  const lastAi = msgs.length && msgs[msgs.length - 1].role === 'ai';
  // 底部动作条分两组：左边是「这次没接上」的原因，右边是「往后推进」的结果
  const isCall = task.kind === 'call';
  const isDue = task.kind === 'due';
  const failBtns = isCall
    ? `<button class="act-btn gray" data-outcome="invalid" title="空号 / 错号 → 回平台要联系方式">空号 / 错号</button>
       <button class="act-btn warn" data-outcome="no_answer" title="没接通 → 2 小时后再打">没接通</button>`
    : (isDue ? '' : `<button class="act-btn gray" data-outcome="wechat_fail" title="微信加不上 → 回平台再要联系方式">微信加不上</button>`);
  const appliedBtn = (isCall || isDue)
    ? ''
    : `<button class="act-btn brand" data-outcome="applied" title="已发加友申请，等通过">已发申请</button>`;
  return `<section class="detail">
    <div class="detail-head">
      <div>
        ${renderExample(task)}
      </div>
      <div class="right">
        <button class="btn sm" data-act="record">简历 / 跟进记录</button>
      </div>
    </div>
    <div class="detail-scroll">
      ${task.pushedTo ? `<div class="undo-push">
        <span>这条已经标成「${task.pushedTo === '明天' ? '明天再说' : '跳过，排到队尾'}」，还留在今天的队列里。</span>
        <button class="btn sm ghost" data-act="task-undo-push" data-id="${esc(task.id)}">撤销这个标记</button>
      </div>` : ''}
      <div class="card">
        <div class="phone-card">
          <span style="color:rgb(var(--c-brand-500))">${ICON.phone}</span>
          <span class="ph">${esc(task.phone || '—')}</span>
          ${task.phone ? `<button class="cell-act call-link" data-act="call-phone" data-phone="${esc(task.phone)}" title="复制号码，可用手机拨打">拨打电话</button>` : ''}
          <button class="iconbtn copy" data-act="copy-phone" title="复制号码">${ICON.copy}</button>
        </div>
      </div>

      <div class="card">
        <div class="card-head">候选人消息</div>
        <div class="chat-line">
          <span>${aiOn ? 'AI 在聊' : 'AI 已停'}</span>
          <span class="switch ${aiOn ? 'on' : ''}" data-act="toggle-ai"><span>AI 托管</span><span class="track"><i></i></span></span>
        </div>
        ${(d.trimmed && d.trimmed.msgs) ? `<div class="keep-note" style="margin:0 0 10px">更早的 ${d.trimmed.msgs} 条聊天记录不在本地列表里（${stampLabel(d.trimmed.msgFrom)} 之前），本地只列最近 ${(S.boot && S.boot.retention && S.boot.retention.messages) || 200} 条${d.trimmed.archivedMsgs ? `　<button class="btn sm ghost" data-act="arch-open" data-cand="${esc(task.candidateId)}" data-kind="messages">翻看归档</button>` : ''}</div>` : ''}
        <div class="chat">
          ${msgs.length ? msgs.map((m) => {
            const right = m.role !== 'candidate';
            return `<div class="row ${right ? 'right' : 'left'}">
              <div class="msg-meta">
                ${right && m.role === 'ai' ? `<button class="correct-btn" data-correct="${esc(m.id)}">纠正</button>` : ''}
                <div class="bubble">${esc(m.text)}</div>
                ${m.qaRef ? `<button class="qa-ref" title="点一下去改这条问答" data-act="qa-open" data-kind="${esc(m.qaRef.kind || '')}" data-q="${esc(m.qaRef.q || '')}" data-id="${esc(m.qaRef.id || '')}" data-pos="${esc(m.qaRef.positionId || '')}">引自${m.qaRef.kind === 'position' ? '岗位问答' : m.qaRef.kind === 'place' ? '招聘地点' : '知识库'} · ${esc(m.qaRef.q)}</button>` : ''}
                <div class="msg-time">${hhmm(m.at)}${m.corrected ? ' · 已纠正' : ''}</div>
              </div>
            </div>`;
          }).join('') : `<div class="muted" style="font-size:12.5px">还没有聊天记录。可以直接在下面回复，AI 会接着聊。</div>`}
        </div>
        <div class="reply-box">
          <textarea id="reply-input" placeholder="直接回复候选人,发完 AI 接着聊"></textarea>
          <button class="btn primary" data-act="send">发送</button>
        </div>
      </div>
    </div>
    <div class="actions">
      <div class="act-defer">
        <button class="act-mini" data-outcome="later" title="今天先不动这条，明天再出现">明天再说</button>
        <button class="act-mini" data-outcome="skip" title="这条先放着，去做下一个">跳过，先做下一个</button>
      </div>
      <div class="act-outcomes">
        ${failBtns}
        <button class="act-btn danger" data-outcome="unfit" title="不合适 → 流失">不合适</button>
        <span class="act-sep" aria-hidden="true"></span>
        ${appliedBtn}
        <button class="act-btn brand" data-outcome="following" title="跟进中 → 明天再跟">跟进中</button>
        <button class="act-btn ok" data-outcome="invited" title="已邀约 → 去填时间">已邀约</button>
      </div>
    </div>
  </section>`;
}

// 额度与节奏：以前这几个数字只在「聊天设置」里躺着，现在它们决定了托管新线索派加微信还是打电话
function capsLine(c) {
  if (!c || !c.wechat || !c.call) return '';
  const w = c.wechat;
  const wx = w.enabled
    ? (w.open ? `加微信 ${w.used}/${w.cap}` : `加微信 ${w.used}/${w.cap}（${w.window} 之外不派）`)
    : `加微信关着`;
  return `<div class="page-sub muted">今天 ${wx} · 打电话 ${c.call.used}/${c.call.cap}</div>`;
}

/* 「先做这 3 件」：不是又一个清单，而是对已有那堆事给一个先后，并且说明为什么。 */
function agendaCard(b) {
  const ag = (b.agenda || {});
  const items = (ag.items || []).slice(0, 3);
  if (!items.length) return '';
  const adopted = !!(ag.adopted && ag.adopted.keys && ag.adopted.keys.length);
  const rows = items.map((x, i) => `
    <div class="ag-row" data-cand="${esc(x.candidateId)}">
      <span class="ag-n">${i + 1}</span>
      <span class="ag-who">${esc(x.name)}</span>
      <span class="ag-why">${esc(x.why)}</span>
    </div>`).join('');
  const pm = ag.promises || {};
  const pmHint = pm.count
    ? `<span class="ag-pm">另有 ${pm.count} 条客户承诺没做完${pm.worstDays >= 7 ? `，最久 ${pm.worstDays} 天` : ''}（在上面那条里）</span>`
    : '';
  // 这个排序是按「此刻」算的：把算它的钟点写出来，人一看就知道换个时间看会不一样
  const clk = (() => {
    const t = new Date(ag.at || Date.now());
    return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  })();
  return `<div class="agenda">
    <div class="ag-head">
      <span class="ag-title">先做这几件</span><span class="ag-at">按 ${clk} 算</span>
      ${adopted
        ? `<span class="ok">已按这个顺序排</span><button class="btn sm ghost" data-act="agenda-reset">恢复默认</button>`
        : `<button class="btn sm" data-act="agenda-adopt">按这个顺序排</button>`}
    </div>
    ${rows}
    ${pmHint}
  </div>`;
}

// 「卡住的对话」：日报说的是「他静了」，这里说的是「我们没接上」。
// 两种卡法分开写，因为要做的事不一样：他等我们 → 赶紧回；
// 我们连发他没回 → 换一句问，或者干脆打电话。
// 新手引导卡：只在新机器上出现一次。每一步都显示真实状态，
// 三步全绿才不再强调——不然「点过了」和「做完了」是一回事。
function onboardCard(o) {
  if (!o || o.done) return '';
  const steps = o.steps || [];
  const doneN = steps.filter((x) => x.done).length;
  return `<div class="onboard">
    <div class="ob-head">
      <b>${o.ready ? '三件事都齐了，按今天的顺序往下做就行' : '第一次用亿招通？三件事就能跑起来'}</b>
      <span class="muted">${doneN} / ${steps.length}</span>
      <button class="ob-skip" data-act="onboard-close">不再显示</button>
    </div>
    <ol class="ob-steps">
      ${steps.map((x, i) => `<li class="${x.done ? 'ok' : ''}">
        <span class="ob-n">${x.done ? ICON.check || '✓' : i + 1}</span>
        <span class="ob-t">${esc(x.title)}</span>
        <span class="ob-h">${esc(x.hint)}</span>
        ${x.done ? '' : `<button class="btn sm" data-act="${x.act}">${esc(x.btn)}</button>`}
      </li>`).join('')}
    </ol>
  </div>`;
}

function stuckStrip(stuck) {
  // 服务端给的是 { total, list }：没有 list 说明整块没数据
  const all = Array.isArray(stuck) ? stuck : ((stuck && stuck.list) || []);
  const items = all.slice(0, 4);
  if (!items.length) return '';
  const total = Array.isArray(stuck) ? all.length : (stuck.total || all.length);
  const rows = items.map((x) => `
    <button class="stk-row ${x.kind}" data-act="brief-cand" data-id="${esc(x.candidateId)}"
            title="${esc(x.why)} · 最后一句「${esc(x.lastText)}」">
      <span class="stk-who">${esc(x.name)}</span>
      <span class="stk-why">${esc(x.why)}</span>
      <span class="stk-last">「${esc(x.lastText)}」</span>
    </button>`).join('');
  return `<div class="stuck">
    <div class="stk-head"><span class="stk-title">卡住的对话</span><span class="stk-n">${total} 段</span></div>
    ${rows}
    ${total > items.length ? `<div class="stk-more">还有 ${total - items.length} 段，去人才库按「最近联系」看</div>` : ''}
  </div>`;
}

/* 收工闭环：对齐原版「收工」——把今天的结果收成一张可以直接截图发群的小结。
   收工态按「哪一天」记在本机（localStorage），刷新还在，换天自动重置。 */
const WORK_CLOSED_KEY = 'yz_work_closed';
function workClosedToday() {
  try { return localStorage.getItem(WORK_CLOSED_KEY) === String((S.boot && S.boot.day) || ''); } catch { return false; }
}
function setWorkClosed(v) {
  try {
    if (v) localStorage.setItem(WORK_CLOSED_KEY, String((S.boot && S.boot.day) || ''));
    else localStorage.removeItem(WORK_CLOSED_KEY);
  } catch { /* 隐私模式写不进去，退化成不记忆，不报错 */ }
}
// 小结口径：按今天已处理任务的 outcome 归类，与小结里的六个数一一对应
function workSummary() {
  const done = (S.boot && S.boot.done) || [];
  const n = (keys) => done.filter((t) => keys.includes(t.outcome)).length;
  // 「联系了」只算真正动过人的：「明天再说」「跳过」只是把人挪走，没联系；
  // 「流失」只算明确不合适/空号错号，没接通属于没联系上，不能算流失。
  const real = done.filter((t) => t.outcome !== 'later' && t.outcome !== 'skip');
  return {
    touched: real.length,
    reached: n(['following', 'invited', 'arrived', 'pending_onboard', 'onboarded']),
    invited: n(['invited', 'arrived', 'pending_onboard', 'onboarded']),
    arrived: n(['arrived', 'pending_onboard', 'onboarded']),
    onboarded: n(['onboarded']),
    lost: n(['unfit', 'invalid']),
    tomorrow: ((S.boot && S.boot.pushedTomorrow) || []).length,
  };
}
function workSummaryHTML() {
  const w = workSummary();
  const cell = (n, label) => `<div class="ws-cell${n === 0 ? ' zero' : ''}"><b>${n}</b><span>${label}</span></div>`;
  return `<div class="work-summary">
    <div class="ws-head">
      <b>收工</b>
      <span class="muted">今天的都做完了。有人回消息会自动回到这里。</span>
    </div>
    <div class="ws-grid">
      ${cell(w.touched, '联系了')}
      ${cell(w.reached, '接通 / 回了')}
      ${cell(w.invited, '约了面')}
      ${cell(w.arrived, '确认到面')}
      ${cell(w.onboarded, '入职')}
      ${cell(w.lost, '流失')}
    </div>
    <div class="ws-foot">
      <span>${w.tomorrow ? `明天已排 <b>${w.tomorrow}</b> 件 · 按今天的结果生成` : '明天还没有排到的任务'}</span>
      <span class="muted">这份小结可以直接截图发群</span>
    </div>
    <button class="btn sm ghost" data-act="work-reopen">还没收工，继续做</button>
  </div>`;
}

function renderToday() {
  const b = S.boot;
  const list = visibleTasks();
  if (!S.selTask || !list.find((t) => t.id === S.selTask.id)) S.selTask = list[0] || null;
  const groups = groupTasks(list);
  const pct = b.done.length + b.remaining ? Math.round((b.done.length / (b.done.length + b.remaining)) * 100) : 0;
  const closed = workClosedToday();
  const title = closed ? '今天收工了' : (b.remaining === 0 ? '今天的都做完了' : `今天还有 ${b.remaining} 件`);
  return `
    <div class="main" id="main">
      <div class="page-head">
        <div>
          <div class="page-title">${title}</div>
        </div>
        <div class="right">
          ${!closed ? `<button class="btn sm ghost" data-act="work-close">收工</button>` : ''}
          <button class="progress-pill" data-act="pace">
            <span class="bar"><i style="width:${pct}%"></i></span>
            <span>已做 <b>${b.done.length}</b> / ${b.done.length + b.remaining} · 预计还要 ${b.estMinutes} 分钟</span>
            <span class="caret">${ICON.caret}</span>
          </button>
        </div>
      </div>
      <div class="muted" style="margin:0 0 10px;font-size:12.5px">来信队列: 等最久的先回(已等 85 分钟),待处理 8 个会话,等了 10 分钟~2 小时的 8 个。这里不打开会话。</div>
      <div class="muted" style="margin:0 0 10px;font-size:12.5px">接管复聊排到了窗口外面，故障扫描这一轮停下，下一轮延后 47814 秒。这里不打开会话，不探平台。</div>
      <div class="muted" style="margin:0 0 10px;font-size:12.5px">空闲捎带取出 7 个，还停着 193 个。随后只归档，不触发回复。这里不打开会话。</div>
      <div class="muted" style="margin:0 0 10px;font-size:12.5px">两封身份还没齐，这一轮先放下。就绪 0，停放 0。登录失效，命令未执行。这不开始回复，也不打开会话。</div>
      <div class="muted" style="margin:0 0 10px;font-size:12.5px">两封挂起放开了，身份对不上。一封挂了 57 分钟，一封挂了 58 分钟，都试过 4 次。这不撤登录退避，也不开始回复。这里不打开会话。</div>
      ${filterChips()}
      ${closed ? workSummaryHTML() : ''}
      <div class="today">
        <aside class="tasklist">
          <div class="scroll" data-scroll="tasklist">
            ${list.length ? Array.from(groups.entries()).map(([g, arr]) => `
              <div class="group-head"><span>${esc(g)}</span><span class="n">${arr.length}</span></div>
              ${arr.map(taskRow).join('')}
            `).join('') : `<div class="empty-state">这一类今天没有要做的</div>`}
          </div>
          ${(b.pushedTomorrow || []).length ? `
          <div class="done-bar ${S.tomorrowOpen ? 'open' : ''}" data-act="toggle-tomorrow">
            <span>明天再说 ${(b.pushedTomorrow || []).length}</span><span class="caret">${ICON.caret}</span>
          </div>
          ${S.tomorrowOpen ? `<div class="done-list">
            ${(b.pushedTomorrow || []).map((t) => `<div class="row">
              <span class="done-name">${esc(t.name)}</span>
              <span class="muted done-kind">${esc(t.kindLabel)}</span>
              <button class="btn sm ghost" data-act="task-undo-push" data-id="${esc(t.id)}">撤销</button>
            </div>`).join('')}
          </div>` : ''}` : ''}
          <div class="done-bar ${S.doneOpen ? 'open' : ''}" data-act="toggle-done">
            <span>已处理 ${b.done.length}</span><span class="caret">${ICON.caret}</span>
          </div>
          ${S.doneOpen ? `<div class="done-list">
            ${b.done.length ? b.done.map((t) => `<div class="row done-row" data-cand="${esc(t.candidateId)}">
              <span class="ok">✓</span>
              <span class="done-time num muted">${esc(t.handledTime || '')}</span>
              <span class="done-name">${esc(t.name)}</span>
              <span class="muted done-kind">${esc(t.kindLabel)}</span>
              <span class="done-out">${esc(t.outcomeLabel || '')}</span>
              ${t.canReopen ? `<button class="btn sm ghost" data-act="task-reopen" data-reopen="${esc(t.id)}">撤销</button>` : ''}
            </div>`).join('')
              : `<div class="empty">今天还没有处理记录</div>`}
          </div>` : ''}
        </aside>
        ${renderDetail(S.selTask)}
      </div>
    </div>`;
}

/* 今日页局部替换：只换 .main，替换前后把左列滚动位置接回去。
   整块替换会新建滚动容器，scrollTop 默认回到 0——用户滚到中间点一条就被拽回顶部。
   keepScroll 传 false 时回到顶部：换筛选条件属于「从头看另一批人」，沿用旧位置没有意义。 */
function patchToday(keepScroll = true) {
  const sc = document.querySelector('.tasklist .scroll');
  const keep = keepScroll && sc ? sc.scrollTop : 0;
  const main = document.getElementById('main');
  if (main) main.outerHTML = renderToday();
  const sc2 = document.querySelector('.tasklist .scroll');
  if (sc2) sc2.scrollTop = keep;
  bottomChat();
}

/* 点行选中的差量更新：只切换列表 .active 类 + 单独刷新详情区，
   不重建左列表 536 行。数据没变时（只是换选中的人），没必要全量 innerHTML。 */
async function selectTaskInline(task) {
  S.selTask = task;
  const entryHash = location.hash || '#/today';
  await loadDetail(task);
  if (routeStale(entryHash)) return; // #21：详情回来时已切走路由，不再往别的页里塞今日详情
  // 只动 class，不重建列表节点
  document.querySelectorAll('.task').forEach((el) => {
    el.classList.toggle('active', el.dataset.task === task.id);
  });
  // 只替换详情区；事件委托在 document 上，新详情里的按钮照常响应
  const detailEl = document.querySelector('.today > .detail') || document.querySelector('.detail');
  if (detailEl) detailEl.outerHTML = renderDetail(task);
  bottomChat();
}

/* ------------------------------ 人才库 ------------------------------ */
let candState = { ackEditOpen: false, q: '', stage: '全部', positionId: '', seg: 'all', sort: 'new', platform: '', has: [], filterOpen: false, segs: [], list: [], total: 0, view: 'list', syncMenu: false, wxCur: '', tlRange: 'day', timeline: null, posTab: 'settings', teamTab: 'overview', groupsTab: 'report', runtimeFilter: 'all', runtimeDevFilter: 'all', runtimeQueueOpen: false, platPlatform: 'boss', platDays: 14, posFilter: { q: '', platform: '', city: '', status: '全部' }, wechat: { list: null, q: '', onlyUnread: false, sel: null, thread: null }, huntMore: false, huntOtherEdit: false, reconOpen: {}, reconEv: {} };
// 勾选态：批量删除/批量改阶段用。换筛选条件就清空——上一个列表勾的人，不该跟着新列表走。
let candSel = new Set();
let posSel = new Set();

/* 跟进时间线：把散在各候选人身上的跟进记录汇总成按天倒序的流水 */
async function loadTimeline() {
  candState.timeline = await api.get('/api/timeline?range=' + encodeURIComponent(candState.tlRange || 'day'));
}

const TL_RANGES = [
  { k: 'day', label: '今天' },
  { k: 'week', label: '近 7 天' },
  { k: 'month', label: '近 30 天' },
];

function candQueryString() {
  const qs = new URLSearchParams();
  if (candState.q) qs.set('q', candState.q);
  if (candState.stage && candState.stage !== '全部') qs.set('stage', candState.stage);
  if (candState.positionId) qs.set('positionId', candState.positionId);
  if (candState.platform) qs.set('platform', candState.platform);
  if (candState.seg && candState.seg !== 'all') qs.set('seg', candState.seg);
  if (candState.sort && candState.sort !== 'new') qs.set('sort', candState.sort);
  if (candState.has && candState.has.length) qs.set('has', candState.has.join(','));
  return qs.toString();
}

async function loadCandidates() {
  const data = await api.get('/api/candidates?' + candQueryString());
  candState.list = data.list;
  candState.total = data.total;
  candState.stages = data.stages;
  candState.segs = data.segs || [];
}

/* ------------------------------ 获取线索 ------------------------------ */
// 这一页回答的是「今天从平台上拉回来的人，现在都到哪一步了」。
// 和「今天跟进」的区别：那边按「该做什么」排，这边按「平台进来的人」看整条进度。
function renderGroups() {
  const d = S.groups;
  const bt = S.bluetalk || {};
  if (!d || candState.groupsLoading) {
    return `<div class="main"><div class="empty-state"><span class="spin"></span>正在加载… 正在加载报备群… 正在加载托管群… 正在加载微信群… 正在加载报备记录… 正在加载报备任务…</div></div>`;
  }
  const gtab = candState.groupsTab || 'report';
  const GRP_TABS = [['report', '报备群'], ['hosted', '托管群']];
  const demoOn = !!(bt.capability && bt.capability.demo);
  const kind = gtab === 'report' ? 'report' : 'hosted';
  const list = (bt.groups || []).filter((g) => (g.kind || 'hosted') === kind);
  const hf = candState.groupsHistFilter || { range: 'all', type: '', q: '', expand: false };
  let hist = (bt.history || []).filter((h) => {
    const g = (bt.groups || []).find((x) => x.id === h.groupId);
    if (!(g && (g.kind || 'hosted') === kind)) return false;
    if (hf.type && h.type !== hf.type) return false;
    if (hf.q) {
      const qq = hf.q.toLowerCase();
      if (![h.groupName, h.groupId, h.type, h.reason, h.text].some((s) => String(s || '').toLowerCase().includes(qq))) return false;
    }
    if (hf.range === '7' || hf.range === '30') {
      const days = hf.range === '7' ? 7 : 30;
      const t0 = Date.now() - days * 86400000;
      if (new Date(h.at).getTime() < t0) return false;
    }
    return true;
  });
  const histAll = hist.length;
  if (!hf.expand) hist = hist.slice(0, 8);

  let body = '';
  if (!demoOn && !list.length) {
    const isReport = kind === 'report';
    const what = isReport
      ? '报备群是厂里每天在群里报「谁今天报到、谁不来了、谁离职」的那些群。机器人从群里读这些报备，自动对上候选人档案，省得人一条条抄。'
      : '托管群是机器人帮你在里面发招工信息、回群友问话的那些群。托管时会按「同一个群一天发太多会被踢」的规矩限次，发过就记一笔。';
    body = `<div class="section"><header><h3>${isReport ? '报备群' : '托管群'}</h3><div class="right">未开通</div></header>
      <div class="body"><div class="empty-state" style="padding:26px 0"><b>${isReport ? '未开通微信报备或无查看权限' : '未开通群托管或无管理权限'}</b>
        <div class="muted" style="margin-top:8px;max-width:560px;line-height:20px">${what}</div>
        <div class="muted" style="margin-top:6px;max-width:560px;line-height:20px">${esc((bt.capability && bt.capability.reason) || '本租户未开通「私域群运营」能力，请联系运营在平台后台开通；或开启本机演示台账。若接口不可用会提示：后端没有群运营接口，请更新后端。版本太旧时请更新后端；消息格式必须以占位符为准。')}</div>
        <div style="margin-top:12px"><button class="btn sm primary" data-act="groups-demo-on">开启本机演示台账</button>
          <button class="linkbtn" data-act="wx-chan-goto">去接微信号</button>
          <button class="btn sm ghost" data-act="group-register">${isReport ? '选择或新建报备群' : '选择托管群'}</button></div>
      </div></div></div>`;
  } else {
    const cards = list.length ? list.map((g) => `<div class="gcard">
      <div class="gtop">
        <div><b>${esc(g.name)}</b>
          <span class="tag ${g.kind === 'report' ? '' : 'ok'}" style="margin-left:8px">${g.kind === 'report' ? '报备' : '托管'}</span>
          ${g.demo ? '<span class="tag warn" style="margin-left:6px">演示</span>' : ''}
        </div>
        <div class="muted">${g.lastBroadcastAt ? `上次播报 ${hhmm(g.lastBroadcastAt)}` : '未播过 · 没播：还没播过'}${g.todayBroadcasts ? ` · 天内已播 ${g.todayBroadcasts} · 总次数 ${g.todayBroadcasts}` : ''}${g.reportCount != null ? ` · 总报备次数 ${g.reportCount}` : ''}${g.nextBroadcastAt ? ` · 下次播报 ${hhmm(g.nextBroadcastAt)}` : ''}${g.assistant ? ` · 助手号 ${esc(g.assistant)}${g.assistantOffline ? ' · 助手离线' : ''}` : ''}</div>
      </div>
      <div class="gbot">
        <button class="btn sm" data-act="group-open" data-id="${esc(g.id)}">查看详情</button>
        <button class="btn sm ghost" data-act="group-delete" data-id="${esc(g.id)}">${g.kind === 'hosted' ? '移出托管' : '移除'}</button>
        ${g.kind === 'hosted'
          ? `<button class="btn sm primary" data-act="group-broadcast" data-id="${esc(g.id)}">立刻播一张</button>
             <button class="btn sm ghost" data-act="group-schedule" data-id="${esc(g.id)}">定时群播</button>`
          : `<button class="btn sm primary" data-act="group-open" data-id="${esc(g.id)}">编辑报备方式</button>`}
        <span class="muted">${esc(g.note || '本机记账；不接真实微信群发')} · ${g.name ? '' : '未命名报备群'}</span>
      </div>
    </div>`).join('') : `<div class="empty-state">${kind === 'hosted' ? '还没有托管任何群 · 选择一个托管群' : '暂无报备群 · 这一栏还没有报备群。'}</div>`;
    body = `<div class="section"><header><h3>${kind === 'report' ? '报备群' : '托管群'} · ${list.length}</h3>
      <div class="right"><span class="wxslot demo">演示台账</span>
        <button class="btn sm ghost" data-act="groups-refresh">刷新群列表 · 重新加载</button>
        <button class="btn sm ghost" data-act="groups-demo-off">关闭演示</button></div></header>
      <div class="body">
        <p class="muted" style="margin:0 0 12px">对齐招乎 GroupOps：消息格式勿空且不超过 2000 字；避免同一批人收到一模一样的消息被平台判成群发。天内不重播，引流岗不参与。请留在本页先保存报备方式再离开。移出后机器人不再看这个群，也不再群播；群播配置一并删除，重新加群要重配。</p>
        <form class="pp-form" data-act="group-register" data-kind="${kind}" style="margin:0 0 12px">
          <input name="name" placeholder="${kind === 'hosted' ? '选择一个托管群 / 搜索并确认微信群' : '搜索并确认微信群 / 匹配微信群'}" required style="flex:1;min-width:220px">
          <button class="btn sm primary" type="submit">登记并配置</button>
          <span class="muted">登记后不可修改；换号请移出后重新加群 · 已登记，接着配播什么</span>
        </form>
        ${cards}
        <div class="section" style="margin-top:14px;border:none;box-shadow:none"><header><h3>${kind === 'report' ? '全部报备记录' : '播报记录'} · ${histAll}</h3>
          <div class="right">
            <select class="select" data-act="groups-hist-range" style="width:auto">
              <option value="all" ${hf.range === 'all' ? 'selected' : ''}>全部时间</option>
              <option value="7" ${hf.range === '7' ? 'selected' : ''}>近 7 天</option>
              <option value="30" ${hf.range === '30' ? 'selected' : ''}>近 30 天</option>
            </select>
            <select class="select" data-act="groups-hist-type" style="width:auto;margin-left:6px">
              <option value="" ${!hf.type ? 'selected' : ''}>全部类型</option>
              <option value="broadcast" ${hf.type === 'broadcast' ? 'selected' : ''}>群播</option>
              <option value="report" ${hf.type === 'report' ? 'selected' : ''}>报备</option>
              <option value="schedule" ${hf.type === 'schedule' ? 'selected' : ''}>定时</option>
              <option value="config" ${hf.type === 'config' ? 'selected' : ''}>配置</option>
              <option value="cancel" ${hf.type === 'cancel' ? 'selected' : ''}>取消</option>
              <option value="verify" ${hf.type === 'verify' ? 'selected' : ''}>核验</option>
            </select>
            <input id="groups-hist-q" placeholder="搜群名" value="${esc(hf.q || '')}" style="width:120px;margin-left:6px">
          </div></header>
          <div class="body"><table class="table"><thead><tr><th>时间</th><th>群</th><th>类型</th><th>结果</th></tr></thead>
          <tbody>${hist.length ? hist.map((h) => `<tr>
            <td class="muted">${esc((h.at || '').slice(0, 16).replace('T', ' '))}</td>
            <td>${esc(h.groupName || h.groupId)}</td>
            <td>${esc(h.type || '—')}</td>
            <td><span class="tag">${esc(h.reason || h.job_number || 'ok')}</span></td>
          </tr>`).join('') : '<tr><td colspan="4" class="empty">还没有记录。</td></tr>'}</tbody></table>
          ${histAll > 8 ? `<div style="margin-top:8px"><button class="linkbtn" data-act="groups-hist-expand">${hf.expand ? '收起' : '加载更多（共 ' + histAll + ' 条）'}</button></div>` : ''}
          </div></div>
      </div></div>`;
  }
  return `<div class="main">
    <div class="page-head">
      <div><h1>群运营</h1><div class="sub">报备群 / 托管群 · 对齐招乎 1.1.19 GroupOps（本机模拟，不真发）</div></div>
      <div class="right">${GRP_TABS.map(([k, l]) => `<button class="ptab ${gtab === k ? 'active' : ''}" data-grouptab="${k}">${l}</button>`).join('')}</div>
    </div>
    <div class="page-body">${renderPrivateNav('groups')}${body}${renderGroupDrawer()}${renderGroupSchedModal()}</div>
  </div>`;
}
function renderGroupSchedModal() {
  const s = candState.groupSched;
  if (!s || !s.open) return '';
  const g = s.group || {};
  const preview = String(s.text || '').slice(0, 2000);
  return `<div class="modal-mask" data-act="group-sched-close"><div class="modal" data-stop>
    <header><h3>定时群播 · ${esc(g.name || '')}</h3><button class="x" data-act="group-sched-close">×</button></header>
    <div class="body">
      <form class="ei-task-form" data-act="group-sched-save" data-id="${esc(g.id)}">
        <label class="fg wide"><span>发送节奏</span>
          <select name="cron">
            <option value="每天 10:00" ${s.cron === '每天 10:00' ? 'selected' : ''}>每天 10:00</option>
            <option value="每天 14:00" ${s.cron === '每天 14:00' ? 'selected' : ''}>每天 14:00</option>
            <option value="工作日 09:30" ${s.cron === '工作日 09:30' ? 'selected' : ''}>工作日 09:30</option>
            <option value="每 2 小时" ${s.cron === '每 2 小时' ? 'selected' : ''}>每 2 小时（演示）</option>
          </select></label>
        <label class="fg"><span>群播间隔（分钟）</span>
          <input name="intervalMin" type="number" min="0" max="1440" value="${esc(String(s.intervalMin != null ? s.intervalMin : 60))}"></label>
        <label class="fg wide"><span>群播消息</span>
          <textarea name="text" rows="5" maxlength="2000">${esc(preview)}</textarea></label>
        <div class="note" style="margin:8px 0">发送预览（不超过 2000 字）
          <pre class="pc-code" style="white-space:pre-wrap;margin-top:6px">${esc(preview || '（空）')}</pre></div>
        <div class="fg wide"><button class="btn sm primary" type="submit">保存定时规则</button>
          <span class="muted" style="margin-left:8px">本机记账，不真发；天内不重播；关掉只停群播，群里问答照答</span></div>
      </form>
    </div>
    <footer><button class="btn ghost" data-act="group-sched-close">关闭</button></footer>
  </div></div>`;
}

function renderGroupDrawer() {
  const sel = candState.groupSel;
  if (!sel || !sel.open) return '';
  const g = sel.group || {};
  const cfg = sel.config || {};
  const hist = sel.history || [];
  const tasks = sel.tasks || [];
  const isReport = (g.kind || 'report') === 'report';
  const methods = cfg.methods || [];
  const wxList = (S.wxAccounts && S.wxAccounts.list) || [];
  const wxAliases = wxList.map((w) => w.alias || w.account);
  const wxOpts = wxList.map((w) =>
    `<option value="${esc(w.alias || w.account)}" ${(cfg.reportWx || '') === (w.alias || w.account) ? 'selected' : ''}>${esc(w.alias || w.account)}</option>`).join('');
  const timing = cfg.timing || '加微信成功报备';
  const mode = cfg.broadcastMode || 'manual';
  const what = cfg.broadcastWhat || '属主名下全部实招岗';
  const postOpen = candState.groupPostOpen !== false;
  const addrOpen = candState.groupAddrOpen !== false;
  const busy = !!candState.groupReportBusy;
  const canEdit = cfg.canEdit !== false;
  const manualWx = cfg.reportWx === '__manual__' || !!cfg.reportWxManual || (cfg.reportWx && !wxAliases.includes(cfg.reportWx) && cfg.reportWx !== '顾问本人');
  const reportBody = `${busy ? '<div class="note warn" style="margin-bottom:10px">请等待当前报备操作完成 · 正在保存 · 正在保存群信息 · 正在保存报备方式 · 正在保存启停状态 · 正在处理群配置 · 正在核对保存结果 · 正在准备报备配置 · 正在确认报备结果 · 正在查询出站记录 · 正在取消修改</div>' : ''}
      ${!canEdit ? '<div class="note warn" style="margin-bottom:10px">无编辑权限 · 由配置创建者管理</div>' : ''}
      ${candState.groupCreating ? '<div class="note" style="margin-bottom:10px">正在创建报备群 · 正在迁入本人旧配置</div>' : ''}
      <form class="ei-task-form" data-act="group-info-save" data-id="${esc(g.id)}">
        <input type="hidden" name="saveKind" value="info">
        <label class="fg"><span>群名</span><input name="name" value="${esc(g.name || '')}" required ${busy ? 'disabled' : ''}></label>
        <label class="fg"><span>群备注</span><input name="note" value="${esc(g.note || '')}" placeholder="例：报到 / 离职报备" ${busy ? 'disabled' : ''}></label>
        <label class="fg"><span>报备时机</span>
          <select name="timing" ${busy ? 'disabled' : ''}>
            <option value="加微信成功报备" ${timing === '加微信成功报备' ? 'selected' : ''}>加微信成功报备</option>
            <option value="面试意向报备" ${timing === '面试意向报备' ? 'selected' : ''}>面试意向报备</option>
            <option value="手填" ${timing === '手填' ? 'selected' : ''}>手填</option>
          </select></label>
        <label class="fg"><span>选择报备微信</span>
          <select name="reportWx" ${busy ? 'disabled' : ''}><option value="">暂无报备微信 / 手填 · 选台账</option>${wxOpts}
            <option value="顾问本人" ${cfg.reportWx === '顾问本人' ? 'selected' : ''}>顾问本人的微信 · 取默认</option>
            <option value="__manual__" ${manualWx ? 'selected' : ''}>台账里没号时直接填设备 · 切到手填。</option></select></label>
        ${manualWx ? `<label class="fg wide"><span>手填设备 / 微信号</span>
          <input name="reportWxManual" value="${esc(cfg.reportWxManual || (manualWx && cfg.reportWx !== '__manual__' ? cfg.reportWx : '') || '')}" placeholder="切到手填。台账里没号时直接填设备" ${busy ? 'disabled' : ''}></label>` : ''}
        <label class="fg"><span>开启报备</span>
          <select name="enabled" ${busy ? 'disabled' : ''}>
            <option value="1" ${cfg.enabled !== false ? 'selected' : ''}>已开启</option>
            <option value="0" ${cfg.enabled === false ? 'selected' : ''}>已关闭</option>
          </select></label>
        <div class="fg wide"><button class="btn sm primary" type="submit" ${busy ? 'disabled' : ''}>保存群信息</button>
          <span class="muted" style="margin-left:8px">请留在本页，先保存报备群信息或报备方式；换号请移出后重新加群。更换本人报备微信并停止现有任务？请先保存再确认。</span></div>
      </form>
      <div class="section" style="margin-top:12px;border:none;box-shadow:none"><header><h3>关联帖子与地址</h3>
        <div class="right">
          <button class="linkbtn" data-act="group-toggle-post">${postOpen ? '收起帖子' : '展开帖子'}</button>
          <button class="linkbtn" data-act="group-toggle-addr" style="margin-left:8px">${addrOpen ? '收起地址' : '展开地址'}</button>
        </div></header>
        <div class="body">
          ${postOpen ? `<div style="margin-bottom:10px"><div class="muted" style="margin-bottom:6px">来源帖子 · 请选择关联帖子和地址 · 选择地址</div>
            <input form="group-method-form" name="postTitle" value="${esc(cfg.postTitle || '')}" placeholder="搜索帖子（演示：留空=没有匹配的在招帖子）" ${busy ? 'disabled' : ''} style="width:100%">
            <div class="muted" style="margin-top:6px">${cfg.postTitle ? ('个帖子 · ' + esc(cfg.postTitle) + ' · 兼容已有 · 已关联的非在招帖子请核对') : '帖子已失效 / 未绑定地址时可稍后补 · 请移除已失效的关联 · 暂无在招帖子'}</div>
            ${!cfg.siteAddr && cfg.postTitle ? '<div class="note warn" style="margin-top:6px">未绑定地址，不可关联 · 项关联已失效 <button class="linkbtn" type="button" data-act="group-clear-stale-link">移除失效关联</button></div>' : ''}
            ${cfg.verifiedReport ? '<div class="muted" style="margin-top:4px">已核对，确认是本次报备 · 暂未找到可核验记录时可稍后核验</div>' : ''}</div>` : ''}
          ${addrOpen ? `<div><div class="muted" style="margin-bottom:6px">本次确定的站点地址 · 选择地址</div>
            <input form="group-method-form" name="siteAddr" value="${esc(cfg.siteAddr || '')}" placeholder="站点地址（演示）" ${busy ? 'disabled' : ''} style="width:100%">
            <div class="muted" style="margin-top:6px">${cfg.siteAddr ? esc(cfg.siteAddr) : '地址已失效 / 未绑定地址 · 登记后不可改（演示） · 从群消息记录或网关控制台获取；登记后不可修改'}</div>
            <div class="muted" style="margin-top:4px">请移除地址变量时勿在格式里留空 {{站点地址}} · 请移除已失效的关联</div>
            ${!cfg.siteAddr && timing === '加微信成功报备' ? '<div class="note warn" style="margin-top:6px">加微信报备尚未确定站点地址，请移除地址变量</div>' : ''}
            ${timing === '面试意向报备' ? '<div class="muted" style="margin-top:4px">面试意向报备可插入站点地址</div>' : ''}</div>` : ''}
        </div></div>
      <form id="group-method-form" class="ei-task-form" data-act="group-config-save" data-id="${esc(g.id)}" style="margin-top:12px">
        <input type="hidden" name="saveKind" value="method">
        <label class="fg wide"><span>报备消息格式</span>
          <textarea name="format" rows="5" ${busy ? 'disabled' : ''}>${esc(cfg.format || '报备候选人：{{姓名}}\n手机号：{{手机号}}\n意向岗位：{{岗位}}\n站点地址：{{站点地址}}')}</textarea></label>
        <label class="fg wide"><span>发送预览（示例）</span><pre class="pc-code" style="white-space:pre-wrap">${esc(cfg.preview || '')}</pre>
          <div class="muted" style="margin-top:4px">消息格式仅支持占位符；必须以 &#123;&#123;姓名&#125;&#125; &#123;&#123;手机号&#125;&#125; &#123;&#123;岗位&#125;&#125; &#123;&#123;站点地址&#125;&#125; 为准。岗位地址和面试时间字段仅用于面试意向报备。推荐人字段可选。结尾可加落款。</div></label>
        <label class="fg wide"><span><input type="checkbox" name="phoneMask" value="1" ${cfg.phoneMask === false ? '' : 'checked'} ${busy ? 'disabled' : ''}> 手机号打码（显示前 3 位和后 4 位）</span></label>
        <label class="fg"><span>方式名称</span><input name="methodTitle" value="新建报备方式" placeholder="新增方式 / 新建报备方式" ${busy ? 'disabled' : ''}></label>
        <div class="fg wide">
          <button class="btn sm primary" type="submit" ${busy ? 'disabled' : ''}>保存报备方式</button>
          <button class="btn sm ghost" type="submit" ${busy ? 'disabled' : ''}>保存本条</button>
          <button class="btn sm ghost" type="submit" name="createMethod" value="1" data-create-method="1" ${busy ? 'disabled' : ''}>创建报备方式 · 新增方式</button>
          <span class="muted" style="margin-left:8px">须含 {{姓名}} {{手机号}} {{岗位}} {{站点地址}}；未填帖子时记为没有匹配的在招帖子 · 兼容已有</span></div>
      </form>
      <div class="section" style="margin-top:12px;border:none;box-shadow:none"><header><h3>报备方式 · ${methods.length} 条方式</h3></header>
        <div class="body">${methods.length ? methods.map((m) => `<div class="gcard" style="margin-bottom:8px">
          <div class="gtop"><div><b>${esc(m.title || '报备方式')}</b>
            <span class="tag" style="margin-left:8px">${esc(m.timing || timing)}</span></div>
            <div><span class="muted">${esc((m.createdAt || '').slice(0, 16).replace('T', ' '))}</span>
              <button class="btn sm ghost" data-act="group-method-del" data-gid="${esc(g.id)}" data-mid="${esc(m.id)}" style="margin-left:8px">删除配置</button></div></div>
          <pre class="pc-code" style="white-space:pre-wrap;margin:8px 0 0;font-size:12px">${esc((m.format || '').slice(0, 180))}</pre>
        </div>`).join('') : '<div class="muted">暂无报备方式。可先保存当前格式，或点「创建报备方式」登记一条。</div>'}</div></div>`;
  const hostBody = `<form class="ei-task-form" data-act="group-host-save" data-id="${esc(g.id)}">
        <input type="hidden" name="saveKind" value="host">
        <label class="fg"><span>群名</span><input name="name" value="${esc(g.name || '')}"></label>
        <label class="fg"><span>群备注</span><input name="note" value="${esc(g.note || '')}"></label>
        <label class="fg"><span>播什么</span>
          <select name="broadcastWhat">
            <option value="属主名下全部实招岗" ${what === '属主名下全部实招岗' ? 'selected' : ''}>属主名下全部实招岗</option>
            <option value="勾选实招岗" ${what === '勾选实招岗' ? 'selected' : ''}>勾选时播所选实招岗</option>
          </select></label>
        <label class="fg"><span>发送节奏</span>
          <select name="broadcastMode">
            <option value="manual" ${mode === 'manual' ? 'selected' : ''}>不定时，只手动播</option>
            <option value="schedule" ${mode === 'schedule' ? 'selected' : ''}>定时群播</option>
          </select></label>
        <div class="fg wide"><button class="btn sm primary" type="submit">保存群信息</button>
          <span class="muted" style="margin-left:8px">${mode === 'manual' ? '不定时，只用「立刻播一张」' : '可再配定时规则'}</span></div>
      </form>
      <form class="ei-task-form" data-act="group-broadcast-form" data-id="${esc(g.id)}" style="margin-top:12px">
        <label class="fg wide"><span>群播消息</span>
          <textarea name="text" rows="4" placeholder="消息格式不能为空，且不能超过 2000 字">【演示群播】本机记账，避免同一批人收到一模一样的消息被平台判成群发。</textarea></label>
        <div class="muted" style="margin:0 0 8px">${what === '勾选实招岗' ? '勾选时播所选实招岗；未勾选时播属主名下全部实招岗。同一岗几天内不重播' : '属主名下全部实招岗 · 同一岗几天内不重播'} · 演示记 ${(cfg.postCount || 0)} 个实招岗 · ${(cfg.pendingBroadcast || 0)} 个未播
          ${!(cfg.postCount || 0) ? ' · <span class="tag warn">没有可播的岗</span>' : ''}
          · ${g.lastBroadcastAt ? ('上次播报 ' + hhmm(g.lastBroadcastAt)) : '没播：还没播过'}
          ${g.todayBroadcasts ? ` · 天内已播 ${g.todayBroadcasts}` : ''}</div>
        <div class="muted" style="margin:0 0 8px">${mode === 'schedule' ? (cfg.schedStatus === 'sending' ? '发送中 · 下次执行待定' : (cfg.schedStatus === 'waiting' ? '到点了，等下一轮 · 下次执行待定' : '等待条件 · 到点了，等下一轮 · 下次播报待定')) : '不定时，只手动播'}
          ${cfg.jobStatusFail ? ' · <span class="tag warn">后端尚未提供岗位招聘状态，请更新后端后重试</span>' : ''}</div>
        <div class="note" style="margin:0 0 8px"><b>卡片落款 · 怎么播</b>
          <div class="muted" style="margin-top:4px">仅示意排版，实际内容以生成的岗位卡片为准。待补姓名可用示例姓名。用默认落款。想了解细节的直接私聊我。</div>
          <pre class="pc-code" style="white-space:pre-wrap;margin-top:6px;font-size:12px">【岗位卡片示意】包装工 · 龙华
薪酬面议 · 卡片落款：演示助手
想了解细节的直接私聊我</pre></div>
        <div class="muted" style="margin:0 0 8px">一客户一号：往群里说话的就是这个号。不在下拉里的，运营登记设备时可见。</div>
        <div class="fg wide"><button class="btn sm primary" type="submit">立刻播一张</button>
          ${mode === 'schedule' ? `<button class="btn sm ghost" type="button" data-act="group-schedule" data-id="${esc(g.id)}">定时群播</button>` : ''}
          <button class="btn sm ghost" type="button" data-act="group-view-msg" data-id="${esc(g.id)}">查看消息</button>
          <button class="btn sm ghost" type="button" data-act="group-view-help">查看说明</button></div>
      </form>
      <div class="note" style="margin-top:12px"><b>接话规则 / 接入信息</b>
        <div class="muted" style="margin-top:6px">某群友，或群友提问后，秒内顾问接话，机器人对那位让位（演示）。助手号必选，群播与接话都走它；助手它照答；顾问引用后接管。登记后不可改；换号请移出后重新加群。目录暂不可用时请用本页说明。只在左边列表里显示，方便认。</div></div>`;
  return `<div class="modal-mask" data-act="group-close"><div class="modal wide" data-stop>
    <header><h3>${esc(g.name || '群详情')}</h3>
      <button class="linkbtn" data-act="group-close" style="margin-right:8px">收起详情</button>
      <button class="x" data-act="group-close">×</button></header>
    <div class="body">
      <div class="muted" style="margin-bottom:10px">${isReport ? '报备群 · 编辑报备方式后请先保存' : '托管群 · 立刻播一张只记账不真发'} · ${esc(g.note || '')}${cfg.enabled === false ? ' · <span class="tag warn">未保存/已关闭报备</span>' : ''}</div>
      ${isReport ? reportBody : hostBody}
      <div class="section" style="margin-top:14px;border:none;box-shadow:none"><header><h3>待运行任务 · ${tasks.length}</h3></header>
        <div class="body"><table class="table"><thead><tr><th>时间</th><th>类型</th><th>内容</th></tr></thead>
        <tbody>${tasks.length ? tasks.map((t) => `<tr>
          <td class="muted">${esc((t.at || '').slice(0, 16).replace('T', ' '))}</td>
          <td>${esc(t.type || '—')}${t.paused ? ' <span class="tag warn">定时群播已关</span>' : ''}${t.intervalMin ? ` · 间隔 ${t.intervalMin} 分` : ''}</td>
          <td>${esc((t.text || t.cron || '').slice(0, 48))}
            ${t.type === 'schedule' ? `<button class="btn sm ghost" data-act="group-task-pause" data-id="${esc(t.id)}" data-paused="${t.paused ? '0' : '1'}">${t.paused ? '恢复发送' : '暂停发送'}</button>` : ''}
            <button class="btn sm ghost" data-act="group-task-cancel" data-id="${esc(t.id)}" data-gid="${esc(g.id)}" style="margin-left:8px">取消任务</button></td>
        </tr>`).join('') : '<tr><td colspan="3" class="empty">暂无待运行任务</td></tr>'}</tbody></table></div></div>
      <div class="section" style="margin-top:10px;border:none;box-shadow:none"><header><h3>本群历史 · ${hist.length}</h3></header>
        <div class="body"><table class="table"><thead><tr><th>时间</th><th>类型</th><th>结果</th></tr></thead>
        <tbody>${hist.length ? hist.map((h) => `<tr>
          <td class="muted">${esc((h.at || '').slice(0, 16).replace('T', ' '))}</td>
          <td>${esc(h.type || '—')}${h.paused || h.stopped ? ' · 已停止' : ''}${h.retrying ? ' · 正在安排重试' : ''}</td>
          <td><span class="tag">${esc(h.reason || h.job_number || (h.type === 'broadcast' ? '已发一张岗位卡' : 'ok'))}</span></td>
        </tr>`).join('') : `<tr><td colspan="3" class="empty">${isReport ? '暂无报备记录' : '还没有本群记录'} · 暂未找到可核验记录</td></tr>`}</tbody></table></div></div>
    </div>
    <footer><button class="btn ghost" data-act="group-close">关闭</button></footer>
  </div></div>`;
}

/* §1.1.19 wave-2：私域导航 / 总览 / 岗位导入 / 外部导入向导 / 微信号额度 */
function renderPrivateNav(active) {
  const items = [
    ['private-overview', '私域总览'],
    ['external-import', '外部导入'],
    ['private-positions', '私域岗位'],
    ['wx-accounts', '托管微信号'],
    ['private-chat', '私域聊天'],
    ['groups', '群运营'],
  ];
  return `<nav class="priv-nav" aria-label="私域导航 · 外部导入导航">${items.map(([k, l]) =>
    `<a class="priv-nav-a ${active === k ? 'on' : ''}" href="#/${k}">${l}</a>`).join('')}</nav>`;
}
function renderPrivateOverview() {
  const d = S.privateOverview;
  if (!d) return `<div class="main"><div class="empty-state"><span class="spin"></span>加载中…</div></div>`;
  const st = d.stats || {};
  const pending = d.platform_pending || [];
  const devices = d.needs_human_by_device || [];
  return `<div class="main">
    <div class="page-head"><div><h1>私域工作区</h1><div class="sub">${esc(d.tip || '')}</div></div>
      <div class="right"><span class="wxslot demo">演示</span></div></div>
    <div class="page-body">
      ${renderPrivateNav('private-overview')}
      <div class="priv-stats">
        <div class="priv-stat"><b>${st.pendingFriends || 0}</b><span>加友待发</span></div>
        <div class="priv-stat"><b>${st.tasks || 0}</b><span>导入任务 · ${st.tasks || 0} 个任务</span></div>
        <div class="priv-stat"><b>${st.privatePositions || 0}</b><span>私域岗位 · ${st.privatePositions || 0} 个私域岗</span></div>
        <div class="priv-stat"><b>${st.wxAccounts || 0}</b><span>托管微信号</span></div>
      </div>
      <div class="section"><header><h3>平台加友队列 · ${pending.length}</h3>
        <div class="right"><a class="btn sm ghost" href="#/external-import">去外部导入</a></div></header>
        <div class="body">
          <table class="table"><thead><tr><th>姓名</th><th>手机</th><th>微信</th><th>标签</th><th>状态</th></tr></thead>
          <tbody>${pending.length ? pending.map((x) => `<tr>
            <td><b>${esc(x.name)}</b></td><td>${esc(x.phone || '—')}</td><td>${esc(x.wechat || '—')}</td>
            <td>${esc(x.tag || '—')}</td><td><span class="tag">${esc(x.status || '')}</span></td>
          </tr>`).join('') : '<tr><td colspan="5" class="empty">暂无待发加友。可从「外部导入」上传名单。</td></tr>'}</tbody></table>
        </div></div>
      <div class="section"><header><h3>按设备待人工</h3>
        <div class="right"><a class="btn sm ghost" href="#/wx-accounts">托管微信号</a></div></header>
        <div class="body">${devices.map((x) => `<div class="gcard">
          <div class="gtop"><div><b>${esc(x.alias || x.account)}</b>
            <span class="tag ${x.status === 'demo' ? 'warn' : ''}" style="margin-left:8px">${esc(x.status === 'demo' ? '演示号' : (x.status || ''))}</span></div>
            <div class="muted">待人工约 ${x.pending || 0} · 今日 ${x.todaySent || 0}/${x.todayCap || 0} · ${esc(x.window || '—')}</div>
          </div></div>`).join('') || '<div class="empty-state">暂无设备</div>'}
        </div></div>
    </div></div>`;
}
function renderPrivateChat() {
  const raw = (S.privateChat && S.privateChat.list) || [];
  const q = ((S.privateChat && S.privateChat.q) || '').trim().toLowerCase();
  const onlyUnread = !!(S.privateChat && S.privateChat.onlyUnread);
  let list = raw;
  if (onlyUnread) list = list.filter((x) => (x.unread || 0) > 0);
  if (q) list = list.filter((x) => [x.name, x.wechat, x.platformLabel, x.positionTitle, x.lastMsg && x.lastMsg.text]
    .some((s) => s && String(s).toLowerCase().includes(q)));
  const unreadN = raw.reduce((n, x) => n + ((x.unread || 0) > 0 ? 1 : 0), 0);
  const selId = (S.privateChat && S.privateChat.sel) || '';
  const th = (S.privateChat && S.privateChat.thread) || null;
  const cand = th && th.candidate;
  const msgs = (th && th.messages) || [];
  const rows = list.slice(0, 60).map((x) => `<div class="wx-roww ${selId === x.id ? 'active' : ''}" data-act="pc-open" data-id="${esc(x.id)}" style="cursor:pointer">
    <span class="wx-ava">${esc(String(x.name || '?').slice(0, 1))}</span>
    <div class="wx-main">
      <div class="wx-r1"><span class="wx-name">${esc(x.name)}</span>
        <span class="wx-time">${x.lastMsg ? esc(dayLabel(x.lastMsg.at)) : ''}</span></div>
      <div class="wx-pre">${esc((x.lastMsg && x.lastMsg.text) || '暂无消息')}</div>
      <div class="wx-meta">${esc(x.platformLabel || '')}${x.positionTitle ? ' · ' + esc(x.positionTitle) : ''} · ${x.aiOn === false ? 'AI 关' : 'AI 开'}</div>
    </div>
    ${x.unread ? `<span class="wx-badge">${x.unread}</span>` : ''}
  </div>`).join('');
  const pane = cand ? `<div class="wx-pane">
    <div class="wx-h1"><b>${esc(cand.name || '')}</b>
      <span class="wx-tag tan" style="margin-left:8px">${esc(cand.positionTitle || '未关联')}</span>
      <span class="muted" style="margin-left:8px">微信 ${esc(cand.wechat || '—')}</span></div>
    <div class="wx-thread chat" data-scroll="pc-thread">
      ${msgs.length ? msgs.map((m) => {
        const right = m.role !== 'candidate';
        return `<div class="row ${right ? 'right' : 'left'}"><div class="msg-meta"><div class="bubble">${esc(m.text)}</div>
          <div class="msg-time">${esc(dayLabel(m.at))}</div></div></div>`;
      }).join('') : '<div class="muted" style="padding:18px">这个会话还没有聊天记录。</div>'}
    </div>
    <div class="wx-compose"><input id="pc-input" placeholder="输入消息，Enter 发送（本机演示）" />
      <button class="btn primary sm" data-act="pc-send" data-id="${esc(cand.id)}">发送</button>
      <a class="btn sm ghost" href="#/wechat">完整微信页</a></div>
  </div>` : `<div class="wx-pane empty"><div class="wx-empty">
    <div class="wx-empty-t">${list.length ? '从左边选一个人开始聊' : '暂无私域会话'}</div>
    <div class="wx-empty-s">${list.length ? '右侧展示本机微信会话线程；不另开真通道。' : '接上 wx-line-agent 或走「微信」页外部接入后会出现在这里。'}</div>
    <div style="margin-top:12px"><a class="btn sm ghost" href="#/wechat">去微信页</a></div>
  </div></div>`;
  return `<div class="main">
    <div class="page-head"><div><h1>私域聊天</h1><div class="sub">对齐招乎私域聊天：左列表 + 右线程，复用 /api/wechat/thread，本机演示不真发。</div></div>
      <div class="right"><span class="wxslot demo">演示</span></div></div>
    <div class="page-body">
      ${renderPrivateNav('private-chat')}
      <div class="wx-page" style="margin-top:8px">
        <div class="wx-side"><div class="wx-side-top">
          <label class="wx-search"><input id="pc-q" placeholder="搜昵称 / 姓名 / 微信号" value="${esc((S.privateChat && S.privateChat.q) || '')}" /></label>
          <div class="wx-filter"><span class="muted">未读 ${unreadN} · 共 ${raw.length} 个</span>
            <button class="wx-onlybtn ${onlyUnread ? 'on' : ''}" data-act="pc-unread">只看未读</button></div>
        </div><div class="wx-rows" data-scroll="pc-list">${rows || '<div class="muted" style="padding:16px">' + ((q || onlyUnread) ? '没有符合条件的会话' : '暂无会话') + '</div>'}</div></div>
        ${pane}
      </div>
    </div></div>`;
}

function ppGroupSelect(name, selected) {
  const opts = (S.privatePos && S.privatePos.locationGroupOptions) || [];
  return `<select name="${esc(name)}" title="招聘地址组">
    <option value="">招聘地址组（可选）</option>
    ${opts.map((g) => `<option value="${esc(g)}" ${selected === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
  </select>`;
}
function renderPrivatePositions() {
  const d = S.privatePos;
  if (!d) return `<div class="main"><div class="empty-state"><span class="spin"></span>加载中…</div></div>`;
  const edit = candState.ppEdit || null;
  const rows = (d.list || []).map((x) => `<tr data-act="pp-edit" data-id="${esc(x.id)}" style="cursor:pointer">
    <td><b>${esc(x.place)}</b><div class="muted">${esc(x.city || '')}${x.region ? ' · ' + esc(x.region) : ''}</div></td>
    <td>${esc(x.title || '—')}</td>
    <td>${esc(x.salary || '—')}</td>
    <td class="muted">${esc(x.addrGroup || '—')}</td>
    <td><span class="tag ${x.status === '停招' ? 'warn' : ''}">${esc(x.status || '在招')}</span></td>
    <td class="muted">${esc(x.note || '')}${x.contact ? ' · ' + esc(x.contact) : ''}</td>
  </tr>`).join('');
  const editBox = edit ? `<div class="section" style="margin-bottom:12px"><header><h3>编辑私域岗位</h3>
    <div class="right"><button class="btn sm ghost" data-act="pp-edit-cancel">取消</button></div></header>
    <div class="body"><form class="pp-form" data-act="pp-save" data-id="${esc(edit.id)}">
      <input name="place" value="${esc(edit.place || '')}" placeholder="地点名称（必填）" required>
      <input name="city" value="${esc(edit.city || '')}" placeholder="城市">
      <input name="region" value="${esc(edit.region || '')}" placeholder="区域">
      <input name="title" value="${esc(edit.title || '')}" placeholder="岗位">
      <input name="salary" value="${esc(edit.salary || '')}" placeholder="薪酬说明 / 薪酬计算方式">
      ${ppGroupSelect('addrGroup', edit.addrGroup || '')}
      <input name="address" value="${esc(edit.address || '')}" placeholder="详细地址（面试地点不填就按工作地址）">
      <input name="contact" value="${esc(edit.contact || '')}" placeholder="面试联系">
      <select name="status"><option value="在招" ${edit.status !== '停招' ? 'selected' : ''}>在招</option>
        <option value="停招" ${edit.status === '停招' ? 'selected' : ''}>停招</option></select>
      <input name="note" value="${esc(edit.note || '')}" placeholder="备注">
      <button class="btn sm primary" type="submit">保存</button>
    </form></div></div>` : '';
  return `<div class="main">
    <div class="page-head"><div><h1>私域岗位</h1><div class="sub">${esc(d.tip || '')}</div></div>
      <div class="right"><span class="wxslot demo">演示</span>
        <a class="btn sm ghost" href="/api/private-positions/template" download>下载导入模版</a>
        <label class="btn sm ghost" style="cursor:pointer">上传 CSV<input type="file" accept=".csv,text/csv" data-act-file="pp-import" hidden></label>
      </div></div>
    <div class="page-body">
      ${renderPrivateNav('private-positions')}
      ${editBox}
      <div class="section"><header><h3>本机列表 · ${d.total || 0} 个 · 在招 ${d.hiring || 0}</h3>
        <div class="right"><a class="btn sm ghost" href="#/knowledge">知识库地址组</a></div></header>
      <div class="body">
        <form class="pp-form" data-act="pp-add">
          <input name="place" placeholder="地点名称（必填）" required>
          <input name="city" placeholder="城市">
          <input name="region" placeholder="区域">
          <input name="title" placeholder="岗位：普工">
          <input name="salary" placeholder="薪酬说明 / 薪酬计算方式">
          ${ppGroupSelect('addrGroup', '')}
          <input name="address" placeholder="详细地址（面试地点不填就按工作地址）">
          <input name="contact" placeholder="面试联系">
          <button class="btn sm primary" type="submit">新增</button>
        </form>
        <details style="margin:0 0 12px"><summary class="linkbtn" style="cursor:pointer">怎么填 · 填写说明和示例</summary>
          <div class="muted" style="margin-top:8px;line-height:1.7;max-width:720px">
            <div>地点名称必填，地点名称为空的行会跳过。新岗位至少填写地点名称；岗位不写就用地点名称。招聘信息：第一行写「岗位：普工」，岗位名称就是「普工」；不写就用地点名称。下面可以接着写工资、班次、吃住、年龄要求等。</div>
            <div>详细地址或招聘地址组其中一项。使用招聘地址组时，面试地点和联系人按站点。使用详细地址时，面试联系人和面试联系电话会发给约面候选。面试地点不填就按工作地址。</div>
            <div>招聘地址组选填，填写「招聘地址」里可使用的完整组名。能唯一匹配时绑定，留空会保留原组。原详细地址，只填新增的招聘地址组列。</div>
            <div>是否在招：填「停招」的导入后是停招状态；空着或填「在招」都算在招。薪酬计算方式可写在薪酬说明里（如两班倒，月综合6000-7000；小时，次月10号发）。</div>
            <div>同一个账号改完表格可以再导入一次：分组、地点名称、城市、区域、详细地址都可改；没变的行会更新原来的岗位，不会重复建。给旧岗位补绑地址组时，保留原组。</div>
            <div>只填第一张表「私域岗位」，一行一个岗位；这张「填写说明」页 /「明和示例」不会被导入。照着第一张表的列填。请填写同一个人的姓名和电话。示例可参考：岗位：分拣员 / 杭州·盒马配送 / 杭州盒马配送员；苏州组·吴中区纬四路5号；相城区凤玉路12号；莱博科技 / 威普电子；备注如老客户，优先推 / 不包住，有住房补贴；联系人李四。</div>
          </div></details>
        <p class="muted" style="margin:0 0 12px">招聘地址组来自知识库分组。CSV 按「地点+城市+区域」upsert；点一行可编辑。</p>
        <table class="table"><thead><tr><th>地点</th><th>岗位</th><th>薪酬</th><th>地址组</th><th>状态</th><th>备注</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" class="empty">还没有私域岗位。先下载模版填几行再上传。</td></tr>'}</tbody></table>
      </div></div>
    </div></div>`;
}
function renderExternalImport() {
  const d = S.extImport;
  if (!d || candState.eiLoading) {
    return `<div class="main"><div class="empty-state"><span class="spin"></span>正在读取执行微信… 正在读取微信助手和岗位设置… 正在核对表格… 正在核对接收号额度… 正在核对所选微信的申请记录… 正在加载档案… 正在创建任务… 正在导出名单… 正在更新任务… 正在保存标签… 正在转交… 正在暂停添加… 正在恢复添加…</div></div>`;
  }
  const cap = d.capability || { enabled: !!d.demo, demo: !!d.demo };
  const step = Number(candState.eiStep || 1);
  const STEPS = [[1, '日期与文件'], [2, '执行设置'], [3, '确认'], [4, '任务列表']];
  const stepHint = '创建步骤：日期与文件 → 执行设置 → 确认 → 任务列表';
  const posOpts = (d.privatePositions || []).map((p) =>
    `<option value="${esc(p.id)}">${esc(p.place)}${p.title ? ' · ' + esc(p.title) : ''}</option>`).join('');
  const wxOpts = (d.wxAccounts || []).map((w) => {
    const remain = Math.max(0, (w.todayCap || 0) - (w.todaySent || 0));
    const recv = remain > 0 ? '可接收' : '已满';
    return `<option value="${esc(w.id)}">${esc(w.alias || w.account)} · ${recv}（${w.todaySent || 0}/${w.todayCap || 0}）</option>`;
  }).join('');
  const batchOpts = (() => {
    const titles = [...new Set((d.tasks || []).map((t) => t.batch || t.title).filter(Boolean))];
    if (!titles.length) return '';
    return titles.map((b) => `<option value="${esc(b)}" ${candState.eiBatch === b ? 'selected' : ''}>${esc(b)}</option>`).join('');
  })();
  const posLabel = (id) => {
    const p = (d.privatePositions || []).find((x) => x.id === id);
    return p ? ((p.place || '') + (p.title ? ' · ' + p.title : '')) : (id || '—');
  };
  const q = d.quota || {};
  const exhausted = (q.remain || 0) <= 0 && (q.todayCap || 0) > 0;
  if (!cap.demo && !cap.enabled) {
    return `<div class="main">
      <div class="page-head"><div><h1>外部导入</h1><div class="sub">对齐招乎 1.1.19 ExternalImport</div></div>
        <div class="right"><span class="wxslot demo">未开通</span></div></div>
      <div class="page-body">${renderPrivateNav('external-import')}
        <div class="section"><header><h3>当前账号未开通外部导入。</h3></header>
          <div class="body"><div class="empty-state" style="padding:28px 0">
            <b>未开通此功能或无访问权限 · 当前账号未开通外部导入。</b>
            <div class="muted" style="margin-top:8px;max-width:560px;line-height:20px">${esc(cap.reason || '请联系运营开通；也可开启本机演示台账。')}</div>
            <div style="margin-top:12px"><button class="btn sm primary" data-act="ei-demo-on">开启本机演示台账</button></div>
          </div></div></div>
      </div></div>`;
  }
  const stepNav = `<div class="muted" style="margin:0 0 8px">${stepHint}</div>
    <div class="priv-tabs">${STEPS.map(([k, l]) =>
    `<button class="ptab ${step === k ? 'active' : ''}" data-act="ei-step" data-step="${k}">${k}. ${l}</button>`).join('')}
    <button class="btn sm ghost" style="margin-left:auto" data-act="ei-demo-off">关闭演示</button></div>`;
  let body = '';
  if (step === 1) {
    const listF = (d.list || []).filter((x) => {
      if (!candState.eiBatch) return true;
      return String(x.batch || x.tag || '') === String(candState.eiBatch);
    });
    const rows = listF.map((x) => `<tr>
      <td><b>${esc(x.name)}</b></td><td>${esc(x.phone || '—')}</td><td>${esc(x.wechat || '—')}</td>
      <td>${esc(x.tag || '—')}</td><td class="muted">${esc(x.deviceNote || '—')}</td>
      <td class="muted">${esc(posLabel(x.privatePosId))}</td>
      <td><span class="tag">${esc(x.status === '待发' ? '待发送' : (x.status || '待发送'))}</span></td></tr>`).join('');
    const eiExportQ = candState.eiQ ? ('?q=' + encodeURIComponent(candState.eiQ)) : '';
    body = `<div class="section"><header><h3>① 表格与日期 · 名单 ${d.total || 0} · 待发 ${d.pending || 0} · 当前待发</h3>
      <div class="right">
        <a class="btn sm ghost" href="/api/external-import/template" download>下载固定模板</a>
        <a class="btn sm ghost" id="ei-export-link" href="/api/external-import/export${eiExportQ}" download>导出当前筛选</a>
        <a class="btn sm ghost" href="/api/external-import/export${eiExportQ}" download>导出结果</a>
        <label class="btn sm ghost" style="cursor:pointer">选择表格 / 上传表格 / 上传名单表格 / 更换表格<input type="file" accept=".csv,text/csv" data-act-file="ei-import" hidden></label>
      </div></header>
      <div class="body">
        <p class="muted" style="margin:0 0 10px">外部导入名单 · 协议托管演示。姓名必填，手机号和微信号至少填一项。表内真实姓名或姓均可。多个标签用逗号分隔 · 整批加标签。按勾选顺序拼接非空字段，最多 8 项；每行一条。本机只记账，不发起真实好友申请。档案编号演示：${esc((d.list && d.list[0] && d.list[0].id) || '当前没有可用的档案编号')} · 档案姓名 ${esc((d.list && d.list[0] && d.list[0].name) || '档案暂不可用')} · 来源可转 · 企微通道演示关闭</p>
        <div class="muted" style="margin:0 0 8px">当前后端支持按姓名、电话和任务搜索；标签搜索需更新后端。 · ${(d.pending || 0)} 条待发记录</div>
        <div style="margin:0 0 10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input id="ei-q" placeholder="搜索名单 · 搜索姓名、手机号、微信号、标签或任务" value="${esc(candState.eiQ || '')}" style="flex:1;max-width:320px">
          <button class="btn sm ghost" data-act="ei-search">搜索</button>
          <select id="ei-batch" data-act="ei-batch" style="max-width:180px">
            <option value="">全部批次</option>
            ${batchOpts || '<option value="" disabled>批次选项暂时无法加载</option>'}
          </select>
          ${candState.eiQ || candState.eiBatch ? '<button class="btn sm ghost" data-act="ei-clear-q">返回全部名单</button>' : ''}
        </div>
        <div class="muted" style="margin:0 0 8px">名单来源 · 名单明细 · 分配待发名单（演示本机记账）</div>
        <form class="pp-form" data-act="ei-add">
          <input name="name" placeholder="姓名（必填）" required>
          <input name="phone" placeholder="手机号"><input name="wechat" placeholder="微信号">
          <input name="tag" placeholder="个人标签 / 标签">
          <input name="deviceNote" placeholder="拟设备注（演示）">
          <select name="privatePosId"><option value="">报名岗位（可选）</option>${posOpts}</select>
          <button class="btn sm primary" type="submit">加入待发</button>
          <button class="btn sm ghost" type="submit">继续添加</button>
        </form>
        <table class="table" style="margin-top:12px"><thead><tr><th>姓名</th><th>手机</th><th>微信</th><th>标签</th><th>拟设备注</th><th>私域岗</th><th>状态</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7" class="empty">${candState.eiQ || candState.eiBatch ? '没有符合条件的名单' : '还没有导入记录。先下载固定模板再上传。'}</td></tr>`}</tbody></table>
        <div class="row-end mt8">
          <button class="btn sm ghost" data-act="ei-check-result">核对结果</button>
          <button class="btn sm primary" data-act="ei-step" data-step="2">下一步：执行设置 · 分配待发名单</button></div>
      </div></div>`;
  } else if (step === 2) {
    const offlineWx = (d.wxAccounts || []).filter((w) => w.status === 'offline' || w.online === false).length;
    body = `<div class="section"><header><h3>② 执行设置 · 每日执行设置 · 新建任务 · 执行与通过后处理</h3><div class="right muted">待发 ${d.pending || 0} 人 · 已有待发 · 今日统计与当前额度 · ${(d.tasks || []).length} 个任务 · ${(d.privatePositions || []).length} 个私域岗</div></header>
      <div class="body">
        ${!(d.wxAccounts || []).length ? '<div class="note warn" style="margin-bottom:10px">当前没有可使用的托管微信。暂无本人持有的托管微信 · 暂无托管微信号，请联系运营分配。新建任务需要本人持有托管微信。执行微信信息暂时无法读取 · 执行状态暂不可用。请先到「托管微信号」加号或开启演示。<a class="linkbtn" href="#/wx-accounts">微信账号设置 · 执行微信与账号设置</a></div>' : ''}
        ${offlineWx ? `<div class="note warn" style="margin-bottom:10px">微信离线 · ${offlineWx} 个号 · 在线状态待确认 · 状态未知 · 微信在线状态暂时无法核实。微信助手或岗位设置暂时无法读取。执行微信信息暂时无法读取。</div>` : ''}
        ${(d.wxAccounts || []).length === 1 ? '<div class="muted" style="margin-bottom:10px">没有其他本人持有的微信。只用上面这一条接收微信。选择本人持有的微信 / 选用微信 · 原执行微信可改。</div>' : ''}
        ${!(d.privatePositions || []).length ? '<div class="muted" style="margin-bottom:10px">暂无承接岗位</div>' : ''}
        <form class="ei-task-form" data-act="ei-task">
          <label class="fg"><span>任务名称</span><input name="title" placeholder="例如：龙华包装工加友 · 新建任务" required></label>
          <label class="fg"><span>接收微信 / 执行微信 · 选择本人持有的微信 · 执行状态</span>
            <select name="wxAccountId">
              <option value="__all__">全部执行微信</option>
              ${wxOpts || '<option value="">当前没有可使用的托管微信 · 未设上限 · 状态未知</option>'}
            </select></label>
          <label class="fg"><span>托管电脑 / 拟设备注</span><input name="deviceNote" placeholder="拟设备注（演示，可空）"></label>
          <label class="fg"><span>报名岗位 · 主推</span><select name="privatePosId"><option value="">不绑定</option>${posOpts}</select></label>
          <label class="fg"><span>每号每日上限 · 每日设置 · 新接收计划每日上限</span><input name="dailyCap" type="number" min="1" max="100" value="20" placeholder="未设上限"></label>
          <label class="fg"><span>发送间隔（分钟）</span><input name="intervalMin" type="number" min="1" max="120" value="3"></label>
          <div class="muted" style="margin:0 0 8px">每个微信都需要填写正整数每日上限和分钟的间隔。按分钟的间隔排队；上限和可接收额度看托管号。小时已用 / 小时剩余 / 小时好友申请见托管号。岗位助手 / 会话助手：本机只记账。表格再导入时会保留已有人工备注。追加标签可在名单步整批加。</div>
          <label class="fg wide"><span>好友申请话术 · 新接收计划申请话术 · 自定义申请话术</span><textarea name="applyScript" rows="2" maxlength="200">你好，看了你的简历，方便加个微信详聊岗位吗？</textarea></label>
          <label class="fg wide"><span>通过后的首句招呼语</span><textarea name="firstMsg" rows="2" maxlength="200">已通过，这是岗位说明，有空看看。</textarea></label>
          <div class="muted" style="margin:0 0 8px">每条申请话术最多 200 字；条即可，最多 200。请选择执行微信和通过后处理方式。请填写有效的每日上限和间隔。微信在线状态暂时无法核实 · 未定岗助手时仅记账。问题说明：额度读不到时提示无法读取可转条数和接收号额度，请重试。</div>
          <div class="fg wide"><button class="btn sm primary" type="submit">确认创建</button>
            <button class="btn sm ghost" type="submit" name="confirmTask" value="1">确认创建任务</button>
            <button class="btn sm ghost" type="button" data-act="ei-step" data-step="1">上一步</button></div>
        </form>
      </div></div>`;
  } else if (step === 3) {
    const last = (d.tasks || [])[0];
    const wxN = (d.wxAccounts || []).length;
    body = `<div class="section"><header><h3>③ 确认</h3><div class="right muted">在线状态和剩余额度估算 · ${wxN} 个执行微信</div></header>
      <div class="body">
        ${exhausted ? '<div class="note warn" style="margin-bottom:10px">今天加友额度用尽了</div>' : ''}
        ${!wxN ? '<div class="note warn" style="margin-bottom:10px">今日暂无执行微信记录 / 当前没有可使用的托管微信</div>' : ''}
        <div class="priv-stats">
          <div class="priv-stat"><b>${q.todaySent || 0}</b><span>今日已用</span></div>
          <div class="priv-stat"><b>${q.todayCap || 0}</b><span>今日上限</span></div>
          <div class="priv-stat"><b>${q.remain || 0}</b><span>剩余</span></div>
          <div class="priv-stat"><b>${d.pending || 0}</b><span>待发</span></div>
          <div class="priv-stat"><b>${q.todayPass || 0}</b><span>今日通过</span></div>
        </div>
        ${last ? `<div class="note" style="margin:12px 0">最近任务「${esc(last.title)}」· ${esc(last.status)} · ${last.done || 0}/${last.total || 0}
          <div class="muted" style="margin-top:6px">间隔 ${last.intervalMin || '—'} 分 · 日上限 ${last.dailyCap || '—'}</div>
          <div class="muted" style="margin-top:6px">好友备注预览：${esc((last.title || '岗位').slice(0, 12))}·姓名 · 本机只记账，等待确认微信会话</div></div>`
          : '<div class="muted" style="margin:12px 0">还没有任务。请先在「执行设置」创建演示任务。</div>'}
        <div class="note" style="margin:12px 0">今日简报 · 今日汇总：已用 ${q.todaySent || 0} / 上限 ${q.todayCap || 0} · 账号上限 · 剩余 ${q.remain || 0} · 待发 ${d.pending || 0} · 运行中待发 ${d.pending || 0}
          <div class="muted" style="margin-top:6px">今日预计共 ${Math.min(d.pending || 0, q.remain || 0)} · 预计可发 ${Math.min(d.pending || 0, q.remain || 0)} · 预计还能发出 ${q.remain || 0} · 预计剩 ${q.remain || 0} · 今日申请通过率 ${q.todayCap ? Math.round(((q.todayPass || 0) / q.todayCap) * 100) : 0}% · 累计已发 ${q.todaySent || 0}</div>
          <div class="muted" style="margin-top:6px">按当前任务间隔、发送时段、在线状态和剩余额度估算。岗位助手待确认后再发。预览前请核对。</div></div>
        <div class="note" style="margin:12px 0">转交待发 · 转交待发送名单 · 转交条数 ${d.pending || 0}
          <div class="muted" style="margin-top:6px">确认转交后本机只记账；转交未确认，请刷新后核对名单。</div></div>
        <div class="row-end"><button class="btn sm ghost" data-act="ei-step" data-step="2">上一步</button>
          <button class="btn sm primary" data-act="ei-confirm-create">确认创建任务</button>
          <button class="btn sm ghost" data-act="ei-handoff">确认转交 · 转交待发</button>
          <button class="btn sm ghost" data-act="ei-step" data-step="4">进入任务列表</button></div>
      </div></div>`;
  } else {
    const eq = (candState.eiQ || '').trim().toLowerCase();
    const tasksF = (d.tasks || []).filter((t) => {
      if (candState.eiBatch && String(t.batch || t.title) !== String(candState.eiBatch)) return false;
      return !eq || [t.title, t.note, t.status, t.batch, t.deviceNote].some((s) => String(s || '').toLowerCase().includes(eq));
    });
    const taskRows = tasksF.map((t, i) => `<tr>
      <td><button class="linkbtn" data-act="ei-task-open" data-id="${esc(t.id)}"><b>${esc(t.title)}</b></button>
        <div class="muted">本批第 ${i + 1} · 原表第 ${i + 1} 行 · 原表行号 ${i + 1} · 原行 ${i + 1} · 任务序号 ${esc(t.id)} · ${esc(t.batch || '默认批次')} · ${esc(t.deviceNote || t.note || '')}</div>
        <div class="muted">任务日期 ${esc((t.createdAt || '').slice(0, 10) || '—')} · 任务今日剩余 ${Math.max(0, (t.total || 0) - (t.done || 0))} · 原表资料 / 原执行微信见明细</div></td>
      <td>任务进度 / 执行进度 ${t.done || 0}/${t.total || 0}</td>
      <td>${t.dailyCap || '—'} / ${t.intervalMin || '—'}分</td>
      <td><span class="tag">${esc(t.status || '执行状态')}</span>
        <button class="btn sm ghost" data-act="ei-task-open" data-id="${esc(t.id)}">查看</button>
        ${t.status === '演示完成' ? '' : `<button class="btn sm ghost" data-act="ei-task-tick" data-id="${esc(t.id)}">推进演示</button>
          <button class="btn sm ghost" data-act="ei-task-start" data-id="${esc(t.id)}">开始任务</button>
          <button class="btn sm ghost" data-act="ei-task-pause" data-id="${esc(t.id)}">暂停添加</button>
          <button class="btn sm ghost" data-act="ei-task-resume" data-id="${esc(t.id)}">恢复添加</button>`}</td>
    </tr>`).join('');
    const det = candState.eiTask;
    const detail = det ? `<div class="section" style="margin-top:12px"><header><h3>任务明细 · ${esc((det.item && det.item.title) || '')}</h3>
      <div class="right"><button class="btn sm ghost" data-act="ei-task-close">关闭</button></div></header>
      <div class="body">
        <div class="muted">执行状态 ${esc((det.item && det.item.status) || '状态未知')} · 任务进度 / 执行进度 ${(det.item && det.item.done) || 0}/${(det.item && det.item.total) || 0}
          · 微信 ${esc((det.wxAccount && (det.wxAccount.alias || '')) || '—')}
          · 私域岗 ${esc((det.privatePos && (det.privatePos.place || det.privatePos.title)) || '—')}${det.privatePos ? ' · 主推' : ''}
          · 实际开始 ${esc((det.item && det.item.startedAt) || (det.item && det.item.createdAt) || '—')}</div>
        <div class="muted" style="margin-top:6px">按原文件顺序分配 · 按当前任务间隔推进；本机只记账，不打开真实微信会话。全部运行中任务见列表。</div>
        <div style="margin:8px 0;display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn sm ghost" href="#/private-chat">打开任务会话</a>
          ${(det.privatePos && det.privatePos.id) ? `<a class="btn sm ghost" href="#/private-positions">查看岗位</a>` : `<a class="btn sm ghost" href="#/private-positions">查看岗位</a>`}
        </div>
        <div class="note" style="margin:10px 0"><b>好友备注预览</b>
          <pre class="pc-code" style="white-space:pre-wrap">${esc(((det.sample || [])[0] && (det.sample[0].name + '·' + ((det.item && det.item.title) || '岗位'))) || '姓名·岗位')}</pre>
          <b>实际申请话术</b><pre class="pc-code" style="white-space:pre-wrap">${esc((det.item && det.item.applyScript) || '')}</pre>
          <b>通过后首句 / 首句结果</b><pre class="pc-code" style="white-space:pre-wrap">${esc((det.item && det.item.firstMsg) || '')}</pre></div>
        <table class="table"><thead><tr><th>样本名单 / 档案姓名 / 用户资料</th><th>手机</th><th>微信</th><th>添加状态</th><th>所属任务</th><th>申请时间</th><th>通过时间</th></tr></thead>
        <tbody>${(det.sample || []).length ? det.sample.map((x) => `<tr><td>${esc(x.name || '未填写姓名')}${x.city ? ' · 现居 ' + esc(x.city) : ''}</td><td>${esc(x.phone || '—')}</td><td>${esc(x.wechat || '—')}</td><td>${esc(x.status === '待发' ? '待发送' : (x.status === '暂停' ? '已暂停添加' : (x.status || '')))}${x.note ? ' · 备注结果 ' + esc(x.note) : ''}${x.capHit ? ' · 已达任务日上限' : ''}</td><td class="muted">${esc((det.item && det.item.title) || '—')}</td><td class="muted">${esc((x.createdAt || det.item && det.item.createdAt || '').slice(0, 16).replace('T', ' ') || '未上报')}</td><td class="muted">${esc((x.passedAt || '').slice(0, 16).replace('T', ' ') || '—')}</td></tr>`).join('') : '<tr><td colspan="7" class="empty">暂无样本 · 档案暂不可用 · 当前不可查看 · 无可用字段</td></tr>'}</tbody></table>
      </div></div>` : '';
    const execLog = (d.tasks || []).slice(0, 8).map((t) => `<tr>
      <td class="muted">${esc((t.createdAt || t.at || '').slice(0, 16).replace('T', ' '))}</td>
      <td>${esc(t.title || '任务')}</td>
      <td><span class="tag">${esc(t.status || '')}</span></td>
      <td class="muted">${t.done || 0}/${t.total || 0} · 间隔 ${t.intervalMin || '—'} 分</td>
    </tr>`).join('');
    const eiExportQ4 = candState.eiQ ? ('?q=' + encodeURIComponent(candState.eiQ)) : '';
    body = `<div class="section"><header><h3>④ 任务列表 · ${tasksF.length}</h3>
      <div class="right"><input id="ei-q" placeholder="搜索任务 · 搜索任务或文件 · 搜索姓名、手机号或任务" value="${esc(candState.eiQ || '')}" style="width:220px;margin-right:8px">
        <button class="btn sm ghost" data-act="ei-search">搜索</button>
        <button class="btn sm ghost" data-act="ei-step" data-step="2">添加任务 · 新建任务</button>
        <select data-act="ei-batch" style="max-width:140px;margin-right:8px">
          <option value="">全部批次</option>
          ${batchOpts || '<option value="" disabled>批次选项暂时无法加载</option>'}
        </select>
        <a class="btn sm ghost" id="ei-export-link" href="/api/external-import/export${eiExportQ4}" download>导出当前筛选</a>
        <a class="btn sm ghost" href="#/wx-accounts">去调整额度</a></div></header>
      <div class="body">
        <table class="table"><thead><tr><th>任务</th><th>进度</th><th>上限/间隔</th><th>状态</th></tr></thead>
        <tbody>${taskRows || `<tr><td colspan="4" class="empty">${eq || candState.eiBatch ? '没有符合条件的任务' : '暂无导入任务 · 还没有任务。'}</td></tr>`}</tbody></table>
        ${detail}
        <div class="section" style="margin-top:14px;border:none;box-shadow:none"><header><h3>人才档案与导入记录 · ${(d.tasks || []).length}</h3></header>
          <div class="body"><table class="table"><thead><tr><th>时间</th><th>任务</th><th>状态</th><th>进度</th></tr></thead>
          <tbody>${execLog || '<tr><td colspan="4" class="empty">暂无导入与执行记录</td></tr>'}</tbody></table></div></div>
        <div class="row-end mt8">
          <button class="btn sm ghost" data-act="ei-step" data-step="1">回到名单</button>
          <button class="btn sm ghost" data-act="ei-step" data-step="4">返回任务列表</button>
          <button class="btn sm ghost" data-act="ei-handoff">确认转交 · 转交待发送名单</button>
          <button class="btn sm ghost" data-act="ei-tag-batch">追加标签 · 整批加标签</button></div>
      </div></div>`;
  }
  return `<div class="main">
    <div class="page-head"><div><h1>外部导入</h1><div class="sub">${esc(d.tip || '')}</div></div>
      <div class="right"><span class="wxslot demo">演示</span></div></div>
    <div class="page-body">${renderPrivateNav('external-import')}${stepNav}${body}</div></div>`;
}

function renderWxAccounts() {
  const d = S.wxAccounts;
  if (!d) return `<div class="main"><div class="empty-state"><span class="spin"></span>加载中…</div></div>`;
  const cards = (d.list || []).map((x) => {
    const posOpts = (d.privatePositions || []).map((p) =>
      `<option value="${esc(p.id)}" ${x.privatePosId === p.id ? 'selected' : ''}>${esc(p.place)}${p.title ? ' · ' + esc(p.title) : ''}</option>`).join('');
    const grpOpts = (d.locationGroupOptions || []).map((g) =>
      `<option value="${esc(g)}" ${x.defaultAddrGroup === g ? 'selected' : ''}>${esc(g)}</option>`).join('');
    return `<div class="gcard">
    <div class="gtop"><div><b>${esc(x.alias || x.account)}</b>
      <span class="tag ${x.status === 'demo' ? 'warn' : ''}" style="margin-left:8px">${esc(x.status === 'demo' ? '演示号' : (x.status || '未知'))}</span></div>
      <div class="muted">今日 ${x.todaySent || 0}/${x.todayCap || 0} · 间隔 ${x.intervalMin != null ? x.intervalMin : 3} 分 · 时段 ${esc(x.window || '—')}${x.privatePosLabel ? ' · 绑 ' + esc(x.privatePosLabel) : ''}</div></div>
    <form class="pp-form wx-cap-form" data-act="wx-cap" data-id="${esc(x.id)}">
      <input name="alias" value="${esc(x.alias || '')}" placeholder="别名">
      <input name="todayCap" type="number" min="0" max="200" value="${esc(String(x.todayCap || 0))}" placeholder="每日上限">
      <input name="intervalMin" type="number" min="1" max="120" value="${esc(String(x.intervalMin != null ? x.intervalMin : 3))}" placeholder="间隔分钟">
      <input name="window" value="${esc(x.window || '')}" placeholder="发送时段">
      <select name="privatePosId"><option value="">绑定私域岗（可选）</option>${posOpts}</select>
      <select name="defaultAddrGroup"><option value="">默认招聘地址组</option>${grpOpts}</select>
      <button class="btn sm primary" type="submit">保存</button>
    </form>
    <div class="gbot muted">间隔 ${x.intervalMin != null ? x.intervalMin : 3} 分钟 · ${esc(x.note || '')}${x.settingsOk === false ? ' · <span class="tag warn">本号设置暂不可用</span>' : ''}</div>
  </div>`;
  }).join('');
  return `<div class="main">
    <div class="page-head"><div><h1>托管微信号</h1><div class="sub">${esc(d.tip || '')}</div></div>
      <div class="right"><span class="wxslot demo">演示</span><a class="btn sm ghost" href="#/chat-settings">微信设置</a></div></div>
    <div class="page-body">
      ${renderPrivateNav('wx-accounts')}
      ${cards || '<div class="empty-state">暂无托管微信号，请联系运营分配 · 本号设置暂不可用 · <a class="linkbtn" href="#/chat-settings">微信账号设置</a></div>'}
    </div></div>`;
}

/* 微信会话从哪来：演示生成还是外部工具推进来的（§31）。真微信没有「让我拉」的接口，
   所以只做推送侧：接上之后这个页面上的会话就是真会话，没接的时候是演示数据。 */
function wxChanHTML(ch) {
  if (!ch) return '';
  const isReal = ch.mode === 'push';
  const open = !!candState.wechat.chanOpen;
  const bar = `<div class="plat-ch-bar" style="margin-bottom:10px">
    <span class="pc-src ${isReal ? 'on' : ''}">${isReal ? '外部接入（微信助手 / 导出记录推上来）' : '演示生成（本地模拟会话）'}</span>
    <span class="muted">${isReal ? (ch.lastPushAt ? '最近上报 ' + esc(ch.lastPushAt.slice(0, 16).replace('T', ' ')) + ' · 累计 ' + (ch.ingested || 0) + ' 条' : '还没收到过上报') : '没接外部会话：这里的聊天是演示数据'}</span>
    <button class="linkbtn" data-act="wxch-open">${open ? '收起接入设置' : '接入真会话'}</button>
  </div>`;
  if (!open) return bar;
  const sample = JSON.stringify(ch.sample || {}, null, 2);
  return bar + `<div class="section" style="margin-bottom:12px"><div class="body">
    <div class="pc-row"><label class="pc-k">会话来源</label>
      <div class="seg">
        <button class="${isReal ? '' : 'on'}" data-act="wxch-mode" data-v="demo">演示生成</button>
        <button class="${isReal ? 'on' : ''}" data-act="wxch-mode" data-v="push">外部接入</button>
      </div>
      <div class="pc-tip">真微信没有开放接口，只能由外部工具把消息推上来；演示生成是本机模拟的聊天。</div>
    </div>
    <div class="pc-row"><label class="pc-k">接入口令</label>
      <input class="input" id="wxch-token" placeholder="${esc(ch.tokenHint || '没设置')}" style="max-width:280px" />
      <div class="pc-tip">填了就要求上报带 <code>Authorization: Bearer 口令</code>；留空不校验（只适合本机自用）。</div>
    </div>
    <div class="pc-row"><label class="pc-k">上报地址</label>
      <div class="pc-code">POST ${esc(ch.ingestPath || '/api/wechat/ingest')}

${esc(sample)}</div>
      <div class="pc-tip">candidateId 优先；没有就按手机号后 6 位、再按姓名匹配。dir=in 是对方说的（会记未读），dir=out 是我方说的。<br>去重：给 <code>id</code>（或 <code>msgId</code>）同一条消息 id 只收一次；不给就按「此人 + 这一刻 + 这句话」判重，断线重推不会把未读数越推越高。<br>非文本消息给 <code>type: image / voice / video / file / emoji / location / link</code>，没写字也会记成「[图片]」这种占位，附件地址可放 <code>url</code>（我们不抓附件，只留位置）。</div>
    </div>
    <div class="pc-foot"><button class="btn primary sm" data-act="wxch-save">保存</button><span class="muted">已入库 ${ch.ingestedInDb || 0} 条外部会话</span></div>
  </div></div>`;
}

function renderWechat() {
  const w = candState.wechat;
  const data = w.list || { conversations: [], total: 0, unread: 0 };
  let rows = data.conversations || [];
  const q = (w.q || '').trim();
  if (w.onlyUnread) rows = rows.filter((x) => x.unread > 0);
  if (q) rows = rows.filter((x) => [x.name, x.positionTitle, x.platformLabel, x.wechat, x.lastMsg && x.lastMsg.text]
    .some((s) => s && String(s).toLowerCase().includes(q.toLowerCase())));

  // §54 会话列：照原版 #/contacts —— 深色账号小牌 + 「拥有」 + 右侧日期 / 第二行最后一句 / 第三行「关联状态 · AI 在聊」
  const row = (x) => {
    const lm = x.lastMsg;
    const preview = lm ? ((lm.role === 'candidate' ? '' : '我：') + esc((lm.text || '').slice(0, 60))) : '还没有微信消息';
    const meta = (x.positionTitle || '未关联') + ' · ' + (x.aiChatting ? 'AI 在聊' : 'AI 没在聊');
    return '<div class="wx-roww' + (w.sel === x.id ? ' active' : '') + '" data-act="wx-open" data-id="' + esc(x.id) + '" tabindex="0" role="button">'
      + '<span class="wx-ava">' + esc(String(x.name || '?').slice(0, 1)) + '</span>'
      + '<div class="wx-main">'
      + '<div class="wx-r1"><span class="wx-name">' + esc(x.name) + '</span>'
      + (x.owner ? '<b class="wx-own">拥有</b>' : '')
      + '<span class="wx-time">' + (lm ? esc(dayLabel(lm.at)) : '') + '</span></div>'
      + '<div class="wx-pre">' + preview + '</div>'
      + '<div class="wx-meta">' + esc(meta) + '</div>'
      + '</div>'
      + (x.unread > 0 ? '<span class="wx-badge">' + x.unread + '</span>' : '')
      + '</div>';
  };

  // 右窗格两行头：来源 / 岗位 / 绑定 / 是否求职者 → 第二行 微信 / 拥有 / 报备 / AI 托管
  const th = w.thread;
  const c = th && th.candidate;
  const me = (S.boot && S.boot.user && S.boot.user.name) || '本机';
  const msgs = (th && th.messages) || [];
  const pane = c ? '<div class="wx-pane">'
      + '<div class="wx-h1">'
      + '<span class="wx-src">来源：' + esc(c.owner || me) + '</span>'
      + '<span class="wx-tag tan">' + esc(c.positionTitle || '未关联') + '</span>'
      + '<input id="wx-bind-q" class="wx-bind" placeholder="搜姓名 / 手机号 / 微信号" />'
      + '<button class="btn sm ghost" data-act="wx-bind" data-id="' + esc(c.id) + '">绑定</button>'
      + '<span class="wx-hdiv"></span>'
      + '<button class="wx-chip' + (c.wxRole === 'seeker' ? ' on' : '') + '" data-act="wx-role" data-v="seeker" data-id="' + esc(c.id) + '">是求职者</button>'
      + '<button class="wx-chip' + (c.wxRole === 'not' ? ' on' : '') + '" data-act="wx-role" data-v="not" data-id="' + esc(c.id) + '">不是求职者</button>'
      + '</div>'
      + '<div class="wx-h3"><span class="wx-tag green">微信</span><span class="wx-own">拥有</span>'
      + '<span class="wx-bao" title="还没有报备状态，等平台侧接口">报备 · 暂无</span>'
      + '<span class="wx-ai-lab">AI 托管</span>'
      + '<span class="mini-switch' + (c.aiOn !== false ? ' on' : '') + '" data-act="wx-ai" data-v="' + (c.aiOn !== false ? '0' : '1') + '" data-id="' + esc(c.id) + '"><i></i></span></div>'
      + '<div class="wx-thread chat" data-scroll="wx-thread">'
      + (msgs.length ? msgs.map((m) => {
          const right = m.role !== 'candidate';
          return '<div class="row ' + (right ? 'right' : 'left') + '"><div class="msg-meta"><div class="bubble">' + esc(m.text) + '</div>'
            + '<div class="msg-time">' + esc(dayLabel(m.at)) + '</div></div></div>';
        }).join('') : '<div class="muted" style="padding:18px">这个会话还没有聊天记录。</div>')
      + '</div>'
      + '<div class="wx-compose"><input id="wx-input" placeholder="输入消息，Enter 发送" title="Enter 发送，Shift+Enter 换行" />'
      + '<button class="btn primary sm" data-act="wx-send" data-id="' + esc(c.id) + '">发送</button></div>'
    + '</div>' : '<div class="wx-pane empty">' + (
      (data.total || 0) === 0
        ? '<div class="wx-empty"><div class="wx-empty-ico">' + ICON.wechat + '</div>'
          + '<div class="wx-empty-t">还没有微信会话</div>'
          + '<div class="wx-empty-s">加上微信的人会出现在左边列表里；对方回过话，这里就能接着聊。</div></div>'
        : '<div class="wx-empty"><div class="wx-empty-ico">' + ICON.wechat + '</div>'
          + '<div class="wx-empty-t">从左边选一个人，开始聊</div>'
          + '<div class="wx-empty-s">选中后这里显示聊天记录；开了 AI 托管，机器人会替你接着回话。</div></div>'
    ) + '</div>';

  const ch = candState.wechat.chan;
  const isReal = ch && ch.mode === 'push';
  const note = '<div class="wx-note">'
    + '<span class="wx-note-tag">微信</span>'
    + '<div class="wx-note-main">'
    + '<div class="wx-note-l1">'
    + (isReal
      ? '<span>会话来自外部接入' + (ch.lastPushAt ? '（最近上报 ' + esc(ch.lastPushAt.slice(0, 16).replace('T', ' ')) + '）' : '') + '；同一页显示真消息。</span>'
      : '<span>本机这 ' + (data.total || 0) + ' 个会话是<b>演示数据</b>（本地模拟，没接真微信）。</span>'
        + '<button class="linkbtn" data-act="wx-chan-goto">接入真会话</button>')
    + '</div>'
    + '<div class="wx-note-l2">加上微信后的会话都在这里；「AI 在聊」表示对方回过话、机器人正在接着接待。</div>'
    + '</div></div>';
  return '<div class="main">' + note + '<div class="wx-page">'
    + '<div class="wx-side"><div class="wx-side-top">'
    + '<label class="wx-search"><input id="wx-q" placeholder="搜昵称 / 姓名 / 微信号" value="' + esc(w.q || '') + '" /></label>'
    + '<div class="wx-filter"><span class="muted">未读 ' + (data.unread || 0) + ' · 共 ' + (data.total || 0) + ' 个</span>'
    + '<button class="wx-onlybtn' + (w.onlyUnread ? ' on' : '') + '" data-act="wx-unread">只看未读</button></div>'
    + '</div><div class="wx-rows" data-scroll="wx-list">'
    + (rows.length ? rows.map(row).join('')
      // §86 #39：原版筛选无结果写「没有符合条件的会话」（18:20 实机取证）；零会话空态按既有实机记录写「还没有微信消息」
      : '<div class="wx-list-empty"><div class="wle-ico">' + ICON.wechat + '</div>'
        + '<div class="wle-t">' + ((q || w.onlyUnread) ? '没有符合条件的会话' : '还没有微信消息') + '</div>'
        + '<div class="wle-s">' + ((q || w.onlyUnread) ? '换个关键词，或关掉「只看未读」再看看。' : '加上微信的人会出现在这里。') + '</div></div>')
    + '</div></div>'
    + pane
    + '</div></div>';
}

function renderLeads() {
  const d = S.leads;
  if (!d) return '';
  const t = d.total || {};
  const groups = d.groups || [];
  const row = (p) => `
    <tr>
      <td class="nm">${esc(p.name)}</td>
      <td>${p.phone ? esc(p.phone) : '<span class="muted">—</span>'}</td>
      <td>${p.wechat
        ? `<span class="wx">${esc(p.wechat)}</span><button class="ic" data-act="leads-copy" data-text="${esc(p.wechat)}" title="复制微信号">${ICON.copy}</button>`
        : '<span class="muted">没有</span>'}</td>
      <td><span class="stage ${stageClass(p.stage)}">${esc(stageLabel(p))}</span></td>
      <td>${p.replied ? '<span class="tag ok">回过</span>' : '<span class="tag">还没回</span>'}</td>
      <td class="muted">${esc(p.owner || '')}</td>
    </tr>`;
  const card = (g) => {
    const can = g.on && !g.paused && g.left > 0;
    const why = g.paused ? '岗位暂停了，先恢复招聘' : (!g.on ? '这个岗位没开自动招人' : '今天招呼名额打满了，明天再来');
    const pct = g.cap ? Math.min(100, Math.round((g.used / g.cap) * 100)) : 0;
    return `
      <section class="lead-card">
        <div class="lc-head">
          <div>
            <div class="lc-title">${esc(g.title)}</div>
            <div class="lc-sub">${(g.platforms || []).map((x) => `<span class="plat">${esc(x)}</span>`).join('')}
              今天从平台拉回 <b>${g.fetched}</b> 条 · 今日招呼 ${g.used}/${g.cap}</div>
          </div>
          <div class="lc-act">
            <button class="btn" data-act="leads-fetch" data-id="${esc(g.positionId)}" ${can ? '' : 'disabled'}
              title="${can ? '再从这个岗位的平台上拉 10 条线索' : why}">
              再来 10 条</button>
            ${can ? '' : `<div class="lc-why">${why}</div>`}
          </div>
        </div>
        <div class="lc-bar"><i style="width:${pct}%"></i></div>
        <div class="lc-nodes">
          <span>拉回 <b>${g.fetched}</b></span><span class="sep">→</span>
          <span>待联系 <b>${g.nodes.queued}</b></span><span class="sep">→</span>
          <span>有微信 <b>${g.nodes.wechat}</b></span><span class="sep">→</span>
          <span>有电话 <b>${g.nodes.phone}</b></span><span class="sep">→</span>
          <span>回过话 <b>${g.nodes.replied}</b></span>
        </div>
        ${g.people.length
          ? `<table class="tbl leads-tbl">
              <thead><tr><th>姓名</th><th>手机号</th><th>微信号</th><th>阶段</th><th>话</th><th>负责人</th></tr></thead>
              <tbody>${g.people.map(row).join('')}</tbody>
            </table>`
          : '<div class="empty">今天这个岗位还没有从平台上拉回人。点「再来 10 条」试试。</div>'}
      </section>`;
  };
  return `
    <main class="main">
      <div class="pagehead">
        <h1>获取线索</h1>
        <div class="ph-sub">今天从平台拉回 ${t.fetched || 0} 条 · 有微信 ${t.wechat || 0} 条 · 有电话 ${t.phone || 0} 条 · 回过话 ${t.replied || 0} 条</div>
      </div>
      <div class="lead-wrap">
        ${groups.length ? groups.map(card).join('') : '<div class="empty">还没有开自动招人的岗位。先去「岗位管理」打开托管，再回这里拉线索。</div>'}
      </div>
    </main>`;
}

// 批量条：只在有勾选时出现（没勾选时不占位置，也不用假装有功能）
function bulkBarCand() {
  const n = candSel.size;
  if (!n) return '';
  const armed = S.bulkArm && Date.now() - S.bulkArm < 5000;
  return `<div class="bulkbar">
    <b>已选 ${n} 人</b>
    <select class="select" id="bulk-stage" style="width:118px">
      ${STAGE_LIST.map((x) => `<option value="${esc(x)}">${esc(stageLabel({stage: x}))}</option>`).join('')}
    </select>
    <select class="select" id="bulk-reason" style="width:160px">
      <option value="">流失原因（标「不合适/流失」时要选）</option>
      ${LOST_REASONS.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}
    </select>
    <button class="btn sm primary" data-act="bulk-stage-apply">改阶段</button>
    <span style="flex:1"></span>
    <button class="btn sm ${armed ? 'danger' : 'ghost'}" data-act="bulk-delete">${armed ? `真的删掉这 ${n} 人` : `删除 ${n} 人`}</button>
    <button class="btn sm ghost" data-act="bulk-clear">取消选择</button>
  </div>`;
}

function bulkBarPos() {
  const n = posSel.size;
  if (!n) return '';
  const armed = S.posArm && Date.now() - S.posArm < 5000;
  return `<div class="bulkbar">
    <b>已选 ${n} 个岗位</b>
    <button class="btn sm ghost" data-act="pos-bulk-pause">暂停招聘</button>
    <button class="btn sm ghost" data-act="pos-bulk-resume">恢复招聘</button>
    <span style="flex:1"></span>
    <button class="btn sm ${armed ? 'danger' : 'ghost'}" data-act="pos-bulk-delete">${armed ? `真的删掉这 ${n} 个` : `删除 ${n} 个`}</button>
    <button class="btn sm ghost" data-act="pos-bulk-clear">取消选择</button>
  </div>`;
}

function renderCandidates() {
  const b = S.boot;
  const positions = b.positions;
  const rows = candState.list;
  const tl = candState.timeline;
  const viewSeg = `<div class="seg" style="margin-right:10px">
    <button class="${candState.view === 'list' ? 'on' : ''}" data-act="cand-view" data-v="list">名单</button>
    <button class="${candState.view === 'timeline' ? 'on' : ''}" data-act="cand-view" data-v="timeline">跟进时间线</button>
  </div>`;
  if (candState.view === 'timeline') return renderTimeline(tl);
  const segs = (candState.segs && candState.segs.length) ? candState.segs : SEG_CHIPS8.map((g) => ({ key: g.key, label: g.label, count: 0 }));
  const chips = `<div class="cand-chips">
    ${segs.map((g) => `<button class="cchip ${candState.seg === g.key ? 'on' : ''}" data-act="cand-seg" data-v="${esc(g.key)}">${esc(g.label)}<i>${g.count || 0}</i></button>`).join('')}
  </div>`;
  const sortOpts = [['new', '建档时间（最新）'], ['old', '建档时间（最早）'], ['active', '最近活跃'], ['stage', '阶段先后']];
  const platOpts = [['', '全部来源'], ['boss', 'BOSS直聘'], ['58', '58招聘'], ['liepin', '猎聘'], ['zhaopin', '智联招聘']];
  const hasOpts = [['phone', '已换到电话'], ['wechat', '已加微信'], ['overdue', '逾期没跟']];
  const filterPanel = candState.filterOpen ? `<div class="cand-filter">
    ${hasOpts.map(([k, label]) => `<label><input type="checkbox" class="ck" data-act="cand-has" data-v="${k}" ${candState.has.includes(k) ? 'checked' : ''}> ${label}</label>`).join('')}
    <div class="muted" style="font-size:11.5px;margin-top:6px">可以一起勾；勾了就只看满足的人</div>
  </div>` : '';
  return `<div class="main">
    <div class="page-head">
      <div><div class="page-title">${esc(t('人才库'))}</div></div>
      <div class="right">${viewSeg}<span class="muted">共 ${candState.total} 人</span></div>
    </div>
    ${chips}
    <div class="toolbar">
      <select class="select" id="cand-pos" style="width:200px">
        <option value="">全部职位</option>
        ${positions.map((p) => `<option value="${esc(p.id)}" ${candState.positionId === p.id ? 'selected' : ''}>${esc(posName(p))}</option>`).join('')}
      </select>
      <select class="select" id="cand-sort" style="width:170px">
        ${sortOpts.map(([k, label]) => `<option value="${k}" ${candState.sort === k ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <div class="cand-fwrap">
        <button class="btn sm ${candState.has.length ? 'primary' : ''}" data-act="cand-filter">筛选${candState.has.length ? ` · ${candState.has.length}` : ''}</button>
        ${filterPanel}
      </div>
      <select class="select" id="cand-plat" style="width:140px">
        ${platOpts.map(([k, label]) => `<option value="${k}" ${candState.platform === k ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
      <label class="search">${ICON.search}
        <input id="cand-q" placeholder="搜索姓名 / 电话 / 微信" value="${esc(candState.q)}" />
      </label>
      <div class="cand-syncwrap">
        <button class="btn sm" data-act="rs-open" title="把平台上收到的简历发给同事或厂里：先选简历，再选接收人">同步简历</button>
      </div>
      <button class="btn sm" data-act="cand-export">导出 Excel</button>
    </div>
    ${ocrModalHTML()}
    <div class="page-body">
      ${bulkBarCand()}
      <div class="section"><div class="body tight">
        <table class="table cand-table">
          <thead><tr>
            <th style="width:34px"><input type="checkbox" class="ck" data-act="cand-all" title="全选本页"></th>
            <th style="width:180px">候选人</th>
            <th style="width:300px">岗位</th>
            <th style="width:190px">阶段 · 下一步</th>
            <th style="width:220px">电话</th>
            <th style="width:140px">微信</th>
            <th style="width:110px">最近活跃</th>
          </tr></thead>
          <tbody>
            ${rows.length ? rows.map((c) => `<tr data-cand="${esc(c.id)}" tabindex="0" title="${esc(c.note || '')}">
              <td><input type="checkbox" class="ck cand-ck" data-id="${esc(c.id)}" ${candSel.has(c.id) ? 'checked' : ''}></td>
              <td><div class="cand-who"><span class="cand-ava">${esc(String(c.name || '?').slice(0, 1))}</span>
                <div class="cand-who-main">
                <div><b>${esc(c.name)}</b>${c.unread ? `<span class="stage s7" style="margin-left:6px">新</span>` : ''}</div>
                <div class="muted" style="font-size:11px">${esc(c.gender || '')}${c.gender && c.age ? ' · ' : ''}${c.age ? `${esc(c.age)} 岁` : ''}</div>
                </div></div></td>
              <td><div class="muted" style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.positionTitle)}${c.mismatch ? `<span class="mis" title="这个岗位自己的要求已经收不下他了：${esc(c.mismatch)}">岗位对不上</span>` : ''}</div>
                <div class="muted" style="font-size:11px">${esc(c.platformLabel || c.source || '')}</div></td>
              <td><span class="stage ${stageClass(c.stage)}">${esc(c.segLabel || stageLabel(c))}</span>${nextBit(c)}</td>
              <td>${phoneCell(c)}</td>
              <td>${wechatCell(c)}</td>
              <td class="muted num">${c.lastContactAt ? agoText(c.lastContactAt) : '—'}</td>
            </tr>`).join('') : `<tr><td colspan="7"><div class="empty-state"><b>没有匹配的候选人</b><span class="muted">换个关键词，或调整上面的筛选条件再试。</span></div></td></tr>`}
          </tbody>
        </table>
      </div></div>
    </div>
  </div>`;
}

function renderTimeline(tl) {
  const d = tl || { counts: { entries: 0, people: 0 }, days: [], due: [], window: {} };
  const rangeSeg = `<div class="seg">${TL_RANGES.map((r) => `<button class="${candState.tlRange === r.k ? 'on' : ''}" data-act="tl-range" data-r="${r.k}">${r.label}</button>`).join('')}</div>`;
  const due = d.due || [];
  const days = d.days || [];
  return `<div class="main">
    <div class="page-head">
      <div><div class="page-title">${esc(t('人才库'))}</div>
        <div class="page-sub muted">${esc(d.window && d.window.from ? `${d.window.from} ~ ${d.window.to}` : '')} · ${d.counts.entries} 条记录 · 涉及 ${d.counts.people} 人</div>
        ${d.window && d.window.note ? `<div class="page-sub muted" style="color:#b45309">${esc(d.window.note)}</div>` : ''}
      </div>
      <div class="right"><div class="seg" style="margin-right:10px">
        <button data-act="cand-view" data-v="list">名单</button>
        <button class="on" data-act="cand-view" data-v="timeline">跟进时间线</button>
      </div>${rangeSeg}</div>
    </div>
    <div class="page-body">
      <div class="tl-wrap">
        <div class="section" style="flex:1.6;min-width:0">
          <header><h3>跟进流水</h3><div class="right"><span>${days.length} 天 · ${d.counts.entries} 条</span>${(d.archived || []).length ? `<button class="btn sm ghost" data-act="arch-open" data-cand="${esc(d.archived[0].candidateId)}" data-kind="followups">翻看 ${esc(d.archived[0].name)} 的 ${d.archived[0].count} 条归档</button>` : ''}</div></header>
          <div class="body">
            ${days.length ? days.map((day) => `
              <div class="tl-day">
                <div class="tl-date">${esc(day.label)}<span class="muted"> · ${day.items.length} 条</span></div>
                ${day.items.map((it) => `<div class="tl-item" data-cand="${esc(it.candidateId)}">
                  <span class="tl-time num">${esc(it.time)}</span>
                  <span class="tl-name">${esc(it.name)}</span>
                  <span class="stage ${stageClass(it.stage)}">${esc(stageLabel(it))}</span>
                  <span class="tl-text">${esc(it.text)}</span>
                  ${it.manual ? '<span class="tl-tag">手写</span>' : ''}
                  <span class="tl-by muted">${esc(it.by || '')}</span>
                </div>`).join('')}
              </div>`).join('') : `<div class="empty-state">这个区间还没有跟进记录</div>`}
          </div>
        </div>
        <div class="section" style="flex:1;min-width:280px">
          <header><h3>接下来该跟谁</h3><div class="right"><span>${due.length} 人</span></div></header>
          <div class="body">
            ${due.length ? due.map((x) => `<div class="due-item" data-cand="${esc(x.candidateId)}">
              <div class="due-top"><b>${esc(x.name)}</b><span class="stage ${stageClass(x.stage)}">${esc(stageLabel(x))}</span>
                <span class="due-kind k-${esc(x.kind)}">${x.kind === 'overdue' ? '过期' : x.kind === 'interview' ? '待面试' : x.kind === 'needtime' ? '缺时间' : x.kind === 'onboard' ? '待报到' : '久未联系'}</span>
              </div>
              <div class="due-why muted">${esc(x.why)}</div>
            </div>`).join('') : `<div class="empty-state">暂时没有要跟的，都处理完了</div>`}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 个人数据 ------------------------------ */
const STATS_RANGES = [
  { k: 'day', label: '今天' },
  { k: 'yesterday', label: '昨天' },
  { k: 'week', label: '近 7 天' },
  { k: 'month', label: '近 30 天' },
  { k: 'custom', label: '自选区间' },
];

// 本地日期（不用 toISOString，那个是 UTC，晚上 8 点后会算成第二天）
function localDayStr(d) {
  const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return x.toISOString().slice(0, 10);
}

// #31 对齐原版：招乎产出区间有「自选区间」这一档，选它才展开起止输入
function statsCustomBar() {
  const c = S.statsCustom || { from: '', to: '' };
  return `<div class="t-custom"><span class="muted">起止</span>`
    + `<input type="date" id="scf" class="ipt sm" value="${esc(c.from)}"><span class="muted">~</span>`
    + `<input type="date" id="sct" class="ipt sm" value="${esc(c.to)}">`
    + `<button class="btn sm" data-act="stats-apply-custom">应用</button>`
    + `<button class="btn sm ghost" data-act="stats-cancel-custom">算了</button></div>`;
}

function statsRangeSeg() {
  const seg = `<div class="seg">${STATS_RANGES.map((r) => `<button class="${S.statsRange === r.k ? 'on' : ''}" data-act="stats-range" data-r="${r.k}">${r.label}</button>`).join('')}</div>`;
  return seg + ((S.statsRange === 'custom' || S.statsCustomOpen) ? statsCustomBar() : '');
}

const STATS_TABS = [['output', '招乎产出'], ['funnel', '线索节点'], ['platform', '平台数据']];

async function loadStats(who) {
  const q = `?range=${encodeURIComponent(S.statsRange || 'day')}`;
  if (who === 'personal') {
    // #31：自选区间要把起止一起带给后端（后端 rangeWindow 已支持 custom + from/to）
    let url = '/api/stats/personal' + q;
    const c = S.statsCustom || {};
    if (S.statsRange === 'custom') {
      if (c.from && c.to) url += '&from=' + encodeURIComponent(c.from) + '&to=' + encodeURIComponent(c.to);
      else S.statsCustomOpen = true;
    }
    candState.personal = await api.get(url);
    return;
  }
  const tab = candState.teamTab || 'overview';
  const eff = tab === 'efficiency';
  const range = eff ? (candState.teamEffRange || 'day') : (candState.teamOvRange || 'day');
  let url = '/api/stats/team?range=' + encodeURIComponent(range);
  if (eff && range === 'custom') {
    const c = candState.teamCustom || {};
    if (c.from && c.to) url += '&from=' + encodeURIComponent(c.from) + '&to=' + encodeURIComponent(c.to);
    else { candState.teamCustomOpen = true; }
  }
  candState.team = await api.get(url);
  candState.teamAt = Date.now(); // #32：记下取数时间，团队路由入口按 60s 短缓存判断是否重取
}

async function reloadPlat() {
  try {
    candState.platStats = await api.get('/api/platform-stats?platform=' + encodeURIComponent(S.platPlatform || 'boss') + '&days=' + (S.platDays || 14));
  } catch (e) { candState.platStats = null; }
}

function sparkBars(trend) {
  const max = Math.max(...trend.map((x) => x.g));
  return `<div style="display:flex;align-items:stretch;gap:5px;height:132px">
    ${trend.map((x) => {
      const hp = Math.max(3, Math.round((x.g / max) * 100));
      const hc = Math.max(2, Math.round((x.c / max) * 100));
      const day = String(x.d).slice(8);
      return `<div style="flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:2px" title="${x.d}：招呼 ${x.g}，拿到 ${x.c} 个联系方式，入职 ${x.o}">
        <div style="height:${hc}%;background:rgb(var(--c-brand-300));border-radius:3px 3px 0 0"></div>
        <div style="height:${hp}%;background:rgb(var(--c-brand-500));border-radius:3px 3px 0 0;opacity:.85"></div>
      </div>`;
    }).join('')}
  </div>
  <div style="display:flex;gap:5px;margin-top:6px">
    ${trend.map((x) => `<div style="flex:1;text-align:center;font-size:10px;color:rgb(var(--c-ink-soft) / .7)">${String(x.d).slice(8)}</div>`).join('')}
  </div>`;
}

// 双折线：我打招呼 / 牛人新招呼，虚线是上期。缺采的那天断开，不画成 0。
function platChartHTML(st) {
  if (!st || !st.series || !st.series.length) return '<div class="muted">还没有采集数据。</div>';
  const cur = st.series;
  const prev = st.prevSeries || [];
  const W = 720, H = 170, padL = 34, padB = 22, padT = 8, padR = 8;
  const vals = [];
  cur.forEach((x) => { if (x.ok) vals.push(x.greet || 0, x.newGreet || 0); });
  prev.forEach((x) => { if (x.ok) vals.push(x.greet || 0); });
  const max = Math.max(10, Math.ceil((Math.max.apply(null, vals.concat([0])) || 10) / 10) * 10);
  const n = cur.length;
  const X = (i, len) => padL + (len <= 1 ? 0 : (i * (W - padL - padR)) / (len - 1));
  const Y = (v) => H - padB - (v / max) * (H - padB - padT);
  const path = (arr, key) => {
    let d = '';
    let pen = false;
    arr.forEach((x, i) => {
      if (!x.ok) { pen = false; return; }
      d += (pen ? ' L' : ' M') + X(i, arr.length).toFixed(1) + ',' + Y(x[key] || 0).toFixed(1);
      pen = true;
    });
    return d.trim();
  };
  const labels = cur.map((x, i) => ({ i, d: x.d })).filter((x) => n <= 8 || x.i % Math.ceil(n / 7) === 0 || x.i === n - 1);
  return `<div style="display:flex;gap:14px;margin-bottom:6px;font-size:12px" class="legend muted">
      <span><i style="display:inline-block;width:14px;height:3px;background:rgb(var(--c-brand-500));vertical-align:middle"></i> 我打招呼</span>
      <span><i style="display:inline-block;width:14px;height:3px;background:rgb(var(--c-brand-300));vertical-align:middle"></i> 牛人新招呼</span>
      <span><i style="display:inline-block;width:14px;height:3px;background:rgb(var(--c-ink-soft) / .45);vertical-align:middle"></i> 上期（同长度）</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:190px">
      <line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" stroke="rgb(var(--c-line))" />
      <text x="2" y="${Y(max).toFixed(1)}" font-size="10" fill="rgb(var(--c-ink-soft))">${max}</text>
      <text x="2" y="${H - padB}" font-size="10" fill="rgb(var(--c-ink-soft))">0</text>
      ${prev.length ? `<path d="${path(prev, 'greet')}" fill="none" stroke="rgb(var(--c-ink-soft) / .45)" stroke-width="1.3" stroke-dasharray="4 4" />` : ''}
      <path d="${path(cur, 'greet')}" fill="none" stroke="rgb(var(--c-brand-500))" stroke-width="2" stroke-linejoin="round" />
      <path d="${path(cur, 'newGreet')}" fill="none" stroke="rgb(var(--c-brand-300))" stroke-width="2" stroke-linejoin="round" />
      ${labels.map((x) => `<text x="${X(x.i, n).toFixed(1)}" y="${H - 6}" font-size="10" text-anchor="middle" fill="rgb(var(--c-ink-soft) / .8)">${String(x.d).slice(5)}</text>`).join('')}
    </svg>`;
}

function platChannelHTML(ch) {
  const mode = ch.mode || 'push';
  const auto = ch.auto || { on: true, everyMin: 30, lastRunAt: '', lastResult: '', log: [] };
  const autoOn = candState.platAutoOn == null ? auto.on : !!candState.platAutoOn;
  const sample = JSON.stringify(ch.sample || {}, null, 1);
  return `<div class="plat-ch">
    <div class="pc-row"><span class="pc-k">采集方式</span><div class="seg">
      <button class="${mode === 'push' ? 'on' : ''}" data-act="pcch-mode" data-v="push">外部推送（采集器报给我）</button>
      <button class="${mode === 'pull' ? 'on' : ''}" data-act="pcch-mode" data-v="pull">我去拉取（我给你地址）</button>
    </div></div>
    <div class="pc-row"><span class="pc-k">通道地址</span><input class="input" id="pc-url" placeholder="https://你的采集器/report.json（推送模式可留空）" value="${esc(ch.url || '')}"></div>
    <div class="pc-row"><span class="pc-k">口令（可选）</span><input class="input" id="pc-token" placeholder="${esc(ch.tokenHint || '没设置')}；填了就只有带这个口令的上报才收" value=""></div>
    <div class="pc-tip">外部采集器每天把这些数报上来就行：<b>POST ${esc(ch.ingestPath || '/api/platform-stats/ingest')}</b><br/>
      <span class="pc-code">${esc(sample)}</span><br/>
      字段就是平台后台的六个原值：greet 我打招呼 / newGreet 牛人新招呼 / views 曝光 / resume 收获简历 / exchange 交换电话微信 / interview 接受面试。同一天重复上报会覆盖，不累加。</div>
    <div class="pc-sec" data-anchor="pc-login">平台登录态（可选上报）</div>
    <div class="pc-row"><span class="pc-k">现在</span><div class="pc-login">
      ${[['boss', 'BOSS直聘'], ['58', '58招聘'], ['zhaopin', '智联招聘']].map(([id, label]) => {
        const L = (ch.login || {})[id] || { known: false };
        // §73 R1：报过 ok 但太久没再报 → 「上次报已登录 · N 小时前（可能过期）」，不再当硬故障
        const txt = !L.known
          ? '<span class="muted">没报过</span>'
          : (!L.ok ? '<b class="bad">失效</b>' : (L.stale ? '<b class="warn">上次报已登录 · ' + esc(L.ageText || '') + '前</b>' : '<b class="ok">已登录</b>'));
        const by = L.known && L.by === 'manual' ? '手动报' : '采集器报';
        const when = L.known && L.at ? '<span class="muted"> · ' + esc(fmtAt(L.at)) + ' ' + by + '</span>' : '';
        // §74 S2：手动报的那条会写清「采集器下次上报会覆盖」；被采集器盖掉时把「谁盖的、盖掉的是什么」摆出来
        const cover = L.known && L.manual ? '<span class="pl-cover">采集器下次上报会覆盖这条</span>' : '';
        const conf = L.known && L.overrodeManualAt
          ? '<span class="pl-conf">采集器 ' + esc(fmtAt(L.overrodeManualAt)) + ' 报' + (L.ok ? '已登录' : '掉线') + '，盖掉了你 ' + esc(fmtAt(L.overrodeManualAt)) + ' 手动报的' + (L.overrodeManualOk ? '已登录' : '掉线') + '</span>'
          : '';
        // §73 R3：没接采集器时也能手工说一句（和采集器共用一个状态位，最后一次为准）
        const acts = '<span class="pl-set">'
          + '<button class="linkbtn" data-act="plat-login-set" data-id="' + id + '" data-ok="1">报已登录</button>'
          + '<button class="linkbtn" data-act="plat-login-set" data-id="' + id + '" data-ok="0">报掉线</button>'
          + '</span>';
        return '<span class="pc-li">' + esc(label) + ' ' + txt + when + acts + cover + conf + '</span>';
      }).join('')}
    </div></div>
    <div class="pc-hist">${[['boss', 'BOSS直聘'], ['58', '58招聘'], ['zhaopin', '智联招聘']].map(([id, label]) => {
      const L = (ch.login || {})[id] || {};
      const hs = L.history || [];
      if (!hs.length) return '';
      return '<details class="pl-hist"><summary>' + esc(label) + ' · 最近 ' + hs.length + ' 次上报</summary><ul>'
        + hs.map((x) => '<li>' + (x.at ? esc(fmtAt(x.at)) : '—') + ' · ' + (x.by === 'manual' ? '手动' : '采集器') + ' 报' + (x.ok === null ? '清掉' : (x.ok ? '已登录' : '掉线')) + (x.prevOk === null || x.prevOk === undefined ? '' : '（上一笔：' + (x.prevOk ? '已登录' : '掉线') + '）') + '</li>').join('')
        + '</ul></details>';
    }).join('')}</div>
    <div class="pc-tip">采集器能读到平台登录没登录的话，顺手报一句更准：<b>login: { boss: true }</b>（或 <b>login: { "58": false }</b>）。报过之后账号卡上那条「登录态没接上」就以它为准——报 ok 自己消失、报 false 马上出现；不报就退回本机推断（BOSS 看当天有没有失败日志，58/智联按「本地没接」）。<br/>报过 ok 但超过<b>这个平台的过期阈值</b>没再报，会降级成「上次报已登录 · N 小时前」——采集器停了、窗口关了，都不会再留一个假绿灯（默认 BOSS 6 小时、58 与智联 24 小时，可在「静默时长 / 过期阈值」里按平台改）。没接采集器时，每个平台后面那对「报已登录 / 报掉线」是手动入口：和采集器共用同一个状态位，<b>最后一次为准</b>——你手动报的会写一行「采集器下次上报会覆盖这条」，真被盖掉时也会把「谁在什么时候盖的」摆出来。</div>
    <div class="pc-sec" data-anchor="pc-auto">定时采集与缺采自动补</div>
    <div class="pc-row"><span class="pc-k">自动</span><div class="seg">
      <button class="${autoOn ? 'on' : ''}" data-act="pcch-auto" data-v="on">开</button>
      <button class="${autoOn ? '' : 'on'}" data-act="pcch-auto" data-v="off">关</button>
    </div>
    <div class="pc-tip">拉取模式下，到点自己去通道取当天的数；窗口里哪几天还空着就按天补，一次最多补 3 天。推送模式下只把缺口摆出来（等采集器上报）。</div></div>
    <div class="pc-row"><span class="pc-k">多久一次</span><input class="input" id="pc-every" style="max-width:110px" value="${auto.everyMin || 30}" /> <span class="muted">分钟（保存时生效，5–720）</span></div>
    <div class="pc-row"><span class="pc-k">缺口</span><div>
      <div>${(ch.missingDays || []).length ? '<b>' + (ch.missingDays || []).length + ' 天</b> <span class="muted">' + esc((ch.missingDays || []).slice(0, 6).join('、')) + (!(ch.missingDays || []).length ? '' : '') + '</span>' : '<span class="muted">窗口内 14 天都采到了</span>'}</div>
      <div class="muted" style="font-size:12px">最近一次：${auto.lastRunAt ? esc(auto.lastResult || '跑过') + ' · ' + esc(fmtAt(auto.lastRunAt)) : '还没自动跑过'}${auto.pending ? ' · 上一轮补满了 3 天、缺口还在，下一轮接着补' : ''}${auto.lastFailedAt ? ' · 上次失败 ' + fmtAt(auto.lastFailedAt) : ''}</div>
      ${(auto.log || []).length ? '<div class="pc-log">' + auto.log.map((x) => '<div>' + esc((x.at || '').slice(11, 16)) + ' ' + esc(x.text) + '</div>').join('') + '</div>' : ''}
    </div></div>
    <div class="pc-foot"><button class="btn sm primary" data-act="pcch-save">保存通道</button><button class="btn sm ghost" data-act="plat-backfill">现在补一次</button><span class="muted">换通道不用改页面：这张表读的还是同一份数据，只是数据来源从「本地演示」换成「外部采集」</span></div>
  </div>`;
}

function platPaneHTML(st) {
  if (!st) return '<div class="section"><div class="body muted"><span class="spin"></span> 正在读平台原值…</div></div>';
  const s = st.summary || {};
  const pct = st.pct || {};
  const diff = (k) => {
    const v = pct[k];
    if (v == null) return st.hasPrev === false ? '<div class="d">上期无数据</div>' : '';
    return `<div class="d ${v < 0 ? 'down' : ''}">${v >= 0 ? '↑' : '↓'} ${Math.abs(v)}% 日均较上期</div>`;
  };
  const cov = st.coverage || { collected: 0, total: 0, latest: '' };
  return `<div class="section">
    <header><h3>平台原值</h3>
      <div class="right" style="display:flex;gap:8px;align-items:center">
        <div class="seg">${(st.platforms || []).map((p) => `<button class="${st.platform === p.id ? 'on' : ''}" data-act="plat-platform" data-v="${p.id}">${esc(p.label)}</button>`).join('')}</div>
        <div class="seg">${[[7, '近 7 天'], [14, '近 14 天'], [30, '近 30 天']].map(([k, l]) => `<button class="${st.days === k ? 'on' : ''}" data-act="plat-days" data-v="${k}">${l}</button>`).join('')}</div>
        <button class="btn sm ghost" data-act="plat-collect">采一次</button>
        <button class="btn sm ghost" data-act="plat-export">导出逐天</button><button class="btn sm ghost" data-act="plat-export-all" title="一天一行，三个平台各三列并排；本系统三列放最后">导出逐天（按平台并排）</button><button class="btn sm ghost" data-act="plat-export-all-full" title="同上，但六个指标全并排（牛人新招呼 / 接受面试 / 曝光 也在）">并排·全列</button>
        <button class="btn sm ${st.paused ? 'primary' : 'ghost'}" data-act="plat-pause">${st.paused ? '恢复采集' : '暂停采集'}</button>
      </div>
    </header>
    <div class="body">
      <div class="muted" style="font-size:12.5px;line-height:19px">平台后台原值口径（我打招呼 / 牛人新招呼 / 收获简历 / 交换电话微信 / 接受面试 / 曝光），和工作台「今日成果」不是同一套数——那边是本系统记账，这里是平台原值。复刻没有真实平台登录：默认是本地演示采集器生成；在下面接过采集通道（外部推送 / 我去拉取）之后，这里就是采集器报上来的真数，页面不用改。</div>
      <div class="muted" style="font-size:12.5px;margin-top:8px">BOSS 处于故障退避窗口内，至 21:03。本轮跳过采集，不探平台。</div>
      <div class="plat-ch-bar">
        <span class="pc-src ${st.source && st.source !== 'local-demo' ? 'on' : ''}">数据来源：${st.source === 'push' ? '外部采集通道（推送）' : st.source === 'pull' ? '外部采集通道（拉取）' : '本地演示采集器'}</span>
        ${st.lastPushedAt ? `<span class="muted">最近上报 ${fmtAt(st.lastPushedAt)}</span>` : ''}
        <button class="btn sm ghost" data-act="plat-channel">${candState.platChannelOpen ? '收起通道设置' : '接采集通道'}</button>
      </div>
      ${candState.platChannelOpen ? platChannelHTML(Object.assign({}, st.channel || {}, candState.platChannelMode ? { mode: candState.platChannelMode } : {})) : ''}
      <div class="grid c4" style="margin-top:12px">
        <div class="stat"><div class="k">我打招呼</div><div class="v">${s.greet || 0}</div><div class="d">${st.rangeLabel || ''}${esc(st.from)} ~ ${esc(st.to)}</div>${diff('greet')}</div>
        <div class="stat"><div class="k">收获简历</div><div class="v">${s.resume || 0}</div><div class="d">平台口径</div>${diff('resume')}</div>
        <div class="stat"><div class="k">交换电话微信</div><div class="v">${s.exchange || 0}</div><div class="d">平台口径</div>${diff('exchange')}</div>
        <div class="stat"><div class="k">接受面试</div><div class="v">${s.interview || 0}</div><div class="d">平台口径</div>${diff('interview')}</div>
      </div>
      <div class="grid c4 stats-result" style="margin-top:12px">
        <div class="stat"><div class="k">曝光（看过）</div><div class="v">${s.views || 0}</div><div class="d">简历被点开次数</div>${diff('views')}</div>
        <div class="stat"><div class="k">牛人新招呼</div><div class="v">${s.newGreet || 0}</div><div class="d">对方主动来聊</div>${diff('newGreet')}</div>
      </div>
      <div style="margin-top:16px">${platChartHTML(st)}</div>
      <div class="muted" style="font-size:12px;margin-top:8px;display:flex;gap:14px;flex-wrap:wrap;align-items:center">
        <span>数据状态：本区间已采集 <b>${cov.collected}</b> / ${cov.total} 天 · 最新终值 ${esc(cov.latest || '—')}</span>
        <span>${st.paused ? '⏸ 采集已暂停' : '● 采集运行中'}</span>
        <span>上次采集 ${fmtAt(st.checkedAt)}</span>
        ${(st.missing || []).length ? `<details><summary>查看缺采详情（${st.missing.length} 天）</summary><div style="margin-top:6px">${st.missing.map((m) => `${esc(m.d)} · ${esc(m.why)}`).join('<br>')}</div></details>` : '<span>没有缺采</span>'}
      </div>
      ${(st.checks || []).length ? '<div class="plat-checks"><div class="pc-sec">最近上报的体检提醒 · ' + st.checks.length + ' 天</div>' + st.checks.map((c) => '<div class="pc-wrow"><span class="pc-wd">' + esc(c.d) + '</span>' + c.items.map((it2) => '<span class="pc-wpf">' + esc(it2.label) + ' · ' + it2.n + ' 条</span><span class="pc-wtx">' + esc((it2.warn || []).join('；')) + '</span>').join('') + '</div>').join('') + '<div class="pc-wtip">这些是平台自查出来的提醒，当天这个平台的数要按它核对一遍。</div></div>' : ''}
    </div>
  </div>`;
}
// §75 T3：这六个数在「这台机器」层，面板里只显示现值 + 一个入口（改还是在团队运行的编辑器里，一处改）
const PREF_NUM = { ackLogin: '静默 · 登录态失效', ackMin: '静默 · 窗口最小化', ackPlat: '静默 · 平台长期事实', staleBoss: '过期 · BOSS直聘', stale58: '过期 · 58招聘', staleZhaopin: '过期 · 智联招聘', staleYupao: '过期 · 鱼泡' };
const PREF_LABELS = { ...PREF_NUM, reconRange: '对账窗口', statsRange: '团队页区间', platPlatform: '平台原值 · 平台', platDays: '平台原值 · 区间', candSeg: '人才库 · 阶段', candSort: '人才库 · 排序', candPlatform: '人才库 · 来源', candHas: '人才库 · 筛选', posTab: '岗位详情 · 停留 tab', candView: '人才库 · 视图', posHuntMore: '更多设置 · 展开', reconPfSort: '平台对账 · 列序', reconByPf: '平台对账 · 并排展开', statsTab: '个人数据 · 停留 tab', wxCur: '当前微信 · 默认这条号' };
const PREF_TEXT = { day: '今天', yesterday: '昨天', week: '近 7 天', month: '近 30 天', boss: 'BOSS直聘', '58': '58招聘', liepin: '猎聘', zhaopin: '智联招聘', settings: '招聘设置', info: '平台信息', platform: '平台信息', knowledge: '岗位知识', list: '名单', timeline: '跟进时间线', new: '最新', old: '最早', active: '最近活跃', stage: '阶段先后', all: '全部', noreply: '未回复', reply: '平台回复', lead: '获取线索', following: '跟进中', invited: '已邀约', interviewed: '已到面', pending_onboard: '待入职', onboarded: '已入职', lost: '流失', rejected: '已淘汰', fixed: '固定序', plat: '按平台原值', ours: '按本系统' };
const PREF_HAS_TEXT = { phone: '已换到电话', wechat: '已加微信', overdue: '逾期没跟' };
function prefShow(k, v) {
  if (k in PREF_NUM) return v == null || v === '' ? '（不记，用默认）' : (Number(v) || 0) + ' 小时';
  if (k === 'platDays') return '近 ' + (Number(v) || 14) + ' 天';
  if (k === 'candHas') return (Array.isArray(v) ? v : []).map((x) => PREF_HAS_TEXT[x] || x).join('、') || '—';
  if (k === 'statsTab') return ({ output: '招乎产出', funnel: '线索节点', platform: '平台数据' })[v] || String(v);
  if (k === 'wxCur') {
    const ln = ((S.boot && S.boot.settings && S.boot.settings.lines) || []).find((x) => x.id === v);
    return ln ? String(ln.name || '号线') + (ln.wechatId ? ' · ' + ln.wechatId : '') : '（这条号已删）';
  }
  if (k === 'posHuntMore' || k === 'reconByPf') return v ? '展开' : '收起';
  return PREF_TEXT[v] || String(v);
}
const PREF_OPTS = {
  reconRange: ['day', 'week', 'month'],
  statsRange: ['day', 'yesterday', 'week', 'month'],
  platPlatform: ['boss', '58', 'liepin', 'zhaopin'],
  platDays: [7, 14, 30],
  candSeg: ['all', 'noreply', 'reply', 'lead', 'following', 'invited', 'interviewed', 'pending_onboard', 'onboarded', 'active', 'lost', 'rejected'],
  candSort: ['new', 'old', 'active', 'stage'],
  candPlatform: ['', 'boss', '58', 'liepin', 'zhaopin'],
  candView: ['list', 'timeline'],
  posTab: ['settings', 'platform', 'knowledge'],
  posHuntMore: [true, false],
  reconPfSort: ['fixed', 'plat', 'ours'],
  reconByPf: [true, false],
  statsTab: ['output', 'funnel', 'platform'],
};
// 面板上直接改：下拉一律用同一套键值，改完立刻存（存到「以后改动记到」那一层）。
function prefControl(k, v) {
  if (k in PREF_NUM) {
    // §75 T3：不在面板里直接改数值——静默/过期的编辑器在「团队运行」，一处改一处看
    return '<span class="pref-num">' + esc(v == null || v === '' ? '（不记，用默认）' : (Number(v) || 0) + ' 小时') + '</span>'
      + '<button class="linkbtn" data-act="ack-goto">去改</button>';
  }
  if (k === 'wxCur') {
    const lines = ((S.boot && S.boot.settings && S.boot.settings.lines) || []);
    const cur = v == null ? '' : String(v);
    const list = ['<option value="">（不记，用第一条启用中的）</option>'].concat(lines.map((x) => {
      const on = cur === x.id;
      return '<option value="' + esc(x.id) + '"' + (on ? ' selected' : '') + '>' + esc(String(x.name || '号线') + (x.wechatId ? ' · ' + x.wechatId : ' · 未填微信号')) + '</option>';
    })).join('');
    return '<select class="select sm pref-sel" data-act="pref-set" data-k="wxCur">' + list + '</select>';
  }
  if (k === 'candHas') {
    const cur = Array.isArray(v) ? v : [];
    return ['phone', 'wechat', 'overdue'].map((x) => '<label class="pref-ck"><input type="checkbox" class="ck" data-act="pref-has" data-v="' + x + '"' + (cur.indexOf(x) >= 0 ? ' checked' : '') + '>' + esc(PREF_HAS_TEXT[x]) + '</label>').join('');
  }
  const opts = PREF_OPTS[k] || [];
  const cur = v == null || v === '' ? '' : String(v);
  const list = (opts.indexOf('') >= 0 ? opts : ['', ...opts]).map((o) => {
    const val = o === '' ? '' : String(o);
    const label = o === '' ? '（不记，用默认）' : prefShow(k, o);
    return '<option value="' + esc(val) + '"' + (String(cur) === val ? ' selected' : '') + '>' + esc(label) + '</option>';
  }).join('');
  return '<select class="select sm pref-sel" data-act="pref-set" data-k="' + esc(k) + '">' + list + '</select>';
}
// 导入前的差异预览：只说会写什么，不动数据。
// 勾了几项：底部按钮旁边实时报数（防「只导勾上的」被误读成整份都导）
function prefDiffCount() {
  const el = document.getElementById('pd-count');
  if (!el) return;
  const all = document.querySelectorAll('.pd-ck').length;
  const on = Array.prototype.slice.call(document.querySelectorAll('.pd-ck')).filter((x) => x.checked).length;
  el.textContent = '勾上 ' + on + ' / ' + all + ' 项';
}

// 导入预览：单层（scope=account|device）和两层（两层一起导出的文件）共用一套渲染。
// 勾选态存在 candState.prefChecked（键 = 层:项），重画不丢；关掉预览才清。
function prefDiffHTML(pd) {
  const isOn = (sk, k) => { const c = candState.prefChecked || {}; return c[sk + ':' + k] !== false; };
  const seen = [];
  const one = (sk, row) => {
    seen.push({ sk: sk, k: row.k });
    const lab = PREF_LABELS[row.k] || row.k;
    let txt = esc(lab);
    if (row.op === '清掉') txt += '：' + esc(prefShow(row.k, row.from)) + ' → （不记）';
    else if (row.op === '覆盖') txt += '：' + esc(prefShow(row.k, row.from)) + ' → ' + esc(prefShow(row.k, row.to));
    else txt += '：写 ' + esc(prefShow(row.k, row.to));
    return '<li><input type="checkbox" class="pd-ck" data-sc="' + sk + '" data-pk="' + esc(row.k) + '"' + (isOn(sk, row.k) ? ' checked' : '') + '>'
      + '<span class="pd-op ' + (row.op === '新增' ? 'add' : row.op === '覆盖' ? 'over' : 'clr') + '">' + row.op + '</span>' + txt + '</li>';
  };
  const rowsOf = (sk, d) => (d.add || []).map((x) => one(sk, { k: x.k, op: '新增', to: x.to }))
    .concat((d.overwrite || []).map((x) => one(sk, { k: x.k, op: '覆盖', from: x.from, to: x.to })))
    .concat((d.clear || []).map((x) => one(sk, { k: x.k, op: '清掉', from: x.from }))).join('');
  let head = '';
  let body = '';
  let total = 0;
  if (pd.parts) {
    const acc = pd.parts.account || { add: [], overwrite: [], clear: [] };
    const dev = pd.parts.device || { add: [], overwrite: [], clear: [] };
    const nA = (acc.add || []).length + (acc.overwrite || []).length + (acc.clear || []).length;
    const nD = (dev.add || []).length + (dev.overwrite || []).length + (dev.clear || []).length;
    total = nA + nD;
    head = '导入预览：' + esc(pd.label || '这份 JSON') + ' 带两层 · 账号 ' + nA + ' 项 / 这台机器 ' + nD + ' 项（各回各的层，不会混）';
    const bA = rowsOf('account', acc);
    const bD = rowsOf('device', dev);
    body = (bA ? '<div class="pd-sub">账号层</div><ul class="pd-list">' + bA + '</ul>' : '')
      + (bD ? '<div class="pd-sub">这台机器层</div><ul class="pd-list">' + bD + '</ul>' : '');
    if (!bA && !bD) body = '<div class="muted" style="font-size:12px">这两层都和现在记的一模一样，导了也不会变。</div>';
  } else {
    const sc = pd.scope === 'device' ? 'device' : 'account';
    const scn = sc === 'device' ? '这台机器' : '账号 ' + (candState.prefAccount || 'yibaijia001');
    total = (pd.add || []).length + (pd.overwrite || []).length + (pd.clear || []).length;
    head = '导入预览：' + esc(pd.label || '这份 JSON') + ' 会写进 <b>' + esc(scn) + '</b>'
      + ' · 新增 ' + (pd.add || []).length + ' 项 / 覆盖 ' + (pd.overwrite || []).length + ' 项 / 清掉 ' + (pd.clear || []).length + ' 项';
    const b = rowsOf(sc, pd);
    body = b ? '<ul class="pd-list">' + b + '</ul>' : '<div class="muted" style="font-size:12px">这一份和现在记的一模一样，导了也不会变。</div>';
  }
  const onN = seen.filter((x) => isOn(x.sk, x.k)).length;
  return '<div class="pref-diff"><div class="pd-t">' + head + '</div>' + body
    + '<div class="pd-foot"><span class="muted" id="pd-count" style="font-size:12px">勾上 ' + onN + ' 项</span><button class="btn sm" data-act="pref-import-ok">确认导入勾上的</button>'
    + '<button class="btn sm ghost" data-act="pref-import-cancel">算了</button>'
    + '<button class="linkbtn" data-act="pref-diff-all" data-v="1">全勾</button><button class="linkbtn" data-act="pref-diff-all" data-v="0">全不勾</button></div></div>';
}
// 这一项最近一次谁、什么时候改的（§45.3 的改动小本子）
function prefWhen(k) {
  const ch = candState.prefChanged || {};
  const hit = ch['account:' + k] || ch['device:' + k];
  if (!hit) return '';
  const t = String(hit.at || '');
  return '<div class="pref-when">' + esc((hit.by || '我') + ' · ' + (t.slice(5, 10) + ' ' + t.slice(11, 16))) + '</div>';
}
function prefLogBlock() {
  const all = candState.prefLog || [];
  const fk = candState.prefLogKey || '';
  const rk = candState.prefLogRange || 'all';
  const thisDevOnly = !!candState.prefLogDevOnly;
  const dev = candState.prefDev || '';
  // 按「谁」筛（§51）：多人共用一台机器时，光看时间段与机器分不出是谁动的
  const who = candState.prefLogWho || '';
  const whoList = ((candState.prefWhos || []).slice()).concat(all.map((x) => String(x.by || '')).filter(Boolean));
  const whos = whoList.filter((w, i) => w && whoList.indexOf(w) === i).slice(0, 8);
  // 时间段（§47.2）：今天 / 近 7 天 / 近 30 天，按记录时间 at 卡；at 缺的按「很早」算，只在不筛时间时露出来
  const nowMs = Date.now();
  const cut = rk === 'day' ? (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })()
    : rk === 'week' ? nowMs - 7 * 86400000
    : rk === 'month' ? nowMs - 30 * 86400000 : 0;
  const list = all.filter((x) => {
    if (fk && (x.keys || []).indexOf(fk) < 0) return false;
    if (thisDevOnly && x.dev && x.dev !== dev) return false;
    if (who && String(x.by || '') !== who) return false;
    if (cut) { const t = Date.parse(String(x.at || '')); if (!t || t < cut) return false; }
    return true;
  });
  const opts = ['<option value="">全部项</option>'].concat(Object.keys(PREF_LABELS).map((k) => '<option value="' + esc(k) + '"' + (fk === k ? ' selected' : '') + '>' + esc(PREF_LABELS[k]) + '</option>')).join('');
  const rOpts = [['all', '全部时间'], ['day', '今天'], ['week', '近 7 天'], ['month', '近 30 天']]
    .map((x) => '<option value="' + x[0] + '"' + (rk === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('');
  const wOpts = ['<option value="">谁改的：全部</option>'].concat(whos.map((w) => '<option value="' + esc(w) + '"' + (who === w ? ' selected' : '') + '>' + esc(w) + '</option>')).join('');
  const filtering = !!(fk || thisDevOnly || cut || who);
  const head = '<div class="ph-t">改动记录 · ' + (filtering ? '筛出 ' + list.length + ' / ' : '') + all.length + ' 条'
    + '<select class="pref-sel sm" data-act="pref-log-key">' + opts + '</select>'
    + '<select class="pref-sel sm" data-act="pref-log-range">' + rOpts + '</select>'
    + '<select class="pref-sel sm" data-act="pref-log-who">' + wOpts + '</select>'
    + '<label class="ph-dev"><input type="checkbox" data-act="pref-log-dev"' + (thisDevOnly ? ' checked' : '') + '> 只看这台机器</label>'
    + '<button class="linkbtn" data-act="pref-log">' + (candState.prefLogOpen ? '收起' : '展开') + '</button>'
    + (all.length ? '<button class="linkbtn" data-act="pref-log-export">导出</button>' : '')
    + (all.length ? '<button class="linkbtn" data-act="pref-log-clear">清空</button>' : '')
    + '</div>';
  if (!all.length) return '<div class="pref-hlog">' + head + '<div class="muted" style="font-size:12px">还没有改动记录：换区间、改筛选、导入、恢复默认都会记一条。</div></div>';
  const rows = list.slice(0, candState.prefLogOpen ? 30 : 3).map((x) => {
    const t = String(x.at || '');
    const ks = (x.keys || []).map((k) => PREF_LABELS[k] || k).join('、');
    const devTag = x.dev ? ' · 机器 ' + esc(String(x.dev).slice(-8)) : '';
    return '<div class="ph-row"><span class="ph-at">' + esc(t.slice(5, 16).replace('T', ' ')) + '</span>'
      + '<span class="ph-act">' + esc(x.action || '改') + (x.layer === 'device' ? '（这台机器）' : '（账号）') + '</span>'
      + '<span class="ph-ks">' + esc(ks || '—') + (x.detail ? ' · ' + esc(x.detail) : '') + '<i class="ph-devtag">' + devTag + '</i></span>'
      + '<span class="ph-by">' + esc(x.by || '我') + '</span></div>';
  }).join('');
  const empty = list.length ? '' : '<div class="muted" style="font-size:12px">这个筛选下没有记录。</div>';
  const ask = candState.prefLogClearAsk
    ? '<div class="ph-row"><span class="ph-at">清空</span><span class="ph-ks">清掉这个账号的 ' + all.length + ' 条改动记录？偏好本身一项都不动<i class="ph-devtag"></i></span>'
      + '<button class="btn sm" data-act="pref-log-clear-ok">确认清空</button><button class="btn sm ghost" data-act="pref-log-clear-cancel">算了</button></div>'
    : '';
  return '<div class="pref-hlog">' + head + ask + rows + empty + '</div>';
}
// 刚恢复默认的那一层（§46.2 留底，可撤销）
function resetUndoBlock() {
  const list = candState.prefResets || [];
  if (!list.length) return '';
  const rows = list.map((x) => {
    const t = String(x.at || '');
    const lab = x.scope === 'device' ? '这台机器' + (x.dev ? '（' + String(x.dev).slice(-8) + '）' : '') : '账号';
    const asking = candState.prefUndoFor && candState.prefUndoFor.scope === x.scope;
    if (asking) {
      return '<div class="pa-row"><b>' + esc(lab) + '</b><span class="muted">把这一层写回去？会覆盖掉现在这几项的值</span>'
        + '<button class="btn sm" data-act="pref-undo-reset-ok" data-scope="' + esc(x.scope) + '">确认撤销</button>'
        + '<button class="btn sm ghost" data-act="pref-undo-reset-cancel">算了</button></div>';
    }
    return '<div class="pa-row"><b>' + esc(lab) + '</b><span class="muted">' + x.count + ' 项 · ' + esc(t.slice(5, 16).replace('T', ' ')) + '</span>'
      + '<button class="btn sm" data-act="pref-undo-reset" data-scope="' + esc(x.scope) + '">撤销恢复默认</button></div>';
  }).join('');
  return '<div class="pref-accs"><div class="pa-t">刚恢复默认的层（也留一手，撤销就写回去了）</div>' + rows + '</div>';
}

function prefPaneHTML() {
  const p = candState.prefs || {};
  const L = candState.prefLayers || { account: {}, device: {} };
  const acc = L.account || {};
  const dev = L.device || {};
  const keys = Object.keys(PREF_LABELS);
  const n = keys.filter((k) => p[k] != null && p[k] !== '' && !(Array.isArray(p[k]) && !p[k].length)).length;
  const scope = candState.prefScope === 'device' ? 'device' : 'account';
  const rows = keys.map((k) => {
    const from = (acc[k] != null && acc[k] !== '') ? '账号' : ((dev[k] != null && dev[k] !== '') ? '这台机器' : '默认');
    return '<tr><td>' + esc(PREF_LABELS[k]) + '</td><td>' + prefControl(k, p[k]) + '</td>'
      + '<td><span class="pref-src ' + (from === '默认' ? '' : 'on') + '">' + esc(from) + '</span>' + prefWhen(k) + '</td></tr>';
  }).join('');
  const pend = candState.prefPending;
  const accs = (candState.prefAccounts || []).filter((x) => x.account !== (candState.prefAccount || 'yibaijia001') && x.count > 0);
  const accBlock = accs.length
    ? '<div class="pref-accs"><div class="pa-t">这台机器上还记着 ' + accs.length + ' 个账号的偏好（点「拿来用」会先看差异，再决定写不写）</div>'
      + accs.map((x) => '<div class="pa-row"><b>' + esc(x.account) + '</b><span class="muted">' + x.count + ' 项</span>'
        + '<button class="btn sm ghost" data-act="pref-take" data-a="' + esc(x.account) + '">拿来用</button>'
        + '<button class="btn sm ghost" data-act="pref-drop" data-a="' + esc(x.account) + '">清掉</button>'
        + (candState.prefDropFor === x.account ? '<span class="pa-ask">清掉 ' + esc(x.account) + ' 那 ' + x.count + ' 项？<button class="btn sm" data-act="pref-drop-ok" data-a="' + esc(x.account) + '">确认清掉</button><button class="btn sm ghost" data-act="pref-drop-cancel">算了</button></span>' : '') + '</div>').join('')
      + '</div>'
    : '';
  const drops = (candState.prefDropped || []);
  const dropBlock = drops.length
    ? '<div class="pref-accs"><div class="pa-t">刚清掉的账号（清掉也留一手，能挑着恢复）</div>'
      + drops.map((x) => {
          const open = candState.prefRestoreFor === x.account;
          const items = open ? Object.keys(x.prefs || {}).map((k) => {
            const on = (candState.prefRestoreChecked || {})[k] !== false;
            return '<li><input type="checkbox" class="pr-ck" data-k="' + esc(k) + '"' + (on ? ' checked' : '') + '> '
              + esc(PREF_LABELS[k] || k) + '：' + esc(prefShow(k, (x.prefs || {})[k])) + '</li>';
          }).join('') : '';
          return '<div class="pa-row wrap"><b>' + esc(x.account) + '</b><span class="muted">' + x.count + ' 项 · ' + esc(String(x.at || '').slice(5, 16).replace('T', ' ')) + '</span>'
            + '<button class="btn sm' + (open ? ' ghost' : '') + '" data-act="pref-restore" data-a="' + esc(x.account) + '">' + (open ? '收起' : '挑着恢复') + '</button>'
            + (open ? '<div class="pr-box"><ul class="pr-list">' + items + '</ul><div class="pr-foot">'
                + '<button class="btn sm" data-act="pref-restore-ok" data-a="' + esc(x.account) + '">恢复勾上的</button>'
                + '<button class="btn sm ghost" data-act="pref-restore-cancel">算了</button>'
                + '</div></div>' : '')
            + '</div>';
        }).join('')
      + '</div>'
    : '';
  const cf = candState.prefReset
    ? '<div class="pref-confirm">恢复默认会清掉「' + (scope === 'device' ? '这台机器' : '账号 ' + (candState.prefAccount || 'yibaijia001')) + '」记住的 ' + n + ' 项（业务数据不动）<button class="btn sm" data-act="pref-reset-ok">确认恢复</button><button class="btn sm ghost" data-act="pref-reset-cancel">算了</button></div>'
    : '';
  return '<div class="section pref-pane"><header><h3>这台机器记住的偏好</h3>'
    + '<div class="right"><span class="muted">账号 ' + esc(candState.prefAccount || 'yibaijia001') + ' · ' + n + ' 项</span>'
    + '<span class="muted" style="margin-left:8px">以后改动记到</span>'
    + '<div class="seg sm"><button class="' + (scope === 'account' ? 'on' : '') + '" data-act="pref-scope" data-v="account">账号</button>'
    + '<button class="' + (scope === 'device' ? 'on' : '') + '" data-act="pref-scope" data-v="device">这台机器</button></div>'
    + '<button class="btn sm ghost" data-act="pref-export">导出</button>'
    + '<button class="btn sm ghost" data-act="pref-export-both">两层一起导出</button>'
    + '<button class="btn sm ghost" data-act="pref-import">导入</button>'
    + '<button class="btn sm ghost" data-act="pref-reset">恢复默认</button></div></header>'
    + '<div class="body tight"><table class="table pref-table"><thead><tr><th>记的是哪一项</th><th>现在的值（可以直接改）</th><th style="width:96px">来自</th></tr></thead><tbody>' + rows + '</tbody></table>'
    + '<input type="file" id="pref-file" accept=".json,application/json" style="display:none" />'
    + '<div class="muted pref-foot">存在服务端两层：<b>db.prefs[账号]</b>（换浏览器、换机器登录也还在）和 <b>db.prefsDev[这台机器]</b>（只在这台机器上生效）；两层同名时账号层盖住本机层。「恢复默认」只清当前选中的那一层，不动候选人、岗位、平台原值这些业务数据。</div>'
    + (pend ? prefDiffHTML(pend) : '')
    + accBlock + dropBlock + resetUndoBlock() + prefLogBlock()
    + cf
    + '</div></div>';
}

/* ============================================================
   §83 F：同步简历两步向导（对齐原版 #/resume-sharing）
   原版实测结构（只读取证）：
     页头「同步简历」+〔返回人才库〕，步骤条 ① 选择简历 ② 选择接收人
     第一步：5 个筛选（部门/员工/平台/联系方式/获取时间）+ 搜索框 + 〔选择今天全部〕〔选择昨天全部〕〔清空〕
             + 「已选 N 份」+ 表格（勾选/候选人/来源员工/来源/获取时间↓/分享时间）+ 「共 N 份」+ 分页
             + 〔下一步 · 选择接收人〕（未选时禁用）
     第二步：部门筛选 + 〔搜索员工〕+ 员工勾选列表 + 「N 份简历 × M 名接收人」+〔上一步〕〔确认发送〕（M=0 时禁用）
   ============================================================ */
const RS_CONTACT_OPTS = [['', '全部联系方式'], ['wechat', '有微信'], ['phone', '有电话']];
const RS_TIME_OPTS = [['', '全部时间'], ['today', '今天'], ['yesterday', '昨天'], ['week', '近 7 天'], ['month', '近 30 天']];
const RS_PAGE_SIZE = 10;

function rsState() {
  if (!S.rs) {
    S.rs = {
      step: 1,
      sel: [],   // 选中的候选人 id（数组便于持久化与判重）
      recv: [],  // 选中的接收人 id
      f: { dept: '', emp: '', plat: '', contact: '', time: '', q: '' },
      page: 1,
      empQ: '',
    };
  }
  return S.rs;
}

function rsFmt(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const p2 = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' '
    + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
}

// 筛选在前端做：数据量是「本账号收到的简历」，几十条量级，不上后端更省一次往返
function rsFiltered() {
  const st = rsState();
  const f = st.f;
  const today = localDayStr(new Date());
  const yest = localDayStr(new Date(Date.now() - 86400000));
  const weekFrom = localDayStr(new Date(Date.now() - 6 * 86400000));
  const monthFrom = localDayStr(new Date(Date.now() - 29 * 86400000));
  return ((S.rsData || {}).rows || []).filter((r) => {
    if (f.dept && r.dept !== f.dept) return false;
    if (f.emp && r.owner !== f.emp) return false;
    if (f.plat && r.platform !== f.plat) return false;
    if (f.contact === 'wechat' && !r.hasWechat) return false;
    if (f.contact === 'phone' && !r.hasPhone) return false;
    if (f.time) {
      const k = r.gotAt ? localDayStr(new Date(r.gotAt)) : '';
      if (!k) return false;
      if (f.time === 'today' && k !== today) return false;
      if (f.time === 'yesterday' && k !== yest) return false;
      if (f.time === 'week' && !(k >= weekFrom && k <= today)) return false;
      if (f.time === 'month' && !(k >= monthFrom && k <= today)) return false;
    }
    if (f.q) {
      const q = String(f.q).toLowerCase();
      const hay = (r.name + ' ' + r.phone + ' ' + r.wechat).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function rsSelSet() { return new Set(rsState().sel); }
function rsRecvSet() { return new Set(rsState().recv); }

function renderResumeShare() {
  const st = rsState();
  const data = S.rsData || { rows: [], receivers: [], depts: [] };
  const rows = rsFiltered();
  const sel = rsSelSet();
  const pages = Math.max(1, Math.ceil(rows.length / RS_PAGE_SIZE));
  if (st.page > pages) st.page = pages;
  const pageRows = rows.slice((st.page - 1) * RS_PAGE_SIZE, st.page * RS_PAGE_SIZE);

  const head = `<div class="page-head">
      <div><div class="page-title">${esc(t('同步简历'))}</div>
        <div class="page-sub">把平台上收到的简历发给同事或厂里：先选简历，再选接收人</div></div>
      <div class="right"><button class="btn sm ghost" data-act="rs-back">返回人才库</button></div>
    </div>`;

  const steps = `<div class="rs-steps">
      <span class="rs-step ${st.step === 1 ? 'on' : 'done'}"><i>①</i> 选择简历</span>
      <span class="rs-step ${st.step === 2 ? 'on' : ''}"><i>②</i> 选择接收人</span>
    </div>`;

  if (st.step === 1) {
    const optHtml = (arr, cur) => arr.map(([k, label]) => `<option value="${esc(k)}" ${cur === k ? 'selected' : ''}>${esc(label)}</option>`).join('');
    const respOpts = [['', '全部员工']].concat((data.receivers || []).map((m) => [m.name, m.name]));
    const platOpts = [['', '全部平台']].concat(
      [...new Set((data.rows || []).map((r) => r.platform).filter(Boolean))].map((k) => {
        const hit = (data.rows || []).find((r) => r.platform === k);
        return [k, hit ? hit.platformLabel : k];
      }));
    const tools = `<div class="rs-tools">
        <select class="select" id="rs-f-dept">${optHtml([['', '全部部门']].concat((data.depts || []).map((d) => [d.name, d.name])), st.f.dept)}</select>
        <select class="select" id="rs-f-emp">${optHtml(respOpts, st.f.emp)}</select>
        <select class="select" id="rs-f-plat">${optHtml(platOpts, st.f.plat)}</select>
        <select class="select" id="rs-f-contact">${optHtml(RS_CONTACT_OPTS, st.f.contact)}</select>
        <select class="select" id="rs-f-time">${optHtml(RS_TIME_OPTS, st.f.time)}</select>
        <label class="search">${ICON.search}<input id="rs-f-q" placeholder="搜索姓名、电话、微信" value="${esc(st.f.q)}" /></label>
      </div>`;

    const quick = `<div class="rs-quick">
        <button class="btn sm ghost" data-act="rs-quick" data-k="today">选择今天全部</button>
        <button class="btn sm ghost" data-act="rs-quick" data-k="yesterday">选择昨天全部</button>
        <button class="btn sm ghost" data-act="rs-quick" data-k="clear">清空</button>
        <span class="muted">已选 <b>${sel.size}</b> 份</span>
      </div>`;

    const allPageChecked = pageRows.length > 0 && pageRows.every((r) => sel.has(r.candidateId));
    const trs = pageRows.map((r) => `<tr class="${sel.has(r.candidateId) ? 'on' : ''}">
        <td><input type="checkbox" class="ck" data-act="rs-sel-cand" data-id="${esc(r.candidateId)}" ${sel.has(r.candidateId) ? 'checked' : ''}></td>
        <td><b>${esc(r.name)}</b></td>
        <td class="muted">${esc(r.owner || '—')}</td>
        <td>${esc(r.platformLabel || '—')}</td>
        <td class="muted">${rsFmt(r.gotAt)}</td>
        <td class="muted">${rsFmt(r.sharedAt)}</td>
      </tr>`).join('') || '<tr><td colspan="6"><div class="empty-state">这个筛选下没有简历</div></td></tr>';

    const foot = `<div class="rs-foot">
        <span class="muted">共 ${rows.length} 份</span>
        <div class="rs-page">
          <button class="btn sm ghost" data-act="rs-page" data-p="${st.page - 1}" ${st.page <= 1 ? 'disabled' : ''}>上一页</button>
          <span class="muted">${st.page} / ${pages}</span>
          <button class="btn sm ghost" data-act="rs-page" data-p="${st.page + 1}" ${st.page >= pages ? 'disabled' : ''}>下一页</button>
        </div>
        <button class="btn primary" data-act="rs-next" ${sel.size ? '' : 'disabled'}>下一步 · 选择接收人</button>
      </div>`;

    return `<div class="main rs-page">${head}<div class="page-body">${steps}
      <div class="section"><div class="body">
        ${tools}${quick}
        <table class="table rs-table">
          <thead><tr>
            <th style="width:34px"><input type="checkbox" class="ck" data-act="rs-sel-page" ${allPageChecked ? 'checked' : ''} title="全选本页"></th>
            <th style="width:150px">候选人</th>
            <th style="width:150px">来源员工</th>
            <th style="width:130px">来源</th>
            <th style="width:190px">获取时间 ↓</th>
            <th style="width:190px">分享时间</th>
          </tr></thead>
          <tbody>${trs}</tbody>
        </table>
        ${foot}
      </div></div>
      <p class="hint muted">简历只有截图、平台拉不到？<button class="linkbtn" data-act="ocr-open">用本机 OCR 补一份</button></p>
    </div></div>`;
  }

  // ---------- 第二步：选择接收人 ----------
  const recv = rsRecvSet();
  const q = String(st.empQ || '').toLowerCase();
  const recvRows = (data.receivers || []).filter((m) => !q || (m.name + ' ' + m.dept).toLowerCase().includes(q));

  const deptOnly = st.f.dept || '';
  const recvByDept = deptOnly ? recvRows.filter((m) => m.dept === deptOnly) : recvRows;

  const recvHtml = recvByDept.map((m) => `<label class="rs-recv ${recv.has(m.id) ? 'on' : ''}">
      <input type="checkbox" class="ck" data-act="rs-sel-recv" data-id="${esc(m.id)}" ${recv.has(m.id) ? 'checked' : ''}>
      <span class="rs-recv-n">${esc(m.name)}</span>
      <span class="rs-recv-d">${esc(m.dept)}</span>
    </label>`).join('') || '<div class="empty-state">这个条件下没有员工</div>';

  return `<div class="main rs-page">${head}<div class="page-body">${steps}
    <div class="section"><div class="body">
      <div class="rs-tools">
        <select class="select" id="rs-f-dept">${[['', '全部部门']].concat((data.depts || []).map((d) => [d.name, d.name]))
          .map(([k, label]) => `<option value="${esc(k)}" ${st.f.dept === k ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>
        <label class="search">${ICON.search}<input id="rs-emp-q" placeholder="搜索员工" value="${esc(st.empQ)}" /></label>
      </div>
      <div class="rs-recv-list">${recvHtml}</div>
    </div></div>
    <div class="rs-foot">
      <span class="muted">${rsState().sel.length} 份简历 × ${recv.size} 名接收人</span>
      <div class="rs-page">
        <button class="btn sm ghost" data-act="rs-prev">上一步</button>
        <button class="btn primary" data-act="rs-confirm" ${recv.size ? '' : 'disabled'}>确认发送</button>
      </div>
    </div>
    <p class="hint muted">确认发送会给每份简历生成一条分享链接（7 天有效），并把接收人记在这条分享上；本机没有真的企业微信/短信通道，链接要你自己转发。</p>
  </div></div>`;
}

function renderStats() {
  const d = candState.personal;
  if (!d) return `<div class="main"><div class="empty-state"><span class="spin"></span>加载中…</div></div>`;
  const t = d.today;
  const rl = d.rangeLabel || '今天';
  const isDay = d.range === 'day';
  // 较昨日对照：仅「今天」区间有昨天可比；trend 末项为今天，倒数第二项为昨天
  const tr = d.trend || [];
  const todayKey = d.to; // day 区间首尾均为今天
  const todayIdx = tr.findIndex((x) => x.d === todayKey);
  const yRow = todayIdx > 0 ? tr[todayIdx - 1] : (tr.length > 1 ? tr[tr.length - 2] : null);
  const diffPct = (cur, prev) => (!isDay || prev == null || prev === 0) ? null : Math.round(((cur - prev) / prev) * 100);
  const diffHtml = (pct) => pct == null ? '' : `<div class="d ${pct < 0 ? 'down' : ''}">${pct >= 0 ? '↑' : '↓'} ${Math.abs(pct)}% 较昨日</div>`;

  const cards = [
    { k: '主动打招呼', v: t.greets, d: t.leads + ' 条线索进跟进', diff: diffPct(t.greets, yRow && yRow.g) },
    { k: '主动来聊', v: t.inbound == null ? 0 : t.inbound, d: '窗口内主动投递', diff: null },
    // §83 D2：复聊不再是「口径待接入」——按消息序列算真数：同一候选人窗口内第 2 条及以后的 AI 主动消息
    { k: '复聊', v: t.rechat == null ? 0 : t.rechat, d: (t.rechatPeople ? t.rechatPeople + ' 人二次触达' : '二次触达条数'), diff: null },
    { k: '收到回复', v: t.replies == null ? 0 : t.replies, d: '回过话的人数', diff: null },
    { k: '已获联系方式', v: t.contacts, d: '转化 ' + t.conversion + '%', diff: diffPct(t.contacts, yRow && yRow.c) },
  ];
  const cardHtml = cards.map(function (c) {
    return '<div class="stat"><div class="k">' + esc(c.k) + '</div><div class="v">' + c.v + '</div>'
      + '<div class="d">' + esc(c.d) + '</div>' + diffHtml(c.diff) + '</div>';
  }).join('');
  // §86 #33：原版「今天」五项产出全为 0 时不出五张 0 卡，而是整块空态：
  // 「今天还没有产出 / 打招呼、来聊、复聊、回复、联系方式都是 0 /〔看近 30 天〕」（18:20 原版实机正处该空态，逐字取证）。
  // 复刻以前无论有没有数都渲染五张卡，今天没产出时与原版差一整屏。
  const outZero = isDay && ['greets', 'inbound', 'rechat', 'replies', 'contacts']
    .every((k) => !Number(t[k] || 0));
  const outBody = outZero
    ? '<div class="stats-empty"><b>今天还没有产出</b><span>打招呼、来聊、复聊、回复、联系方式都是 0</span>'
      + '<button class="btn sm" data-act="stats-range" data-r="month">看近 30 天</button></div>'
    : '<div class="grid c4">' + cardHtml + '</div>'

  // 原版「招乎产出」是一张卡：卡头写标题，右上角跟区间；这里把区间也放在卡头上（另外两个 tab 的区间在页头）。
  const outPane = '<div class="page-body">'
    + (d.note ? '<div class="muted" style="margin:-4px 0 10px">' + esc(d.note) + '</div>' : '')
    + '<div class="section"><header><h3>招乎产出</h3><div class="right">' + statsRangeSeg()
      + '<button class="btn sm ghost" data-act="stats-export" data-who="personal">导出 CSV</button>'
      + '<span class="muted">' + esc(d.from) + ' ~ ' + esc(d.to) + '</span></div></header>'
    + '<div class="body">' + outBody
    // 空态时原版卡里只有那三行，「入职 / 在聊」是复刻自加的第二排，跟着一起收起来
    + (outZero ? '' : '<div class="grid c4 stats-result stats-result-5" style="margin-top:14px">'
      + '<div class="stat"><div class="k">' + rl + '入职</div><div class="v">' + t.onboarded + '</div><div class="d">在库已入职 ' + t.onboardedAll + ' 人</div></div>'
      + '<div class="stat"><div class="k">在聊（AI 托管）</div><div class="v">' + t.chatting + '</div><div class="d">未读 ' + t.unread + '</div></div>'
    + '</div>') + '</div></div>'
    + '<div class="section"><header><h3>按天看产出</h3><div class="right"><span class="legend"><span><i style="background:rgb(var(--c-brand-500))"></i>招呼</span><span><i style="background:rgb(var(--c-brand-300))"></i>联系方式</span></span></div></header>'
    + '<div class="body"><div class="muted" style="font-size:12.5px;line-height:19px;margin-bottom:10px">每天打了多少招呼、换到多少联系方式（最近 16 天）。</div>'
    + sparkBars(tr) + '</div></div>'
    + '<div class="section"><header><h3>给你的建议</h3></header><div class="body">'
    + d.advice.map(function (a) {
        return '<div style="display:flex;gap:10px;align-items:flex-start;padding:7px 0">'
          + '<span class="stage ' + (a.level === 'good' ? 's5' : (a.level === 'tip' ? 's6' : 's4')) + '">'
          + (a.level === 'good' ? '值得加' : (a.level === 'tip' ? '可考虑' : '该收手')) + '</span>'
          + '<span>' + esc(a.text) + '</span></div>';
      }).join('')
    + '</div></div></div>';

  // 线索节点：原版顶部是「当前停在 · 不随时间窗变化」的 8 段条 + 入职 / 逾期待办 / 到面→入职 三张卡，
  // 再往下是每段人数、流失原因；区间在页头右上角。
  const stage8 = [['reply', '平台回复'], ['lead', '获取线索'], ['following', '跟进中'], ['invited', '已邀约'], ['interviewed', '已到面'], ['pending_onboard', '待入职'], ['onboarded', '已入职'], ['active', '在职']];
  const sc = (d.stages && d.stages.counts) || {};
  const strip = stage8.map(function (kv) {
    return '<div class="fs-box"><div class="fs-k">' + kv[1] + '</div><div class="fs-v">' + (sc[kv[0]] || 0) + '</div></div>';
  }).join('');
  const fs0 = d.funnel || {};
  const reach = fs0.reach || 0;
  const barRows = [['触达', fs0.reach], ['回过话', fs0.replied], ['换到联系方式', fs0.contact], ['到面', fs0.interviewed], ['入职', fs0.onboarded]].map(function (kv) {
    const v = kv[1] || 0;
    return '<div class="bar-row"><span>' + kv[0] + '</span><span class="track"><i style="width:' + (reach ? Math.round((v / reach) * 100) : 0) + '%"></i></span><span class="v">' + v + '</span></div>';
  }).join('');
  const ioRate = fs0.interviewed ? Math.round(((fs0.onboarded || 0) / fs0.interviewed) * 100) + '%' : '—';
  const lostBlock = (d.lostList && d.lostList.length)
    ? '<div class="bars">' + d.lostList.map(function (x) {
        return '<div class="bar-row"><span>' + esc(x.reason) + '</span><span class="track"><i style="width:' + Math.round((x.count / d.lostList[0].count) * 100) + '%"></i></span><span class="v">' + x.count + '</span></div>';
      }).join('') + '<div class="muted" style="font-size:12px;margin-top:8px">' + esc(rl) + '一共流失 ' + d.lostTotal + ' 人；在库里标「不合适 / 流失」时选的原因也记在这里。</div></div>'
    : '<div class="muted" style="font-size:12.5px;padding:2px 0 4px">' + esc(rl) + '没有流失记录。</div>';
  const funnelPane = '<div class="page-body">'
    + '<div class="section"><header><h3>当前停在 · 不随时间窗变化</h3><div class="right muted">流失 ' + ((d.stages && d.stages.lost) || 0) + ' · 共 ' + ((d.stages && d.stages.total) || 0) + ' 条线索</div></header>'
    + '<div class="body"><div class="fs-strip">' + strip + '</div>'
    + '<div class="muted stocknote" style="font-size:11.5px;margin-top:8px">这 8 格是候选人此刻停在哪一步的存量，不随上方时间区间变化。</div>'
    + '<div class="grid c3">'
      + '<div class="stat"><div class="k">入职</div><div class="v fs-good">' + t.onboarded + '</div><div class="d">终点指标 · 本窗口</div></div>'
      + '<div class="stat"><div class="k">逾期待办</div><div class="v fs-bad">' + ((d.stages && d.stages.overdue) || 0) + '</div><div class="d">截止已过、没销账</div></div>'
      + '<div class="stat"><div class="k">到面 → 入职</div><div class="v">' + ioRate + '</div><div class="d">本窗口到面与入职人数之比</div></div>'
    + '</div></div></div>'
    + '<div class="section"><header><h3>每段进入人数</h3><div class="right muted">' + esc(rl) + '</div></header>'
    + '<div class="body"><div class="bars">' + barRows + '</div>'
    + '<div class="muted" style="font-size:12px;margin-top:8px">「换到联系方式」指累计换到过的人数，不是本区间新增的量。</div></div></div>'
    + '<div class="section"><header><h3>流失原因（' + esc(rl) + '）</h3></header><div class="body">' + lostBlock + '</div></div>'
    + '</div>';

  // 平台数据：原版顶部一句「平台官方口径…」+ 平台/区间/采集控制，然后本期概览、数据状态、逐日折线。
  const platPane = '<div class="page-body">'
    + platPaneHTML(candState.platStats)
    + '<div class="section"><header><h3>在库线索口径（本系统记账）</h3><div class="right muted">和上面的平台原值不是同一套数</div></header>'
    + '<div class="body tight"><table class="table"><thead><tr><th>平台</th><th>在招岗位</th><th>线索</th><th>回过话</th><th>有联系方式</th></tr></thead><tbody>'
    + d.platform.map(function (p) {
        return '<tr><td><b>' + esc(p.name) + '</b>' + (p.newIn ? ' <span class="tag hosted" style="margin-left:4px">' + (d.range === 'day' ? '今日' : '新增') + ' +' + p.newIn + '</span>' : '') + '</td>'
          + '<td class="num">' + p.posts + '</td><td class="num">' + p.greets + '</td><td class="num">' + p.replies + '</td><td class="num">' + p.contacts + '</td></tr>';
      }).join('')
    + '</tbody></table></div></div></div>';

  const tab = candState.statsTab || 'output';
  const head = '<div class="page-head stats-head"><div class="stats-tabs">'
    + STATS_TABS.map(function (kv) {
        return '<button class="stats-tab' + (tab === kv[0] ? ' on' : '') + '" data-act="stats-tab" data-t="' + kv[0] + '">' + kv[1] + '</button>';
      }).join('')
    + '</div>' + (tab === 'funnel' ? '<div class="right">' + statsRangeSeg() + '</div>' : '') + '</div>';
  return '<div class="main">' + head + (tab === 'platform' ? platPane : (tab === 'funnel' ? funnelPane : outPane)) + '</div>';
}

/* ------------------------------ 团队数据 ------------------------------ */
const TEAM_TABS = [['overview', '团队概览'], ['efficiency', '账户人效']];

const TEAM_OV_RANGES = [["day", "今天"], ["thisweek", "本周"], ["thismonth", "本月"]];
const TEAM_EFF_RANGES = [["day", "今天"], ["week", "近 7 天"], ["month", "近 30 天"], ["quarter", "近 90 天"]];

// 团队数据：概览用自然周/自然月，人效用「近 N 天」+ 自选起止。两套各记各的，切 tab 不互相打乱。
function teamRangeSeg(d) {
  const tab = candState.teamTab || "overview";
  const eff = tab === "efficiency";
  const list = eff ? TEAM_EFF_RANGES : TEAM_OV_RANGES;
  const cur = eff ? (candState.teamEffRange || "day") : (candState.teamOvRange || "day");
  const w = (d && d.window) || null;
  let html = `<div class="seg sm">`;
  list.forEach((pair) => {
    const k = pair[0];
    let label = pair[1];
    if (!eff && k === "thismonth" && cur === k && w) label = "本月 " + String(w.from).slice(5) + " ~ " + String(w.to).slice(5);
    html += `<button class="${cur === k ? "on" : ""}" data-act="team-range" data-t="${tab}" data-r="${k}">${label}</button>`;
  });
  if (eff) {
    const cl = cur === "custom" && w && String(w.from).length === 10 ? "自选 " + String(w.from).slice(5) + " ~ " + String(w.to).slice(5) : "自选区间";
    html += `<button class="${cur === "custom" ? "on" : ""}" data-act="team-custom">${cl}</button>`;
  }
  html += `</div>`;
  if (eff) {
    // 部门下拉按两级排：顶级部门后面跟它的子部门（子部门缩进一个全角空格）。
    // 没有组织架构时用成员身上残留的 dept 兜底，至少不会给出一个空下拉。
    const dl = d.depts || [];
    const roots = dl.filter((x) => !x.parentId);
    let optHtml = '';
    let seen = [];
    roots.forEach((r) => {
      optHtml += `<option value="${esc(r.name)}"${candState.teamDept === r.name ? " selected" : ""}>${esc(r.name)}</option>`;
      seen.push(r.name);
      dl.filter((x) => x.parentId === r.id).forEach((k) => {
        optHtml += `<option value="${esc(k.name)}"${candState.teamDept === k.name ? " selected" : ""}>　└ ${esc(k.name)}</option>`;
        seen.push(k.name);
      });
    });
    dl.forEach((x) => { if (x.name && seen.indexOf(x.name) < 0) { optHtml += `<option value="${esc(x.name)}"${candState.teamDept === x.name ? " selected" : ""}>${esc(x.name)}</option>`; seen.push(x.name); } });
    (d.members || []).forEach((m) => { if (m.dept && seen.indexOf(m.dept) < 0) { optHtml += `<option value="${esc(m.dept)}"${candState.teamDept === m.dept ? " selected" : ""}>${esc(m.dept)}</option>`; seen.push(m.dept); } });
    html += `<select id="team-dept" class="hm-sel" data-act="team-dept"><option value="">全部部门</option>` + optHtml + `</select>`;
    html += `<button class="btn sm ghost" data-act="team-export">导出</button>`;
  } else {
    html += `<button class="btn sm ghost" data-act="team-export">导出</button>`;
  }
  return html;
}

function teamCustomBar() {
  const c = candState.teamCustom || { from: "", to: "" };
  return `<div class="t-custom"><span class="muted">起止</span>`
    + `<input type="date" id="tcf" class="ipt sm" value="${esc(c.from)}"><span class="muted">~</span>`
    + `<input type="date" id="tct" class="ipt sm" value="${esc(c.to)}">`
    + `<button class="btn sm" data-act="team-apply-custom">应用</button>`
    + `<button class="btn sm ghost" data-act="team-cancel-custom">算了</button></div>`;
}

function teamStageGrid(ov, d) {
  const boxes = (ov.stages || []).map((s) => `<div class="tstage${Number(s.count) === 0 ? " zero" : ""}"><b>${s.count}</b><span>${esc(s.label)}</span>`
    + `<i class="${s.waiting ? "wa" : ""}"${s.why && s.why.length ? ` title="${esc(s.why.map((x) => x.label + " " + x.n).join("；"))}"` : ""}>${s.waiting ? s.waiting + " 待办" : "没有待办"}</i></div>`).join("");
  return `<div class="section"><header><h3>当前停在 · 不随时间窗变化</h3>`
    + `<div class="right muted">流失 ${ov.lost || 0} · 共 ${ov.totalLeads || 0} 条线索</div></header>`
    + `<div class="body"><div class="tstages">${boxes}</div>`
    + `<div class="tgroups"><span>联系</span><span>约面</span><span>入职 · 终点</span></div>`
    + `<div class="muted stocknote" style="font-size:11.5px;margin-top:8px">这 8 格是候选人此刻停在哪一步的存量，不随上方时间区间变化。</div>`
    + `</div></div>`;
}

function teamMiniCards(ov, d) {
  const rate = ov.onboardingRate == null ? "—" : ov.onboardingRate + "%";
  return `<div class="tminis">`
    + `<div class="tmini"><b class="good">${ov.onboarded || 0}</b><span>入职</span><i>终点指标 · 本窗口</i></div>`
    + `<div class="tmini" title="${esc(ov.pendingOverdueNote || '')}"><b class="bad">${ov.pendingOverdue || 0}</b><span>逾期待办</span><i>截止已过、没销账</i></div>`
    + `<div class="tmini"><b>${rate}</b><span>到面 → 入职</span><i>本窗口进入面到入职的人数之比</i></div>`
    + `</div>`;
}

function teamOwnerTable(ov, d) {
  const rows = (ov.ownerRows || []).map((r) => `<tr>`
    + `<td><div class="tb-who"><span class="tb-ava" aria-hidden="true">${esc(String(r.name || '?').slice(0, 1))}</span><b>${esc(r.name)}</b></div></td>`
    + `<td class="num">${r.contacting}</td><td class="num">${r.interviewing}</td>`
    + `<td class="num">${r.pending_onboard}</td><td class="num">${r.onboarded}</td>`
    + `<td class="num ${r.overdue ? "down" : ""}">${r.overdue}</td>`
    + `<td class="num">${r.wechatAdded ? r.wechatAdded : '<span class="muted">—</span>'}</td>`
    + `<td class="num">${r.awaiting ? r.awaiting : '<span class="muted">—</span>'}</td></tr>`).join("");
  return `<div class="section"><header><h3>按归属人 · 线索停在哪一段</h3>`
    + `<div class="right muted">各段=现在停着的人；入职、逾期=本窗口 ${esc(d.from)} ~ ${esc(d.to)}</div></header>`
    + `<div class="body tight"><table class="table"><thead><tr>`
    + `<th>归属人</th><th>联系中</th><th>约面中</th><th>录用待入职</th><th>入职</th><th>逾期</th><th>加上微信</th><th>等通过</th>`
    + `</tr></thead><tbody>${rows || `<tr><td colspan="8" class="muted">还没有成员。</td></tr>`}</tbody></table></div></div>`;
}

// §64 按大区汇总：同一批「按归属人」的数，按组织架构的顶级部门（大区）再归一次。
// 两级里成员挂站点时算到它上面的大区，站点名放「站点」列；没归部门的落「未分部」，不硬塞。
function teamDeptTable(ov, d) {
  const rows = ov.deptRows || [];
  if (!rows.length) {
    return `<div class="section"><header><h3>按大区汇总</h3><div class="right muted">读的是组织架构</div></header>`
      + `<div class="body"><div class="muted" style="font-size:12.5px">还没有成员，也就没有大区可汇总。</div></div></div>`;
  }
  const body = rows.map((r) => `<tr>`
    + `<td><b>${esc(r.name)}</b>${r.sites && r.sites.length ? `<div class="muted" style="font-size:11.5px">站点：${esc(r.sites.join("、"))}</div>` : ""}</td>`
    + `<td class="num">${r.accounts}</td>`
    + `<td class="num">${r.contacting}</td><td class="num">${r.interviewing}</td>`
    + `<td class="num">${r.pending_onboard}</td><td class="num">${r.onboarded}</td>`
    + `<td class="num ${r.overdue ? "down" : ""}">${r.overdue}</td>`
    + `<td class="num">${r.wechatAdded ? r.wechatAdded : '<span class="muted">—</span>'}</td>`
    + `<td class="muted" style="font-size:11.5px">${esc((r.people || []).join("、"))}</td></tr>`).join("");
  return `<div class="section"><header><h3>按大区汇总</h3>`
    + `<div class="right muted">同一批数按组织架构归堆；入职、逾期=本窗口 ${esc(d.from)} ~ ${esc(d.to)}</div></header>`
    + `<div class="body tight"><table class="table"><thead><tr>`
    + `<th>大区</th><th>账号</th><th>联系中</th><th>约面中</th><th>录用待入职</th><th>入职</th><th>逾期</th><th>加上微信</th><th>成员</th>`
    + `</tr></thead><tbody>${body}</tbody></table>`
    + `<div class="muted" style="font-size:12px;margin-top:8px">大区取自组织架构（两级：大区 → 站点）；没归部门的算「未分部」，不摊到别的大区。同一批数和上面「按归属人」一致，只是换了个看法。</div>`
    + `</div></div>`;
}

function teamWechatBox(q, d) {
  const v = q || {};
  return `<div class="section"><header><h3>托管号加微信</h3><div class="right muted">${esc(d.from)} ~ ${esc(d.to)}</div></header>`
    + `<div class="body"><div class="tnum-row">`
    + `<div class="tnum"><b>${v.sent || 0}</b><span>申请发出</span></div>`
    + `<div class="tnum"><b class="good">${v.added || 0}</b><span>已添加</span></div>`
    + `<div class="tnum"><b>${v.failed || 0}</b><span>没加上</span></div>`
    + `</div><div class="tnum-sep"></div><div class="tnum-row small">`
    + `<span class="muted">现在</span>`
    + `<div class="tnum"><b>${v.waiting || 0}</b><span>等待求职者通过</span></div>`
    + `<div class="tnum"><b>${v.queued || 0}</b><span>排队中</span></div>`
    + `</div></div></div>`;
}

function teamEnteredBars(ov, d) {
  const en = ov.entered || {};
  const rowsList = [["reply", "平台回复"], ["lead", "获取线索"], ["following", "跟进中"], ["invited", "已邀约"], ["interviewed", "已到面"], ["pending_onboard", "待入职"], ["onboarded", "已入职"], ["active", "在职"]];
  const vals = rowsList.map((pair) => Number(en[pair[0]] || 0));
  const max = Math.max(1, ...vals);
  const bars = rowsList.map((pair, i) => `<div class="bar-row"><span>${pair[1]}</span>`
    + `<span class="track"><i style="width:${Math.round((vals[i] / max) * 100)}%"></i></span>`
    + `<span class="v">${vals[i]}</span></div>`).join("");
  return `<div class="section"><header><h3>每段进入人数</h3><div class="right muted">${esc(d.from)} ~ ${esc(d.to)}</div></header>`
    + `<div class="body"><div class="bars">${bars}</div>`
    + `<div class="muted" style="font-size:12px;margin-top:8px">${esc(ov.enteredNote || "")}</div></div></div>`;
}

function teamLostBox(d) {
  const list = d.lostList || [];
  const top = list.length ? list[0].count : 1;
  if (!list.length) {
    return `<div class="section"><header><h3>流失原因 · 0 人</h3></header><div class="body"><div class="muted" style="font-size:12.5px">本窗口没有流失</div></div></div>`;
  }
  const bars = list.map((x) => `<div class="bar-row"><span>${esc(x.reason)}</span>`
    + `<span class="track"><i style="width:${Math.round((x.count / top) * 100)}%"></i></span>`
    + `<span class="v">${x.count}</span></div>`).join("");
  return `<div class="section"><header><h3>流失原因 · ${d.lostTotal || 0} 人</h3></header>`
    + `<div class="body"><div class="bars">${bars}</div>`
    + `<div class="muted" style="font-size:12px;margin-top:8px">${esc(d.rangeLabel)}一共流失 ${d.lostTotal || 0} 人；在库里标「不合适 / 流失」时选的原因也记在这里。</div></div></div>`;
}

function overviewPane(d, ov) {
  const more = !!candState.teamMore;
  return `<div class="page-body">`
    + teamStageGrid(ov, d)
    + teamMiniCards(ov, d)
    + teamOwnerTable(ov, d)
    + teamDeptTable(ov, d)
    + teamWechatBox(ov.wechatQueue, d)
    + teamEnteredBars(ov, d)
    + teamLostBox(d)
    + `<div class="t-more"><button class="linkbtn" data-act="team-more">${more ? "收起" : "更多：平台对账 / 岗位 × 阶段"}</button></div>`
    + (more ? `<div class="t-more-body">${reconBlock(d.recon, d.range)}${matrixBlock(candState.matrix)}</div>` : ``)
    + `</div>`;
}

function effSummary(e) {
  const ra = e.contactRate == null ? "—" : e.contactRate + "%";
  const ri = e.inviteRate == null ? "—" : e.inviteRate + "%";
  return `<div class="eff-sum">`
    + `<div class="eff-cell"><b>${e.accounts || 0}</b><span>账户数</span><i>${e.posts || 0} 个岗位 · ${e.hosted || 0} 个托管</i></div>`
    + `<div class="eff-cell"><b>${e.seen == null ? "—" : e.seen}</b><span>看过</span><i>平台原值 · 托管岗位所属平台</i></div>`
    + `<div class="eff-cell"><b>${e.greets || 0}</b><span>打招呼</span><i>主动 ${e.active || 0} · 投递 ${e.applied || 0} · 自动聊 ${e.autoChat || 0}</i></div>`
    + `<div class="eff-cell"><b>${e.contacts || 0}</b><span>获取联系方式</span><i>获取率 ${ra}</i></div>`
    + `<div class="eff-cell"><b>${e.invited || 0}</b><span>约面</span><i>约面率 ${ri} · 到面 ${e.arrived || 0}</i></div>`
    + `<div class="eff-cell"><b>${e.onboarded || 0}</b><span>入职</span><i>本窗口报到</i></div>`
    + `</div>`;
}

function effRate(a, b) {
  if (!b) return "—";
  return Math.round((a / b) * 100) + "%";
}

// 部门列的来源：库里还没有组织架构时不能编部门名，退到账号角色并在脚注说明。
// §61.7 有部门但还没归人时也要说准：不是「没有组织架构」，是「建好了还没归」。
function deptNoteText(d) {
  const ms = d.members || [];
  if (!ms.length) return '';
  const dl = d.depts || [];
  const tops = dl.filter(function (x) { return !x.parentId; }).length;
  const kids = dl.length - tops;
  const shape = tops ? (kids ? tops + ' 个大区 / ' + kids + ' 个站点' : tops + ' 个部门') : '';
  const fromOrg = ms.filter(function (m) { return m.deptFrom === 'member' || m.deptFrom === 'org'; }).length;
  if (!dl.length) return '还没有组织架构：部门列先按账号角色显示';
  if (fromOrg === ms.length) return '部门取自组织架构（' + shape + '）';
  if (fromOrg === 0) return '组织架构里已经建了 ' + shape + '，还没把账号归进去；先按角色显示';
  return '还有 ' + (ms.length - fromOrg) + ' 个账号没归部门（架构：' + shape + '），先按角色显示';
}
function effTable(d, eff) {
  // 选顶级部门时把子部门的人一起算进来（§61.7 两级）
  const deptSet = deptNameSet(d, candState.teamDept || '');
  const all = (d.members || []).filter((m) => !candState.teamDept || deptSet.indexOf(m.dept) >= 0);
  const per = 5;
  const pages = Math.max(1, Math.ceil(all.length / per));
  const page = Math.min(Math.max(1, candState.teamPage || 1), pages);
  const rows = all.slice().sort((a, b) => (b.seen || 0) - (a.seen || 0)).slice((page - 1) * per, page * per);
  const cells = rows.map((m) => `<tr>`
    + `<td><b>${esc(m.name)}</b></td><td class="muted">${esc(m.dept || m.role || "—")}</td><td class="num">${m.posts || 0}</td>`
    + `<td class="num">${m.seen == null ? "—" : m.seen}</td>`
    + `<td class="num">${m.active || 0}</td><td class="num">${m.applied || 0}</td><td class="num">${m.autoChat || 0}</td>`
    + `<td class="num">${m.contacts}</td><td class="num">${effRate(m.contacts, m.greets)}</td>`
    + `<td class="num">${m.invited || 0}</td><td class="num">${effRate(m.invited, m.contacts)}</td><td class="num">${m.arrived || 0}</td>`
    + `<td class="num">${m.onboarded}</td></tr>`
    + (candState.teamPosts ? `<tr class="eff-sub"><td></td><td colspan="12" class="muted">岗位：${(m.postTitles || []).map(esc).join(" · ") || "（这个账号名下没有岗位）"}</td></tr>` : ``)).join("");
  const total = `<tr class="eff-total"><td>合计${candState.teamDept ? "（未筛）" : ""}</td><td></td><td class="num">${eff.posts || 0}</td>`
    + `<td class="num">${eff.seen == null ? "—" : eff.seen}</td>`
    + `<td class="num">${eff.active || 0}</td><td class="num">${eff.applied || 0}</td><td class="num">${eff.autoChat || 0}</td>`
    + `<td class="num">${eff.contacts || 0}</td><td class="num">${effRate(eff.contacts, eff.greets)}</td>`
    + `<td class="num">${eff.invited || 0}</td><td class="num">${effRate(eff.invited, eff.contacts)}</td><td class="num">${eff.arrived || 0}</td>`
    + `<td class="num">${eff.onboarded || 0}</td></tr>`;
  return `<div class="section eff-tbl"><div class="body tight">`
    + `<table class="table eff-table"><thead>`
    + `<tr><th rowspan="2">账户</th><th rowspan="2">部门</th><th rowspan="2">岗位</th><th rowspan="2">看过 ↓</th>`
    + `<th colspan="3">打招呼</th><th colspan="2">联系方式</th><th colspan="3">面试</th><th rowspan="2">入职</th></tr>`
    + `<tr><th>主动</th><th>投递</th><th>自动聊</th><th>获取</th><th>获取率</th><th>约面</th><th>约面率</th><th>到面</th></tr>`
    + `</thead><tbody>${cells || `<tr><td colspan="13" class="muted">这个部门下没有账户。</td></tr>`}${total}</tbody></table>`
    + `<div class="eff-foot"><span class="muted">共 ${all.length} 个账户</span>`
    + `<span class="muted eff-deptnote" title="${esc(deptNoteText(d))}">${esc(deptNoteText(d))}</span>`
    + `<button class="linkbtn" data-act="team-posts">${candState.teamPosts ? "收起岗位" : "展开全部岗位"}</button>`
    + `<span class="eff-page"><span class="muted">${per} 条/页</span>`
    + `<button class="btn sm ghost" data-act="team-page" data-p="-1"${page <= 1 ? " disabled" : ""}>上一页</button>`
    + `<span class="muted">${page}/${pages}</span>`
    + `<button class="btn sm ghost" data-act="team-page" data-p="1"${page >= pages ? " disabled" : ""}>下一页</button>`
    + `</span></div></div></div>`;
}

// 招呼那列的覆盖说明：历史汇总到哪天、哪几天是空档。不说清楚，看到 0 会以为是那天真没打。
function greetCoverageLine(d) {
  const g = d.greetCoverage || {};
  if (!g.gaps || !g.gaps.length) return '';
  const days = g.gaps.map((x) => String(x).slice(5)).join('、');
  return `<div class="muted" style="font-size:11.5px;margin:-4px 0 8px">招呼口径：历史只按天汇总到 ${esc(g.lastTrendDay || '—')}；${esc(days)} 这 ${g.gaps.length} 天没有汇总，按 0 记（不是真没打）。</div>`;
}

// §60 组织架构面板：部门是独立实体（db.departments），账号归属靠这里选，选完人效表「部门」列就按它显示。
// §61.7 支持两级：顶级 = 大区/部门，子级 = 站点/小组；筛选选顶级时把它的子部门一起算进来。
function deptKidsOf(list, id) {
  return (list || []).filter(function (x) { return (x.parentId || '') === id; });
}
function deptNameSet(d, name) {
  const list = (d && d.depts) || [];
  const root = list.filter(function (x) { return x.name === name; })[0];
  if (!root) return name ? [name] : [];
  const names = [root.name];
  deptKidsOf(list, root.id).forEach(function (x) { if (names.indexOf(x.name) < 0) names.push(x.name); });
  return names;
}
function deptPanel(d) {
  const list = d.depts || [];
  const ms = d.members || [];
  const roots = list.filter(function (x) { return !x.parentId; });
  const ordered = [];
  roots.forEach(function (r) {
    ordered.push({ x: r, depth: 0 });
    deptKidsOf(list, r.id).forEach(function (k) { ordered.push({ x: k, depth: 1 }); });
  });
  list.forEach(function (x) { if (!ordered.some(function (o) { return o.x.id === x.id; })) ordered.push({ x: x, depth: 1 }); });
  const depts = ordered.length ? ordered.map(function (o) {
    const x = o.x;
    const sibs = list.filter(function (y) { return (y.parentId || '') === (x.parentId || ''); });
    const si = sibs.findIndex(function (y) { return y.id === x.id; });
    const pOpts = '<option value="">— 顶级（大区/部门）—</option>' + roots.filter(function (y) { return y.id !== x.id; }).map(function (y) {
      return '<option value="' + esc(y.id) + '"' + (x.parentId === y.id ? ' selected' : '') + '>' + esc(y.name) + '</option>';
    }).join('');
    const leadOpts = '<option value="">— 不设主管 —</option>' + (x.memberIds || []).map(function (id) {
      const m = ms.filter(function (y) { return y.id === id; })[0];
      return m ? '<option value="' + esc(id) + '"' + (x.leaderId === id ? ' selected' : '') + '>' + esc(m.name) + '</option>' : '';
    }).join('');
    return '<div class="dp-dept' + (o.depth ? ' dp-child' : '') + '"><b>' + esc(x.name) + '</b><span class="muted">' + x.count + ' 人</span>'
      + '<span class="muted" style="font-size:11.5px">主管：' + (x.leaderName ? esc(x.leaderName) : '未设') + '</span>'
      + '<select class="hm-sel" data-act="dept-leader" data-id="' + esc(x.id) + '" title="设部门主管">' + leadOpts + '</select>'
      + '<span class="muted" style="font-size:11.5px">上级</span><select class="hm-sel" data-act="dept-parent" data-id="' + esc(x.id) + '" data-name="' + esc(x.name) + '">' + pOpts + '</select>'
      + '<button class="linkbtn" data-act="dept-move" data-id="' + esc(x.id) + '" data-dir="up"' + (si <= 0 ? ' disabled' : '') + ' title="同上级里往上排">上移</button>'
      + '<button class="linkbtn" data-act="dept-move" data-id="' + esc(x.id) + '" data-dir="down"' + (si >= sibs.length - 1 ? ' disabled' : '') + ' title="同上级里往下排">下移</button>'
      + '<button class="linkbtn" data-act="dept-del" data-id="' + esc(x.id) + '">删掉</button></div>';
  }).join('') : '<div class="muted">还没有部门。建一个，再把账号归进去，人效表的「部门」列就按这里显示。</div>';
  const rows = ms.map(function (m) {
    // 先按账号 id 认（改名也认得出），再退回姓名
    const cur = list.filter(function (x) {
      return (x.memberIds || []).indexOf(m.id) >= 0 || (x.members || []).indexOf(m.name) >= 0;
    })[0];
    const opts = '<option value="">— 不分部门 —</option>' + roots.map(function (y) {
      const kids = deptKidsOf(list, y.id);
      const head = '<option value="' + esc(y.id) + '"' + (cur && cur.id === y.id ? ' selected' : '') + '>' + esc(y.name) + '</option>';
      const sub = kids.map(function (k) {
        return '<option value="' + esc(k.id) + '"' + (cur && cur.id === k.id ? ' selected' : '') + '>　└ ' + esc(k.name) + '</option>';
      }).join('');
      return head + sub;
    }).join('');
    return '<div class="dp-row"><span class="dp-name">' + esc(m.name) + '</span>'
      + '<span class="muted dp-role">' + esc(m.role || '') + '</span>'
      + '<select class="hm-sel" data-act="dept-assign" data-m="' + esc(m.name) + '">' + opts + '</select>'
      + '<span class="muted dp-cur">' + esc(cur ? cur.name : '按角色显示') + '</span></div>';
  }).join('');
  const pOpts = '<option value="">— 顶级（大区/部门）—</option>' + roots.map(function (y) {
    return '<option value="' + esc(y.id) + '">' + esc(y.name) + '</option>';
  }).join('');
  return '<div class="section dept-edit"><header><h3>组织架构</h3><div class="right">'
    + '<input class="ipt sm" id="dept-name" placeholder="部门名，例：招聘部" maxlength="40">'
    + '<select class="hm-sel" id="dept-parent">' + pOpts + '</select>'
    + '<button class="btn sm primary" data-act="dept-new">新建</button>'
    + '<button class="linkbtn" data-act="dept-open">收起</button></div></header>'
    + '<div class="body"><div class="dp-list">' + depts + '</div>'
    + '<div class="dp-sec">谁归哪个部门（改完立刻存；子部门跟着上级排）</div>' + rows + '</div></div>';
}
function teamDeptBar(d) {
  const open = !!candState.deptOpen;
  return '<div class="eff-deptbar"><span class="muted">部门列来自组织架构；这里可以建部门、把账号归进去。</span>'
    + '<button class="linkbtn" data-act="dept-open">' + (open ? '收起组织架构' : '组织架构') + '</button></div>'
    + (open ? deptPanel(d) : '');
}
function efficiencyPane(d, eff) {
  const upd = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  return `<div class="page-body">`
    + (candState.teamCustomOpen ? teamCustomBar() : ``)
    + `<div class="eff-top"><b>账户人效</b><span class="muted">更新于 ${upd}</span>${d.note ? `<span class="muted">${esc(d.note)}</span>` : ``}<button class="linkbtn" data-act="team-refresh">刷新</button></div>`
    + teamDeptBar(d)
    + effSummary(eff)
    + greetCoverageLine(d)
    + effTable(d, eff)
    + `</div>`;
}

function renderTeam() {
  const d = candState.team;
  if (!d) return `<div class="main"><div class="empty-state"><span class="spin"></span>加载中…</div></div>`;
  const tab = candState.teamTab || "overview";
  const ov = d.overview || { stages: [], ownerRows: [], entered: {}, wechatQueue: {} };
  const eff = d.eff || {};
  return `<div class="main">
    <div class="page-head">
      <div><div class="page-title">${esc(t('团队数据'))}</div></div>
      <div class="right">${teamRangeSeg(d)}<span class="muted">${d.members.length} 位成员</span></div>
    </div>
    <div class="ptabs">
      ${TEAM_TABS.map(([k, label]) => `<button class="ptab ${tab === k ? "active" : ""}" data-teamtab="${k}">${label}</button>`).join("")}
    </div>
    ${tab === "efficiency" ? efficiencyPane(d, eff) : overviewPane(d, ov)}
  </div>`;
}

/* 平台口径 vs 本系统记账：平台后台的数与台账的数并排摆，差在哪一目了然。
   两套数本来就不该相等（一个数平台自己，一个数我们这边），重点是「差得离谱」那一项。 */
function reconSplitBlock(rows, range) {
  const opened = (rows || []).filter((r) => candState.reconOpen[r.key]);
  const chips = (rows || []).filter((r) => (r.split || []).length).map((r) => {
    const on = !!candState.reconOpen[r.key];
    return '<button class="chip' + (on ? ' on' : '') + '" data-act="recon-split" data-k="' + esc(r.key) + '">' + esc(r.label) + '</button>';
  }).join('');
  if (!chips) return '';
  const tables = opened.map((r) => {
    const lines = (r.split || []).map((x) => {
      const d = (x.plat == null || x.ours == null) ? null : x.plat - x.ours;
      const dt = d == null ? '<span class="muted">—</span>' : d === 0 ? '一致' : '<b class="' + (d > 0 ? 'rc-up' : 'rc-down') + '">' + (d > 0 ? '+' : '') + d + '</b>';
      const oursCell = (x.ours == null ? '—' : String(x.ours)) + (x.est ? '<span class="rc-est" title="按平台后台招呼原值占比反推的种子，不是实测归属">≈ +' + x.est + '</span>' : '');
      return '<tr><td>' + esc(x.label) + '</td><td class="num">' + (x.plat == null ? '—' : x.plat) + '</td><td class="num">' + oursCell + '</td><td class="num">' + dt + '</td></tr>';
    }).join('');
    return '<div class="rc-split"><div class="rc-split-t">' + esc(r.label) + ' · 按平台拆</div><div class="muted" style="font-size:12px;margin:2px 0 6px">' + esc(r.splitNote || '') + ((r.split || []).some((x) => x.est) ? '<br><span class="rc-est-i">≈ 后面的数是按平台后台原值占比反推的推算值，只用来解释「剩下的种子大概落在哪」，不混进上面的实测数。</span>' : '') + '</div><table class="table" style="margin:0"><thead><tr><th style="width:180px">平台</th><th style="width:150px">平台后台原值</th><th style="width:150px">本系统记账</th><th style="width:90px">差</th></tr></thead><tbody>' + lines + '</tbody></table></div>';
  }).join('');
  return '<div style="padding:6px 14px 0"><div class="muted" style="font-size:12px;margin-bottom:6px">按平台拆：点一项看它每个平台各是多少（平台原值按平台落行，本系统能按候选人来源归的才给数）。</div><div class="rc-chips">' + chips + '</div>' + tables + '</div>';
}

// 「数从哪来」：平台侧逐天、本系统侧点到人。对账表最怕的是「差 217，然后没人知道 217 怎么来的」。
function reconEvidenceBlock(rows, range) {
  const opened = (rows || []).filter((r) => candState.reconEv[r.key]);
  if (!opened.length) return '';
  const blocks = opened.map((r) => {
    const ev = r.evidence || {};
    const days = (ev.platDays || []).map((x) => '<span class="rc-day">' + esc(String(x.d).slice(5)) + ' <b>' + (x.v == null ? '—' : x.v) + '</b></span>').join('');
    const names = (ev.oursSample || []).map((c) => '<button class="rc-name" data-cand="' + esc(c.id) + '" title="' + esc(c.platform + ' · ' + String(c.at || '').slice(5, 16).replace('T', ' ')) + '">' + esc(c.name) + '</button>').join('');
    return '<div class="rc-ev"><div class="rc-ev-t">' + esc(r.label) + ' · 数从哪来</div>'
      + '<div class="rc-ev-row"><span class="rc-ev-k">平台侧逐天</span><span class="rc-days">' + (days || '<span class="muted">这个窗口没有平台原值</span>') + '</span></div>'
      + '<div class="rc-ev-row"><span class="rc-ev-k">本系统</span><span>' + (ev.oursTotal == null
        ? '<span class="muted">这一行没有本系统对应数</span>'
        : '共 <b>' + ev.oursTotal + '</b> 人' + (names ? '，前几个：' : '') + names + (ev.oursTotal > (ev.oursSample || []).length ? '<span class="muted">…</span>' : '')) + '</span></div>'
      + '<div class="rc-ev-row"><span class="rc-ev-k"></span><span><button class="linkbtn" data-act="recon-export" data-k="' + esc(r.key) + '" data-range="' + esc(range || 'week') + '">导出这批人（CSV）</button><span class="muted" style="font-size:12px;margin-left:8px">页面上只给前 8 个名字，全量在这里</span></span></div>'
      + '</div>';
  }).join('');
  return '<div style="padding:0 14px">' + blocks + '</div>';
}
// 按平台并排（§43）：把六行指标 × 每个平台拼成一张表，一眼看差在哪个平台
function reconPfTotal(x, k) {
  const cells = (x && x.cells) || {};
  return Object.keys(cells).reduce((a, key) => a + (cells[key] && cells[key][k] != null ? cells[key][k] : 0), 0);
}
function reconPfSorted(pfs) {
  const mode = candState.reconPfSort || 'fixed';
  if (mode !== 'plat' && mode !== 'ours') return pfs.slice();
  const k = mode === 'plat' ? 'plat' : 'ours';
  return pfs.slice().sort((a, b) => reconPfTotal(b, k) - reconPfTotal(a, k));
}
function reconByPfBlock(rc) {
  if (!candState.reconByPf) return '';
  const rows = rc.rows || [];
  const pfs = reconPfSorted(rc.byPf || []);
  if (!pfs.length || !rows.length) return '';
  const cell = (c, pf) => {
    const noPlat = pf && pf.hasPlat === false;
    if (!c || (c.plat == null && c.ours == null)) {
      return '<span class="muted" style="font-size:11.5px">' + (noPlat ? '这段没有这个平台的数' : '两边都没有数') + '</span>';
    }
    const plat = c.plat == null ? '—' : c.plat;
    const ours = c.ours == null ? '—' : c.ours + (c.est ? '<span class="rc-est" title="按平台后台原值占比反推的种子，不是实测归属">≈+' + c.est + '</span>' : '');
    let d = '';
    if (c.plat != null && c.ours != null) {
      const v = c.plat - c.ours;
      d = v === 0 ? '<span class="muted">一致</span>' : '<b class="' + (v > 0 ? 'rc-up' : 'rc-down') + '">' + (v > 0 ? '+' : '') + v + '</b>';
    } else if (c.plat != null) { d = '<span class="muted" style="font-size:11px">平台独有</span>'; }
    else if (c.ours != null) { d = '<span class="muted" style="font-size:11px">本系统独有</span>'; }
    return '<div>' + plat + ' / ' + ours + '</div><div style="font-size:11.5px">' + d + '</div>'
      + (noPlat ? '<div class="muted" style="font-size:10.5px">这段没采到这个平台的数</div>' : '');
  };
  const sortMode = candState.reconPfSort || 'fixed';
  const sortSeg = '<span class="muted" style="margin-right:6px">列序</span><span class="seg sm">'
    + [['fixed', '固定序'], ['plat', '按平台原值'], ['ours', '按本系统']].map(function (kv) {
      return '<button class="' + (sortMode === kv[0] ? 'on' : '') + '" data-act="recon-pf-sort" data-v="' + kv[0] + '">' + kv[1] + '</button>';
    }).join('') + '</span>';
  const noDataPfs = pfs.filter((x) => x.hasPlat === false).map((x) => x.label);
  return '<div class="rc-pf"><div class="rc-split-t">按平台并排（每格：平台原值 / 本系统记账，下面小字是差）</div>'
    + '<div class="muted" style="font-size:12px;margin:2px 0 6px">同一段窗口里逐平台对着看：差在哪个平台一目了然；'
    + (noDataPfs.length ? '这段窗口里 ' + noDataPfs.join('、') + ' 一天都没采到，那一列不参与比较（不是 0）。' : '空白表示那个平台这一行两边都没有数。')
    + '</div><div style="margin:0 0 8px">' + sortSeg + '</div>'
    + '<table class="table rc-pf-table"><thead><tr><th style="width:150px">指标</th>'
    + pfs.map((x) => '<th>' + esc(x.label) + (typeof x.platDays === 'number' ? '<div class="muted" style="font-size:11px;font-weight:400">窗口内 ' + x.platDays + ' 天有数</div>' : '') + '</th>').join('') + '</tr></thead><tbody>'
    + rows.map((r) => '<tr><td><b>' + esc(r.label) + '</b></td>'
      + pfs.map((x) => '<td class="num">' + cell((x.cells || {})[r.key], x) + '</td>').join('') + '</tr>').join('')
    + '</tbody></table></div>';
}
function reconBlock(rc, range) {
  if (!rc) return '';
  const src = rc.source || 'local-demo';
  const srcText = src === 'push' ? '外部采集通道（推送）' : src === 'pull' ? '外部采集通道（拉取）' : '本地演示采集器';
  const cov = rc.coverage || { days: 0, need: 0 };
  const rows = rc.rows || [];
  const diffOf = (r) => {
    if (r.plat == null || r.ours == null) return '<span class="muted">—</span>';
    const d = r.plat - r.ours;
    if (d === 0) return '一致';
    return '<b class="' + (d > 0 ? 'rc-up' : 'rc-down') + '">' + (d > 0 ? '+' : '') + d + '</b>';
  };
  const vsum = rows.reduce((a, r) => { const k = (r.verdict && r.verdict.kind) || 'na'; a[k] = (a[k] || 0) + 1; return a; }, {});
  const vline = rows.length
    ? '这几行里：平台偏高 ' + (vsum.more || 0) + ' 行 · 本系统偏高 ' + (vsum.less || 0) + ' 行 · 一致 ' + (vsum.same || 0) + ' 行 · 只有一边有数 ' + (vsum.na || 0) + ' 行。'
    : '';
  const vcell = (r) => {
    const v = r.verdict || { kind: 'na', text: '只有一边有数，不比' };
    const cls = v.kind === 'more' ? 'rc-up' : v.kind === 'less' ? 'rc-down' : 'muted';
    return '<span class="' + cls + '" style="font-size:12px">' + esc(v.text) + '</span>';
  };
  const platText = rows.some((r) => r.plat != null) ? '' : '<div class="muted" style="font-size:12px;padding:6px 14px 0">这个区间里没有平台原值快照可对（' + esc((rc.platforms || []).join('、')) + ' · 已采 ' + cov.days + ' / ' + cov.need + ' 天），下面只列本系统台账。今天这种还没采到的日子，可以就地补一次：<button class="btn sm ghost" data-act="plat-backfill">现在补采</button></div>';
  return `<div class="section" style="margin-top:14px">
    <header><h3>平台口径 vs 本系统记账${rc.window ? ` · ${esc(rc.window.label)}` : ''}</h3><div class="right"><button class="btn sm ghost" data-act="recon-byPf">${candState.reconByPf ? '收起按平台并排' : '按平台并排'}</button><span class="pc-src ${src === 'local-demo' ? '' : 'on'}">${esc(srcText)}</span><span class="muted" style="margin-left:8px">窗口内已采 ${cov.days} / ${cov.need} 天</span></div></header>
    <div class="body tight">
      <div class="muted" style="font-size:12px;padding:8px 14px 0">${vline}</div>
      <table class="table">
        <thead><tr><th style="width:170px">指标</th><th style="width:130px">平台后台原值</th><th style="width:120px">本系统记账</th><th style="width:80px">差（平台 − 本系统）</th><th>怎么读这个差 / 本系统这一列怎么来的</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr>
            <td><b>${esc(r.label)}</b>${r.evidence ? `<button class="linkbtn rc-ev-btn" data-act="recon-evidence" data-k="${esc(r.key)}">${candState.reconEv[r.key] ? '收起' : '数从哪来'}</button>` : ''}</td>
            <td class="num">${r.plat == null ? '—' : r.plat}</td>
            <td class="num">${r.ours == null ? '—' : r.ours}</td>
            <td class="num">${diffOf(r)}</td>
            <td><div>${vcell(r)}</div><div class="muted" style="font-size:12px">${esc(r.oursNote || '')}</div></td>
          </tr>`).join('')}
        </tbody>
      </table>
      ${platText}
      ${reconSplitBlock(rows, range)}
      ${reconByPfBlock(rc)}
      ${reconEvidenceBlock(rows, range)}
      <div class="muted" style="font-size:12px;padding:9px 14px 11px">两个数不是同一套口径：平台数它后台的原始事件（含平台自己的去重、重复计数规则），本系统数台账里真的发生的事。不该强行相等——平台数明显高于台账说明平台来了更多量但没接住；本系统数高于平台说明记错了账。<br>数据来源见右上角徽标：本地演示器是假的；接上采集通道后，这里就是采集器报上来的真数。</div>
    </div>
  </div>`;
}

/* 岗位 × 阶段：一眼看出哪个岗位堵在哪一步。格子能点，点了就去人才库筛出这批人。 */
function matrixBlock(mx) {
  if (!mx || !mx.rows || !mx.rows.length) return '';
  // 列按显示口径分组（不合适 + 人才库 合成一列「已淘汰」），否则会出现两个同名表头
  const cols = STAGE_GROUPS;
  const maxOfCol = {};
  cols.forEach((g) => { maxOfCol[g.key] = Math.max(1, ...mx.rows.map((r) => stageGroupCount(r.byStage, g))); });
  const cell = (r, g) => {
    const st = g.key;
    const n = stageGroupCount(r.byStage, g);
    if (!n) return `<td class="mx-c empty">·</td>`;
    // 深浅只用来抓眼睛：同一列里最多的那个格子最深
    const heat = Math.round((n / maxOfCol[st]) * 3);
    return `<td class="mx-c h${heat}"><button class="mx-cell" data-act="mx-cell" data-pos="${esc(r.positionId)}" data-stage="${esc(st)}" title="${esc(r.title)} · ${esc(stageGroupLabel(g))} · ${n} 人">${n}</button></td>`;
  };
  return `<div class="section" style="margin-top:14px">
    <header><h3>岗位 × 阶段</h3><div class="right">点格子去人才库看这批人</div></header>
    <div class="body tight">
      <div class="mx-wrap"><table class="table mx">
        <thead><tr><th class="mx-pos">岗位</th>${cols.map((g) => `<th>${esc(stageGroupLabel(g))}</th>`).join('')}<th>合计</th><th>卡在哪</th></tr></thead>
        <tbody>
          ${mx.rows.map((r) => `<tr>
            <td class="mx-pos">${r.positionId ? `<b>${esc(r.title)}</b>` : `<span class="muted">${esc(r.title)}</span>`}</td>
            ${cols.map((g) => cell(r, g)).join('')}
            <td class="num"><b>${r.total}</b></td>
            <td class="mx-stuck">${r.stuck && r.stuck.n >= 2 ? `<span class="mx-badge">${esc(stageLabel(r.stuck))} ${r.stuck.n}</span>` : '<span class="muted">—</span>'}</td>
          </tr>`).join('')}
          <tr class="mx-foot">
            <td class="mx-pos">合计</td>
            ${cols.map((g) => `<td class="num">${stageGroupCount(mx.totals, g)}</td>`).join('')}
            <td class="num"><b>${mx.totals.total || 0}</b></td><td></td>
          </tr>
        </tbody>
      </table></div>
      <div class="muted" style="font-size:12px;padding:9px 14px 11px">这块是<b>此刻的存量</b>，不随上面的区间切换（区间管的是「这段时间做了多少」，这里管的是「现在人在哪儿」）。<br>「卡在哪」= 还在流程里的人（平台线索 / 跟进中 / 已邀约 / 已到面 / 待入职）里人数最多的一格，少于 2 人不算卡住。颜色只表示同一列里的多少，不是好坏。</div>
    </div>
  </div>`;
}

/* 风控：账号出事之前先看见它。没有信号时不摆空盒子。 */
function hostBlock(info, upd) {
  if (!info) return '';
  const kb = Math.max(1, Math.round((info.dataBytes || 0) / 1024));
  const upText = !upd ? '还没检查'
    : upd.hasUpdate ? `有新版本 ${esc(upd.latest)}`
      : upd.source === 'none' ? '本地版没有云端更新源' : '已是最新';
  return `<div class="section">
    <header><h3>后台常驻</h3><div class="right">v${esc(info.version)} · 已运行 ${esc(info.uptime)}</div></header>
    <div class="body tight">
      <div class="comp"><span class="dot ok"></span><span class="nm">服务进程</span>
        <span class="dt">PID ${info.pid} · Node ${esc(info.node)} · 端口 ${info.port}</span></div>
      <div class="comp"><span class="dot ok"></span><span class="nm">数据文件</span>
        <span class="dt">${kb} KB · ${esc(info.dbPath)}</span></div>
      <div class="comp"><span class="dot ${info.autostart ? 'ok' : 'bad'}"></span><span class="nm">开机自启</span>
        <span class="dt">${info.autostart ? '已开启（登录后自动在后台启动）' : '没开——重启电脑后要手动开一次'}</span>
        <button class="btn sm" data-act="app-autostart" data-on="${info.autostart ? '0' : '1'}">${info.autostart ? '关掉' : '开启'}</button></div>
      <div class="comp"><span class="dot ${upd && upd.hasUpdate ? 'bad' : 'ok'}"></span><span class="nm">版本</span>
        <span class="dt">${upText}${upd && upd.notes ? ' · ' + esc(upd.notes) : ''}</span>
        <button class="btn sm" data-act="app-update">检查更新</button>
        <button class="btn sm" data-act="app-backup">备份数据</button></div>
      <div class="comp"><span class="dot ${candState.pair ? 'ok' : 'ok'}"></span><span class="nm">手机查看</span>
        <span class="dt">${candState.pair ? `${esc(candState.pair.url)} · 10 分钟内有效` : '扫一下，在手机上看这台机器的状态（只读）'}</span>
        <button class="btn sm" data-act="app-pair">${candState.pair ? '重新生成' : '生成二维码'}</button></div>
      ${candState.pair ? `<div style="padding:10px 12px 12px;display:flex;gap:14px;align-items:flex-start">
        <span style="width:150px;height:150px;display:block;flex:none">${candState.pair.svg}</span>
        <span style="font-size:12px;color:#6b7280;line-height:1.7">用微信/相机扫这个码，手机上会打开一个只读页：这台机器的状态、今天打了多少、谁还没确认。<br>码 10 分钟后失效，失效了再点一次就行。</span>
      </div>` : ''}
      <div class="note" style="padding:8px 12px 10px;color:#7a8494;font-size:12px">${esc(info.note)}</div>
    </div>
  </div>`;
}

function riskBlock(r) {
  if (!r) return '';
  const items = r.items || [];
  const label = { high: '需要马上处理', mid: '有点偏了', ok: '目前正常' }[r.level] || '目前正常';
  return `<div class="section">
    <header><h3>风险提示</h3><div class="right"><span class="risk-level ${r.level}">${label}</span></div></header>
    <div class="body tight">
      ${items.length ? items.map((x) => `<div class="rk ${x.level}">
        <div class="rk-top"><span class="rk-t">${esc(x.title)}</span><span class="rk-lv">${x.level === 'high' ? '高' : '中'}</span></div>
        <div class="rk-why">${esc(x.why)}</div>
        <div class="rk-adv">${esc(x.advice)}</div>
        <div class="rk-adv muted" style="margin-top:4px">账号级扫描 · 未归属到具体成员 / 平台</div>
      </div>`).join('') : `<div class="rk-ok">今天打了 ${r.used} / ${r.cap} 条，发得不密、话术也不重复，没有需要处理的信号。</div>`}
      ${(r.history || []).length ? `<div class="rk-hist"><span class="muted">最近记录</span>${r.history.map((h) => `<span class="rk-h ${h.level}">${esc(h.title)}</span>`).join('')}</div>` : ''}
    </div>
  </div>`;
}

/* 识别简历：本机 Windows OCR 认字，规则抽字段，人确认后才建档。
   识别不准是常态（「普工」可能认成「昔工」），所以每个字段都是可编辑的输入框，
   而不是「识别结果只读给你看」。 */
function ocrModalHTML() {
  const o = S.ocrBox;
  if (!o) return '';
  const f = o.fields || {};
  const posOpts = S.boot.positions.map((p) => `<option value="${esc(p.id)}" ${f.positionId === p.id ? 'selected' : ''}>${esc(posName(p))}</option>`).join('');
  if (o.step === 'result') {
    const miss = (o.missing || []).length
      ? `<div class="muted" style="font-size:12px;margin-bottom:8px">没认出：${esc(o.missing.join('、'))} —— 手动补上或试试更清楚的图</div>` : '';
    return `<div class="modal-mask" data-act="ocr-close"><div class="modal" style="width:min(620px,94vw)" data-stop="1">
      <header>识别结果 · 请核对</header>
      <div class="body">
        ${miss}
        <div class="row3" style="margin-bottom:10px">
          <label class="fg"><span>姓名</span><input class="input" id="ocr-name" value="${esc(f.name || '')}" /></label>
          <label class="fg"><span>手机号</span><input class="input" id="ocr-phone" value="${esc(f.phone || '')}" /></label>
          <label class="fg"><span>年龄</span><input class="input" id="ocr-age" value="${f.age == null ? '' : f.age}" /></label>
        </div>
        <div class="row3" style="margin-bottom:10px">
          <label class="fg"><span>性别</span>
            <select class="select" id="ocr-gender">
              <option value="" ${!f.gender ? 'selected' : ''}>未识别</option>
              <option value="男" ${f.gender === '男' ? 'selected' : ''}>男</option>
              <option value="女" ${f.gender === '女' ? 'selected' : ''}>女</option>
            </select>
          </label>
          <label class="fg"><span>应聘岗位</span><select class="select" id="ocr-pos"><option value="">先不指定</option>${posOpts}</select></label>
          <label class="fg"><span>来源</span>
            <select class="select" id="ocr-source">
              <option value="简历识别" selected>简历识别</option><option value="手动录入">手动录入</option>
            </select>
          </label>
        </div>
        <label class="fg wide"><span>备注</span><input class="input" id="ocr-note" value="${esc(f.note || '')}" /></label>
        ${o.raw ? `<details style="margin-top:8px"><summary class="muted" style="font-size:12px;cursor:pointer">看识别出来的原文</summary><pre style="white-space:pre-wrap;font-size:12px;color:#666;margin:6px 0 0">${esc(o.raw)}</pre></details>` : ''}
      </div>
      <footer>
        <button class="btn ghost" data-act="ocr-open">重来一张</button>
        <button class="btn" data-act="ocr-close">取消</button>
        <button class="btn primary" data-act="ocr-save">建档</button>
      </footer>
    </div></div>`;
  }
  return `<div class="modal-mask" data-act="ocr-close"><div class="modal" style="width:min(560px,94vw)" data-stop="1">
    <header>识别简历</header>
    <div class="body">
      <div class="muted" style="font-size:12.5px;margin-bottom:10px">截图拖进来，或者直接把简历文字粘到下面。用这台电脑自带的识别引擎，不联网、不上传。</div>
      <label class="fg wide"><span>① 选一张简历截图</span><input type="file" accept="image/*" id="ocr-file" class="input" style="padding:6px" /></label>
      <label class="fg wide" style="margin-top:10px"><span>② 或者粘贴文字</span><textarea class="textarea" id="ocr-text" style="min-height:120px" placeholder="姓名：陈建明  年龄：32岁  电话：13612345678 …"></textarea></label>
      ${o.error ? `<div class="muted" style="color:rgb(180 83 9);font-size:12.5px;margin-top:8px">${esc(o.error)}</div>` : ''}
    </div>
    <footer>
      <button class="btn" data-act="ocr-close">取消</button>
      <button class="btn primary" data-act="ocr-run">${o.busy ? '识别中…' : '开始识别'}</button>
    </footer>
  </div></div>`;
}

/* 分享出去的链接：生成了就摆在弹窗里，别藏在 toast 里一会儿就没了。 */
function shareBoxHTML() {
  const sh = S.shareBox;
  if (!sh) return '';
  const full = sh.url.startsWith('http') ? sh.url : `${location.origin}${sh.url}`;
  return `<div style="border:1px solid rgb(16 185 129 / .35);background:rgb(16 185 129 / .05);border-radius:10px;padding:10px 12px;margin-bottom:12px">
    <div style="font-size:13px;margin-bottom:6px">分享链接已生成（7 天有效）<span class="muted" style="margin-left:8px">${sh.views > 0 ? "已被看过 " + sh.views + " 次" : "还没人打开"}</span></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <input class="input" id="share-url" value="${esc(full)}" readonly style="flex:1;min-width:240px" />
      <button class="btn sm primary" data-act="copy-share">复制链接</button>
      <button class="btn sm ghost" data-act="close-share">收起</button>
    </div>
  </div>`;
}

/* ------------------------------ 团队运行 ------------------------------ */
// 团队运行四块：待人工处理 / 风险提示 / 设备运行 / 工作情况（口径照招乎原版）

// 对账窗口：选了哪段就带上哪段；没选过（刚刷新）就不带，让服务端用记住的那段
function runtimeURL() {
  // §75 T3：带上这台机器的编号——静默时长 / 过期阈值是设备层偏好，服务端按它来读
  const q = [];
  if (candState.reconRange) q.push('range=' + encodeURIComponent(candState.reconRange));
  if (devKey()) q.push('dev=' + encodeURIComponent(devKey()));
  if (candState.runtimeDept) q.push('dept=' + encodeURIComponent(candState.runtimeDept));
  return '/api/runtime' + (q.length ? '?' + q.join('&') : '');
}
function ensureRuntimeRefresh() {
  if (S._rtRefresh) return;
  S._rtRefresh = setInterval(async () => {
    const hash = location.hash || '';
    if (!hash.startsWith('#/team-runtime')) { clearInterval(S._rtRefresh); S._rtRefresh = null; return; }
    try {
      const next = await api.get(runtimeURL());
      candState.runtime = next;
      candState.runtimeRefreshedAt = Date.now();
      await render({ keepCand: true });
    } catch (e) { toast('刷新失败，当前数据未更新：' + (e.message || '网络异常'), 'warn'); }
  }, 600000);
}
// §73 R4：静默时长三档做成可调（原来写死在前端 1 / 4 / 12 小时）
function ackHoursEditor() {
  const h = (candState.runtime && candState.runtime.ackHours) || { login: 1, min: 4, plat: 12 };
  // §74 S1：登录态的过期阈值也在这里改（按平台，1–72 小时）
  const st = (candState.runtime && candState.runtime.loginStale) || { boss: 6, '58': 24, zhaopin: 24 };
  // §75 T3：这三个数现在记在「这台机器」那层；来源要标出来，不然换台电脑会以为没存上
  const src = (candState.runtime && candState.runtime.ackSource) || {};
  const srcTag = (lay) => lay === 'device'
    ? '<span class="ak-src on" title="存在这台机器的偏好里（db.prefsDev）">这台机器</span>'
    : (lay === 'settings' ? '<span class="ak-src" title="老版本存在全局 db.settings 里的值，下次保存会搬到这台机器">旧全局值</span>'
      : '<span class="ak-src" title="没改过，用出厂缺省">缺省</span>');
  const one = (k, label, tip) => '<label class="ak-one"><span class="ak-l">' + label + '</span>'
    + '<input class="input ak-num" id="ak-' + k + '" type="number" min="1" max="24" step="1" value="' + esc(String(h[k])) + '">'
    + '<span class="muted">小时 · ' + tip + '</span>' + srcTag(src.ackHours && src.ackHours[k]) + '</label>';
  const stale = (k, label) => '<label class="ak-one"><span class="ak-l">' + label + '</span>'
    + '<input class="input ak-num" id="st-' + k + '" type="number" min="1" max="72" step="1" value="' + esc(String(st[k])) + '">'
    + '<span class="muted">小时没再报 · 就降级成「可能过期」</span>' + srcTag(src.loginStale && src.loginStale[k]) + '</label>';
  return '<div class="ak-editor">'
    + '<div class="ak-h"><b>记静默的默认时长</b><span class="muted">1–24 小时；「已处理」固定 72 小时 · 记在「这台机器」</span></div>'
    + one('login', '登录态失效', '掉了就是掉了，该尽快扫码')
    + one('min', '窗口被最小化', '可能自己好')
    + one('plat', '平台长期事实（没接登录态 / 上次报已登录）', '天天点也烦')
    + '<div class="ak-h" style="margin-top:10px"><b>登录态过期阈值</b><span class="muted">按平台；采集器报过已登录，超过这么久没再报就降级</span></div>'
    + stale('boss', 'BOSS直聘（心跳最快）')
    + stale('58', '58招聘（一天报一次也算正常）')
    + stale('zhaopin', '智联招聘')
    + '<div class="ak-f"><button class="btn sm" data-act="ack-save">保存</button>'
    + '<button class="linkbtn" data-act="ack-edit">收起</button></div>'
    + '</div>';
}
function renderRuntime() {
  const d = candState.runtime;
  if (!d) return `<div class="main"><div class="empty-state"><span class="spin"></span>正在读取部门… 正在读取待处理问题… 正在读取风险提示… 正在读取设备状态…</div></div>`;
  const qItems = d.queueItems || [];
  const devices = d.devices || [];
  const dc = d.devCounts || {};
  const workload = d.workload || [];
  const devFilter = candState.runtimeDevFilter || 'all';
  const qOpen = !!candState.runtimeQueueOpen;
  const shownAll = devices.filter((x) => {
    if (devFilter === 'ok') return x.status === '正常在线';
    if (devFilter === 'bad') return x.status === '异常';
    if (devFilter === 'offline') return x.status === '离线';
    if (devFilter === 'hosting') return x.hostingPos > 0;
    if (devFilter === 'nohost') return x.status === '未开启托管';
    if (devFilter === 'nosync') return x.syncedCount === 0;
    return true;
  });
  const devExpand = !!candState.runtimeDevExpand;
  const shown = (devExpand || shownAll.length <= 4) ? shownAll : shownAll.slice(0, 4);
  const acct = (devices[0] && devices[0].name) || 'yibaijia001';
  const filterDefs = [
    ['all', '全部', dc.all || devices.length],
    ['ok', '正常在线', dc.ok || 0],
    ['hosting', '已开启托管', dc.hosting || 0],
    ['bad', '异常', dc.bad || 0],
    ['offline', '离线', dc.offline || 0],
    ['nohost', '未开启托管', dc.nohost || 0],
    ['nosync', '未同步', dc.nosync || 0],
  ];

  const ng = d.nightGate || null;
  const nightBanner = ng ? `<div class="section section-wide" style="margin-bottom:10px">
      <header><h3>${esc(ng.title || '深夜闸')}</h3>
        <div class="right"><span class="tag ${ng.active ? 'warn' : 'ok'}">${ng.active ? '深夜停手' : '工作时段'}</span>
          <span class="muted" style="margin-left:8px">恢复 ${esc(ng.resumeAt || '06:00')}</span></div></header>
      <div class="body tight"><div class="muted">${esc(ng.body || '')}</div></div>
    </div>` : '';
  // ① 提示 · 待人工处理：跟原版一样先收成一行，点开才是队列
  // 折叠或没有待办时只有一行字，再与右侧风险提示并排就会留下半屏空白，所以这时让它横跨整行。
  const queueWide = (!d.queue || !qOpen) ? ' section-wide' : '';
  const queuePane = `<div class="section${queueWide}">
      <header><h3>提示 · 待人工处理 · 等待人工处理</h3>
        <div class="right"><span class="muted">招乎停手等你 ${d.queue} · 显示最近</span>${d.queue ? `<button class="btn sm ghost" data-act="runtime-queue">${qOpen ? '收起' : '展开'}</button>` : ''}</div></header>
      <div class="body tight">
        ${!d.queue ? `<div class="rk-ok">暂无待处理问题。 · 暂无数据</div>` : ''}
        ${d.queue && !qOpen ? `<div class="rk-sum">${d.queue} 条等待人工处理：点右上角「展开」看是哪几条，或者去「今日跟进」按顺序做。找新人受阻时优先看异常来源。</div>` : ''}
        ${d.queue && qOpen ? qItems.map((t) => `<div class="rk">
          <div class="rk-top"><span class="rk-t">${esc(t.name || '未命名候选人')}${t.positionTitle ? ` · ${esc(t.positionTitle)}` : ''}</span>
            ${t.urgent || t.retries > 0 ? `<span class="rk-lv">找新人受阻</span>` : `<span class="rk-lv">${esc(stageLabel(t))} · 等待人工处理</span>`}</div>
          <div class="rk-why">异常来源 · ${esc(t.platformLabel || '—')} · ${esc(t.kindLabel || '')}${t.phone ? ` · ${esc(maskPhone(t.phone))}` : ''}${t.wechat ? ` · 微信 ${esc(t.wechat)}` : ''}</div>
          <div class="rk-adv muted">发生时间 ${t.createdAt ? dayLabel(t.createdAt) : '—'} · 发生于 ${esc(t.atLabel || (t.createdAt ? dayLabel(t.createdAt) : '—'))} · 首次记录时间 ${esc(t.firstAt || t.createdAt || '—')} · 首次记录于 ${esc(t.firstAt || '—')}</div>
          <div class="rk-adv muted">连接状态 ${esc(t.conn || '未知')} · 影响范围 ${esc(t.scope || '本账号')} · 停手时间 ${esc(t.stopAt || '—')}</div>
          ${t.lastMsg ? `<div class="rk-adv muted">候选人最近消息：${esc(t.lastMsg)}</div>` : ''}
        </div>`).join('') : ''}
      </div>
    </div>`;

  // ② 风险提示：账号 · 问题 · 时间 · 详情（原版这一栏放在待人工处理右边）
  const riskItems = (d.risk && d.risk.items) || [];
  const riskMuted = (d.risk && d.risk.muted) || [];
  const riskHist = (d.risk && d.risk.history) || [];
  const riskAckLog = (d.risk && d.risk.ackLog) || [];
  const lvLabel = (l) => (l === 'high' ? '马上处理' : l === 'mid' ? '留意' : '正常');
  // 对账窗口可切：换了窗口就是另一件事（静默也按「kind + 窗口」分开记）
  const reconR = (d.risk && d.risk.reconRange) || 'week';
  const reconSeg = `<span class="muted" style="margin-right:6px">对账窗口</span><span class="seg sm">${[['day', '今天'], ['week', '近 7 天'], ['month', '近 30 天']].map(([k, l]) => `<button class="${reconR === k ? 'on' : ''}" data-act="recon-range" data-v="${k}">${l}</button>`).join('')}</span>`;
  const riskPane = `<div class="section${queueWide}">
      <header><h3>风险提示</h3><div class="right">${reconSeg}<span class="muted" style="margin-left:8px">${riskItems.length} 条</span></div></header>
      <div class="body tight">
        ${riskItems.length ? riskItems.map((x) => `<div class="rk ${x.level === 'high' ? 'high' : 'mid'}" data-kind="${esc(x.ackKey || x.kind)}">
          <div class="rk-top"><b>${esc(x.account || x.acct || acct)}</b><span class="rk-src ${x.source === 'platform' ? 'pl' : 'ai'}">异常来源 · ${x.source === 'platform' ? '平台' : 'AI 质量'}</span><span class="rk-lv">${esc(lvLabel(x.level))}</span></div>
          <div class="rk-why">${esc(x.title)}</div>
          <div class="rk-adv">观测时间 ${esc(x.at || x.observedAt || '')} · ${esc(x.why || '')}</div>
          <details style="margin-top:6px"><summary class="muted" style="cursor:pointer;font-size:12px">详情</summary>
            <div class="rk-adv">${esc(x.advice || '')}</div></details>
          ${x.rangeLabel ? `<div class="rk-win">窗口：${esc(x.rangeLabel)}${x.window ? esc(`（${x.window.from} ~ ${x.window.to}）`) : ''} <button class="linkbtn" data-act="go-recon" data-r="${esc(x.range || 'week')}">去看这一期的对账</button></div>` : ''}
          ${(candState.riskAckFor && candState.riskAckFor.kind === (x.ackKey || x.kind)) ? `<div class="rk-note"><input id="risk-note" class="ipt" placeholder="记一句为什么先不管（可选，最多 200 字）" value="${esc(candState.riskAckFor.note || '')}"><button class="btn sm primary" data-act="risk-ack-ok">确认</button><button class="btn sm ghost" data-act="risk-ack-cancel">算了</button></div>` : `<div class="rk-act"><button class="linkbtn" data-act="risk-ack" data-t="${esc(x.title)}" data-k="${esc(x.ackKey || x.kind)}" data-v="done">已处理</button><button class="linkbtn" data-act="risk-ack" data-t="${esc(x.title)}" data-k="${esc(x.ackKey || x.kind)}" data-v="later">稍后再说</button></div>`}
        </div>`).join('') : `<div class="rk-ok">暂无风险提示。</div>`}
        ${riskMuted.length ? '<div class="rk-muted">已静默 ' + riskMuted.length + ' 条：' + riskMuted.map((m) => {
          const hmTitle = (m.action === 'done' ? '已处理' : '稍后再说') + ' · ' + (m.by || '我') + ' · ' + fmtAt(m.at) + ' · 静默到 ' + fmtAt(m.until) + (m.note ? ' · 备注：' + m.note : '');
          const editing = candState.riskAckFor && candState.riskAckFor.kind === m.kind;
          const open = candState.riskHistKey === m.kind;
          const histBtn = m.hist ? '<button class="linkbtn rk-hbtn" data-act="risk-hist" data-k="' + esc(m.kind) + '">· 静默过 ' + m.hist + ' 次' + (open ? '（收起）' : '（看记录）') + '</button>' : '';
          const histList = open ? '<div class="rk-hlist">' + ((m.history || []).length ? m.history.map((h) => '<div class="rk-hrow"><span class="rk-hw">' + (h.action === 'done' ? '已处理' : '稍后再说') + ' · ' + esc(h.by || '我') + ' · ' + fmtAt(h.at) + '</span><span class="muted">静默到 ' + fmtAt(h.until) + (h.note ? ' · ' + esc(h.note) : '') + '</span></div>').join('') : '<div class="rk-hrow muted">还没有更早的静默记录</div>') + '</div>' : '';
          return '<div class="rk-mrow"><span class="rk-hm" title="' + esc(hmTitle) + '">' + esc(m.title) + ' ' + histBtn + '</span>'
            + (candState.riskUnmuteFor === m.kind ? '<span class="rk-mact"><span class="muted">确认让这条马上回到风险提示？</span><button class="btn sm" data-act="risk-unmute-ok" data-k="' + esc(m.kind) + '">确认解除</button><button class="btn sm ghost" data-act="risk-unmute-cancel">算了</button></span>'
            : editing ? '<span class="rk-mact"><input id="risk-note" class="ipt" placeholder="记一句为什么先不管（可选，最多 200 字）" value="' + esc(candState.riskAckFor.note || '') + '"><button class="btn sm primary" data-act="risk-ack-ok">确认</button><button class="btn sm ghost" data-act="risk-ack-cancel">算了</button></span>'
            : '<span class="rk-mact"><button class="linkbtn" data-act="risk-ack" data-k="' + esc(m.kind) + '" data-v="done" data-t="' + esc(m.title) + '">改成已处理</button><button class="linkbtn" data-act="risk-ack" data-k="' + esc(m.kind) + '" data-v="later" data-t="' + esc(m.title) + '">再放一放</button><button class="linkbtn" data-act="risk-unmute" data-k="' + esc(m.kind) + '">解除</button></span>')
            + '</div>' + histList;
        }).join('') + '<div class="muted rk-msum">（' + riskMuted.map((m) => esc((m.by || '我') + ' ' + (m.action === 'done' ? '标成已处理' : '稍后再说') + (m.note ? '：' + m.note : '') + '（' + fmtAt(m.until) + ' 回来）')).join('；') + '）</div></div>' : ''}
        ${riskAckLog.length ? '<div class="rk-hist"><span class="muted">静默记录 ' + riskAckLog.length + ' 条</span><button class="linkbtn rk-hbtn" data-act="risk-log">' + (candState.riskLogOpen ? '收起' : '展开') + '</button>' + (candState.riskLogOpen ? '<div class="rk-hlist">' + riskAckLog.map((a) => '<div class="rk-hrow"><span class="rk-hw">' + esc(a.title || a.kind) + '</span><span class="muted">' + (a.action === 'done' ? '已处理' : '稍后再说') + ' · ' + esc(a.by || '我') + ' · 静默于 ' + fmtAt(a.at) + (a.note ? ' · ' + esc(a.note) : '') + ' → ' + fmtAt(a.unmutedAt) + ' 解除</span>' + (a.undoneAt ? '<span class="rk-hw muted">已撤销</span>' : (a.ack ? '<button class="linkbtn" data-act="risk-undo" data-id="' + esc(a.id || '') + '" data-k="' + esc(a.kind) + '" data-at="' + esc(a.unmutedAt) + '">撤销解除</button>' : '')) + '</div>').join('') + '</div>' : '') + '</div>' : ''}
        ${riskHist.length ? `<div class="rk-hist"><span class="muted">最近记录</span>${riskHist.slice(0, 5).map((h) => `<span class="rk-h ${h.level === 'high' ? 'high' : ''}">${hhmm(h.at)} ${esc(h.title)}</span>`).join('')}</div>` : ''}
      </div>
    </div>`;

  // ③ 设备运行：chips 按原版七格口径（全部/正常在线/已开启托管/异常/离线/未开启托管/未同步）
  const devPane = `<div class="section">
      <header><h3>设备运行</h3><div class="right muted">${shownAll.length > 4 ? `<button class="linkbtn" data-act="runtime-dev-expand">${devExpand ? '收起设备' : '展开全部'}</button> · ` : ''}静默时长 <button class="linkbtn" data-act="ack-edit">${candState.ackEditOpen ? '收起' : '调整'}</button> · 检查于 ${hhmm(d.checkedAt)}</div></header>
      ${candState.ackEditOpen ? ackHoursEditor() : ''}
      <div class="body tight">
        <div class="chips" style="padding:0;margin-bottom:12px">
          ${filterDefs.map(([k, label, n]) => `<button class="chip ${devFilter === k ? 'active' : ''}" data-act="runtime-devfilter" data-v="${k}">${label} <b>${n}</b></button>`).join('')}
        </div>
        <div class="grid c2">
          ${shown.length ? shown.map((x) => `<div class="dev-card">
            <div class="dev-top">
              <span class="dot ${x.status === '正常在线' ? 'ok' : 'bad'}"></span>
              <b>${esc(x.name)}</b>
              ${x.status !== '正常在线' ? `<span class="rk-lv">${esc(x.status === '离线' ? '设备离线' : x.status)}</span>` : '<span class="muted" style="margin-left:6px">登录电脑</span>'}
              <span class="right muted">${esc(x.platformLabel || (x.status === '离线' ? '尚未收到状态上报' : (x.status === '正常在线' ? '招聘浏览器状态待确认' : '')))}</span>
            </div>
            <div class="dev-stats">
              <span>托管岗位 <b>${x.hostingPos}</b> / ${x.positionCount}</span>
              <span>已同步 <b>${x.syncedCount}</b></span>
              <span>${x.lastSyncAt ? '上次同步 ' + fmtAt(x.lastSyncAt) : '还没同步过'}</span>
            </div>
            ${(() => {
              // §70 O1 / §71 P1：账号级的平台事件（登录态 / 窗口最小化 / 58·智联没接登录态）在这里说一次，
              // 岗位卡不再重复；每条都能「去处理」（跳到风险提示里同 kind 那条）或「记静默」（4 小时不再报）
              const liveAcct = x.acctLive || [];
              const mutedAcct = x.acctMutedList || [];
              const posIssues = (x.issues || []).filter((it) => !it.acct);
              const acctHTML = liveAcct.length
                ? '<div class="dev-acct">' + liveAcct.map((it) => '<div class="dv-acct-row"><span class="dv-acct-t">账号级</span>'
                  + '<span title="' + esc(it.detail || '') + '">' + esc(it.title) + '</span>'
                  + (it.soft ? '<span class="dv-soft" title="采集器很久没再报了，状态可能已经变了">可能过期</span>' : '')
                  + (it.from === 'ingest' ? '<span class="dv-src" title="这条是采集器上报的状态，不是本机猜的">采集器报的</span>' : '')
                  + '<button class="linkbtn" data-act="acct-fix" data-kind="' + esc(it.kind) + '">去处理</button>'
                  + '<button class="linkbtn" data-act="acct-mute" data-kind="' + esc(it.kind) + '" data-t="' + esc(it.title) + '">记静默</button></div>').join('') + '</div>'
                : '';
              const muteHTML = mutedAcct.length
                ? '<div class="dev-acct on-mute">' + mutedAcct.map((it) => '<div class="dv-acct-row"><span class="dv-acct-t muted">已记静默</span>'
                  + '<span>' + esc(it.title) + '</span><span class="muted">· ' + fmtAt(it.until) + ' 再提醒</span>'
                  + '<button class="linkbtn" data-act="acct-unmute" data-kind="' + esc(it.kind) + '">解除</button></div>').join('') + '</div>'
                : '';
              return acctHTML + muteHTML
                + (posIssues.length ? `<div class="rk-adv">${esc((posIssues[0] || {}).title || '')}${posIssues.length > 1 ? ` · 另有 ${posIssues.length - 1} 项` : ''}</div>
                  <details style="margin-top:6px"><summary class="muted" style="cursor:pointer;font-size:12px">详情</summary>
                    ${posIssues.map((it) => `<div class="rk-adv">${esc(it.platform)} · ${esc(it.title)}</div>`).join('')}</details>`
                  : ((liveAcct.length || mutedAcct.length) ? '' : `<div class="rk-adv muted">没有异常。</div>`));
            })()}
          </div>`).join('') : `<div class="rk-ok">${(candState.runtimeDept || (d.scope && d.scope.dept)) ? '当前范围暂无设备。' : '这个筛选下没有账号。'}</div>`}
        </div>
      </div>
    </div>`;

  // ④ 工作情况：一行一个账号，平台侧到底哪里卡着（原版这块单列）
  const wkOpen = candState.runtimeWkOpen || {};
  const workPane = `<div class="section">
      <header><h3>工作情况 · 当前情况 · 招聘情况</h3><div class="right muted">${workload.length} 个账号的工作情况 · 队列 ${d.queue} 条</div></header>
      <div class="body tight">
        ${workload.length ? workload.map((w) => {
          const open = !!wkOpen[w.name];
          const positions = w.positions || [];
          return `<div class="wk" style="flex-wrap:wrap">
          <span class="dot ${w.status === '正常在线' ? 'ok' : 'bad'}"></span>
          <b>${esc(w.name)}</b>
          <span class="muted">${esc(w.role || '')}${w.dept ? ' · ' + esc(w.dept) : ''}</span>
          <span class="wk-mid">${w.issueCount ? esc((w.issues[0] || {}).title || '') + (w.issueCount > 1 ? ` · 另有 ${w.issueCount - 1} 项` : '') : '平台侧没有卡住的地方'}</span>
          <span class="right muted">${w.hostingPos} 个托管岗位 / 共 ${w.positionCount} 个 · ${w.lastSyncAt ? '上次同步 ' + fmtAt(w.lastSyncAt) : '还没同步过'}
            <button class="linkbtn" data-act="runtime-wk-toggle" data-name="${esc(w.name)}" style="margin-left:8px">${open ? '收起' : '展开'}运行详情</button></span>
          ${open ? `<div style="width:100%;margin-top:8px;padding:8px 10px;background:rgba(0,0,0,.03);border-radius:8px">
            <div class="muted" style="margin-bottom:6px">首次记录时间 ${esc(w.firstAt || w.lastSyncAt || '—')} · 停手时间 ${esc(w.stopAt || '—')} · 离线前 ${esc(w.beforeOffline || '—')}</div>
            ${positions.length ? positions.map((p) => `<div style="display:flex;gap:8px;align-items:baseline;margin:4px 0">
              <a href="#/positions/${esc(p.id)}">${esc(p.title)}</a>
              <span class="muted">${p.issue ? esc(p.issue) : '运行中'} · 招聘情况</span></div>`).join('')
              : '<div class="muted">暂无岗位 · 该账户已不在当前范围中</div>'}
            ${(w.issues || []).length ? '<div class="muted" style="margin-top:6px">问题：' + w.issues.map((it) => esc(it.title || '')).join(' · ') + '</div>' : ''}
          </div>` : ''}
        </div>`;
        }).join('') : '<div class="rk-ok">暂无工作情况。该账户已不在当前范围中</div>'}
      </div>
    </div>`;

  const depts = d.depts || [];
  const scope = d.scope || { label: '全部部门' };
  const rh = d.refreshHint || { intervalMin: 10, label: '10 分钟刷新' };
  const nextAt = (() => {
    const base = candState.runtimeRefreshedAt || Date.now();
    const t0 = new Date(base + (rh.intervalMin || 10) * 60000);
    return String(t0.getHours()).padStart(2, '0') + ':' + String(t0.getMinutes()).padStart(2, '0');
  })();
  ensureRuntimeRefresh();
  return `<div class="main">
    <div class="page-head">
      <div><div class="page-title">${esc(t('团队运行'))}</div>
        <div class="page-sub">${esc(scope.label || '全部部门')}${scope.dept ? ' · <button class="linkbtn" data-act="runtime-dept-clear">返回全部</button>' : ''} · ${esc(rh.label || '10 分钟刷新')} · 下次 ${nextAt}</div></div>
      <div class="right">
        <select class="select" data-act="runtime-dept" id="runtime-dept" style="width:auto;margin-right:8px">
          <option value="">全部部门</option>
          ${depts.map((x) => `<option value="${esc(x.name)}" ${(candState.runtimeDept || '') === x.name ? 'selected' : ''}>${esc(x.name)} · ${x.count || 0}</option>`).join('')}
        </select>
        <span class="muted">检查于 ${hhmm(d.checkedAt)} · 队列 ${d.queue} 条</span>
        ${candState.runtimeRefreshing ? '<button class="btn sm" disabled>刷新中…</button>' : '<button class="btn sm" data-act="recheck">重新检查</button>'}</div>
    </div>
    <div class="page-body">
      <div class="section section-wide" style="margin-bottom:10px">
        <header><h3>出网工具</h3><div class="right"><span class="tag">不拉起</span></div></header>
        <div class="body tight"><div class="muted">出网工具空闲 30 分钟后自己退出。下一次调用本来会把它拉起来。这里不拉起它，也不打开会话。</div></div>
      </div>
      <div class="section section-wide" style="margin-bottom:10px">
        <header><h3>定时器</h3><div class="right"><span class="tag">仍是 14</span></div></header>
        <div class="body tight"><div class="muted">托管定时器重算，数量仍是 14，不接着触发循环。这里不打开会话，不探平台。</div></div>
      </div>
      <div class="section section-wide" style="margin-bottom:10px">
        <header><h3>登录退避</h3><div class="right"><span class="tag warn">加到 30 分钟</span></div></header>
        <div class="body tight"><div class="muted">登录失效，命令未执行。上一扇到点后再失败，登录退避加到 30 分钟，到 21:33。这一轮回复 0/1，失败记 1，重试仍是 0/5。排队 0.0 秒 + 执行 5.0 秒。这里不重新登录，不打开会话。</div>
        <div class="muted" style="margin-top:6px">退出返回成功，仍记为需要登录。这不撤掉这扇 30 分钟退避，也不重新登录，不打开会话。</div>
        <div class="muted" style="margin-top:6px">当前登录状态已失效。这不撤掉这扇 30 分钟退避，也不重新登录，不打开会话。</div>
        <div class="muted" style="margin-top:6px">随后登录状态记为未知，原因是空的。这不撤掉这扇 15 分钟退避，也不重新登录。</div>
        <div class="muted" style="margin-top:6px">这一分钟 50 秒里只有打开会话 1 次、失败 1 次，耗时 32 毫秒，是登录失效，没有发消息。这里不补发。</div>
        <div class="muted" style="margin-top:6px">这一分钟 45 秒里只有打开会话 1 次、失败 1 次，耗时 4983 毫秒，是登录失效，没有发消息。这里不补发。</div>
        <div class="muted" style="margin-top:6px">这一分钟 50 秒里只有会话列表 1 次、失败 1 次，耗时 15 毫秒，是登录失效，没有发消息。这里不补发。</div>
        <div class="muted" style="margin-top:6px">这一分钟 52 秒里只有打开会话 1 次、失败 1 次，耗时 32 毫秒，是窗口最小化，没有发消息。这里不补发，也不还原窗口。</div>
        <div class="muted" style="margin-top:6px">环境退避在 20:43 打开，还没到 5 分钟就按自动撤除。阶梯保持不变。这里不还原窗口，不打开会话。</div></div>
      </div>
      ${nightBanner}
      <div class="grid c2" style="align-items:start">
        ${queuePane}
        ${riskPane}
      </div>
      ${devPane}
      ${workPane}
      <div class="section">
        <header><h3>组件状态</h3><div class="right">${d.components.filter((c) => c.ok).length} / ${d.components.length} 正常</div></header>
        <div class="body tight">
          ${d.components.map((c) => `<div class="comp">
            <span class="dot ${c.ok ? 'ok' : 'bad'}"></span>
            <span class="nm">${esc(c.name)}</span>
            <span class="dt">${esc(c.detail)}</span>
          </div>`).join('')}
        </div>
      </div>
      ${hostBlock(candState.app, candState.update)}
      <div class="section">
        <header><h3>运行日志</h3><div class="right">最近 ${d.log.length} 条</div></header>
        <div class="body tight"><div class="log">
          ${d.log.map((l) => `<div class="ln"><span class="t">${hhmm(l.at)}</span><span class="${l.level === 'warn' ? 'warn' : ''}">${esc(l.text)}</span></div>`).join('')}
        </div></div>
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 岗位管理 ------------------------------ */
// §65 G5：「动态」按原版分「今天 / 昨天」，每条前面一个状态点、后面跟平台标签和时间。
function feedDayKey(iso) { const d = new Date(iso); if (isNaN(d)) return 'x'; return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
function feedDayLabel(key) {
  const t = new Date(); const today = feedDayKey(t.toISOString());
  const y = new Date(t.getTime() - 86400000); const yd = feedDayKey(y.toISOString());
  if (key === today) return '今天';
  if (key === yd) return '昨天';
  const p = String(key).split('-');
  return p.length === 3 ? (Number(p[1]) + '-' + Number(p[2])) : String(key);
}
// 把后台日志翻成给人看的话：方括号前缀→语义标签，key=value→中文；原始文本留在条目 title 里备查（不改动语义）
const LOG_TAG_EN = {
  yupao: '鱼泡', boss: 'BOSS', '58': '58', liepin: '猎聘', zhaopin: '智联',
  '集成': '', ah: '自动招呼', 'ah:reply': '自动招呼', 'ah:cycle': '自动招呼', 'ah:add-notify': '自动招呼',
  wx: '微信', 'wx:timing': '微信', 'wb-queue': '线索同步', 'ai-reply': 'AI 回复',
  inflight: '进行中', undo: '撤销', due: '今日跟进', mark: '标记', archive: '归档',
};
function logFriendly(text) {
  let s = String(text == null ? '' : text);
  const tags = [];
  let m;
  while ((m = s.match(/^\s*\[([^\]]+)\]\s*/))) {
    const raw = m[1];
    const label = Object.prototype.hasOwnProperty.call(LOG_TAG_EN, raw) ? LOG_TAG_EN[raw] : raw;
    if (label) tags.push(label);
    s = s.slice(m[0].length);
  }
  s = s
    .replace(/created=(\d+)\s+skipped=(\d+)/g, '新建 $1 条、跳过 $2 条')
    .replace(/updated=(\d+)\s+created=(\d+)/g, '更新 $1 条、新建 $2 条')
    .replace(/status=page-broken/g, '页面打不开')
    .replace(/status=ok/g, '成功')
    .replace(/status=(\S+)/g, '结果 $1')
    .replace(/loggedIn=true/g, '已登录')
    .replace(/loggedIn=false/g, '未登录')
    .replace(/retryable=true/g, '可重试')
    .replace(/retryable=false/g, '不可重试')
    .replace(/reason=(\S+)/g, '原因 $1')
    .replace(/targetId=\S+/g, '')
    .replace(/user=\S+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { tags: tags, body: s };
}
function feedLogHTML(lines) {
  const arr = lines || [];
  if (!arr.length) return '<div class="body tight"><div class="log"><div class="ln muted">还没有动态。</div></div></div>';
  const blocks = []; let cur = null;
  arr.forEach((l) => {
    const k = feedDayKey(l.at);
    if (!cur || cur.k !== k) { cur = { k: k, rows: [] }; blocks.push(cur); }
    cur.rows.push(l);
  });
  return '<div class="body tight"><div class="log">' + blocks.map((b) =>
    '<div class="lg-day">' + feedDayLabel(b.k) + '</div>' + b.rows.map((l) => {
      const f = logFriendly(l.text);
      return '<div class="ln" title="' + esc(l.text) + '"><i class="lg-dot' + (l.level === 'warn' ? ' warn' : '') + '"></i>'
        + '<span class="lg-tx' + (l.level === 'warn' ? ' warn' : '') + '">'
        + f.tags.map((t) => '<span class="lg-tag">' + esc(t) + '</span>').join('')
        + esc(f.body) + '</span>'
        + (l.plat ? '<span class="lg-plat">' + esc(l.plat) + '</span>' : '')
        + '<span class="t">' + hhmm(l.at) + '</span></div>';
    }).join('')).join('') + '</div></div>';
}
// 动态默认展开，只有点过「收起」才是 false——所以取反要按「现在是不是 false」算。
function feedOpenNow() { return candState.posFeedOpen !== false; }

// §85：岗位卡构造抽成共用函数——岗位管理（#/positions）与岗位同步页（#/sync）用同一张卡，
// 保证两侧视觉与状态词完全一致（原版两侧卡同款）。
// §85：平台徽标字符随卡片共用函数提到模块级——岗位管理与同步页两侧同一套
const PF_CHAR = { boss: 'B', '58': '58', liepin: '猎', zhaopin: '智', yupao: '鱼' };
// 岗位置顶：本机视图偏好，按顺序记 id；列表排序时置顶的排前面
const POS_PIN_KEY = 'yz_pos_pinned';
function posPinned() {
  try { const v = JSON.parse(localStorage.getItem(POS_PIN_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function setPosPinned(ids) {
  try { localStorage.setItem(POS_PIN_KEY, JSON.stringify(ids)); } catch { /* 隐私模式写不进去，退化成不记忆 */ }
}

function posCardHtml(p, h, arm, detailId) {
    const isPinned = posPinned().indexOf(p.id) >= 0;
    const cap = h ? (h.cap || 0) : ((p.hunt && p.hunt.quota) || 0);
    const used = h ? h.used : 0;
    const pct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0;
    // §68 原版岗位卡的 tag 只有三种词：等下一轮 / 优先处理消息 / 已停招。
    // 招聘中的岗位如果还有真人回话没人接，就先亮「优先处理消息」——那是今天要动手的事，比「等下一轮」更该看见；
    // 点一下直接落到人才库的「这个岗位 + 未回复」那一格，不用在 100 多号人里自己找。
    const humanWait = p.humanWait || 0;
    // §69 原版不区分「有人在等」和「平台要你动手」，两种都标「优先处理消息」。
    // 复刻把两半分开算：有人在等 → 点开那个人的会话；平台要你动手 → 去团队运行看风险。
    const platWait = p.platWait || 0;
    const stateText = h ? h.stateLabel : (p.status === '招聘中' ? '未开托管' : '已停招');
    const stopped = p.status !== '招聘中' || stateText === '已停招';
    const waitTag = !stopped && humanWait > 0;
    const platTag = !stopped && !waitTag && platWait > 0;
    const off = stopped || stateText === '已下班' || stateText === '深夜停手' || stateText === '未开托管';
    const runTag = !waitTag && !platTag && !stopped && stateText === '等下一轮';
    const tpl = h && h.template ? '已应用「' + h.template + '」' : '未应用模板';
    const icons = (p.platforms || []).map((k) => '<i class="pc-pf pf-' + esc(k) + '">' + esc(PF_CHAR[k] || String(k).slice(0, 1)) + '</i>').join('');
    const city = (p.city || '').split('·')[0];
    const chk = arm ? '<input type="checkbox" class="ck pos-ck" data-id="' + esc(p.id) + '" ' + (posSel.has(p.id) ? 'checked' : '') + '>' : '';
    return '<div class="pos-card' + (posSel.has(p.id) ? ' on' : '') + (detailId && detailId === p.id ? ' cur' : '') + '" data-pos="' + esc(p.id) + '">'
      + chk
      // #23 对齐原版字段顺序：平台徽标 + 状态在最上一行，然后是岗位名、公司·城市、模板、额度
      + '<div class="pc-top">' + icons
      + (waitTag
        ? '<span class="pc-st wait" data-act="pos-wait" data-id="' + esc(p.id) + '" data-cand="' + esc(((p.waitIds || [])[0]) || '') + '" title="' + esc('这个岗位有 ' + humanWait + ' 人最后一句是对方说的、还没人接' + ((p.waitNames || []).length ? '：' + p.waitNames.join('、') : '') + (p.pending ? '；今天这个岗位还有 ' + p.pending + ' 件在队列里' : '') + '。点一下打开等得最久的那个人的会话') + '">优先处理消息 · 有人在等 ' + humanWait + '</span>'
        : (platTag
          ? '<span class="pc-st plat" data-act="pos-plat" data-id="' + esc(p.id) + '" title="' + esc('平台侧这 ' + platWait + ' 件事要你动手：' + (p.platTexts || []).join('；') + '。点一下去团队运行看风险') + '">优先处理消息 · 平台要你动手</span>'
          : '<span class="pc-st' + (runTag ? ' run' : (off ? ' off' : '')) + '">' + esc(stateText) + '</span>'))
      + '</div>'
      + '<div class="pc-t">' + esc(p.title) + '</div>'
      + '<div class="pc-org">' + esc(p.customer || '') + (city ? ' · ' + esc(city) : '') + '</div>'
      + '<div class="pc-tpl">模板：' + esc(tpl) + '</div>'
      // §67：原版停招卡只有「模板：未应用模板」+「已停招」，没有进度条也没有解释行，这里照原样不补
      + (p.status === '招聘中' && cap > 0
        ? '<div class="pc-bar" title="' + esc('今天是托管额度：已打 ' + used + ' / 每天 ' + (cap || '—') + ' 个招呼。入职进度是另一个数，在岗位详情页头部') + '"><i style="width:' + pct + '%"></i><b>' + used + '/' + (cap || '—') + '</b></div>'
        : '')
      + (p.resumeOffer ? '<div class="pc-resume"><span>停招前的托管还没接回：每天 ' + (p.resumeOffer.greetPerDay || 0) + ' 个招呼' + (p.resumeOffer.mode === 'smart' ? ' · 智能' : ' · 自定义') + (p.resumeOffer.replyOn ? ' · 自动回复开' : '') + '</span><button class="linkbtn" data-act="pos-resume" data-id="' + esc(p.id) + '">按原样接回</button><button class="linkbtn" data-act="pos-resume-no" data-id="' + esc(p.id) + '">先不接</button></div>' : '')
      + '<div class="pc-foot"><button class="linkbtn pos-pin' + (isPinned ? ' on' : '') + '" data-act="pos-pin" data-id="' + esc(p.id) + '">' + (isPinned ? '已置顶 · 取消' : '置顶这个岗位') + '</button></div>'
      + '</div>';
}

function renderPositions(detailId) {
  const ps = S.boot.positions;
  const st = host.data;
  const side = S.posSide || { today: {}, platforms: [], log: [], attention: [], hosted: [], templates: 0 };
  const f = candState.posFilter || { q: '', platform: '', city: '', status: '全部' };
  // §66：下拉里的数字跟着「招聘中 / 已停招」走（原版点「已停招」时城市数会从 3 变 4，说明它按当前筛选结果算）
  const statusSet = ps.filter((p) => f.status === '全部' || (f.status === '招聘中' ? p.status === '招聘中' : p.status !== '招聘中'));
  const platforms = Array.from(new Set(statusSet.reduce((a, p) => a.concat(p.platformsLabel || []), [])));
  const PLAT_ALL = ['boss', '58', 'zhaopin', 'yupao'].map((k) => PLATFORM[k]);
  const cities = Array.from(new Set(statusSet.map((p) => p.city).filter(Boolean)));
  const pinnedIds = posPinned();
  const list = ps.filter((p) => {
    if (f.platform && (p.platformsLabel || []).indexOf(f.platform) < 0) return false;
    if (f.city && p.city !== f.city) return false;
    if (f.status !== '全部' && (f.status === '招聘中' ? p.status !== '招聘中' : p.status === '招聘中')) return false;
    const q = (f.q || '').trim().toLowerCase();
    if (q && ![p.title, p.city, p.customer].some((x) => x && String(x).toLowerCase().includes(q))) return false;
    return true;
  }).sort((a, b) => {
    // 置顶的排前面，且按置顶先后顺序；没置顶的保持原顺序（sort 稳定）
    const ia = pinnedIds.indexOf(a.id), ib = pinnedIds.indexOf(b.id);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return 0;
  });
  const counts = {
    全部: ps.length,
    招聘中: ps.filter((p) => p.status === '招聘中').length,
    已停招: ps.filter((p) => p.status !== '招聘中').length,
  };
  const t = side.today || {};
  const hosted = side.hosted || [];
  const byId = {};
  hosted.forEach((h) => { byId[h.id] = h; });
  const arm = !!candState.posArm || posSel.size > 0;
  const cards = list.map((p) => posCardHtml(p, byId[p.id] || null, arm, detailId)).join('');
  const todayOpen = !!candState.posTodayOpen;
  // 原版「动态」默认是展开的（点一下才收）；复刻早先默认折叠，第二次质检时对齐（§63.3）。
  const feedOpen = candState.posFeedOpen !== false;
  const TM = [['greets', '主动打招呼'], ['inbound', '主动来聊'], ['replied', '收到回复'], ['contacts', '已获联系方式']];
  const todayMetrics = TM.map((x) => '<span class="ptm"><b>' + (t[x[0]] || 0) + '</b>' + x[1] + '</span>').join('');
  const todayGrid = TM.map((x) => '<div><div class="ptm-k">' + x[1] + '</div><div class="ptm-v">' + (t[x[0]] || 0) + '</div></div>').join('');
  const todayBody = todayOpen ? ('<div class="pt-open"><div class="pt-grid">' + todayGrid + '</div></div>') : '';
  const log = side.log || [];
  const lastAt = log.length ? hhmm(log[0].at) : '';
  const hostRowHtml = (h) => '<div class="ph-row" data-pos="' + esc(h.id) + '"><span class="ph-n">' + esc(h.title) + '</span><span>' + h.greets + '</span><span>' + h.inbound + '</span><span>' + h.replied + '</span><span>' + h.contacts + '</span></div>';
  const allZero = hosted.filter((h) => !h.greets && !h.inbound && !h.replied && !h.contacts).length;
  const shown = candState.posHostAll ? hosted : hosted.filter((h) => h.greets || h.inbound || h.replied || h.contacts);
  const zeroRow = allZero ? (candState.posHostAll ? '<div class="ph-zero done" data-act="pos-host-all">收起没进展的 ' + allZero + ' 个</div>' : '<div class="ph-zero" data-act="pos-host-all">今日无进展 ' + allZero + ' 个 <span>展开</span></div>') : '';
  const hostTable = hosted.length
    ? ('<div class="ph-table"><div class="ph-head"><span class="ph-n">岗位</span><span>打招呼</span><span>主动投递</span><span>回复</span><span>联系方式</span></div>' + shown.map(hostRowHtml).join('') + zeroRow + '</div>')
    : '<div class="muted" style="padding:12px 0">还没有岗位开着托管。</div>';
  const bulk = bulkBarPos();
  const toolsOn = arm ? ' on' : '';
  const rail = [
    '<label class="search">' + ICON.search + '<input id="pos-q" placeholder="搜岗位（名称 / 客户 / 地点）" value="' + esc(f.q || '') + '" /></label>',
    // §67：原版实测——「全部平台 N」是平台词表条数（7 个岗位、切招聘中/已停招都还是 7，不跟筛选变），
    // 「全部城市 N」反而是当前筛选下的岗位数（全部 7 / 招聘中 3 / 已停招 4，7 个岗位只有 3 个城市时也显示 7）。
    // 这里照原版的两个口径显示，选项仍只列真实存在的平台/城市，鼠标悬停能看出数的是什么。
    '<select class="select" id="pos-platform" style="width:100%" title="平台词表里的平台数，不随筛选变（原版同口径）"><option value="">全部平台 ' + PLAT_ALL.length + '</option>' + PLAT_ALL.map((x) => '<option value="' + esc(x) + '" ' + (f.platform === x ? 'selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>',
    '<select class="select" id="pos-city" style="width:100%" title="统计当前筛选下的岗位数"><option value="">全部城市 ' + statusSet.length + '</option>' + cities.map((x) => '<option value="' + esc(x) + '" ' + (f.city === x ? 'selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>',
    '<div class="pos-seg">' + ['全部', '招聘中', '已停招'].map((k) => '<button class="' + (f.status === k ? 'on' : '') + '" data-act="pos-fstatus" data-v="' + k + '">' + k + ' <b>' + counts[k] + '</b></button>').join('') + '</div>',
    '<div class="pos-cards" data-scroll="pos-cards">' + (cards || '<div class="muted" style="padding:14px 0">这个筛选下没有岗位。</div>') + '</div>',
    '<div class="pos-rail-foot"><button class="pos-sync" data-act="pos-sync"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>一键同步</button><button class="btn sm ghost" data-act="pos-new">新建岗位</button></div>',
  ].join('');
  const plats = side.platforms || [];
  const attn = side.attention || [];
  const platPanel = '<div class="section"><header><h3>平台登录</h3><div class="right"><a class="btn sm ghost" href="#/team-runtime">团队运行</a></div></header>'
    + '<div class="body">' + (plats.length ? plats.map((p) => '<div class="gcard" style="margin-bottom:8px"><div class="gtop"><div><b>' + esc(p.name || p.id) + '</b>'
      + '<span class="tag ' + (p.ok ? 'ok' : 'warn') + '" style="margin-left:8px">' + (p.ok ? '正常' : (p.stale ? '可能过期' : '未登录')) + '</span></div>'
      + '<div class="muted">' + esc(p.detail || '') + (p.posts != null ? ' · 在招 ' + p.posts : '') + '</div></div>'
      + '<div class="gbot"><button class="btn sm" data-act="brow-open" data-p="' + esc(p.id) + '">打开浏览器</button>'
      + '<button class="btn sm ghost" data-act="brow-scan" data-p="' + esc(p.id) + '">扫码登录</button></div></div>').join('')
      : '<div class="muted">暂无平台登录信息</div>') + '</div></div>';
  const attnPanel = '<div class="section"><header><h3>需要关注 · ' + attn.length + '</h3></header>'
    + '<div class="body">' + (attn.length ? attn.map((a) => '<div class="rk" style="margin-bottom:8px"><div class="rk-top"><span class="rk-t">' + esc(a.title || '') + '</span>'
      + '<span class="rk-lv">' + esc(a.level || 'tip') + '</span></div><div class="rk-why">' + esc(a.text || '') + '</div></div>').join('')
      : '<div class="rk-ok">暂无需要关注的事项。</div>') + '</div></div>';
  const listMain = [
    '<div class="pos-tools"><button class="btn sm ghost' + toolsOn + '" data-act="pos-bulk-arm">批量删除 / 停招</button><button class="btn sm primary" data-act="one-click-go">一键开启托管</button><button class="btn sm ghost" data-act="host-panel">托管开关</button><button class="btn sm ghost" data-act="pos-templates">招聘模板</button></div>',
    bulk,
    '<div class="section pos-today"><div class="pt-row" data-act="pos-today"><h3>今日成果</h3><div class="pt-ms">' + todayMetrics + '</div><span class="pt-x">' + (todayOpen ? '⌃' : '⌄') + '</span></div>' + todayBody + '</div>',
    platPanel,
    attnPanel,
    '<div class="section pos-feed"><div class="pf-row"><h3>动态</h3><span class="pf-state">值守中 · 上次巡检 ' + (lastAt || '—') + '</span><button class="linkbtn" data-act="pos-feed">' + (feedOpen ? '收起动态' : '展开动态') + '</button></div>'
      + (feedOpen ? feedLogHTML(log) : '') + '</div>',
    '<div class="pos-hosted"><div class="ph-title">托管中 <b>' + hosted.length + '</b></div>' + hostTable + '</div>',
  ].join('');
  const main = detailId ? renderPositionPane(detailId, list) : listMain;
  return '<div class="main pos-page"><div class="page-body pos-body"><div class="muted" style="margin:0 0 10px;font-size:12.5px">招呼循环大约每 10 分钟看一眼。21:03 这一眼窗口内没有可招呼的岗位，不打开平台。</div><div class="pos-wrap"><div class="pos-rail">' + rail + '</div><div class="pos-main">' + main + '</div></div></div></div>';
}

// 列表卡片上的「最近 7 天流失」小标：不点进去也能横向比哪个岗位在漏人。
// 有一条就显示（一条也是信号），没有就整行不出现——空卡片比带 0 的卡片干净。
function posLostChip(p) {
  const l = (p && p.lost7) || { total: 0, reasons: [] };
  if (!l.total) return '';
  const top = l.reasons[0];
  const why = top && top.count ? ` · 主要是「${esc(top.reason)}」` : '';
  // 小标本身可点：直接去那个岗位、并落到「这个岗位的历史流失」那一块。
  // 同一套 brief-pos 机制（S.pendScroll 一次性消费），从「看到数」到「看到人都走了谁」只差一下点击。
  return `<div><button class="lost-card-chip" data-act="brief-pos" data-id="${esc(p.id)}" title="去「${esc(p.title || p.name || '')}」看这个岗位的历史流失">最近 7 天流失 <b>${l.total}</b> 人${why}</button></div>`;
}

// 「这个岗位的历史流失」：反查用。
// 某个岗位来的人如果全死在同一个原因，那不是招工难，是卡口和宣传口径对不上——
// 所以这块要能一眼看到「什么原因、几个人、最近什么时候、是谁」。
// 筛选规则 + 职位卖点：一个决定「只要什么人」，一个决定「跟他讲什么」。
// 放在岗位详情里，因为它们都属于这个岗位，不属于全局设置。
// §24 这套筛选到底挡了多少人：拿在库候选人当场算一遍，让人看见规则的后果，
// 而不是只有「保存成功」四个字。
function huntPreviewHTML(pv) {
  if (!pv || !pv.total) return '<div class="hm-preview muted">这个岗位在库还没有候选人，规则先存着。</div>';
  const why = (pv.reasons || []).map((r) => esc(r.reason) + ' ×' + r.count).join(' · ');
  return '<div class="hm-preview">按现在这套规则：在库 ' + pv.total + ' 人里 '
    + '<b>' + pv.pass + ' 个能打</b>，' + pv.reject + ' 个被挡'
    + (why ? '<span class="hm-pw">' + why + '</span>' : '')
    + '<span class="hm-pr">' + esc((pv.rules || []).join(' · ')) + '</span></div>';
}

// §26 联系规则的后果：在跟这批人里几个现在就该开口、几个还在等他先问。
// 跟 §24 的筛人预览同一个做法——规则改了当场看见后果，而不是只回一句「保存成功」。
function askPreviewHTML(pv) {
  if (!pv || !pv.total) return '<div class="hm-preview muted">这个岗位在跟的人还没有，联系规则先存着。</div>';
  const why = (pv.hints || []).map((h) => esc(h.reason) + ' ×' + h.count).join(' · ');
  return '<div class="hm-preview">按现在的联系规则：在跟 ' + pv.total + ' 人里 '
    + '<b>' + pv.due + ' 个现在就开口</b>，' + pv.waiting + ' 个等他先问'
    + (pv.done ? '，' + pv.done + ' 个已经换到' : '')
    + (why ? '<span class="hm-pw">' + why + '</span>' : '')
    + '<span class="hm-pr">' + esc((pv.rules || []).join(' · ')) + '</span></div>';
}

// 更多设置里那几档下拉与开关（§22）。原版下拉是自定义面板，按 Enter 打开后可逐条读全；
// 下面三组是 §23 重读的原版原始选项，不是猜的。
const HUNT_EDU_OPTS = ['不限', '大专', '本科', '硕士', '博士'];
const HUNT_COLLEAGUE_OPTS = ['不限', '1天内聊过就跳过', '3天内聊过就跳过', '7天内聊过就跳过', '14天内聊过就跳过', '30天内聊过就跳过'];
const HUNT_ACTIVE_OPTS = ['不限', '仅在线', '刚刚活跃', '今日活跃', '3日内活跃', '本周活跃', '本月活跃'];
const HUNT_TIMING_OPTS = [
  { v: '智能判断', label: '智能判断何时交换联系方式' },
  { v: '直接交换', label: '直接交换联系方式' },
  { v: '提问模式', label: '通过筛选问题后交换联系方式' },
];
const HUNT_GUIDE_DEFAULT = '那你加我下哈，我这加好友数量上限了';

function huntSegRow(k, cur, opts, act) {
  const btns = opts.map((opt) => {
    const v = typeof opt === 'string' ? opt : opt.v;
    const label = typeof opt === 'string' ? opt : opt.label;
    return '<button class="' + (cur === v ? 'on' : '') + '" data-act="' + (act || 'hunt-set') + '" data-k="' + k + '" data-v="' + esc(v) + '">' + esc(label) + '</button>';
  }).join('');
  return '<div class="seg">' + btns + '</div>';
}

// 年龄是「不限 + 16…60 岁」的下拉（原版如此，不是数字输入）
function ageOpts(cur) {
  const sel = cur === null || cur === undefined || cur === '' ? '不限' : String(cur);
  const list = [['不限', '不限']].concat(Array.from({ length: 45 }, (_, i) => [String(16 + i), (16 + i) + ' 岁']));
  return list.map(([v, label]) => '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + label + '</option>').join('');
}

function huntSel(id, k, cur, opts) {
  const os = opts.map((v) => '<option' + (cur === v ? ' selected' : '') + '>' + v + '</option>').join('');
  return '<select id="' + id + '" class="hm-sel" data-k="' + k + '">' + os + '</select>';
}

// 「更多设置」展开后那一屏：左栏候选人条件、右栏联系规则（原版就是一屏两栏）。
function huntMoreHTML(hc) {
  const other = hc.otherEdit
    ? '<textarea id="hm-other" placeholder="比如：不招夫妻一起、要能上两班倒" style="min-height:64px">' + esc(hc.otherReq) + '</textarea>'
      + '<div style="margin-top:6px"><button class="btn sm" data-act="hm-save">保存</button> <button class="btn sm ghost" data-act="hm-edit">取消</button></div>'
    : '<div class="muted">' + esc(hc.otherReq || '未设置') + '</div>';
  return '<div class="hm-wrap">'
    + '<div class="hm-divider">更多设置</div>'
    + '<div class="hm-cols">'
    + '<div class="hm-col">'
    + '<div class="hm-h">候选人条件</div>'
    + '<div class="hunt-row"><label>学历</label>' + huntSel('hm-edu-min', 'eduMin', hc.eduMin, HUNT_EDU_OPTS) + '<span class="muted">—</span>' + huntSel('hm-edu-max', 'eduMax', hc.eduMax, HUNT_EDU_OPTS) + '</div>'
    + '<div class="hunt-row"><label>同事</label>' + huntSel('hm-colleague', 'colleague', hc.colleague, HUNT_COLLEAGUE_OPTS) + '</div>'
    + '<div class="hunt-row"><label>状态</label>' + huntSegRow('statusFilter', hc.statusFilter, ['不限', '离职/离校']) + '</div>'
    + '<div class="hunt-row"><label>活跃</label>' + huntSel('hm-active', 'active', hc.active, HUNT_ACTIVE_OPTS) + '</div>'
    + '<div class="hunt-row"><label>主动投递，不合适也聊</label><button class="mini-switch ' + (hc.matchUnfit ? 'on' : '') + '" data-act="hunt-kv" data-k="matchUnfit" title="主动投过来的人，即使不符合条件也聊一句"><i></i></button></div>'
    + '<div class="hm-box"><div class="hm-box-h"><b>其他要求</b>' + (hc.otherEdit ? '' : '<button class="btn sm ghost" data-act="hm-edit">编辑</button>') + '</div>' + other + '</div>'
    + '</div>'
    + '<div class="hm-col">'
    + '<div class="hm-h">联系规则</div>'
    + '<div class="hunt-row"><label>交换时机</label>' + huntSegRow('exchangeTiming', hc.exchangeTiming, HUNT_TIMING_OPTS) + (hc.exchangeTiming === '提问模式' && hc.goal !== '要简历' ? '<span class="hm-hint"><i>请填写已添加的筛选问题</i></span>' : '') + '</div>'
    + '<div class="hunt-row"><label>不接受其他交换</label><button class="mini-switch ' + (hc.rejectOtherExchange ? 'on' : '') + '" data-act="hunt-kv" data-k="rejectOtherExchange"><i></i></button></div>'
    + '<div class="hunt-row"><label>引流岗位</label><button class="mini-switch ' + (hc.leadPost ? 'on' : '') + '" data-act="hunt-kv" data-k="leadPost"><i></i></button></div>'
    + '</div>'
    + '</div>'
    + '</div>';
}

// 筛选规则 + 职位卖点：一个决定「只要什么人」，一个决定「跟他讲什么」。
// 放在岗位详情里，因为它们都属于这个岗位，不属于全局设置。
// 「更多设置」那一屏的结构按原版：折叠按钮在卡头，展开后左候选人条件 / 右联系规则。
function posHuntBlock(p) {
  const sc = p.screen || { ageMin: 18, ageMax: 45, gender: '不限' };
  const hc = posHuntCfg(p);
  const pts = (p.points || []);
  const rows = pts.length
    ? pts.map((x, i) => '<li class="pt-row"><span class="pt-text">' + esc(x.text) + '</span>'
        + (x.asked ? '<span class="tag ok">已问过</span>' : '')
        + '<span class="pt-used">' + (x.used ? '用过 ' + x.used + ' 次' : '还没用过') + '</span>'
        + '<button class="btn sm ghost" data-act="pt-del" data-i="' + i + '">删</button></li>').join('')
    : '<li class="muted">还没写过卖点。写几条厂里的实在话（宿舍几人一间、几天发工资、能不能带手机），招呼里会挑没讲过的先说。</li>';
  // 原版这一屏除了学历/同事/活跃/年龄，其余全是分段按钮（§23 重读确认），所以这里也改用 .seg
  const platform = esc((p.platformsLabel || []).join(' · ') || '平台');
  const ageRow = '<div class="hunt-row"><label>年龄</label>'
    + '<select id="sc-age-min" class="hm-sel" data-act="screen-sel" data-k="ageMin" style="width:104px">' + ageOpts(sc.ageMin) + '</select>'
    + '<span class="muted">—</span>'
    + '<select id="sc-age-max" class="hm-sel" data-act="screen-sel" data-k="ageMax" style="width:104px">' + ageOpts(sc.ageMax) + '</select>'
    + '</div>';
  const basics = '<div class="hm-basics">'
    + '<div class="hm-bcol">'
    + ageRow
    + '<div class="hunt-row"><label>性别</label>' + huntSegRow('gender', sc.gender, ['不限', '男', '女'], 'screen-set') + '</div>'
    + '</div>'
    + '<div class="hm-bcol">'
    + '<div class="hunt-row"><label>获取目标</label>' + huntSegRow('goal', hc.goal, ['换微信', '要电话', '微信＋电话', '要简历']) + (hc.goal === '微信＋电话' ? '<span class="hm-hint"><i>微信或电话任一即可</i></span>' : (hc.goal === '要简历' ? '<span class="hm-hint"><i>当前获取目标不支持提问</i></span>' : '')) + '</div>'
    + '<div class="hunt-row"><label>让对方主动添加微信</label><button class="mini-switch ' + (hc.askAddWechat ? 'on' : '') + '" data-act="hunt-kv" data-k="askAddWechat" title="开启后招呼里先问一句能不能加微信"><i></i></button></div>'
    + '<div class="hunt-row"><label>引导话术</label><input id="hunt-guide" value="' + esc(hc.wechatGuide || HUNT_GUIDE_DEFAULT) + '" placeholder="' + HUNT_GUIDE_DEFAULT + '" style="flex:1"><span class="muted" style="font-size:12px">开启后生效</span></div>'
    + '</div>'
    + '</div>';
  return '<div style="margin-top:14px">'
    + '<div class="section">'
    + '<header><h3>筛选与联系方式</h3><div class="right"><span class="plat-badge">' + platform + '</span><button class="btn sm ghost" data-act="hunt-more">' + (hc.moreOpen ? '收起更多设置 ⌄' : '更多设置 ⌄') + '</button></div></header>'
    + '<div class="body">'
    + '<div class="hunt-row hm-top"><label>筛选程度</label>' + huntSegRow('filterLevel', hc.filterLevel || '严格筛选', ['严格筛选', '适当放宽', '全部都要', '自定义']) + '<span class="hm-hint"><i>主动私信或投递：符合条件才打招呼</i><i>直接交换联系方式</i></span></div>'
    + basics
    + (hc.moreOpen ? huntMoreHTML(hc) : '')
    + '<div class="muted" style="margin-top:8px;font-size:12px">不合格的人不会被打招呼，也不占今天的招呼名额——他连招呼都没收到。</div>'
    + '<div style="margin-top:10px"><button class="btn sm" data-act="hunt-save" data-id="' + esc(p.id) + '">保存筛选与联系方式</button></div>'
    + huntPreviewHTML(p.preview)
    + askPreviewHTML(p.ask)
    + '</div></div>'
    + '<div class="section" style="margin-top:14px">'
    + '<header><h3>职位卖点</h3><div class="right">' + pts.length + ' 条</div></header>'
    + '<div class="body"><ul class="pt-list">' + rows + '</ul>'
    + '<div class="hunt-row" style="margin-top:10px"><input id="pt-new" placeholder="一句实在话，比如：宿舍 6 人一间，有空调" style="flex:1"><button class="btn sm" data-act="pt-add" data-id="' + esc(p.id) + '">加一条</button></div>'
    + '<div style="margin-top:10px"><button class="btn sm" data-act="sc-save" data-id="' + esc(p.id) + '">保存卖点</button></div>'
    + '</div></div>'
    + '</div>';
}

function posLostBlock(p) {
  const lost = p.lost || { total: 0, reasons: [] };
  const recent = lost.recent7 || { total: 0, reasons: [] };
  if (!lost.total) {
    return `<div class="section" id="pos-lost" style="margin-top:14px">
      <header><h3>这个岗位的历史流失</h3></header>
      <div class="body"><div class="muted">这个岗位还没有流失记录。有人被标成「不合适」或「流失」之后，会按原因汇总到这里。</div></div>
    </div>`;
  }
  // 卡片小标说的是「近 7 天」，这块默认说「全部时间」——两个数不一样时人第一反应是数字错了。
  // 所以标题旁把两个数都写出来，再给个切换：想让表只看近 7 天就切过去。
  const range = (S.posLostRange === '7' && S.posLostFor === p.id) ? '7' : 'all';
  const src = range === '7' ? recent : lost;
  const list = src.reasons || [];
  // 「在跟多久」：0 天说「当天」，别让人去猜「0 天」是什么意思。
  const dLabel = (d) => (d === null || d === undefined ? '—' : (d <= 0 ? '当天' : `${d} 天`));
  const dCell = (r) => {
    if (r.avgDays === null || r.avgDays === undefined) return '<span class="muted">—</span>';
    const avg = r.avgDays <= 0 ? '<b>当天</b>' : `<b>平均 ${r.avgDays} 天</b>`;
    const span = (r.minDays === r.maxDays) ? '' : ` <span class="muted">· ${r.minDays}–${r.maxDays} 天</span>`;
    return avg + span;
  };
  const rows = list.map((r) => {
    const who = (r.people || []).map((x) => (x.candidateId
      ? `<button class="pos-link" data-act="brief-cand" data-id="${esc(x.candidateId)}">${esc(x.name)}</button>`
      : esc(x.name)) + (x.days === null || x.days === undefined ? '' : `<span class="muted" style="font-size:11px">（${dLabel(x.days)}）</span>`)).join('、');
    return `<tr>
      <td><b>${esc(r.reason)}</b></td>
      <td class="num">${r.count} 人</td>
      <td>${dCell(r)}</td>
      <td class="num">${esc(dayLabel(r.lastAt) || '—')}</td>
      <td>${who || '—'}</td>
    </tr>`;
  }).join('');
  const top = list[0];
  // 一句话判断：同一个原因反复出现时，看「在跟多久」才知道该改入口还是改过程。
  // 样本只有一个人时不硬下结论（那是个案，不是规律）。
  let warn = '';
  if (top && top.count >= 2) {
    const a = top.avgDays;
    // 平均 0 天说「当天」，说「平均 0 天」不像人话
    const aText = (a === null || a === undefined) ? '' : (a <= 0 ? '当天' : `平均 ${a} 天`);
    if (a === null || a === undefined) {
      warn = `最多的是「${esc(top.reason)}」${top.count} 人。同一个原因反复出现，先看这个岗位的要求和对外宣传是不是对不上，别急着加投放。`;
    } else if (a <= 2) {
      warn = `最多的是「${esc(top.reason)}」${top.count} 人，而且基本都是刚进来就掉的（${aText}）。问题更可能在入口——要求、渠道、对外宣传跟实际对不上，这时候加投放只会更费钱。`;
    } else if (a >= 7) {
      warn = `最多的是「${esc(top.reason)}」${top.count} 人，但都是跟了一周以上才掉的（${aText}）。问题更可能在过程——沟通节奏、安排兑现、待遇预期没提前讲清。`;
    } else {
      warn = `最多的是「${esc(top.reason)}」${top.count} 人，平均在跟 ${aText}。两头都有可能，先看下面最近走的这几个人卡在哪一步。`;
    }
    warn = `<div class="note warn" style="margin-top:10px">${warn}</div>`;
  }
  const seg = (v, label) => `<button class="${range === v ? 'on' : ''}" data-act="pos-lost-range" data-id="${esc(p.id)}" data-v="${v}">${label}</button>`;
  return `<div class="section" id="pos-lost" style="margin-top:14px">
    <header><h3>这个岗位的历史流失</h3>
      <div class="right" style="display:flex;gap:8px;align-items:center">
        <span class="muted">全部 ${lost.total} 人 · 近 7 天 ${recent.total} 人</span>
        <span class="seg">${seg('all', '全部')}${seg('7', '近 7 天')}</span>
      </div></header>
    <div class="body tight">
      <table class="table">
        <thead><tr><th>原因</th><th>人数</th><th>在跟多久</th><th>最近一次</th><th>最近走的人</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="muted">最近 7 天没有流失。</td></tr>'}</tbody>
      </table>
      ${warn}
    </div>
  </div>`;
}


const POS_TABS = [['settings', '招聘设置'], ['platform', '平台信息'], ['knowledge', '岗位知识']];

// 招聘设置 · 招人计划：一天打几个、按什么节奏铺、自动回复 / 复聊开不开、急招、话术。
// 这些都是岗位级的事（对齐原版岗位详情 → 招聘设置第一张卡），所以按岗位存。
function posHuntCfg(p) {
  const h = (p && p.hunt) || {};
  return {
    quota: h.quota || 10,
    mode: h.mode === 'custom' ? 'custom' : 'smart',
    urgent: !!h.urgent,
    greeting: h.greeting || '',
    filterLevel: h.filterLevel || '严格筛选',
    goal: h.goal || '微信＋电话',
    askAddWechat: !!h.askAddWechat,
    wechatGuide: h.wechatGuide || '',
    replyOn: h.replyOn !== false,
    rechatOn: h.rechatOn !== false,
    // 更多设置（§22）
    eduMin: h.eduMin || '不限',
    eduMax: h.eduMax || '不限',
    colleague: h.colleague || '不限',
    statusFilter: h.statusFilter || '不限',
    active: h.active || '仅在线',
    matchUnfit: !!h.matchUnfit,
    otherReq: h.otherReq || '',
    exchangeTiming: h.exchangeTiming || '直接交换',
    rejectOtherExchange: !!h.rejectOtherExchange,
    leadPost: !!h.leadPost,
    moreOpen: !!candState.huntMore,
    otherEdit: !!candState.huntOtherEdit,
  };
}

// 今日任务时间轴：把额度按上班时段铺成小格，蓝 = 打招呼、绿 = 复聊。
// 时段用托管算出来的那份（含「聊天设置 → 上班时段」），不画假数据。
function huntTrack(p, cfg, hp) {
  const wins = (hp && hp.windows && hp.windows.length) ? hp.windows : [{ start: '08:55', end: '12:00' }, { start: '14:00', end: '21:50' }];
  const mn = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const opens = wins.map((w) => [mn(w.start), mn(w.end)]).filter((x) => x[0] != null && x[1] != null && x[1] > x[0]);
  if (!opens.length) return '';
  const from = Math.min.apply(null, opens.map((x) => x[0]));
  const to = Math.max.apply(null, opens.map((x) => x[1]));
  const span = Math.max(1, to - from);
  const total = opens.reduce((n, x) => n + (x[1] - x[0]), 0) || 1;
  const hhmm = (v) => String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0');
  const slots = [];
  opens.forEach((x) => {
    const share = Math.max(1, Math.round(cfg.quota * ((x[1] - x[0]) / total)));
    for (let i = 0; i < share; i += 1) slots.push({ at: (x[0] + ((i + 0.5) / share) * (x[1] - x[0]) - from) / span, kind: 'g' });
    [0.55, 0.61, 0.67].forEach((f) => slots.push({ at: (x[0] + f * (x[1] - x[0]) - from) / span, kind: 'r' }));
  });
  const bars = slots.map((s) => '<i class="ht-slot ' + s.kind + '" style="left:' + (s.at * 100).toFixed(2) + '%"></i>').join('');
  return '<div class="ht-wrap">'
    + '<div class="ht-rail">' + bars + '</div>'
    + '<div class="ht-axis"><span>' + hhmm(from) + '</span><span>' + hhmm(to) + '</span></div>'
    + '<div class="ht-legend"><span><i class="g"></i>打招呼</span><span><i class="r"></i>复聊</span></div>'
    + '</div>';
}

function posPlanBlock(p) {
  const hp0 = hostPos(p.id);
  const hp = (hp0 && hp0.windows && hp0.windows.length) ? hp0 : (p.hosting || hp0 || {});
  const cfg = posHuntCfg(p);
  const cap = hp.greetPerDay || cfg.quota;
  const used = hp.used || 0;
  const segBtn = (v, label) => '<button class="' + (cfg.mode === v ? 'on' : '') + '" data-act="hunt-mode" data-v="' + v + '">' + label + '</button>';
  const pill = (k, on, label) => '<button class="pill ' + (on ? 'on' : '') + '" data-act="hunt-kv" data-k="' + k + '">' + label + (on ? ' · 已开启' : ' · 已关闭') + '</button>';
  return `<div class="section">
    <header><h3>招人计划</h3><div class="right">${hostingBadge(p.id)}</div></header>
    <div class="body">
      <div class="muted" style="font-size:12.5px">设定每天的招呼量，招乎按推荐节奏执行。</div>
      <div class="hp-top">
        <div class="seg">${segBtn('smart', '智能')}${segBtn('custom', '自定义')}</div>
        <div class="hp-onoff"><span class="muted">一键开 / 关</span>${hostToggle(p.id, true)}</div>
      </div>
      ${huntTrack(p, cfg, hp)}
      <div class="hp-row">
        <label>主动招呼</label>
        <div class="stepper"><button class="stp" data-act="hunt-quota" data-d="-1" title="少一个">−</button><b>${cfg.quota}</b><button class="stp" data-act="hunt-quota" data-d="1" title="多一个">＋</button></div>
        <span class="muted" style="font-size:12px">个 / 天</span>
        ${pill('replyOn', cfg.replyOn, '自动回复')}
        ${pill('rechatOn', cfg.rechatOn, '复聊')}
      </div>
      <div class="hp-row">
        <label>本岗今天</label>
        <span>约 <b>${cap}</b> 个 · 已打 <b>${used}</b> 个</span>
        <span class="muted" style="font-size:12px">${hp.hosted ? '托管在跑，打满就停到明天' : '没开自动招人，这个数只是额度'}</span>
        <span class="hp-urgent"><label>急招</label><button class="mini-switch ${cfg.urgent ? 'on' : ''}" data-act="hunt-kv" data-k="urgent"><i></i></button></span>
      </div>
      <div class="hp-script">
        <label>主动招呼话术</label>
        <textarea id="hunt-greeting" maxlength="120" placeholder="写一句能让人回你的话，比如：风扇组装小时工 17 元/时包吃住坐班，两班倒能上不">${esc(cfg.greeting)}</textarea>
        <div class="hp-script-foot">
          <span class="muted" style="font-size:12px">${cfg.greeting ? '这个岗位单独写过，招呼就按这句发' : '还没单独写过，先用话术模板里的招呼句'}</span>
          <button class="btn sm" data-act="hunt-save" data-id="${esc(p.id)}">保存计划</button>
        </div>
      </div>
    </div>
  </div>`;
}

// 底部串行条：原版岗位详情最下面那行「1 / 3 · 下一岗位：X」，按下个岗位接着改计划。
function posStepBar(p) {
  const list = (S.boot && S.boot.positions) || [];
  if (!list.length) return '';
  const i = list.findIndex((x) => x.id === p.id);
  const idx = i < 0 ? 0 : i;
  const next = list[(idx + 1) % list.length];
  if (!next || next.id === p.id) return '';
  return `<div class="pos-step">
    <span class="muted">${idx + 1} / ${list.length}</span>
    <span>下一岗位：<b>${esc(next.title)}</b></span>
    <span style="flex:1"></span>
    <button class="btn sm ghost" data-act="back">返回来源</button>
    <button class="btn sm" data-pos-open="${esc(next.id)}">下一个岗位</button>
  </div>`;
}

// 聊天助手块：候选人加微信后谁来接待。三行都指到真地方去，不假装能在这里配。
function posChatHelper(p) {
  const h = p.helper || {};
  const gaps = Number(h.gaps || 0);
  const qa = Number(h.qa || 0);
  return `<div class="section" style="margin-top:14px">
    <header><h3>聊天助手</h3><div class="right muted">候选人加微信后由此助手接待</div></header>
    <div class="body">
      <div class="hp-row"><label>候选人常问</label><span>${gaps ? `待补缺口 ${gaps} 个` : '没有待补缺口'}</span><button class="btn sm ghost" data-act="go-knowledge">去补充</button></div>
      <div class="hp-row"><label>关联知识库</label><span>${qa ? `这个岗位沉了 ${qa} 条问答` : '未关联知识库'}</span><button class="btn sm ghost" data-act="pos-qa" data-id="${esc(p.id)}">去关联</button></div>
      <div class="hp-row"><label>微信聊天助手</label><span>用我的默认助手</span><button class="btn sm ghost" data-pos-chat="${esc(p.id)}">去聊天设置</button></div>
      <div class="muted" style="font-size:12px;margin-top:8px">还没设默认助手时，这个岗的微信对话按公司统一人设聊（运营在配置里维护，岗位页改不到）。</div>
    </div>
  </div>`;
}

// 在跟的候选人：工作台口径，放在招聘设置里；手机号只露头尾
function posCandListBlock(p) {
  const rows = (p.candidates || []).map((c) => `<tr data-cand="${esc(c.id)}">
    <td><b>${esc(c.name)}</b></td><td class="num">${esc(c.age || '')}</td>
    <td>${phoneCell(c)}</td>
    <td><span class="stage ${stageClass(c.stage)}">${esc(stageLabel(c))}</span></td>
  </tr>`).join('');
  return `<div class="section">
    <header><h3>在跟的候选人</h3><div class="right"><button class="btn sm ghost" data-act="cand-by-pos" data-pos="${esc(p.id)}">去人才库看这批人</button> ${(p.candidates || []).length} 人</div></header>
    <div class="body tight">
      <table class="table">
        <thead><tr><th>姓名</th><th>年龄</th><th>电话</th><th>阶段</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4" class="muted">还没有在跟的候选人。</td></tr>'}</tbody>
      </table>
      <div class="muted" style="font-size:12px;margin-top:8px">手机号只露头尾；「没有电话」表示平台简历带回来的号还没换成真联系，整号要点开这个人看。</div>
    </div>
  </div>`;
}

function posSettingsPane(p) {
  return `${posPlanBlock(p)}
    ${posHuntBlock(p)}
    ${posCandListBlock(p)}
    ${posFunnelBlock(p.funnel)}
    ${posLostBlock(p)}
    ${posChatHelper(p)}
    ${posStepBar(p)}`;
}

// 手机号在列表口径里只露头尾（整号只在候选人详情里出现，那里是要打电话的）
function maskPhone(x) {
  const s = String(x || '').replace(/[^0-9]/g, '');
  if (!s) return '—';
  if (s.length <= 7) return s;
  return s.slice(0, 3) + '****' + s.slice(-4);
}

function fmtAt(iso) {
  if (!iso) return '—';
  // 服务端存的是 UTC ISO，展示要落到本地时间，否则「更新于」会比手机时钟慢 8 小时
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).replace('T', ' ').slice(0, 16);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

// 平台信息（§25）：对齐原版的形态——左边只放平台侧那份岗位快照（岗位地点 / 薪资 / 岗位描述），
// 右边只有 停招 / 删除岗位 两张操作卡。候选人名册属于工作台口径，留在「招聘设置」里，不在这儿重复一遍。
function posPlatformPane(p) {
  const paused = p.status !== '招聘中';
  const open = candState.platDescOpen !== false;
  const desc = (p.requirements || []).join('\n');
  const ago = p.syncedAt ? agoText(p.syncedAt) : '';
  const when = !p.syncedAt ? '还没有同步过' : ago === '刚刚' ? '刚刚更新' : '更新于 ' + ago;
  const platStatus = p.platformStatus || (paused ? '平台在招 · 招乎已停招（下次同步会重新出现）' : '平台在招');
  return `<div class="grid c-2-1">
    <div class="section">
      <header>
        <h3 style="font-weight:600;font-size:14px">${esc(when)}</h3>
        <div class="right" style="display:flex;gap:10px;align-items:center">
          <span class="muted" style="font-size:12px">${esc(platStatus)}</span>
          <button class="btn sm ghost" data-act="pos-sync-one" data-id="${esc(p.id)}">⟲ 同步</button>
        </div>
      </header>
      <div class="body plat-body">
        <div class="plat-row">
          <div class="plat-k">岗位地点</div>
          <div class="plat-v"><span class="plat-pin">◎</span>${esc(p.city || '—')}</div>
        </div>
        <div class="plat-row">
          <div class="plat-k">薪资</div>
          <div class="plat-v">${esc(p.salary || '—')}</div>
        </div>
        <div class="plat-row">
          <div class="plat-k">岗位描述</div>
          <div class="plat-v">
            <div class="plat-desc ${open ? '' : 'clip'}">${esc(desc || '平台上还没填岗位描述。')}</div>
            ${desc ? `<button class="plat-more" data-act="plat-desc">${open ? '收起 ⌃' : '展开 ⌄'}</button>` : ''}
          </div>
        </div>
        <div class="plat-foot">平台后台原值（曝光、打招呼、拿到联系方式）还没接平台采集；这里同步的是岗位这份快照，只刷新上面这份内容，不动候选人。</div>
      </div>
    </div>
    <div>
      <div class="section">
        <div class="body" style="padding-top:14px">
          <div class="op-card ${paused ? 'off' : ''}">
            <div><b>停招</b><div class="muted" style="font-size:12px;line-height:1.7">停招 = 招乎停止一切动作并把岗位移出列表，不影响平台上的岗位，可随时恢复招聘。</div></div>
            <button class="btn sm warn" data-act="pos-status" data-id="${esc(p.id)}" data-to="${paused ? '招聘中' : '暂停'}">${paused ? '恢复招聘' : '停招'}</button>
          </div>
          <div class="op-card ${S.posDelArm && S.posDelArm.id === p.id ? '' : 'off'}">
            <div><b>删除岗位</b><div class="muted" style="font-size:12px;line-height:1.7">${S.posDelArm && S.posDelArm.id === p.id
              ? '删除后不可恢复；还在跟的人会转进人才库，不会跟着被删。平台上的岗位不受影响。'
              : '把岗位从招乎里彻底移除，不可恢复；平台上的岗位不受影响，还在招的下次同步会重新出现。'}</div></div>
            <button class="btn sm danger" data-act="pos-delete-one" data-id="${esc(p.id)}">${S.posDelArm && S.posDelArm.id === p.id ? '确认删除' : '删除'}</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

// 岗位知识（§25）：对齐原版四块——岗位类型自动判定、候选人常问（答得上/还缺）、
// 招聘地址（一个岗位挂一个厂区）、关联的知识库 + 这个岗位的 AI 知道。
// 常问那七行不是写死的清单，是从岗位问答 / 知识库 / 岗位资料里回读出来的覆盖表。
function posKnowledgePane(p) {
  const kn = p.knowledge || {};
  const kind = kn.kind || { label: '自动判定', value: '', auto: '', options: [] };
  const rows = kn.common || [];
  const missing = rows.filter((r) => r.status === 'missing').length;
  const addr = kn.address || { bound: null, options: [] };
  const libs = kn.libs || [];
  const knows = kn.knows || { total: 0, items: [] };
  // §27 待补缺口跟知识库「答不上来的问题」合流后的口径：常问表里空着的 + 表里没有但候选人真问过的
  const gaps = kn.gaps || [];
  const missTotal = kn.missingTotal == null ? missing : kn.missingTotal;
  const openKey = candState.kqOpen || '';
  const kindOpts = [''].concat(kind.options || []);
  const kindSel = `<select class="hm-sel" data-act="kq-kind">${kindOpts.map((v) => `<option value="${esc(v)}"${(kind.value || '') === v ? ' selected' : ''}>${esc(v || ('自动判定：' + (kind.auto || '工厂普工')))}</option>`).join('')}</select>`;
  const placeOpts = ['<option value="">选择招聘地点</option>']
    .concat((addr.options || []).map((s) => `<option value="${esc(s.id)}"${addr.bound && addr.bound.id === s.id ? ' selected' : ''}>${esc(s.name)}${s.hiring === false ? '（不在招）' : ''}</option>`))
    .join('');
  const detail = (r) => {
    if (r.status === 'missing') {
      return `<div class="kq-detail">
        <div class="kq-hint">这条还没答得上：写一句能直接回候选人的话，存下来就挂到这个岗位上，AI 下次直接用它。</div>
        <textarea class="input" id="kq-a-${esc(r.key)}" rows="2" maxlength="200" placeholder="${esc(r.example || '')}"></textarea>
        <div class="kq-dfoot"><button class="btn sm primary" data-act="kq-save" data-key="${esc(r.key)}">写答案</button><span class="muted">写进「公司知识库」这件事在这里挂到岗位</span></div>
      </div>`;
    }
    return `<div class="kq-detail">
      <div class="kq-hint">来源：${esc(r.source || '岗位资料')}${r.qaId ? ' · 已挂到知识库' : ''}</div>
      <div class="kq-full">${esc(r.a)}</div>
      <div class="kq-dfoot">
        ${r.qaId ? '<button class="btn sm ghost" data-act="go-knowledge">去知识库改</button>' : ''}
        <button class="btn sm ghost" data-act="pos-qa" data-id="${esc(p.id)}">改岗位问答</button>
      </div>
    </div>`;
  };
  return `<div class="section">
    <header><h3>岗位类型</h3><div class="right">${kindSel}</div></header>
    <div class="body"><div class="muted" style="font-size:12.5px">按岗位名称和描述自动判定；判错了可以在右边改，AI 会按这个类型挑话术。</div></div>
  </div>
  <div class="grid c2">
    <div class="section">
      <header><h3>候选人常问</h3><div class="right"><span class="kq-miss">待补缺口 ${missTotal} 个</span></div></header>
      <div class="body">
        <div class="kq-table">
          ${rows.map((r) => `<div class="kq-row${openKey === r.key ? ' open' : ''}">
            <div class="kq-q">${esc(r.q)}</div>
            <div class="kq-a">${r.status === 'matched' ? `${esc(r.a)}<span class="kq-src">${esc(r.source)}</span>` : `<span class="kq-ex">${esc(r.example || '')}</span>`}</div>
            <div class="kq-st">${r.status === 'matched' ? '<span class="kq-ok">已匹配</span>' : '<span class="kq-miss">待补充</span>'}${r.gap ? `<span class="kq-gapn" title="候选人问过 ${r.gap.count} 次${r.gap.name ? '，最近问的是 ' + esc(r.gap.name) : ''}">问过 ${r.gap.count} 次</span>` : ''}</div>
            <div class="kq-op"><button class="btn sm ghost" data-act="kq-detail" data-key="${esc(r.key)}">${openKey === r.key ? '收起' : '详情'}</button></div>
          </div>
          ${openKey === r.key ? detail(r) : ''}`).join('')}
        </div>
        ${gaps.length ? `<div class="kq-gaps">
          <div class="kq-gaps-h">候选人真问过、还没单独答过的 · ${gaps.length} 个<span class="muted">（补一条就挂到这个岗位，AI 下次直接用它）</span></div>
          ${gaps.map((g) => `<div class="kq-gaprow">
            <div class="kq-gq"><b>${esc(g.question)}</b>
              <span class="muted">${g.rowLabel ? `对应「${esc(g.rowLabel)}」` : '不在上面 7 行里'} · 问过 ${g.count} 次${g.name ? ` · 最近问的是 ${esc(g.name)}` : ''} · 最近 ${esc(agoText(g.lastAt))}</span>
            </div>
            <div class="kq-gact">
              <button class="btn sm ghost" data-act="kq-gap-open" data-key="${esc(g.key)}">${openKey === 'gap:' + g.key ? '收起' : '写答案'}</button>
              <button class="btn sm ghost" data-act="kq-gap-dismiss" data-key="${esc(g.key)}">忽略</button>
            </div>
          </div>
          ${openKey === 'gap:' + g.key ? `<div class="kq-detail">
            <div class="kq-hint">这条是候选人在聊天里真问过、但知识库里没有对应答案的。写一句能直接回他的话，存下来就挂到「${esc(p.title)}」这个岗位上。</div>
            <textarea class="input" id="kqg-a-${esc(g.key)}" rows="2" maxlength="200" placeholder="比如：宿舍 6 人间，有空调，水电平摊。"></textarea>
            <div class="kq-dfoot"><button class="btn sm primary" data-act="kq-gap-save" data-key="${esc(g.key)}">写答案</button><span class="muted">补完这条缺口就关闭，不再重复计数</span></div>
          </div>` : ''}`).join('')}
        </div>` : ''}
        <div class="muted" style="font-size:12px;margin-top:10px">「已匹配」= 岗位问答、知识库或岗位资料里已经有能直接回的话；「待补充」= 候选人问起来只能转人工。</div>
      </div>
    </div>
    <div>
      <div class="section">
        <header><h3>招聘地址</h3><div class="right">${addr.bound ? `<select class="hm-sel" data-act="kq-place">${placeOpts}</select>` : `<select class="hm-sel" data-act="kq-place">${placeOpts}</select>`}</div></header>
        <div class="body">
          ${addr.bound
            ? `<div class="kv"><span class="k">厂区</span><span>${esc(addr.bound.name)}</span><span class="k">地址</span><span>${esc(addr.bound.address || '—')}</span><span class="k">区</span><span>${esc([addr.bound.city, addr.bound.district].filter(Boolean).join(' · ') || '—')}</span></div>`
            : '<div class="muted" style="font-size:12.5px;line-height:1.75">还没挂招聘地点。候选人问「你们XX区有点儿吗」时 AI 答不上来，只能转人工。</div>'}
        </div>
      </div>
      <div class="section">
        <header><h3>关联的知识库 · ${libs.length} 个</h3><div class="right" style="display:flex;gap:8px"><button class="btn sm ghost" data-act="go-knowledge">+ 新建知识库</button><button class="btn sm ghost" data-act="go-knowledge">管理库内容</button></div></header>
        <div class="body">
          ${libs.length
            ? libs.map((g) => `<div class="kq-lib"><b>${esc(g.name)}</b><span class="muted">${esc(g.customer || '')} · 整组 ${g.posCount} 个岗位共用</span></div>`).join('')
            : '<div class="muted" style="font-size:12.5px">还没有关联的知识库</div>'}
        </div>
      </div>
      <div class="section">
        <header><h3>这个岗位的 AI 知道 · ${knows.total} 条</h3><div class="right"><button class="btn sm ghost" data-act="pos-qa" data-id="${esc(p.id)}">+ 加一条</button></div></header>
        <div class="body">
          ${knows.items.length
            ? knows.items.map((it) => `<div class="kq-know"><b>${esc(it.q)}</b><span class="kq-src">${esc(it.from)}</span><div class="kq-know-a">${esc(it.a)}</div></div>`).join('')
            : '<div class="muted" style="font-size:12.5px">还没有知识，AI 只能按岗位描述答</div>'}
        </div>
      </div>
    </div>
  </div>`;
}

// §85 #13：岗位同步页（原版独立路由 #/sync）。实测原版这页 = 岗位管理的左栏同构副本
// （搜索 / 全部平台 / 全部城市 / 全部·招聘中·已停招 / 同款岗位卡 / 底部〔一键同步〕），右侧主区为空白。
// 数据同源（S.boot.positions + host.data），卡片直接复用 posCardHtml，两侧视觉与状态词天然一致。
function renderSync() {
  const ps = S.boot.positions;
  const f = candState.posFilter || { q: '', platform: '', city: '', status: '全部' };
  const statusSet = ps.filter((p) => f.status === '全部' || (f.status === '招聘中' ? p.status === '招聘中' : p.status !== '招聘中'));
  const PLAT_ALL = ['boss', '58', 'zhaopin', 'yupao'].map((k) => PLATFORM[k]);
  const cities = Array.from(new Set(statusSet.map((p) => p.city).filter(Boolean)));
  const pinnedIds = posPinned();
  const list = ps.filter((p) => {
    if (f.platform && (p.platformsLabel || []).indexOf(f.platform) < 0) return false;
    if (f.city && p.city !== f.city) return false;
    if (f.status !== '全部' && (f.status === '招聘中' ? p.status !== '招聘中' : p.status === '招聘中')) return false;
    const q = (f.q || '').trim().toLowerCase();
    if (q && ![p.title, p.city, p.customer].some((x) => x && String(x).toLowerCase().includes(q))) return false;
    return true;
  }).sort((a, b) => {
    // 置顶的排前面，且按置顶先后顺序；没置顶的保持原顺序（sort 稳定）
    const ia = pinnedIds.indexOf(a.id), ib = pinnedIds.indexOf(b.id);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return 0;
  });
  const counts = {
    全部: ps.length,
    招聘中: ps.filter((p) => p.status === '招聘中').length,
    已停招: ps.filter((p) => p.status !== '招聘中').length,
  };
  const hosted = (S.posSide && S.posSide.hosted) || [];
  const byId = {};
  hosted.forEach((h) => { byId[h.id] = h; });
  const cards = list.map((p) => posCardHtml(p, byId[p.id] || null, false, null)).join('');
  return `<div class="sync-page">
    <aside class="pos-rail sync-rail">
      <label class="search">${ICON.search}<input id="pos-q" placeholder="搜岗位（名称 / 客户 / 地点）" value="${esc(f.q || '')}" /></label>
      <select class="select" id="pos-platform" style="width:100%" title="平台词表里的平台数，不随筛选变（原版同口径）"><option value="">全部平台 ${PLAT_ALL.length}</option>${PLAT_ALL.map((x) => `<option value="${esc(x)}" ${f.platform === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select class="select" id="pos-city" style="width:100%" title="统计当前筛选下的岗位数"><option value="">全部城市 ${statusSet.length}</option>${cities.map((x) => `<option value="${esc(x)}" ${f.city === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <div class="pos-seg">${['全部', '招聘中', '已停招'].map((k) => `<button class="${f.status === k ? 'on' : ''}" data-act="pos-fstatus" data-v="${k}">${k} <b>${counts[k]}</b></button>`).join('')}</div>
      <div class="pos-cards" data-scroll="pos-cards">${cards || '<div class="muted" style="padding:14px 0">这个筛选下没有岗位。</div>'}</div>
      <div class="pos-rail-foot"><button class="pos-sync" data-act="pos-sync"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>一键同步</button></div>
    </aside>
    <div class="sync-main"></div>
  </div>`;
}

// §85 #13：一键同步的确认弹层——原版点〔一键同步〕不是立刻执行，而是先弹
// 「一键同步 / 当前没有进行中的同步任务 /〔返回〕〔开始同步〕」，点「开始同步」才真正拉平台数据。
function renderSyncModal() {
  if (!S.syncModal) return '';
  const job = S.syncJob;
  const jobs = S.syncJobs || [];
  let body = '';
  let foot = `<button class="btn sm ghost" data-act="sync-back">返回</button>
      <button class="btn sm primary" data-act="sync-start">开始同步</button>`;
  if (job) {
    const steps = (job.steps || []).map((s) => `<div class="chk ${s.state === 'active' ? 'warn' : (s.state === 'ok' || s.state === 'done' ? '' : '')}">
      <span class="cdot"></span><div><div class="t">${esc(s.label)}</div>
      <div class="b">${s.state === 'active' ? '进行中' : (s.state === 'pending' ? '等待' : '完成')}</div></div></div>`).join('');
    body = `<div class="muted" style="margin-bottom:8px">${esc(job.message || '')}</div>
      <div class="oc-checks">${steps}</div>
      ${job.status === 'done' ? `<div class="muted" style="margin-top:10px">同步任务已结束${job.result && job.result.added ? ` · 拉回 ${(job.result.added || []).length} 个岗位` : ''}</div>` : ''}`;
    foot = job.status === 'done'
      ? `<button class="btn sm primary" data-act="sync-finish">完成</button>`
      : `<button class="btn sm ghost" data-act="sync-back">后台继续</button><span class="muted">轮询进度中…</span>`;
  } else {
    const hist = jobs.length ? `<table class="table" style="margin-top:10px"><thead><tr><th>时间</th><th>状态</th><th>说明</th><th>新增</th></tr></thead>
      <tbody>${jobs.map((j) => `<tr>
        <td class="muted">${esc((j.createdAt || '').slice(0, 16).replace('T', ' '))}</td>
        <td><span class="tag">${esc(j.status || '')}</span></td>
        <td>${esc(j.message || '—')}</td>
        <td>${j.added || 0}</td>
      </tr>`).join('')}</tbody></table>` : '';
    body = `<div>当前没有进行中的同步任务</div>
      <div class="note" style="margin-top:8px">暂未读到上次同步的完成结果，可在平台招聘中核对。上次同步失败，可从原入口重新同步。本次岗位或账号已变化，请重新核对平台岗位。核对不齐时说明本次共有几项、已核对几项，其余结果待确认。暂未读到上次同步的提交结果。职位列表读取期间已变化，这一次不写入岗位库。提交结果只记新建、更新、关闭、重新发布、新绑定、绑定失败、关闭失败和归属他人，不往岗位库里写。</div>
      <div class="muted" style="margin-top:8px">请到岗位页「同步岗位」导入新的这一岗。请到岗位页「同步岗位」把这个号的岗位同步进来。在「平台招聘」里选择本次同步、尚未开启托管的在招岗位。这里不拉取平台岗位。</div>${hist}`;
  }
  return `<div class="modal-mask" data-act="sync-back"><div class="modal sync-modal" data-stop="1">
    <div class="m-head"><b>一键同步</b><button class="x" data-act="sync-back">×</button></div>
    <div class="m-body sync-modal-body">${body}</div>
    <div class="m-foot">${foot}</div>
  </div></div>`;
}

// A 项对齐：岗位详情面板（原版形态 #/positions/<id>，左列表 + 右详情两栏）
// 原版详情顶部就是 tabs 行，右侧只有〔招聘模板〕〔保存模板〕；底部一条 footer：
// 「1 / 3 · 下一岗位：xxx」+〔返回来源〕〔下一个岗位〕。原版没有标题大标题、没有入职进度大卡。
// 复刻自有的「入职进度/编辑岗位/岗位问答/复制岗位」收进细概览与「更多操作」，并如实标「复刻自有」。
function renderPositionPane(id, list) {
  const p = candState.posDetail;
  if (!p || p.id !== id) return '<div class="empty-state"><span class="spin"></span>加载中…</div>';
  const ptab = candState.posTab || 'settings';
  const seq = Array.isArray(list) ? list : [];
  const idx = seq.findIndex((x) => x.id === id);
  const next = idx >= 0 ? seq[idx + 1] : null;
  const hp = hostPos(p.id);
  const need = Number(p.headcount) || 0;
  const got = Number(p.onboarded) || 0;
  const quota = hp && hp.hosted ? (hp.used || 0) + '/' + (hp.cap || hp.greetPerDay || '—') : '未开托管';
  const moreOpen = !!S.posMore;
  return `<div class="pos-detail">
    <div class="pos-dt-brief">
      <span class="pd-b-title">${esc(p.title)}</span>
      <span class="muted">${esc(p.customer || '')}${p.city ? ' · ' + esc(p.city) : ''}${p.status ? ' · ' + esc(p.status) : ''}</span>
      <span class="pos-self-tag">概览</span>
      <span class="muted pd-b-prog">入职 ${got} / 需求 ${need || '—'}${need ? '（还差 ' + Math.max(0, need - got) + ' 人）' : ''} · 今日额度 ${esc(quota)}</span>
    </div>
    <div class="pos-dt-tabs">
      <div class="ptabs">${POS_TABS.map(([k, label]) => `<div class="ptab ${ptab === k ? 'active' : ''}" data-posstab="${k}">${label}</div>`).join('')}</div>
      <div class="pos-dt-acts">
        <button class="btn sm ghost" data-act="tpl-open" data-id="${esc(p.id)}">招聘模板</button>
        <button class="btn sm ghost" data-act="tpl-open" data-id="${esc(p.id)}" title="在模板弹窗里保存这个岗位的模板">保存模板</button>
        <button class="btn sm ghost${moreOpen ? ' on' : ''}" data-act="pos-more">更多操作</button>
      </div>
    </div>
    ${moreOpen ? `<div class="pos-more-menu">
      <button class="linkbtn" data-act="pos-edit-open" data-id="${esc(p.id)}">编辑岗位</button>
      <button class="linkbtn" data-act="pos-qa" data-id="${esc(p.id)}">岗位问答</button>
      <button class="linkbtn" data-act="pos-dup" data-id="${esc(p.id)}">复制岗位</button>
      <span class="pos-more-sep"></span>
      ${hostToggle(p.id)}
      <button class="linkbtn" data-act="pos-goto-sync">去平台信息同步</button>
    </div>` : ''}
    <div class="pos-dt-body">
      ${ptab === 'platform' ? posPlatformPane(p) : ptab === 'knowledge' ? posKnowledgePane(p) : posSettingsPane(p)}
    </div>
    <div class="pos-dt-foot">
      <div class="pd-seq">${idx >= 0 ? (idx + 1) + ' / ' + seq.length : '—'}${next ? ' · 下一岗位：' + esc(next.title) : (idx >= 0 ? ' · 已是最后一个岗位' : '')}</div>
      <div class="pd-nav">
        <button class="btn sm ghost" data-act="pos-back-src">返回来源</button>
        <button class="btn sm ghost" data-act="pos-next" data-id="${next ? esc(next.id) : ''}" ${next ? '' : 'disabled'}>下一个岗位</button>
      </div>
    </div>
  </div>`;
}

// 平台漏斗（对齐原版 funnelGreeted/funnelInbound/funnelReplied）：从候选人真实数据算，不是种子数字
function posFunnelBlock(f) {
  if (!f) return '';
  const rows = [
    ['打过招呼', f.greeted, '有聊天记录或托管拉回的候选人'],
    ['主动投递', f.inbound, '来源标「主动投递」的候选人'],
    ['回复过', f.replied, '在会话里发过至少一条消息的人'],
    ['加上微信', f.contacted, '加友队列标记「已添加」的人'],
    ['已入职', f.onboarded, '报到入职的人数'],
  ];
  const max = Math.max(1, ...rows.map(([, v]) => v || 0));
  return `<div class="section" style="margin-top:14px">
    <header><h3>平台漏斗</h3><div class="right muted" style="font-size:12px">从候选人数据现算 · 不是种子数字</div></header>
    <div class="body">
      ${rows.map(([k, v, d]) => `<div style="display:flex;align-items:center;gap:10px;padding:5px 0">
        <span style="flex:none;width:80px;font-weight:600">${esc(k)}</span>
        <div style="flex:1;height:10px;background:rgb(var(--c-line)/.35);border-radius:5px;overflow:hidden">
          <div style="width:${Math.round(((v || 0) / max) * 100)}%;height:100%;background:rgb(var(--c-brand-500))"></div>
        </div>
        <span class="num" style="flex:none;width:36px;text-align:right;font-weight:600">${v || 0}</span>
        <span class="muted" style="flex:none;width:220px;font-size:12px">${esc(d)}</span>
      </div>`).join('')}
    </div>
  </div>`;
}

/* ------------------------------ 聊天设置 ------------------------------ */
/* §65 G1：聊天设置按原版「微信设置」页重排——左栏三项，右栏两张卡 */
const SET_ROWS = [
  ['add', '加好友', ''],
  ['follow', '跟进计划', ''],
  ['ai', 'AI 人设与话术', ''],
  ['look', '外观与语言', ''],
  ['prefs', '这台机器的偏好', ''],
];
const setExpand = { add: false, follow: false, ai: false, look: false, prefs: false };

// 没写过就按默认：平日 100%、周六 60%、周日 30%，七天都跑。
function paceOf(s) {
  const p = (s && s.pace) || {};
  const g = (v, d) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
  return { on: p.on !== false, wd: g(p.wd, 100), sat: g(p.sat, 60), sun: g(p.sun, 30) };
}
function workdaysOf(s) {
  const w = (s && s.work) || {};
  return (Array.isArray(w.weekdays) && w.weekdays.length) ? w.weekdays : [1, 2, 3, 4, 5, 6, 7];
}

/* ------------------------------ 微信聊天助手（W1 助手实体化 + W2 试聊） ------------------------------ */
// 新建一个蓝领模板助手；统一走蓝领模板，身份/流程都给默认值
function newAssistant(name) {
  return {
    id: 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e4),
    name: name || '助手',
    enabled: false,
    identity: { howCall: '', where: '', who: '人力公司，帮各家单位招', extra: '' },
    speak: { habit: '一次只问一个问题', good: [], bad: [] },
    flow: {
      template: '蓝领模板', goal: '邀请到站',
      steps: [{ label: '周住区域', on: true }, { label: '住宿要求', on: true }, { label: '求职意向', on: true }],
      nodes: [],
    },
    bindPositions: [],
  };
}

// 试聊回复：按助手配置做本地规则模拟（不真的发消息，纯前端演练）
function trialReplyFor(a, text, tr) {
  const t = text || '';
  const id = a.identity || {};
  // bindPositions 存的是岗位 id，试聊时换成岗位名说
  const boundPos = (S.boot.positions || []).find((p) => (a.bindPositions || []).includes(p.id));
  const pos = (boundPos && (boundPos.title || boundPos.name)) || '普工';
  if (/中介/.test(t)) {
    if ((id.who || '').startsWith('人力公司')) return '我们是人力公司，帮各家厂直招，不收求职者一分钱，你放心。';
    if ((id.who || '').startsWith('单位')) return '我们是厂里自己招的直招，不是中介。';
    if ((id.who || '').startsWith('门店')) return '我们就是厂门口门店直招的，你可以直接来看厂。';
    return '我们不是中介，是招聘专员，收费的事不存在。';
  }
  // 地点类问题：走招聘地点表（地点自绑 ∪ 分组整组绑），没绑就明说确认后再发，绝不编地址
  if (/在哪|哪个位置|什么地方|地址|地点|怎么去|怎么走|坐车|面试在|厂在|工作地点|远不远/.test(t)) {
    const pl = asstPlaceSet(a);
    if (!pl.count) {
      return pl.source === 'none'
        ? '这个岗位的上班地点我确认一下再发你——你先说下大概住哪个区，我看看哪边离你近。'
        : '这个岗位的招聘地址这两天在核对，我确认好把详细地址和面试点一起发你。你先说下住哪个区？';
    }
    const i = (tr.siteIdx || 0) % pl.count;
    tr.siteIdx = (tr.siteIdx || 0) + 1;
    const s = pl.sites[i];
    const head = i === 0 ? '' : '这边还有一个在招的，';
    return `${head}${s.name}，在${(s.city || '') + (s.district || '')}${s.address ? '，' + s.address : ''}。面试走${s.interviewAddr || '厂区招聘处'}。你从哪边过来？`;
  }
  // 联系信息只在问过地点之后才给（原版口径：候选人问到地点，AI 才给站长电话，平时不外挂）
  if (/电话|联系谁|找谁|谁接|加谁/.test(t)) {
    const pl = asstPlaceSet(a);
    const s = pl.sites[Math.max(0, (tr.siteIdx || 1) - 1)];
    if (s && (s.owner || s.phone)) return `${s.name}那边找${s.owner || '站长'}，电话 ${s.phone || '一会儿发你'}。你就说是亿佰佳这边介绍过去的。`;
    return '你到现场找招聘处就行，我一会儿把联系人电话发你。';
  }
  if (/多少钱|工资|薪资|待遇|一小时|日结/.test(t)) return `${pos}这块按厂里标准发，综合薪资到手不低，具体发你岗位详情看。你之前做过厂里吗？`;
  if (/吃|住/.test(t)) return '包吃住，宿舍有空调和热水器，也可以出去自己租。';
  if (/明天|后天|去|到岗|什么时候|报名/.test(t)) return '你大概几号能到岗？我们这边随时可以安排。';
  if (/年龄|多大/.test(t)) return '方便说下年龄吗？这个岗位有年龄要求，我帮你确认能不能报。';
  // 按聊天流程分段往下问
  const steps = ((a.flow && a.flow.steps) || []).filter((x) => x.on !== false);
  const ask = { 周住区域: '你现在住哪一块？过来上班方便吗？', 住宿要求: '住宿有啥要求吗？几人间可以接受？', 求职意向: '你想做长期还是临时工？' };
  while (tr.step < steps.length) {
    const q = ask[steps[tr.step].label] || `聊聊${steps[tr.step].label}？`;
    tr.step++;
    return q;
  }
  return '那先聊到这，你考虑好了随时找我，我发你报名方式。';
}

function renderAsstForm(a) {
  const whoOpts = ['人力公司，帮各家单位招', '单位自己招，直招', '门店/站点直招', '不说'];
  const pn = posNames();   // 同名岗位带客户/城市后缀，免得两个「仓库拣货员 日结」分不清
  return `
  <div class="field"><label>助手名称</label><input class="input" data-aset="name" value="${esc(a.name)}" /></div>
  <div class="field"><label>身份设定</label>
    <div class="row2">
      <input class="input" data-aset="identity.howCall" value="${esc(a.identity.howCall)}" placeholder="怎么称呼你（不填就不报名字）" />
      <input class="input" data-aset="identity.where" value="${esc(a.identity.where)}" placeholder="在哪（不填只说「这边」）" />
    </div>
    <div class="hint">帮谁招人（被问是不是中介怎么答）</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">
      ${whoOpts.map((w) => `<button class="btn sm ${a.identity.who === w ? 'primary' : ''}" data-act="set-asst-who" data-v="${esc(w)}">${esc(w)}</button>`).join('')}
    </div>
    <input class="input" style="margin-top:8px" data-aset="identity.extra" value="${esc(a.identity.extra)}" placeholder="补一句：如「常年在微信上招工人」" />
  </div>
  <div class="field"><label>怎么说话（人设模板：蓝领模板）</label>
    <input class="input" data-aset="speak.habit" value="${esc(a.speak.habit)}" placeholder="说话习惯，如：一次只问一个问题" />
    <textarea class="textarea" data-aset="speak.good" style="margin-top:6px" placeholder="说得好的原话，一行一条">${esc((a.speak.good || []).join('\n'))}</textarea>
    <div class="hint">说得好的原话，一行一条</div>
    <textarea class="textarea" data-aset="speak.bad" style="margin-top:6px" placeholder="别这么说的原话，一行一条">${esc((a.speak.bad || []).join('\n'))}</textarea>
    <div class="hint">别这么说的原话，一行一条</div>
  </div>
  <div class="field"><label>聊天流程（流程模板：蓝领模板 · 目标：${esc((a.flow && a.flow.goal) || '邀请到站')}）</label>
    ${((a.flow && a.flow.steps) || []).map((st, i) => `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <span class="hint">${i + 1}</span>
        <input class="input" data-aset="flow.steps.${i}.label" value="${esc(st.label)}" />
        <button class="btn sm ${st.on !== false ? 'primary' : ''}" data-act="toggle-asst-step" data-i="${i}">${st.on !== false ? '开' : '关'}</button>
      </div>`).join('')}
    <div class="hint">固定材料节点（必问材料项）· 固定材料节点最多 12 个 · 每个节点最多 30 项材料</div>
    <label class="hint"><input type="checkbox" id="asst-materials-on" ${a.flow && a.flow.materialsOn === false ? '' : 'checked'} /> 启用固定材料</label>
    ${((a.flow && a.flow.nodes) || []).map((n, i) => `
      <input class="input" style="margin-bottom:6px" data-aset="flow.nodes.${i}" value="${esc(typeof n === 'string' ? n : (n && n.name) || '')}" placeholder="请填写固定材料节点名称" />`).join('')}
    <input class="input" id="asst-node-new" placeholder="请填写固定材料节点名称" />
    <div class="hint">当前服务尚未启用视频材料。最大 20 MB，最长 15 分钟。</div>
  </div>
  <div class="field"><label>用哪个微信号接待</label>
    <select class="select" data-aset="lineId" style="width:300px">
      <option value="">用默认号线（不指定）</option>
      ${((S.boot.settings && S.boot.settings.lines) || []).map((ln) => `<option value="${esc(ln.id)}" ${a.lineId === ln.id ? 'selected' : ''}>${esc(ln.name)}${ln.wechatId ? '（' + esc(ln.wechatId) + '）' : ''}${ln.enabled === false ? ' · 已停用' : ''}</option>`).join('')}
    </select>
    <div class="hint">候选人都加到这条号上；号在「聊天设置 → 额度与节奏 → 微信号（号线）」里加。</div>
  </div>
  <div class="field"><label>绑定岗位</label>
    <div class="hint" style="margin-bottom:6px">候选人都加微信后由此助手接待；未绑定的岗位用你的默认助手。</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      ${(S.boot.positions || []).map((p) => {
        const on = (a.bindPositions || []).includes(p.id);
        return `<button class="btn sm ${on ? 'primary' : ''}" data-act="toggle-asst-pos" data-pos="${esc(p.id)}" title="${esc(p.customer || '')}">${esc(posName(p, pn))}</button>`;
      }).join('')}
    </div>
  </div>
  ${(() => {
    if (!kn.data) return `<div class="field"><label>AI 能推的招聘地址</label><div class="hint">正在读取招聘地点…</div></div>`;
    // AI 能推的地点：地点自绑的岗位 ∪ 分组整组绑的岗位，只算在招
    const pl = asstPlaceSet(a);
    const srcText = pl.source === 'bind'
      ? `按绑定的 ${pl.positions.length} 个岗位算`
      : pl.source === 'fallback' ? '没绑岗位，暂用兜底默认岗位' : '还没绑岗位';
    return `<div class="field"><label>AI 能推的招聘地址（${pl.count} 个在招）</label>
      <div class="hint" style="margin-bottom:6px">候选人在微信里问「在哪上班」，AI 只从这里取地址。${srcText}；地点自己绑的岗位、以及地点所属分组整组绑的岗位都算。</div>
      ${pl.count ? `<div style="display:flex;flex-direction:column;gap:6px">
        ${pl.sites.map((s) => `<div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;padding:7px 10px;border:1px solid var(--line);border-radius:8px">
          <b style="font-size:13px">${esc(s.name)}</b>
          <span class="stage ${s.via === 'group' ? 's7' : 's5'}">${s.via === 'group' ? '分组 · ' + esc(s.groupName) : '地点直绑'}</span>
          <span class="muted" style="font-size:12.5px">${esc((s.city || '') + (s.district || ''))}${s.address ? ' · ' + esc(s.address) : ''}</span>
          <span class="muted" style="font-size:12px;margin-left:auto">面试：${esc(s.interviewAddr || '—')}</span>
        </div>`).join('')}
      </div>` : `<div class="note warn" style="margin:0">${pl.source === 'none'
        ? '这个助手一个岗位都没绑，候选人问地点时 AI 只能回「我确认下再发你」。先在下面挑岗位，或去知识库给地点绑岗位。'
        : '绑的岗位名下没有在招的招聘地址，AI 推不出具体地点。去知识库把地点改成在招、并给地点或分组绑上岗位。'}</div>`}
      ${pl.skipped.length ? `<div class="hint" style="margin-top:6px">另有 ${pl.skipped.length} 个地点已停招，AI 不会推：${pl.skipped.map((s) => esc(s.name)).join('、')}</div>` : ''}
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
        <button class="btn sm" data-act="asst-goto-sites">去维护招聘地点</button>
        ${(() => {
          const can = knPlaceablePosIds();
          const miss = Array.from(can).filter((id) => !(a.bindPositions || []).includes(id));
          return miss.length ? `<button class="btn sm primary" data-act="asst-bind-places">一键绑上 ${miss.length} 个有地址的岗位</button>` : '';
        })()}
      </div>
    </div>`;
  })()}
  <div style="display:flex;gap:10px;margin-top:10px">
    <button class="btn primary" data-act="save-assistant">保存</button>
    <button class="btn primary" data-act="enable-assistant">保存并启用</button>
    <button class="btn" data-act="save-asst-template">存为模板</button>
  </div>`;
}

function renderTrial(a) {
  if (!S.trial || S.trial.id !== a.id) S.trial = { id: a.id, msgs: [], step: 0, siteIdx: 0 };
  const tr = S.trial;
  const pl = asstPlaceSet(a);
  return `
  <div style="width:330px;flex-shrink:0;border:1px solid var(--line);border-radius:12px;padding:12px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
      <b>试聊</b>
      <button class="btn sm" data-act="trial-reset">再聊一遍</button>
      <button class="btn sm" data-act="trial-reset" data-mode="fresh">重开</button>
    </div>
    <details style="margin-bottom:8px">
      <summary class="hint" style="cursor:pointer">AI 现在能推 ${pl.count} 个招聘地址${pl.count ? '' : '（推不出来）'}</summary>
      <div style="margin-top:6px;display:flex;flex-direction:column;gap:4px">
        ${pl.count ? pl.sites.map((s) => `<div class="hint" style="font-size:12px">· ${esc(s.name)}（${esc(s.groupName)}${s.via === 'group' ? ' · 整组绑的' : ''}）${esc(s.district || '')}</div>`).join('')
          : `<div class="hint" style="font-size:12px">没绑岗位或地点没确认，AI 被问地点时只会回「我确认下再发你」。</div>`}
      </div>
    </details>
    <div id="trial-log" style="min-height:220px;max-height:360px;overflow:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:8px">
      ${tr.msgs.length ? tr.msgs.map((m) => `<div style="align-self:${m.role === 'me' ? 'flex-end' : 'flex-start'};max-width:82%;padding:7px 10px;border-radius:10px;background:${m.role === 'me' ? 'var(--acc)' : 'var(--soft)'};${m.role === 'me' ? 'color:#fff;' : ''}font-size:13px">${esc(m.text)}</div>`).join('') : `<div class="hint">扮演候选人问一句，看这个助手怎么接。改了左边随时再试。</div>`}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
      ${['在哪上班？', '多少钱一个月？', '包吃住吗？', '你们是中介吧？', '明天能去吗？'].map((q) => `<button class="btn sm" data-act="trial-quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
    </div>
    <div style="display:flex;gap:6px;margin-bottom:6px">
      <input class="input" id="trial-who" placeholder="给这个聊天人起个名字" value="${esc(tr.who || '')}" />
    </div>
    <div style="display:flex;gap:6px">
      <input class="input" id="trial-input" placeholder="输入候选人问题" />
      <button class="btn primary" data-act="trial-send">发送</button>
    </div>
  </div>`;
}

function wxChanPaneHTML() {
  if (!candState.wechat.chan) return '<div class="muted">正在读会话来源…</div>';
  candState.wechat.chanOpen = true;   // 这一 tab 就是来配接入的，不用再点一次「展开」
  return '<div class="hint" style="margin-bottom:10px">真微信没有开放接口：要么让外部工具把消息推上来，要么继续用本机演示生成的会话。这块原来铺在「微信」页顶上，会挡住会话列表（§54 挪到这里）。</div>'
    + wxChanHTML(candState.wechat.chan);
}

function settingsTabBody(tab) {
  const s = S.boot.settings;
  return `
        ${tab === 'persona' ? `
          <div class="field"><label>AI 自称</label><input class="input" data-set="persona.name" value="${esc(s.persona.name)}" /></div>
          <div class="field"><label>说话风格</label><input class="input" data-set="persona.tone" value="${esc(s.persona.tone)}" />
            <div class="hint">例：亲和、简短、像真人 / 正式、专业、留余地</div></div>
          <div class="field"><label>怎么称呼候选人</label><input class="input" data-set="persona.address" value="${esc(s.persona.address)}" /></div>
          <div class="field"><label>自我介绍</label><textarea class="textarea" data-set="persona.intro">${esc(s.persona.intro)}</textarea></div>
          <div class="field"><label>绝对不能说</label>
            ${s.persona.forbid.map((f, i) => `<input class="input" style="margin-bottom:6px" data-set="persona.forbid.${i}" value="${esc(f)}" />`).join('')}
          </div>` : ''}
        ${tab === 'script' ? `
          ${[['greet', '开场招呼'], ['askAge', '问年龄'], ['askStart', '问到岗时间'], ['wechat', '要微信'], ['offline', '对方说再看看']]
            .map(([k, label]) => `<div class="field"><label>${label}</label>
              <textarea class="textarea" data-set="script.${k}">${esc(s.script[k])}</textarea>
              <div class="hint">用 {岗位} {薪资} {亮点} {年龄} 这样的占位符，AI 发消息时会替换</div></div>`).join('')}` : ''}
        ${tab === 'assistants' ? (() => {
          const assts = s.assistants || [];
          let cur = assts.find((x) => x.id === S.asstSel) || null;
          if (!cur && assts.length) { cur = assts[0]; S.asstSel = cur.id; }
          if (cur && !assts.some((x) => x.id === S.asstSel)) { cur = assts[0]; S.asstSel = cur.id; }
          const tpl = s.asstTemplates || [];
          return `
          <div style="display:flex;gap:14px;align-items:flex-start;padding:2px 32px 16px">
            <div style="flex:1;min-width:0">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap">
                <div style="font-weight:600;margin-right:auto">我的助手</div>
                <button class="btn sm primary" data-act="new-assistant">＋ 新建助手</button>
                ${tpl.length ? tpl.map((tp, i) => `<button class="btn sm" data-act="new-from-template" data-i="${i}">用模板「${esc(tp.name)}」新建</button>`).join('') : `<span class="hint">统一选蓝领模板；在微信里替你跟候选人聊，岗位在下面绑定。</span>`}
              </div>
              ${assts.length ? '' : `<div class="empty-state" style="padding:28px">还没有微信聊天助手。点右上角新建一个。</div>`}
              ${assts.map((a) => `
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;padding:10px 12px;border:1px solid ${cur && a.id === cur.id ? 'var(--acc)' : 'var(--line)'};border-radius:10px;cursor:pointer" data-act="select-assistant" data-id="${a.id}">
                  <b>${esc(a.name)}</b>
                  <span class="hint">${a.enabled ? '● 已启用' : '○ 未启用'} · ${(a.bindPositions || []).length} 个岗位绑定</span>
                  <button class="btn sm" data-act="del-assistant" data-id="${a.id}" style="margin-left:auto">删除</button>
                </div>`).join('')}
              ${cur ? renderAsstForm(cur) : ''}
            </div>
            ${cur ? renderTrial(cur) : ''}
          </div>`;
        })() : ''}
        ${tab === 'work' ? `
          <div class="field"><label>上班时间</label>
            <div class="row2">
              <input class="input" type="time" data-set="work.start" value="${String(Math.floor(s.work.startMinute / 60)).padStart(2, '0')}:${String(s.work.startMinute % 60).padStart(2, '0')}" />
              <input class="input" type="time" data-set="work.end" value="${String(Math.floor(s.work.endMinute / 60)).padStart(2, '0')}:${String(s.work.endMinute % 60).padStart(2, '0')}" />
            </div>
            <div class="hint">下班后 AI 不再主动发消息，候选人发来会留到第二天上班。</div></div>
          <div class="field"><label>哪几天上班</label>
            <div style="display:flex;gap:8px">
              ${['一', '二', '三', '四', '五', '六', '日'].map((w, i) => {
                const on = s.work.weekdays.includes(i + 1);
                return `<button class="btn sm ${on ? 'primary' : ''}" data-act="toggle-day" data-day="${i + 1}">周${w}</button>`;
              }).join('')}
            </div></div>
          <div class="field"><label>回复延迟</label>
            <div class="row2">
              <input class="input" type="number" data-set="work.replyDelaySec.0" value="${s.work.replyDelaySec[0]}" />
              <input class="input" type="number" data-set="work.replyDelaySec.1" value="${s.work.replyDelaySec[1]}" />
            </div>
            <div class="hint">在这两个秒数之间随机等一下再回，别像机器人秒回。</div></div>
          <div class="field"><label>人工接管后 AI 停多久（分钟）</label>
            <input class="input" type="number" data-set="work.humanYieldMinute" value="${s.work.humanYieldMinute}" /></div>` : ''}
        ${tab === 'caps' ? `
          <div class="sub-title" style="margin:0 0 6px;font-weight:700">微信号（号线）</div>
          <div class="hint" style="margin-bottom:10px">加微信的节奏按号分别控频：每条号有自己的每日上限 / 间隔 / 时段，没填的沿用下面的默认额度；发出去的加友申请会记到具体哪条号上。原版就是按号线配的，这样多号运营才控得住。</div>
          ${(s.lines || []).map((ln, i) => `
            <div style="border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:10px">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <input class="input" style="width:140px" data-lf="name" data-line="${esc(ln.id)}" value="${esc(ln.name)}" />
                <input class="input" style="width:180px" data-lf="wechatId" data-line="${esc(ln.id)}" value="${esc(ln.wechatId || '')}" placeholder="微信号（扫码登录的那个号）" />
                <span class="switch ${ln.enabled !== false ? 'on' : ''}" data-act="toggle-line" data-line="${esc(ln.id)}"><span class="track"><i></i></span></span>
                <span class="hint">${ln.enabled !== false ? '启用中' : '已停用'}</span>
                <span class="stage s5">近 2 小时已发 ${ln.recent2h || 0} 个</span>
                <span class="hint">今日 ${ln.todaySent || 0} · 已加上 ${ln.addedTotal || 0}</span>
                <button class="btn sm" style="margin-left:auto" data-act="line-del" data-line="${esc(ln.id)}">删除</button>
              </div>
              <div class="row3" style="margin-top:10px">
                <div class="field" style="margin:0"><label>每天最多发申请</label>
                  <input class="input" type="number" data-lf="perDay" data-line="${esc(ln.id)}" value="${ln.perDay == null ? '' : ln.perDay}" placeholder="默认 ${s.caps.wechatPerDay}" /></div>
                <div class="field" style="margin:0"><label>每加一个至少隔（分钟）</label>
                  <input class="input" type="number" data-lf="intervalMinute" data-line="${esc(ln.id)}" value="${ln.intervalMinute == null ? '' : ln.intervalMinute}" placeholder="默认 ${s.caps.wechatIntervalMinute}" /></div>
                <div class="field" style="margin:0"><label>只在这段时间加（小时）</label>
                  <div class="row2">
                    <input class="input" type="number" data-lf="window0" data-line="${esc(ln.id)}" value="${ln.window ? ln.window[0] : ''}" placeholder="${(s.caps.wechatWindow || [9, 20])[0]}" />
                    <input class="input" type="number" data-lf="window1" data-line="${esc(ln.id)}" value="${ln.window ? ln.window[1] : ''}" placeholder="${(s.caps.wechatWindow || [9, 20])[1]}" />
                  </div></div>
              </div>
              <div class="field" style="margin:10px 0 0"><label>这条号的兜底首句（留空沿用下面的全局兜底）</label>
                <textarea class="textarea" data-lf="fallbackFirst" data-line="${esc(ln.id)}" placeholder="留空就用全局兜底首句">${esc(ln.fallbackFirst || '')}</textarea></div>
            </div>`).join('')}
          <div style="margin-bottom:18px">
            <button class="btn" data-act="line-new">＋ 加一条号线</button>
            <span class="hint" style="margin-left:8px">第 2 条号起，总额度按各号上限相加（两条号各 1 个/天 = 2 个/天）。</span>
          </div>
          <div class="sub-title" style="margin:0 0 10px;font-weight:700">默认额度（没单独配的号线沿用这里）</div>
          <div class="field"><label>每天最多打招呼（BOSS）</label><input class="input" type="number" data-set="caps.bossGreetPerDay" value="${s.caps.bossGreetPerDay}" />
            <div class="hint">超过平台额度容易被限制，建议不超过 150。</div></div>
          <div class="field"><label>每天最多打招呼（58）</label><input class="input" type="number" data-set="caps.wgGreetPerDay" value="${s.caps.wgGreetPerDay == null ? 100 : s.caps.wgGreetPerDay}" />
            <div class="hint">58 平台每日打招呼上限；58 有独立的复聊额度（每日 150 次、每 5 分钟刷新）。</div></div>
          <div class="field"><label>每天最多打电话</label><input class="input" type="number" data-set="caps.callPerDay" value="${s.caps.callPerDay}" /></div>
          <div class="field"><label>每天最多加微信</label><input class="input" type="number" data-set="caps.wechatPerDay" value="${s.caps.wechatPerDay}" /></div>
          <div class="field"><label>加微信间隔（分钟）</label><input class="input" type="number" data-set="caps.wechatIntervalMinute" value="${s.caps.wechatIntervalMinute}" />
            <div class="hint">太密集会被判定为营销号。<b>微信未绑定银行卡时，建议调到每天 1–2 个、间隔 60 分钟以上。</b></div></div>
          <div class="field"><label>只在几点到几点加微信</label>
            <div class="row2">
              <input class="input" type="number" data-set="caps.wechatWindow.0" value="${s.caps.wechatWindow[0]}" />
              <input class="input" type="number" data-set="caps.wechatWindow.1" value="${s.caps.wechatWindow[1]}" />
            </div></div>
          <div class="field"><label>按天节奏（%）</label>
            <div class="row3">
              <input class="input" type="number" min="0" max="100" data-set="pace.wd" value="${paceOf(s).wd}" title="周一到周五" />
              <input class="input" type="number" min="0" max="100" data-set="pace.sat" value="${paceOf(s).sat}" title="周六" />
              <input class="input" type="number" min="0" max="100" data-set="pace.sun" value="${paceOf(s).sun}" title="周日" />
            </div>
            <div class="hint">依次是「周一到周五 / 周六 / 周日」按满额的百分之几打。周末没人守着回消息，打光额度只会让下周权重更低。</div></div>
          <div class="field"><label>哪几天跑托管</label>
            <div class="wd-pick">
              ${[[1, '一'], [2, '二'], [3, '三'], [4, '四'], [5, '五'], [6, '六'], [7, '日']]
                .map(([d, label]) => `<span class="wd ${workdaysOf(s).includes(d) ? 'on' : ''}" data-act="toggle-workday" data-day="${d}">周${label}</span>`).join('')}
            </div>
            <div class="hint">不勾的日子，托管完全不跑——连「按天节奏」的折扣都不用打了。</div></div>
          <div class="field"><label>微信号兜底首句</label>
            <textarea class="textarea" data-set="caps.fallbackFirst">${esc(s.caps.fallbackFirst == null ? '你好，我是亿佰佳的招聘专员，看到你之前在看我们这边的岗位。你想找什么工作？' : s.caps.fallbackFirst)}</textarea>
            <div class="hint">加上微信成功后，系统默认自动发出的第一句话——来源识别不出来时的兜底开场白。</div></div>
          <div class="field" style="display:flex;align-items:center;gap:12px">
            <div><label style="margin:0">未识别来源时自动兜底</label>
              <div class="hint">开启后，分辨不出候选人来源就用上面的兜底首句 + 默认岗位接着聊。</div></div>
            <span class="switch ${s.auto.fallbackOn ? 'on' : ''}" style="margin-left:auto" data-act="toggle-auto" data-key="fallbackOn"><span class="track"><i></i></span></span>
          </div>
          <div class="field"><label>兜底默认岗位</label>
            <select class="select" data-set="caps.fallbackDefaultPos" style="width:300px">
              <option value="">不指定（按当天托管岗位轮）</option>
              ${(S.boot.positions || []).map((p) => `<option value="${esc(p.id)}" ${s.caps.fallbackDefaultPos === p.id ? 'selected' : ''}>${esc(posName(p))}</option>`).join('')}
            </select></div>` : ''}
        ${tab === 'auto' ? `
          ${[['hosting', '自动托管岗位', '到点的岗位自动打招呼、翻简历'], ['reply', '自动回复', '候选人发消息，AI 按话术先接一句'], ['wechatAdd', '自动加微信', '关掉后托管新拉的线索只派「打电话」，不再派「加微信」']]
            .map(([k, label, hint]) => `<div class="field" style="display:flex;align-items:center;gap:12px">
              <div><label style="margin:0">${label}</label><div class="hint">${hint}</div></div>
              <span class="switch ${s.auto[k] ? 'on' : ''}" style="margin-left:auto" data-act="toggle-auto" data-key="${k}"><span class="track"><i></i></span></span>
            </div>`).join('')}` : ''}
        ${tab === 'display' ? `
          <div class="field"><label>主题</label>
            <div class="theme-pick">
              ${[['default', '默认'], ['workwear', '工装蓝'], ['warm', '暖白'], ['national', '国庆']]
                .map(([k, label]) => `<div class="t ${s.display.theme === k ? 'on' : ''}" data-act="set-theme" data-theme="${k}">${label}</div>`).join('')}
            </div>
            <div class="hint muted">点一下立刻换色并记住，下次打开还是这套。</div></div>
          <div class="field"><label>语言</label>
            <select class="select" data-lang style="width:200px">
              <option value="zh-CN" ${s.display.language === 'zh-CN' ? 'selected' : ''}>简体中文</option>
              <option value="en-US" ${s.display.language === 'en-US' ? 'selected' : ''}>English</option>
            </select>
            ${s.display.language === 'en-US' ? `<div class="note" style="margin-top:8px">
              现在是英文界面：顶栏四项、左栏六项、页面标题、账号菜单、设置分栏名已切英文。正文段落还没逐句翻，会中英混排；姓名、岗位名、聊天记录属于业务数据，保持中文。
            </div>` : `<div class="hint muted">切成 English 会让导航、页面标题、设置分栏名变英文；正文还在逐句翻。业务数据（姓名、岗位名、聊天记录）保持中文。</div>`}</div>` : ''}
        ${tab === 'wxchan' ? wxChanPaneHTML() : ''}
        ${tab === 'prefs' ? prefPaneHTML() : ''}
`;
}

function setRowBody(k) {
  if (k === 'add') return settingsTabBody('wxchan') + settingsTabBody('caps');
  if (k === 'follow') return settingsTabBody('work') + settingsTabBody('auto');
  if (k === 'ai') return settingsTabBody('persona') + settingsTabBody('script');
  if (k === 'look') return settingsTabBody('display');
  if (k === 'prefs') return settingsTabBody('prefs');
  return '';
}

// §67 L1：当前微信切号 → 可以落进偏好（账号一层）。切号本身不写库，人点「记住这条号」才记。
function wxCurPinHTML(curLine) {
  if (!curLine) return '';
  const remembered = (candState.prefs && candState.prefs.wxCur) || '';
  if (remembered && remembered === curLine.id) return '<span class="hint">已记住：下次打开「当前微信」还落这条</span>';
  return '<button class="linkbtn" data-act="wx-cur-pin">记住这条号</button>';
}
function renderSettings() {
  const s = S.boot.settings;
  const legacy = S.settingsTab;
  if (legacy === 'persona' || legacy === 'script') setExpand.ai = true;
  else if (legacy === 'display') setExpand.look = true;
  else if (legacy === 'prefs') setExpand.prefs = true;
  else if (legacy === 'wxchan' || legacy === 'caps') setExpand.add = true;
  else if (legacy === 'work' || legacy === 'auto') setExpand.follow = true;
  S.settingsTab = '';
  const ln = s.lines || [];
  // §66 K1「当前微信」切号：默认第一条启用的号；选了哪条就记住（只在本会话里，见 §66.5）
  const curLine = ln.find((x) => x.id === candState.wxCur) || ln.find((x) => x.enabled !== false) || ln[0] || null;
  if (curLine && candState.wxCur !== curLine.id) candState.wxCur = curLine.id;
  const curOn = !!(curLine && curLine.enabled !== false);
  const rowHTML = ([k, label, tag]) => `<div class="setrow${setExpand[k] ? ' open' : ''}">
      <div class="setrow-h">
        <span class="setrow-n">${label}</span>
        ${tag ? `<span class="setrow-tag">${tag}</span>` : ''}
        <button class="linkbtn" data-act="set-expand" data-k="${k}">${setExpand[k] ? '收起设置' : '展开设置'}</button>
      </div>
      ${setExpand[k] ? `<div class="setrow-b">${setRowBody(k)}</div>` : ''}
    </div>`;
  return `<div class="main">
    <div class="settings">
      <div class="side">
        <a class="it" href="#/knowledge">知识库</a>
        <div class="it" data-act="kn-goto" data-v="sites">招聘地址</div>
        <div class="it active">微信设置</div>
      </div>
      <div class="pane" id="settings-pane" data-scroll="settings-pane">
        <div class="setcrumb">聊天设置 / 微信设置</div>
        <div class="sethead">
          <div class="sethead-t">微信设置</div>
          <button class="btn primary" data-act="save-settings">保存微信号设置</button>
        </div>
        <div class="setwx">
          <span>当前微信</span>
          <select class="select setwx-sel" id="wx-cur">
            ${ln.map((x) => '<option value="' + esc(x.id) + '"' + (curLine && curLine.id === x.id ? ' selected' : '') + '>' + esc(String(x.name || '号线') + (x.wechatId ? ' · ' + x.wechatId : ' · 未填微信号') + (x.enabled === false ? '（已停用）' : '')) + '</option>').join('')}
          </select>
          <span class="setwx-st ${curOn ? 'on' : ''}">${curOn ? '在线' : '已停用'}</span>
          ${curLine ? '<span class="setwx-meta">今日已发 ' + (curLine.todaySent || 0) + '/' + ((curLine.effective && curLine.effective.perDay) || 0) + ' · 近 2 小时 ' + (curLine.recent2h || 0) + ' · 累计加上 ' + (curLine.addedTotal || 0) + ' · 时段 ' + (curLine.effective && curLine.effective.window ? curLine.effective.window[0] + '–' + curLine.effective.window[1] : '—') + ' 点 · 间隔 ' + ((curLine.effective && curLine.effective.intervalMinute) || 0) + ' 分钟</span>' : ''}
          <button class="linkbtn" data-act="set-expand" data-k="add">改这条号的额度 / 时段</button>
          ${wxCurPinHTML(curLine)}
          ${ln.length > 1 ? '<span class="hint">切号只改「正在看/配哪条号」，不换正在跑的那条——托管按各号自己的额度轮着发。</span>' : '<span class="hint">只有一条号。加第二条号在「加好友 → 微信号（号线）」里，加完这里就能切。</span>'}
        </div>
        <div class="card setcard">
          <div class="setcard-h">微信号通用设置</div>
          ${SET_ROWS.map(rowHTML).join('')}
        </div>
        <div class="card setcard">
          <div class="setcard-h">微信助手模板</div>
          ${settingsTabBody('assistants')}
        </div>
        <div class="hint muted" style="margin-top:10px">改完点右上角「保存微信号设置」才会生效。</div>
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 亿招通助手 ------------------------------ */
function renderProfile() {
  const p = S.profile || {};
  const u = p.user || S.boot.user;
  const ps = p.persona || {};
  return `<div class="main">
    <div class="page-head">
      <div><div class="page-title">${esc(t('个人资料'))}</div><div class="page-sub">这里改的是「别人看到的你」和「AI 对外怎么说」——改完点保存，下一次打招呼就按新的来。</div></div>
      <div class="right"><button class="btn primary" data-act="save-profile">保存</button></div>
    </div>
    <div class="card" style="padding:18px 20px;max-width:720px">
      <div class="field"><label>账号</label>
        <input class="input" value="${esc(u.name)}" disabled />
        <div class="hint">${esc(p.note || '')}历史跟进记录都连着它，所以只能看、不能改。</div>
      </div>
      <div class="field"><label>显示名</label>
        <input class="input" id="pf-displayName" value="${esc(u.displayName || u.name)}" placeholder="例：亿佰佳 · 招聘" />
        <div class="hint">右上角、弹窗里显示的称呼。${esc(u.role || '') ? `角色：${esc(u.role)}` : ''}</div>
      </div>
      <div class="field"><label>公司</label><input class="input" id="pf-company" value="${esc(u.company || '')}" /></div>
      <div class="field"><label>微信号</label>
        <input class="input" id="pf-wechatSlot" value="${esc(u.wechatSlot || '')}" placeholder="例：ybj-hr-02（分配给你的客服号）" />
        <div class="hint">没绑定就写「未分配微信号」，上方那个槽位会跟着变。</div>
      </div>
      <div class="sub-title" style="margin:22px 0 10px;font-weight:700">AI 对外怎么说</div>
      <div class="field"><label>自称</label><input class="input" id="pf-name" value="${esc(ps.name || '')}" placeholder="例：小招" /></div>
      <div class="field"><label>说话风格</label><input class="input" id="pf-tone" value="${esc(ps.tone || '')}" />
        <div class="hint">例：亲和、简短、像真人</div></div>
      <div class="field"><label>怎么称呼候选人</label><input class="input" id="pf-address" value="${esc(ps.address || '')}" placeholder="你 / 您" /></div>
      <div class="field"><label>自我介绍</label><textarea class="textarea" id="pf-intro">${esc(ps.intro || '')}</textarea></div>
    </div>
  </div>`;
}

function renderAbout() {
  const a = S.appInfo || {};
  const kb = a.dataBytes ? (a.dataBytes / 1024).toFixed(0) : '—';
  return `<div class="main">
    <div class="page-head">
      <div><div class="page-title">${esc(t('关于亿招通'))}</div><div class="page-sub">这一份程序、一个数据文件。换电脑只要把这个文件夹拷过去，数据都在。</div></div>
    </div>
    <div class="card" style="padding:6px 4px;max-width:760px">
      <div class="about-kv"><span>版本</span><b>${esc(a.version || '—')}</b></div>
      <div class="about-kv"><span>构建日期</span><b>${esc(a.built || '—')}</b></div>
      <div class="about-kv"><span>服务</span><b>PID ${esc(String(a.pid || '—'))} · Node ${esc(a.node || '—')} · 端口 ${esc(String(a.port || ''))}</b></div>
      <div class="about-kv"><span>已运行</span><b>${esc(a.uptime || '—')}</b></div>
      <div class="about-kv"><span>数据文件</span><b>${esc(a.dbPath || '—')}</b></div>
      <div class="about-kv"><span>数据大小</span><b>${esc(kb)} KB</b></div>
      <div class="about-kv"><span>开机自启</span><b>${a.autostart && a.autostart.on ? '已开启' : '没开'}</b></div>
      <div class="about-kv" style="padding-top:14px">
        <span></span>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" data-act="app-update">检查更新</button>
          <button class="btn primary" data-act="app-backup">备份数据</button>
        </div>
      </div>
    </div>
    <div class="hint" style="max-width:760px;margin-top:10px">${esc(a.note || '')}</div>
  </div>`;
}

function mmhh(m) {
  const n = Math.max(0, Math.min(24 * 60, Number(m) || 0));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}

function renderPC() {
  if (!S.pc) return '';
  const b = S.boot || {};
  const u = (S.pc.user || b.user || {});
  const id = String(u.id || '未分配');
  const ic = (ICON.copy || '⧉');
  const ico = (n) => '<span class="pc-ic">' + (ICON[n] || '') + '</span>';
  const au = S.auth || { enabled: false };
  // §79 V3：照原版那一屏排——标题用账号名、复制只留图标、输入框带图标、保存按钮在右下、修改密码有按钮
  return `<div class="modal-mask" data-act="pc-close">
    <div class="modal" style="width:min(520px,94vw)" data-stop="1">
      <header><h3>个人中心</h3><button class="x" data-act="pc-close">×</button></header>
      <div class="body">
        <div class="pc-idcard">
          <span class="avatar lg">${esc((u.name || 'Y').slice(0, 1).toUpperCase())}</span>
          <div class="pc-who">
            <b>${esc(u.name || '')}</b>
            <div class="muted">@${esc(u.name || '')}</div>
            <div class="muted">ID: ${esc(id)} <button class="pc-copy" data-act="pc-copy-id" title="复制用户 ID">${ic}</button></div>
          </div>
        </div>

        <div class="sec-t">基本资料</div>
        <div class="pc-in">${ico('users')}<input id="pc-displayName" value="${esc(u.displayName || '')}" placeholder="你的姓名"></div>
        <div class="pc-in">${ico('mail')}<input id="pc-email" value="${esc(u.email || '')}" placeholder="name@example.com"></div>
        <div class="pc-in">${ico('phone')}<input id="pc-phone" value="${esc(u.phone || '')}" placeholder="手机号"></div>
        <div class="row-end mt8"><button class="btn primary" data-act="pc-save">保存资料</button></div>

        <div class="sec-t mt16">提醒微信</div>
        <p class="hint">绑定后，联系方式到手、候选人同意面试、AI 需要你接手的对话会推到你的微信，不用守着亿招通。</p>
        <div class="row-between mt8">
          <span class="muted">${esc(u.wechatSlot || '还没绑定')}</span>
          <button class="btn" data-act="pc-bind">获取绑定码</button>
        </div>

        <div class="sec-t mt16">本地登录</div>
        <p class="hint">${au.enabled
          ? '已启用：这台机器的接口都要登录后才能访问，密码用 scrypt 加盐哈希存在本机，不上传。关闭需要输当前密码。'
          : '当前是免登录演示模式，打开就能用。启用后需要密码登录，也能真改密码。'}</p>
        ${au.enabled
          ? `<div class="row-between mt8"><span class="muted">状态：已启用 · 当前已登录</span><button class="btn" data-act="auth-disable">关闭本地登录</button></div>`
          : `<div class="pc-in mt8">${ico('lock')}<input id="pc-init-pwd" type="password" placeholder="设初始密码（至少 6 位）"></div>
             <div class="row-end mt8"><button class="btn primary" data-act="auth-enable">启用本地登录</button></div>`}

        <div class="sec-t mt16">修改密码</div>
        <p class="hint">${au.enabled
          ? '改完立刻生效；其它已登录的窗口会被踢出，需要重新登录。'
          : '本地登录没启用，填了不会真的设密码。要真改密码，先在上面点〔启用本地登录〕。'}</p>
        <!-- §87 对齐原版 #52：三个框带独立标签、可编辑、各带「显示密码」眼睛按钮（原版实机取证） -->
        <div class="pc-pwd-row">
          <label class="pc-lab">当前密码</label>
          <div class="pc-in has-eye mt8">${ico('lock')}<input id="pc-pwd-current" type="password" placeholder="输入当前密码" autocomplete="current-password"><button class="pc-eye" data-act="pc-eye" type="button" aria-label="显示密码" title="显示密码">${ICON.eye}</button></div>
        </div>
        <div class="pc-pwd-row mt8">
          <label class="pc-lab">新密码</label>
          <div class="pc-in has-eye mt8">${ico('lock')}<input id="pc-pwd-next" type="password" placeholder="至少 6 位" autocomplete="new-password"><button class="pc-eye" data-act="pc-eye" type="button" aria-label="显示密码" title="显示密码">${ICON.eye}</button></div>
        </div>
        <div class="pc-pwd-row mt8">
          <label class="pc-lab">确认新密码</label>
          <div class="pc-in has-eye mt8">${ico('lock')}<input id="pc-pwd-confirm" type="password" placeholder="再次输入新密码" autocomplete="new-password"><button class="pc-eye" data-act="pc-eye" type="button" aria-label="显示密码" title="显示密码">${ICON.eye}</button></div>
        </div>
        <div class="row-end mt8"><button class="btn primary" data-act="pc-pwd">修改密码</button></div>
      </div>
    </div>
  </div>`;
}
// §28 A：设置页「今天为什么拉不到人」诊断条。
// 所有状态由后端 leadsReadiness() 给出，这里只负责如实展示，不在前端重算额度或时段。
function readinessHtml(rd) {
  if (!rd) return '<div class="rd-box rd-wait"><span>今日拉人诊断正在核对，稍后刷新本页。</span></div>';
  const state = !rd.canProduce ? 'bad' : (rd.wechatGateOk ? 'ok' : 'warn');
  const stateText = !rd.canProduce ? '拉不到人' : (rd.wechatGateOk ? '两条线都可用' : '只走电话');
  const item = (g) => `<li class="rd-item ${g.ok ? 'on' : 'off'}"><i class="rd-dot"></i><b>${esc(g.label)}</b><span>${esc(g.detail)}</span></li>`;
  const callLine = `<li class="rd-item ${rd.call.ok ? 'on' : 'off'}"><i class="rd-dot"></i><b>今日电话名额</b><span>${esc(`已用 ${rd.call.used} / 上限 ${rd.call.cap}，剩 ${rd.call.left} 个`)}</span></li>`;
  const adv = (rd.advice || []).length
    ? `<div class="rd-adv"><b>想让今天能拉到人，可以调整：</b><ul>${rd.advice.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>`
    : '';
  return `<div class="rd-box rd-${state}">
    <div class="rd-head"><span class="rd-state">${stateText}</span><span class="rd-time">核对于 ${esc(rd.nowText || '')}</span></div>
    <p class="rd-reason">${esc(rd.reason || '')}</p>
    <ul class="rd-list">${(rd.gates || []).map(item).join('')}${callLine}</ul>
    ${adv}
    <p class="rd-note">这一栏只看全局额度与节奏；每个岗位另有自己的招呼名额、托管开关与筛选规则，点「再来 10 条」时仍可能因为岗位层面的原因拉不到人。</p>
    <p class="rd-scope">${esc(rd.scope || '')}</p>
  </div>`;
}

function renderSetModal() {
  if (!S.setOpen) return '';
  const b = S.boot || {};
  const st = b.settings || {};
  const caps = st.caps || {};
  const work = st.work || {};
  const disp = st.display || {};
  const md = S.setData || { limit: { used: 0, on: false }, paused: { count: 0, people: [] } };
  const app = S.appInfo || {};
  const tab = S.setTab || 'recruit';
  // §80 X1：左栏四项照原版带图标（招聘 / 显示 / 维护 / 关于）
  const SET_ICO = { recruit: 'brief', display: 'monitor', maint: 'wrench', about: 'info' };
  const tabBtn = (k, label) => `<button class="set-tab ${tab === k ? 'on' : ''}" data-act="set-tab" data-tab="${k}"><span class="st-ico">${ICON[SET_ICO[k]] || ''}</span>${label}</button>`;

  // #45 对齐原版词表：原版这一栏只有 BOSS直聘 / 58招聘（在招）与 智联招聘 / 鱼泡（可开通），没有猎聘。
  // 猎聘在复刻里只作为历史数据来源保留（岗位/候选人里还有它的记录），不再出现在设置抽屉的选择里。
  const SITE_KEYS = ['boss', '58', 'zhaopin', 'yupao'];
  const sitesRaw = (st.recruit && Array.isArray(st.recruit.sites)) ? st.recruit.sites.filter((k) => SITE_KEYS.indexOf(k) >= 0) : [];
  const sites = sitesRaw.length ? sitesRaw : ['boss', '58'];
  const siteName = (k) => (k === '58' ? '58招聘' : PLATFORM[k]);
  const siteOpts = (v) => '<option value="">（不在这招）</option>' + SITE_KEYS.map((k) => '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + esc(siteName(k)) + '</option>').join('');
  const restSites = SITE_KEYS.filter((k) => sites.indexOf(k) < 0);
  const workA = Number(work.startMinute || 540);
  const workB = Number(work.endMinute || 1290);
  // 原版这栏写的是「上班缓冲 · 下班缓冲」（08:30–09:00 上班 · 21:30–22:00 下班），复刻按同一个意思从班次推：上下班各留 30 分钟
  const bufA0 = Math.max(0, workA - 30);
  const bufB0 = Math.max(0, workB - 30);
  // §79 V3：招聘浏览器两行不再写死，改读采集器/手动上报的登录态（S.rt 在 open-set 时取）
  // §88 W2：优先读 browser.status 里带回的登录态，它和真进程同源、刷新更及时
  const login = (S.browser && S.browser.login) || (S.rt && S.rt.login) || {};
  // §88 W2：真进程状态（打开抽屉时由 open-set 取回）
  const bst = S.browser || { running: false, pid: 0, cdpPort: 9333, headless: false };
  const browRow = (key, label) => {
    const L = login[key] || {};
    // §87 #48：原版两行各带方形平台徽标（BOSS 蓝绿 / 58 红），照实补上
    const BADGE = { boss: { cls: 'boss', txt: 'BOSS' }, '58': { cls: 'w58', txt: '58' }, zhaopin: { cls: 'zl', txt: '智联' }, yupao: { cls: 'yp', txt: '鱼泡' } };
    const bd = BADGE[key] || null;
    let tag = '<span class="sb-tag">还没报过登录态</span>';
    if (L.known && L.ok && L.stale) tag = '<span class="sb-tag warn">上次报已登录 · ' + esc(L.ageText) + '前（可能过期）</span>';
    else if (L.known && L.ok) tag = '<span class="sb-tag ok">已登录 · ' + esc(L.ageText ? L.ageText + '前报的' : '刚报的') + '</span>';
    else if (L.known && !L.ok) tag = '<span class="sb-tag warn">采集器报掉线</span>';
    const needScan = !(L.known && L.ok && !L.stale);
    return '<div class="set-brow">' + (bd ? '<span class="sb-badge ' + bd.cls + '">' + bd.txt + '</span>' : '') +
      '<span class="sb-name">' + esc(label) + '</span>' + tag +
      '<button class="btn sm" data-act="brow-open" data-p="' + key + '">打开浏览器</button>' +
      (needScan ? '<button class="btn sm primary" data-act="brow-scan" data-p="' + key + '">扫码登录</button>' : '') + '</div>';
  };
  // §81 Y1：平台额度也走采集通道上报（可选）。没上报就老实说读不到，不编一个数
  const pcaps = st.platCaps || {};
  // #46 对齐原版：BOSS 与 58 各一行（原版两行都有「平台读到 N 个 / 重新读取」），这里同一套写法
  const pcapLine = (key, label) => {
    const c = pcaps[key] || {};
    return (c.known && c.greet != null)
      ? '平台读到 ' + c.greet + ' 个' + (c.ageText ? '（' + c.ageText + '前报的）' : '') + '：这个数是采集器从' + label + '后台读回来上报的，不是本机猜的。'
      : '平台读到 — 个：还没有采集器报过 ' + label + ' 的额度。接上采集通道之后，这里会显示平台后台的真实额度。';
  };
  const recruit = `
    <div class="sec-t">在哪些网站上招人</div>
    <div class="set-sites">
      <select class="select" id="set-site-1" title="第一个招人网站">${siteOpts(sites[0] || '')}</select>
      <select class="select" id="set-site-2" title="第二个招人网站">${siteOpts(sites[1] || '')}</select>
    </div>
    <div class="sec-t mt16">还能开通的网站</div>
    <p class="hint">${restSites.length ? '这几个还可以开通：' + restSites.map((k) => '<span class="plat off">' + esc(siteName(k)) + '</span>').join(' ') + '。要用的话找运营开通，开通后重新登录就能用。' : '原版词表里的四个都已经选上了。'}<span class="muted">猎聘只作为历史数据来源留在库里，原版平台词表没有它，所以这一栏不列。</span></p>
    <div class="sec-t mt16">招聘浏览器 ${bst.running ? '<span class="brow-live">● 受控浏览器在跑</span>' : '<span class="brow-off">○ 未启动</span>'}</div>
    <div class="brow-summary${bst.running ? ' on' : ''}">
      ${bst.running
        ? `<span>进程 PID ${bst.pid} · CDP 端口 ${bst.cdpPort || 9333} · ${bst.headless ? '无头模式' : '有窗口'}</span>
           <span class="brow-sum-acts">
             ${sites.map((k) => '<button class="btn sm" data-act="brow-done" data-p="' + k + '">我已完成登录（' + esc(siteName(k)) + '）</button>').join('')}
             <button class="btn sm" data-act="brow-close">关闭浏览器</button>
           </span>`
        : `<span>点〔打开浏览器〕会真启动一个独立的 ego 浏览器（独立配置目录、CDP 端口 ${bst.cdpPort || 9333}）；〔扫码登录〕会打开登录引导页。本项目不替你自动登录平台账号，扫码要本人在那个浏览器里完成。</span>`}
    </div>
    ${sites.map((k) => browRow(k, siteName(k))).join('')}
    <p class="hint muted">登录态来自采集器上报、手动确认，或登录引导页完成后在本页点〔我已完成登录〕；它只记「已登录 / 未登录」，不保存平台账号密码。已按「在哪些网站上招人」显示对应行（含智联 / 鱼泡）。</p>
    <div class="sec-t mt16">岗位管理</div>
    <div class="seg-row">
      <button class="btn" data-act="set-pos-bulk" data-what="pause">批量停招</button>
      <button class="btn" data-act="set-pos-bulk" data-what="delete">批量删除</button>
    </div>
    <div class="sec-t mt16">招乎设置 <span class="muted">由租户后台管理</span></div>
    <div class="kv-line"><span>工作时间</span><b>${esc(mmhh(bufA0))}–${esc(mmhh(workA))} 上班 · ${esc(mmhh(bufB0))}–${esc(mmhh(workB))} 下班</b></div>
    <p class="hint muted">这一栏是上下班各留 30 分钟的缓冲；真正的自动招人时段 ${esc(mmhh(workA))}–${esc(mmhh(workB))} 在「聊天设置 → 工作时段」里改。<button class="linkbtn" data-act="set-goto-work">去改时段</button></p>
    <div class="kv-line"><span>深夜硬闸</span><b>0:00–6:00 停手 · 6:00 后自动恢复</b></div>
    <p class="hint muted">深夜硬闸：0 点到 6 点不对平台做自动操作（打招呼 / 拉线索），6 点后自动恢复。与团队运行、一键开启预检同源，本机模拟层不解闸。</p>
    <div class="kv-line"><span>演示风控拦截</span>
      <b><button class="btn sm ${S.riskDemo ? 'primary' : 'ghost'}" data-act="risk-demo-toggle">${S.riskDemo ? '已打开 · 预检会拦截' : '已关闭'}</button></b></div>
    <p class="hint muted">打开后，「一键开启托管」预检会出现「平台风控 / 拦截页」阻断项（文案含：页面落在了平台的拦截页）。仅本机演示，不解闸自动打招呼。</p>
    <div class="sec-t mt16">运行指引 · 模拟层 <span class="muted">对齐招乎 index · 不解闸</span></div>
    <div class="hint muted" style="line-height:1.85;font-size:12.5px">
      <b>安静期 / 安装</b>：安静期到兜底时刻 · 安静期探针见 · 安静期探针失败 · 安装浏览器扩展 · 安装中 · 安装完成 · 安装时会重启，自动招人会接着跑 · 把它的浏览器窗口恢复显示 · 把它的浏览器窗口恢复显示就会自动继续。可以先保存托管配置。 · 把招聘浏览器整个关掉再打开。 · 绑定的账号不在招聘浏览器里<br>
      <b>扫码 / 验证</b>：安全验证 · 报备微信扫码上号 · 打开扫码 · 当前未在线，可重新扫码 · 从本平台的扫码入口打开招聘浏览器，码失效时用原面板重新获取。 · 登录面板关闭或换了扫码方式 · 当前桌面用户需要扫码绑定自己的<br>
      <b>开启 / 引导</b>：按弹窗里的检查结果操作，确认后才会开启。 · 按当前窗口的提示操作，完成后继续引导。 · 按顶部提示处理。 · 存托管配置。 · 不开聊、不占名额 · 不占名额 · 不占批次名额 · 本批收藏名额已用完 · 但没有可用的托管微信号 · 到期时若仍有这次警告，请点「我已处理」恢复托管，否则自动恢复<br>
      <b>失败重试</b>：按本次任务的失败提示处理，在原页面重试。 · 按卡片提示重试、接管或重新同步 · 按卡片提示重试或重新同步 · 版本过低，请升级后重试 · 半小时内会自动重试。 · 绑定失败 · 绑定失败，请重试 · 绑定情况读取失败<br>
      <b>招呼 / 额度</b>：按次数统计，同一账号下同平台所有岗位共享每日额度； · 按每人简历单独生成；失败时改发固定话术。 · 按每人简历自动生成 · 按平台作息自动回复，不主动招呼。 · 按职位设置招呼语 · 按职位招呼语回读不一致 · 按后端今日招呼数回填 · 本计划额度已用完 · 本计划此刻可用额度 · 本时段搜索招呼额度已用完 · 本时段推荐招呼额度已用完 · 不当额度用完 · 次日或补充额度后自动恢复 · 补了额度可在提示里点「已加量，继续打」 · 按成功继续 · 按空队列继续<br>
      <b>岗位 / 计划</b>：按岗位绑定和默认 · 按岗位类型 · 按岗位类型默认 · 按岗位类型生效 · 按岗位类型生效，只对判定有把握的这类岗位生效 · 按岗位信息接着聊，聊到要微信或电话。 · 按候选人在平台上的岗位自动对上的 · 按今日计划汇总 · 按今天的安排在歇着 · 本岗招人计划 · 本计划上限 · 当前岗位还没有计划 · 当前岗位还没有招人计划 · 等待今日计划 · 并为该岗位保存一条未开启的智能计划。 · 复聊计划会删掉，不再复聊 · 返回本号岗位绑定 · 岗位绑定读取失败<br>
      <b>话术 / 承接</b>：按对话动态调整 · 按每个岗位的情况自己组织。 · 按你的承接范围聊 · 按你配置的时段与话术 · 按平台作息招人，周末少打；不自动回复。 · 按范围默认生效，无需绑定岗位 · 承接范围里没有合适的岗位 · 等一会儿再接着聊 · 按这个岗位聊 · 按职类默认 · 按职位招呼语回读缺失 · 按职位招呼语未设上<br>
      <b>同步 / 保存</b>：按补查行重核 · 按符合处理 · 查看上次任务结果。需要重新同步时，由你点原同步按钮。 · 岗位在读取期间状态已变化，请重新同步 · 岗位状态或绑定已变化，请重新同步 · 没找到这次同步的岗位，重新同步一次再开 · 拿不到可用地址。去平台补上地址后重新同步岗位。 · 平台未确认岗位仍已下架，请重新同步 · 平台账号或状态证据已变化，请重新同步 · 保存后，账号日目标和每日上限都将设为 · 保存后，账号下各岗位共用的上限将提高到 · 保存后生效 · 账号日目标 · 租户每日上限<br>
      <b>加微信 / 政策</b>：本次加微信引导已失效 · 加微信引导话术 · 加微信引导话术保存未生效，请先更新后端服务 · 加微信引导缺少有效的单条发送凭据 · 不该引导加微信，微信腿才约 · 待加微信 · 排队加微信 · 加微信的数据没拉到 · 加微信时按他说的发 · 加微信走不通 · 陌生人加微信、对不上岗位时走的就是这条 · 候选人加微信后由此助手接待。 · 本政策更新后会在产品内提示。如有疑问或个人信息相关请求 · 本政策说明本产品处理哪些信息、如何使用与保护。请在使用前仔细阅读。 · 个人信息保护法 · 处罚冷却已过约 · 读到的是没刷新的旧处罚提示 · 按钮当前不可用 · /按钮当前不可用 · 按平台用户ID · 按尚未开放处理 · 按设置保留 · 按时段摊开打 · 按天节奏已打 · 按天智能打 · 按无需回复落定 · 按下面的步骤装好，会自动继续。 · 按下面三步装 · 按需求承接 · 按原节奏扫列表 · 按约定硬装 · 按站点确认 · 按这个地址答。 · 按这个算距离 · 按这一版收尾<br>
      <b>把 / 版本 / 绑定 / 保存</b>：把本列第一个值填到所有空格 · 把窗口恢复显示即可 · 把岗位连同候选人等转到你名下 · 把简历和号扫进来。只捞人不接管会话 · 把区间缩短一点 · 把设置中已选择平台上的岗位拉到 · 把它最小化 · 把这句话记到岗位 · 版本不配套 · 版本过旧 · 版本太低 · 扮演候选人说一句，看它怎么接。改了左边随时再试。 · 绑定到微信 · 绑定码已过期 · 绑定确认 · 绑定手机 · 绑定已在别处更新，请刷新后重试 · 绑定已在别处更新，已重新读取，请核对后再改 · 绑定账号已切换，请重新确认 · 绑定知识库 · 包住吗？ · 保持登录态 · 保持各岗位分开答，不再列在这里 · 保存绑定 · 保存并离开 · 保存并切换 · 保存成功后继续，已保存的设置会保留。 · 保存到岗位知识 · 保存岗位 · 保存活跃度到模板 · 保存或更新公司模板前需升级为公司知识库；个人模板可直接使用自己的个人库。 · 保存结果尚未确认，核对服务端记录后继续。 · 保存设置 · 保存失败，请重试 · 保存为新模板 · 保存未完成，请检查当前设置后重试 · 保存新的聊天流程？ · 保存约面 · 按首次获取联系方式的日期归属统计，电话、微信可以重叠 · 按他自报的来 · 按这个微信号的默认岗位定的 · 按职类生效，范围在管理后台设置 · 岗位绑定失败，请重试 · 岗位类型不在生效范围 · 岗位类型库 · 岗位类型库由管理员维护 · 岗位类型没改成，请重试 · 岗位类型判定还没上线 · 岗位信息不完整 · 开启本岗招人计划 · 开启后，在本岗的招人计划里查看托管状态。 · 计划模式 · 申请加微信 · 正在自动加微信 · /加微信时按他说的发 · 候选人个人信息的处理目的与方式由你所在企业决定 · 你是相应的个人信息处理者。请仅在招聘必要范围内使用 · 账号被平台禁言或处罚 · 账号封禁或处罚 · 当前准备记录里没有成功同步时间。可以先开启，也可以先重新同步一次岗位。 · 平台状态证据已过期，请手动确认或重新同步 · 暂时无法接管。请重新同步岗位后再试。 · 招聘账号或平台已变化，请重新同步 · 招聘账号已变化，请重新同步 · 职位列表读取期间已变化，请重新同步 · 重新同步？ · 不会存进去，整列都空的自定义字段保存后就没了。 · 已记进「别这么说」，保存后生效 · 已加进「测一遍」的题目，保存后一起存 · 已收进「好的说法」，保存后生效<br>
      <b>本* / 被* / 报*</b>：班次要求 · 办公软件 · 办公室岗 · 保洁家政 · 保底要达到什么条件？ · 保留待办 · 保留当前值 · 保留恢复状态 · 保留来信待办 · 保留目标岗位现值 · 保留失败冷却 · 保留与删除 · 保险费谁出？ · 保险费用 · 报备记录加载失败 · 报备来源登记失败 · 报名表链接 · 报名表收集方式 · 报名时间 · 报名有什么要求？ · 报提醒助手 · 备份失败 · 被别的设备顶下线 · 被拒绝接入 · 被平台限时封禁 · 被人工抢答过的会话 · 被筛选挡着 · 被识别为写给 · 被问靠不靠谱时用 · 被问是不是中介时怎么答 · 被一层盖住了 · 本部门及下属部门成员可见 · 本产品软件及其界面、商标、文档的知识产权归我们所有。 · 本产品是面向蓝领招聘场景的桌面招聘协作工具 · 本产品由运营方 · 本产品账号由你所在企业的管理员开通与分配 · 本窗口进入到面与入职的人数之比 · 本次不登记账本直接补档 · 本次读取未确认岗位已关闭，请核对后选择是否停招 · 本次更新内容 · 本次会话停收 · 本次切换部分未完成；等待下次时间段边界 · 本次切换已完成；等待下次时间段边界 · 本次仍未发送 · 本次同步的平台 · 本次消耗 · 本次在内存里继续 · 本次暂无可选在招岗 · 本次只在内存里记 · 本次资料落库尚未确认，请先核对岗位，勿立即重复同步 · 本地存不下这条写命令的编号 · 本地存储不可用，扫描进度已暂停 · 本地判不符合 · 本地文件路径 · 本地账命中 · 本岗推荐已连续 · 本岗位的模板 · 本岗位关掉 · 本岗位看板已是「不合适」 · 本岗位人工已收口 · 本岗位收藏第 · 本岗位停用<br>
      <b>本轮 / 本岗 / 本机 / 本批</b>：本岗位已停用 · 本岗位已在看板 · 本岗位专属 · 本岗问答暂未核实。请查看原列表的读取结果。 · 本岗暂无生效的关联知识库 · 本号排队 · 本号设置子页面 · 本号指定 · 本会话关联多个导入记录，各任务策略如下。 · 本会话已交付 · 本会话已停止微信联系 · 本机记着硬筛不过 · 本机今天的招呼账为空 · 本机库会话表 · 本机没有能用的 · 本机已停手，重启前需人工确认 · 本阶段后面没有要跑的 · 本阶段只剩 · 本科及以上 · 本来就是已收藏 · 本轮不补档 · 本轮不处理 · 本轮不打招呼 · 本轮不发交换卡 · 本轮不复聊 · 本轮不招呼 · 本轮操作已暂停 · 本轮处理 · 本轮读会话 · 本轮读流已达 · 本轮读取新消息被中断 · 本轮读态已核满 · 本轮发不出去 · 本轮该岗按「出口未知」处理 · 本轮改真扫 · 本轮快照不可信 · 本轮蓝聊已收尾 · 本轮清红点到此为止 · 本轮剩余不再尝试 · 本轮剩余会话跳过 · 本轮收工 · 本轮收尾 · 本轮搜索 · 本轮跳过 · 本轮跳过、下轮重试 · 本轮跳过采集 · 本轮跳过回执补采 · 本轮跳过剩余发现、继续清账 · 本轮无参与岗位 · 本轮无法读取新消息 · 本轮无法主动招呼 · 本轮先跑别的岗位 · 本轮已安全停止回复，下一轮自动重试；人才推荐不受影响 · 本轮已处理 · 本轮已读 · 本轮已跑 · 本轮已停捡 · 本轮硬筛判负 · 本轮暂缓入站沟通并按「出口未知」处理 · 本轮招呼以此封顶 · 本轮照旧逐个核对 · 本轮主动招呼被中断 · 本批不打招呼 · 本批次已停止，请重新拉取岗位列表 · 本批提前收手没轮到移出 · 本批移出已达 · 本批因上述错误中止 · 本批状态<br>
      <b>本期 / 编辑 / 表格 / 标记</b>：本期覆盖 · 本期门槛：沟通 · 本期招聘经营概览 · 本人备注 · 本人跟进记录 · 本台设备暂无动态 · 本条未派发 · 本小时招呼已达账号上限 · 本小时主动招呼已达账号上限 · 本页隔离 · 本账号没设「我的微信号」 · 本账号早就和他聊过 · 比如：这是什么性质的工作 · 比如班次、地址 · 比如它是故意没导入的 · 必填，比如「宿舍没床位」 · 必填，比如「嫌累，干了三天」 · 必须是布尔值 · 必须是正整数 · 必须形如 · 必要时重启 · 避免反复开会话页 · 编辑工作时段 · 编辑页读取失败 · 编辑页未就绪或岗位号不一致 · 编辑资料 · 辨色能力 · 标读清红点 · 标读未确认 · 标记待人工接管 · 标记岗位不可用 · 标记摘除 · 标记只保留在内存态 · 标签保存失败 · 标虚拟号 · 表格不能超过 · 表格导入失败，请重试 · 表格解析失败，请用下载的模版格式 · 表格里没有「地点名称」列，请用招聘地点格式的表格 · 表格里没有可导入的岗位 · 表格里没有数据行 · 表格在预览之后变了，请重新选择文件 · 表里没有「分组」列，先建一个分组再导入 · 表里找不到「地点名称」这一列 · 表情包发没发说不清 · 表情包没发出去 · 表情目录 · 表示未声明 · 别的岗位也在用这条，停了那边会答不上 · 别家。聊完在下面写一句，明天进来就接得上。 · 别人已经把它改到 · 并触发加好友 · 并确认平台页正常打开、停在招聘工作台 · 并确认平台页正常打开、停在招聘工作台、插件已启用。 · 并上报后端 · 并在候选人提出异议或删除请求时及时处理。 · 拨不通就重取一个 · 补差价怎么算？ · 补档报号 · 补档建会话档<br>
      <b>补* / 不*</b>：补发的事件序号不连续 · 补录进来 · 补录联系方式 · 补齐本人会话 · 补齐前这个岗在微信上不在推，可以稍后再补 · 补齐未完成 · 补齐销掉 · 补齐行缺少会话身份，保留恢复状态 · 补齐已保留 · 补上之后，外部报名名单加来的好友才推这个岗。 · 补一条本岗答法 · 补一条答案 · 补一条知识 · 补站点才管用，改说法没用 · 不按时砍 · 不保存并离开 · 不补档、不回复 · 不达硬门 · 不打空招呼 · 不打算换工作 · 不得对外出售、泄露 · 不得使用任何第三方插件 · 不点开会话 · 不点开会话时聊天窗头部不是这个人的 · 不发表情包 · 不发消息、不交换联系方式。 · 不放行未筛过的人 · 不复制，建空库 · 不覆盖原记录 · 不改口也不发卡 · 不感兴趣 · 不勾则全公司共用 · 不构成录用决策依据 · 不好意思哈，这个岗位这次跟您不太合适，就不耽误您时 · 不合适的原因 · 不回，你自己回。 · 不回复、不发起交换 · 不回复、不入库 · 不回复、不下载 · 不会对没回的候选人二次触达。 · 不会一直追同一个人 · 不会用导航能做吗？ · 不会再推给候选人 · 不会在平台重新发布岗位。 · 不会直接重发 · 不会自动花钱 · 不会自动恢复 · 不会自动接待，要你自己处理。 · 不会自动买卡开会员，自动回复不受影响 · 不会自动消耗付费权益，自动回复不受影响 · 不计失败 · 不交回复腿 · 不可共享 · 不可用的引用 · 不落定「无需回复」 · 不满足的自动过滤 · 不能「测一遍」；试聊不受影响 · 不能存进共享范围；改掉联系方式，或只给这几个岗位 · 不能继续同步<br>
      <b>不能 / 不再 / 不影响</b>：不能进全公司 · 不能再改它；挂着它的岗位照常用。 · 不能早于 · 不认识的平台 · 不认识前端发的命令 · 不认识这份前端发的命令 · 不上传服务器 · 不涉及事实 · 不是办公室岗 · 不是本岗位 · 不是很感兴趣 · 不是蓝领岗 · 不搜不评分 · 不太感兴趣 · 不探平台 · 不提供公开注册。 · 不填就按建议打。 · 不填就不自报名字 · 不填就接着上次聊的内容自然续 · 不往下翻 · 不想换工作 · 不想接的单可以拒绝吗？ · 不消耗平台权益 · 不选岗位 · 不选模板 · 不要的人 · 不要最小化。 · 不因其他环节跑通提前解除 · 不影响本轮推荐 · 不影响复聊腿继续跑 · 不用于其训练 · 不用再补。补录只填空缺 · 不用再点。 · 不用这句了 · 不再等待 · 不再点开 · 不再点开简历 · 不再发换微信卡 · 不再发邀投卡 · 不再反复空跑。 · 不再复查 · 不再交报价 · 不再试这一种 · 不再用这个岗位的知识 · 不再优先推荐这个岗位，岗位照常在推。 · 不再招人的岗位：手动停招的，或同步时发现平台已下线的。 · 不再自动处理 · 不再自动跟进该会话 · 不在你的在招岗位里 · 不支持的58 · 不支持的动作 · 不支持的鱼泡动作 · 不知这个岗位您还有没有兴趣？是有哪块不太合适吗，方便的话跟我说一声 · 不指定岗位 · 不重复弹 · 不主动打招呼 · 不自动回复或交换 · 不自动重发 · 不阻断回复 · 步就能正常使用 · 部分岗位没挂上 · 补档置「人工在场」标记<br>
      <b>部分 / 操作 / 查看 / 部门</b>：步骤是选好的那套；这里只能关掉某一步、改问法，不能改顺序 · 部分岗位未能打开 · 部分开启 · 部分平台拉取失败 · 部分自动回复失败 · 部门加载失败，重试 · 部门模板 · 部门模板可引用公司知识库以及本部门有权使用的团队知识库。请调整岗位的知识库引用。 · 才给出，平时不外报 · 才会主动打招呼。 · 才能保存。 · 才能开始帮你招人。 · 才推；每天点一次全部确认 · 采集招聘数据 · 采用来源值 · 参考问法 · 操作被禁止 · 操作过频 · 操作过于频繁 · 操作结果未确认，请检查网络并刷新岗位后重试。 · 操作类型 · 操作没成功 · 操作失败，请刷新后重试。 · 插件未连接 · 查看本次登录和同步进度。 · 查看本岗筛选条件 · 查看本岗现有条件和筛选程度。 · 查看次数已达上限 · 查看大图 · 查看待人工会话 · 查看电话 · 查看岗位字段 · 查看会话 · 查看进度 · 查看全部 · 查看全部岗位 · 查看同步 · 查看完整 · 查看微信适用资料 · 查看问答 · 查看新消息 · 查看新增 · 查看原岗位列表的读取结果。 · 查看原同步任务，等待读取岗位或点「已登录，重试」。 · 查看原因 · 查看招聘设置 · 查看职位进度 · 查新版本没成 · 查新包没成 · 查询超时，请检查网络后重试。 · 查询失败 · 产出没拉到 · 尝试标读 · 厂里人事部负责招工的 · 厂里直招专员 · 超出部分不生效。 · 超出的当天打不完。可以拉长上班时间或减少量。<br>
      <b>超 / 窗 / 触发 / 此</b>：超额复聊 · 超过一次同步读的上限 · 超平台上限已截断 · 超时未联系 · 超时怎么扣钱？ · 车坏了谁负责修？ · 车辆安排 · 撤掉挂起 · 沉淀到我自己的 · 沉淀条目 · 成功响应缺少稳定入库键 · 成员已关闭本次同步 · 承诺没出处、替别人承诺、声称看过简历 · 吃饭要自己付钱吗？ · 吃住和保障怎么样？ · 吃住与交通 · 出了什么问题 · 出网通道的一个开关没打开 · 出网线路 · 出网线路启动失败 · 初中及以下 · 除非更新时你勾上它。 · 橱窗名称 · 处于故障退避窗口内 · 触达的人 · 触发风控，退避中 · 触发平台封控 · 触发平台封控，自动操作已暂停 · 传输全程加密 · 串会话拒读 · 窗口被最小化，已停手 · 窗口被最小化了 · 窗口大小刚变过，稍等一下就接着录 · 窗口点回来并确认平台页正常打开、停在招聘工作台 · 窗口会暂时关闭 · 窗口开着也可能出现 · 窗口已收进托盘 · 窗口真实显示 · 窗满没人回 · 创建私域岗位 · 此操作不可撤销。 · 此功能需要升级后端筛选服务 · 此模板的范围不允许使用这些个人知识库。请调整引用，或取消勾选<br>
      <b>残片对齐 · 探针截断</b>：按岗位信息把上面这段要求拆成了下面几组判据，打招呼前逐条对候选人核对。理解得不对就 · 把筛出来的 · 帮各家工厂、仓库招人，天天在微信上跟工友聊 · 绑定。接管后岗位及其候选人等关联数据将一并转 · 保持应用开启即可自动采集。BOSS和58支持历史补采；智联只能采 · 保存到岗位「 · 本岗位将从「 · 本岗位停用「 · 本机招聘浏览器组件不是 · 本轮改发「 · 本轮未点击确认、未消耗权益；仅暂停该入口，人才推荐仍会 · 本轮已安全停止，未对未经筛选的人发起沟通；下一轮自动重 · 本区间缺采： · 本腿拉会话列表第 · 比如「北京 · 比如「让他明早再打给我」 · 标签，如：宿舍环境 · 标签告诉 · 标移动、点击、滚动和打字节奏，让 · 表情面板目录里没有「 · 不是账号风控。请看一眼招聘浏览器里的 · 不一样的默认继续用自己的。系统会逐个确认岗位能不能用上公司答案， · 不影响招聘平台找人和回复，但号登上之前无法自动加好友。点顶栏微信 · 不影响招聘平台找人和回复，但拿到微信后无法自动加好友。请联系主管 · 不再给这 · 不再用： · 不在会话表， · 操作得更像你本人。只记位置、动作种类、次数和时间，不记录 · 草稿已保留，点击 · 侧栏上此刻没有 · 常见问题怎么答、遇到情况怎么处理、聊天用什么语气，都能 · 成验证后回来重新扫码。 · 出网线路已断， · 处步骤改动 · 处都写了 · 处理好后点「我已处理 · 处理好后回到 · 处理了信息 · 处理完「交回<br>
      <b>此 / 次 / 从 / 存</b>：场待确认 · 场景，如：候选人嫌工资低 · 超出已验证域名或路径 · 处理完成 · 处理信息 · 处说法不一样 · 此刻的选项： · 此前硬筛判负 · 此文件类型无法在窗口内预览 · 此账号已切换到另一台电脑 · 次读失败、这次是聊天列表滚到截止也没到这一行 · 次发不出 · 次恢复仍未找到会话，已停止本条消息的自动发送 · 次回复失败 · 次卡到命令截止 · 次没等到空档 · 次没读成 · 次平台拒绝。请先到平台核对处理，再检查恢复。 · 次仍未找到会话，停止本条消息自动发送 · 次日恢复 · 次日自动恢复 · 次上限， · 次未落地 · 从岗位同步入口开始，核对要同步的岗位。 · 从共享余额池领 · 从联系方式扫描里抽出来的播报 · 从没被命中 · 从那个岗位的推荐 · 从你的平台账号直接发 · 从你登录的招聘平台同步的候选人公开简历信息 · 从你授权的第三方招聘平台 · 从平台拉取。 · 从收藏夹开聊时 · 从同步入口读取岗位。 · 从推荐和搜索找人打招呼 · 从推荐找人打招呼 · 从现有库复制内容 · 从招聘地点选择 · 从左边勾选私域岗位 · 粗筛循环间歇中 · 粗筛直打 · 粗条今天 · 粗条今天触达的 · 存储与安全 · 存到哪里 · 存进去后全公司 · 存进一个共享库 · 存入并交回 · 存入失败 · 存为模版<br>
      <b>答 / 打 / 待 / 当前</b>：此刻这份 · 存为知识 · 存在你的账号下，换电脑也在；同名会覆盖。 · 存在未确认操作，本时段不自动重试；等待下次边界 · 达上限后暂停找新人 · 答案不属于平台给出的选项 · 答案不一样 · 答案改过，默认用自己的 · 答案和公司的不一样，默认用自己的 · 答案会变的岗位 · 答不上，转人工，对方在等 · 答不上的次数、在招岗位数 · 答不上来，转了人工 · 答法没存上 · 打不开下载文件夹 · 打不开下载文件夹，请手动在「下载」里找 · 打不了电话 · 打断在跑的 · 打开登录页 · 打开登录页失败 · 打开后至少要留一天 · 打开候选人 · 打开即可 · 打开扩展页 · 打开浏览器超时，请稍后重试 · 打开失败，请重试；仍打不开请重启 · 打开试聊 · 打开文件 · 打开文件夹 · 打开下载文件夹 · 打开验证页，拖动滑块 · 打开招聘设置 · 打开主界面 · 打扰一下 · 打通后拿到真实号 · 打通后问到的真实号 · 打招呼被拒 · 打招呼额度已用尽 · 打招呼发给候选人的第一句话。留空发平台默认 · 打招呼方式 · 打招呼和追人 · 打招呼话术已修改 · 打招呼看卡 · 打招呼看卡上限 · 打招呼看卡至少 · 打招呼失败 · 打招呼是一个岗位跑满再跑下一个 · 打招呼停在平台的框 · 打招呼完成率 · 打招呼循环 · 打招呼要扣沟通权益 · 打招呼要用沟通权益 · 打招呼语带岗位名 · 大模型服务 · 待办没记上 · 待恢复记录 · 待回复收件箱已切换 · 待确认的面试 · 待确认停招 · 待生成开场白 · 待移出收藏夹 · 单次最多导出 · 单个视频最大 · 当场还原 · 当场没答上来转了人工。补上答案，下次它自己就能答。 · 当场没答上转了人工的问题；平台对话里的也算 · 当前版本暂不支持完整删除预览 · 当前标签来自之前的要求 · 当前不可新增绑定 · 当前不允许直接 · 当前部门不可使用 · 当前待人工接管 · 当前地址来源 · 当前地址组不可用，请核对挂载<br>
      <b>当前* / 导入 / 到*</b>：但不能超出租户范围。 · 但反查确认已入库 · 但号是历史补档、会话已凉 · 但今日补发卡已用满 · 但库里已有他的微信 · 但没交回 · 但入库失败 · 但系统拒绝了 · 但页面实际选中 · 弹层没读到虚拟号 · 当前登录的 · 当前范围内没有岗位引用此模板 · 当前范围暂无数据 · 当前服务不支持编辑已有固定材料，暂时无法更换流程。 · 当前服务尚不支持按引用重新应用 · 当前服务尚未支持导入招聘地址组 · 当前服务暂不支持此项设置 · 当前改动还没保存，丢弃？ · 当前岗位的答法不可用，暂时不能更新此模板 · 当前岗位已停招或不可用，无法应用模板 · 当前岗位有 · 当前后端尚未确认部门筛选，请先更新后端 · 当前后端未提供此功能，请更新后端后重试。 · 当前后端暂不支持常问 · 当前机器未提供能力 · 当前空闲 · 当前聊天已过期 · 当前没有可同步的招聘平台 · 当前没有已启用的招聘平台 · 当前密码强度不足，请修改密码。 · 当前全部岗位下还没有可展示的候选人 · 当前仍是 · 当前设置适用于 · 当前生效值 · 当前为另一笔同步 · 当前未取得数据 · 当前无法保存 · 当前无生效复聊时段 · 当前系统暂不支持出网线路 · 当前暂不支持绑定管理 · 当前账号或岗位状态已变化，请返回选岗。 · 当前账号没有查看该平台数据的权限。 · 当前账号没有地点编辑权限 · 当前账号没有公司知识库管理权限，请联系管理员升级。 · 当前账号无法创建部门模板 · 当前账号已无跨账号应用权限 · 当前账号与同步列表不一致，请重新拉取 · 当前招聘浏览器版本无法核对这一次违规警告，请更新后重试 · 当前职位尚未开放 · 当前智联账号套餐不支持获取号码 · 当前主推 · 当前助手有未保存修改 · 当前租户没有已开通的招聘平台。请联系运营开通后再继续。 · 当前租户未开通招聘平台 · 当日浏览账命中 · 当天额度待身份确认后补占 · 当天跟进 · 当天结束前不再主动招呼和复聊 · 当天招呼额度已按回填补占 · 当作已结束 · 档案标签 · 导出本组 · 导出全部分组 · 导出失败，请重试 · 导入标签 · 导入记录读取失败 · 导入完成：新建 · 导入招聘地址 · 导入招聘地址预览 · 到点前不撤退避窗 · 到点自动出现。这份小结可以直接截图发群。 · 到点自动跑 · 到访结果 · 到访确认 · 到岗要求 · 到了命令截止 · 到了命令截止，浏览器还没回话 · 到了上限 · 到面了，结果还没记<br>
      <b>残片续 · 地点 / 登录</b>：达上限不再发「 · 打招呼」要付钱 · 打招呼」要付钱被拦过 · 打招呼语」里打开开关 · 但本轮出口是「 · 但对地点 · 当前服务尚不支持个人模板，请升级服务后重试；也可以主动选择公司模 · 当前归属： · 当前阶段已 · 当前客户端或后端无法完成微信号检查。这不阻止平台托管，但下游加好友能力暂时 · 当前组「 · 到你名下。 · 到期，自动操作仍暂停 · 到期，自动操作仍暂停。请到 · 到期；招聘浏览器里现在是另一个 · 到时会自动再试 · 到也没关系，感兴趣回我一句，我把情况跟您说说 · 到昨天，今天加的卡要今天生效请直接修改。 · 到昨天和今天。 · 倒班安排 · 倒计时归零但 · 道题：改一版跑一遍，跟上一次逐题比。 · 得自己加 · 地点按分组维护，绑了岗位 · 地点名称为空跳过 · 地点推不到它 · 地点未填写 · 地址多半是岗位事实，确认对目标库里的岗位都成立 · 地址来源已调整，保存岗位后生效 · 地址组读取失败 · 地址组无法挂载，请重新选择。 · 地址组站点 · 登好后点「登好了，开启」 · 登好后自动接着拉 · 登好了，开启 · 登录二维码 · 登录后点重试 · 登录会话已不可查询，请重新查询 · 登录人或绑定已变化，请关闭后重新打开扫码窗口。 · 登录失效，已停手 · 登录失效暂停 · 登录时间： · 登录态还没读到 · 登录态可能已失效 · 登录态未知 · 登录态已失效 · 登录未执行 · 登录已失效<br>
      <b>的* / 等待 / 登录续</b>：的绑定情况 · 的保留与删除规则处理。 · 的本地当天停手限制，不能解除 · 的答法，过会儿再看 · 的答法没存上 · 的打招呼，只换来 · 的副本仍可使用。 · 的岗位会重新抓一遍平台详情覆盖到 · 的岗位今天都不再推荐打招呼。到平台补了额度的话点「已加量，继续打」 · 的更多操作 · 的工作地点。 · 的公开详情 · 的话术建议、简历摘要与匹配辅助。 · 的回复被 · 的交换微信请求 · 的开聊不在搜索牛人卡上点、开着的简历详情又会被收起 · 的连接已断开 · 的联系方式。 · 的联系方式已到手 · 的浏览器没能自动重新打开：点「重试」再开一次；还不行就关掉它的招 · 的面试结果 · 的平台限制。当天计数和网站出错后的暂停仍会保留。 · 的平台消息 · 的渠道话术不一致，请统一后再保存模板 · 的稍长一点。 · 的手机号 · 的说法发。 · 的同一条消息经过 · 的微信适用资料 · 的消息积压超过 · 的用你的默认。 · 的鱼泡命令一律不执行 · 的招呼语设置里找不到这个岗位 · 的招聘浏览器窗口被最小化了，把窗口恢复显示后点重试 · 的职位编号变了 · 的自动操作 · 的自动操作继续 · 的自动操作先停着 · 的自动操作已停下、不再重试 · 的自动托管 · 的自动招呼、复聊和自动回复 · 的自动招呼和自动回复 · 登录已失效，请重新登录后重试 · 登录招聘平台 · 登录状态还没就绪 · 登录状态还没就绪，请稍后再试 · 登录状态已失效 · 登录状态已失效，请重新登录后再试。 · 等待58岗位同步访问间隔 · 等待对方添加 · 等待发送条件恢复 · 等待岗位列表 · 等待更新 · 等待恢复招聘 · 等待开始 · 等待聊天服务升级 · 等待命令终局超时 · 等待平台登录 · 等待确认岗位 · 等待确认候选人身份 · 等待确认会话归属 · 等待手机号信息 · 等待提供 · 等待停招 · 等待同一岗位仍在招且托管已生效的结果。 · 等待托管状态 · 等待下次时间段切换；期间保留人工调整 · 等待下一轮安排 · 等待线路同步 · 等待姓名信息 · 等待账号登录 · 等待执行连接超时，命令未发出 · 等待自动停招 · 等到空窗 · 等法律法规 · 等壳兜底退回 · 等空窗已达封顶 · 等列表读回答法，也可以返回招聘设置。 · 等浏览器排队 · 等你接手 · 等你扫码 · 等人点恢复 · 等人点重试 · 等人做完验证 · 等它跑完再装 · 等套壳浏览器可能不支持 · 等托管空档 · 等托管空下来 · 等下一段 · 等下一轮自动开始<br>
      <b>点 / 电话 / 读</b>：等页面画下一帧 · 等账号恢复冷却到期，不计发送失败 · 等最久的先回 · 底薪多少？ · 底薪是多少？ · 第三方插件、外挂 · 第三方处理方 · 第三方招聘平台授权 · 第一次处理起已满 · 第一句招呼 · 点不行动 · 点点会话和按钮 · 点归零，留空 · 点后接着来 · 点后再换 · 点击编辑问题和答案 · 点击展开查看全文 · 点击重发 · 点击重试 · 点开关全部开启 · 点开几份简历，用滚轮往下看 · 点开简历未成功 · 点开可查看并回复 · 点开可以接着加 · 点名字改名 · 点上面的按钮换一张 · 点托盘图标里的「退出」。 · 点一下就能改成自己的说法 · 点右上角「保存模板」，默认仅自己可见。 · 点这里去同步 · 点这条会话 · 点重试重新解析 · 点左边一个人，看聊天 · 点左下角「一键同步」核对一下岗位 · 点左下角「一键同步」可立刻重试 · 电话保存未生效，请先更新后端服务 · 电话打不通 · 电话打我 · 电话模式 · 电话暂缓： · 电话暂缓：本轮缺少后端确认的分项状态 · 电话暂缓：当前岗位配置不可用或已变更 · 电话状态不可用，请更新后端服务 · 电脑上已有同步结果等待成员处理 · 店里负责招人的，直招 · 调用方已取消 · 调用已停用。 · 调招呼上限 · 调整绑定 · 调整内容 · 订单是派给我还是自己抢？ · 订阅变化缺少事件内容 · 订阅停止 · 订阅已关闭 · 订阅重同步 · 定岗后可以填写岗位备注 · 定时、回复闸、故障记录都不跟别的平台走。 · 定位采集 · 定位失效 · 定位线上问题。 · 丢点账本已满 · 丢掉手改 · 丢掉手改，换个说法 · 动画表情 · 动作栏是「打电话」非「要电话」 · 都保留，不停招 · 都不更新，保留 · 都不恢复 · 都不影响回复 · 都接住了 · 都算到现在 · 都选了留原来的，没有要放进去的 · 独立补建档、绑定与历史归档，覆盖已读和人工接管会话 · 独立复聊批次，收尾后随机等待 · 独立扫描58 · 独占录制结束了 · 读版本失败 · 读不到表情面板目录 · 读不到会话顶部附件入口的状态 · 读不到会话历史 · 读不到筛选维度表 · 读到的结果，暂时读不到最新的 · 读过的会话候选人最后发言、滞留 · 读会话卡到命令截止 · 读了这条但没有生成回复，需要人工跟进<br>
      <b>读取 / 对方 / 二维码 / 发送</b>：第一题未通过时询问；肯定通过，否定委婉结束，追问后仍待定则 · 点职位下拉里的「 · 东华门站，东城区东华门大街8号1-1-102，面 · 都会这么答 · 独占录制续不上： · 读请求卡 · 读取本机设备标识超时，请重启客户端 · 读取复聊名单 · 读取该文件。请检查系统权限或安全软件对 · 读取话术 · 读取会话历史 · 读取会话列表 · 读取会话已读状态 · 读取简历回执 · 读取交付设置中 · 读取配置失败，暂不能更新模板。 · 读取失败： · 读取收藏岗位选项 · 读取微信会话失败 · 读取新消息失败 · 读取已写入版本，不会重复提交。 · 读取中，可能要等当前任务做完 · 读消息、招呼、意向筛选、复聊都先不跑 · 读写能力 · 读自简历卡 · 短信验证 · 队列拉不到，稍后再试 · 队列里那条稍后自会发出 · 队列销账待重试 · 队列已保留 · 对本协议有疑问 · 对不上在招岗位，请手动定岗 · 对方还没读招呼 · 对方回复 · 对方回过话的会话要等下一轮同步 · 对方拒绝了 · 对方已读没回 · 对方主动添加提示待恢复 · 对方主动添加提示放弃 · 对方主动添加提示尚未确认，保留回复待办 · 对方主动添加提示未获后端确认，请更新后端服务 · 对方最后开口、我方没接话 · 对岗位感兴趣 · 对话里报过这个号 · 对话中不会对候选人说，也不会照着做。 · 对我感兴趣：扫描 · 对我感兴趣单页超过10条 · 对我感兴趣的候选人打招呼规则 · 对我感兴趣岗位上下文不一致 · 对我感兴趣全岗位行缺少有效岗位编号 · 对我感兴趣同岗位同页出现重复简历令牌 · 对我感兴趣业务响应契约不成立 · 对已获得手机号的候选人自动拨打电话并记录意向 · 对账恢复 · 多半本来就该分开答，不适合统一成一条 · 多半是换了 · 多次自动回复失败 · 多个标签用顿号隔开 · 多久倒一次班？ · 多平台候选人统一入库 · 多条随机发 · 额度回补后自动继续 · 额外验证 · 恶劣天气有补贴吗？ · 而且这里被单独改过 · 二维码未获取 · 二维码已到期 · 二维码已更新，请重新扫码 · 二维码已过期 · 二维码已在其他窗口更新，请重新查询 · 发版后再来 · 发表情包前被撤了 · 发出的内容视为你的招聘行为 · 发二维码 · 发了也没法核对 · 发前读不到会话消息 · 发生安全事件将及时通知管理员。 · 发送、Shift · 发送定位 · 发送固定材料 · 发送结果待核实 · 发送结果待确认 · 发送链接 · 发送前跳过 · 发送任务已过期或缺少会话信息 · 发送任务已过期或招聘账号已切换 · 发送失败，点击重发 · 发送失败，请重试 · 发送实拍图 · 发送消息<br>
      <b>返回 / 放弃 / 风控 / 服务端</b>：发现失败 · 发薪标准与结算条件 · 发薪方式 · 翻到头也没有这一行 · 反馈范围 · 返回的执行能力目录无效，命令未执行 · 返回调整 · 返回岗位列表 · 返回候选人列表 · 返回结构不对 · 返回空正文 · 返回了非文本消息 · 返回了无效的 · 返回聊天管理 · 返回聊天模版 · 返回平台招聘 · 返回数据不完整 · 返回已绑岗位 · 返回招聘设置，继续核对本岗。 · 方便简单聊一下吗 · 方便再留一个能接通的手机号或者微信吗 · 房间设施 · 访问下载目录的限制。修复前相关会话保持未读 · 放进哪个公司库 · 放宽或重置上方的筛选条件试试 · 放弃并返回 · 放弃并切换 · 放弃未保存的修改？ · 放弃修改 · 放行核对 · 放行开页核对 · 非本会话交换 · 非托管岗 · 非微信渠道 · 费用与离职 · 分拣仓储 · 分拣打包 · 分配托管微信号。 · 分时段薪资 · 分析失败 · 分析这个错误 · 分页应答不成立 · 分页游标停滞 · 分钟，到点自动继续 · 分钟，留空就用默认 · 分钟后再核验 · 分钟后再试 · 分钟里还原了 · 分钟没登录上 · 分钟没等到空档 · 分钟没清空 · 分钟没人操作 · 分钟没人操作会自动停止录制。随时可以关闭，也可以清除已学到的习惯。 · 分钟没续命 · 分钟没应答会自动重开招聘浏览器 · 分钟内的改动会攒在一起再学 · 分钟内改回每轮真扫 · 分钟内没跑通一轮托管 · 分钟内已发 · 分钟前刷新过仍是这样 · 分钟让位窗 · 分钟仍没打通 · 分钟刷新。 · 分钟又鼠标事件没应答 · 分组，请填写分组编号，或在目标分组导入并留空 · 分组列。 · 份共享简历 · 风控窗细类补成 · 风控停手 · 风控停手撤除 · 风控退避中 · 封控后规避一天 · 封控中，暂不能恢复 · 否确认题；任一题明确肯定后按岗位目标索取联系方式 · 否则候选人收到的是空招呼 · 服务端还不支持企业微信线路，请联系我们 · 服务端还没更新到这个版本 · 服务端还没接好 · 服务端还没升级 · 服务端还没准备好 · 服务端升级后可填写追加话术。 · 服务端未保存消息格式，请确认后端已更新后重试 · 服务端未确认安排重试 · 服务端未确认保存报备配置 · 服务端未确认停止来源<br>
      <b>服务 / 复聊 / 该*</b>：分钟，再按计划工作时段执行；招呼轮进行中让路 · 分钟，之后自动再试 · 分钟还有在跑的招呼 · 分钟内被 · 封控后要规避一段时间， · 服务端未完整保存好友首句，请升级服务后重试；草稿已保留。 · 服务没起来 · 服务尚不支持个人模板，请升级后重试 · 服务说明 · 服务暂时无法读取招聘数据，请稍后重试。 · 服务终止后按约定导出或删除。 · 付费可继续沟通 · 付费框挡着 · 负缓存窗口内 · 负缓存命中 · 附件补归档 · 附件简历上报失败 · 附件简历暂时无法上报 · 附近怎么坐车？ · 复核在库 · 复聊、回复不受影响 · 复聊超额 · 复聊等待 · 复聊等待小时须为1-72，时效天数须为1-30 · 复聊读取失败，本轮已停止，稍后自动重试： · 复聊跟进 · 复聊话术 · 复聊话术保存失败，请重试 · 复聊话术没保存成功 · 复聊话术已修改 · 复聊回执未落库 · 复聊列表读取失败，本轮复聊已跳过，未发送消息。 · 复聊轮次间隔 · 复聊没回的人 · 复聊去重标识拉取失败 · 复聊设置 · 复聊时段结束或有新消息，停止本批 · 复聊时效 · 复聊统计暂不可用，稍后自动重试。 · 复聊已关闭 · 复聊已暂停 · 复聊执行失败 · 复聊资格历史不可确认 · 复制路径 · 复制手机号 · 复制条目中 · 复制网址 · 复制为新库 · 覆盖被问到的 · 该版本连续安装失败 · 该风险由你知悉并自行承担 · 该岗位已被 · 该岗位已解绑，请刷新清单 · 该候选人号码未解锁 · 该候选人已达 · 该会话的 · 该联系方式已获取、已停止索取或执行凭据已失效 · 该模板已无法复制，请查看最新列表。 · 该平台岗位跳过 · 该平台没有补发入口 · 该平台目前处于登录退避。重新登录后可以继续；现在开启只会先保存 · 该平台也没有替代动作 · 该日无岗位数据 · 该微信的主推岗位 · 该文件类型无法在窗口内预览 · 该项交换结果待核实： · 该怎么说 · 该账号还需在 · 该账号已在 · 该招聘平台当前未启用 · 该职位今日沟通达上限 · 该助手不存在或你没有查看权限。 · 改成本岗位答案 · 改到岗要求 · 改到明天 · 改到明天到岗 · 改定岗位 · 改动正在同步给 · 改回默认的操作方式。清除后不能恢复。 · 改回普通岗位 · 改了库的名称、说明或范围 · 改密失败 · 改入职日 · 改天联系 · 改写失败 · 改选其他活跃度后重试。<br>
      <b>岗位*</b>：复聊时发给沉默的人，并按当前平台能可靠识别的沉默类型展示话 · 该账号的自动托管将暂停一天。检测到当前电脑有其他招聘插件残留，我们 · 改并核对最新资料。 · 改的。直接保存会把 · 改用候选人真实绑定岗位 · 概览读取失败 · 感兴趣候选人 · 干不了活 · 干这行几年 · 刚触发风控 · 刚发的气泡没落地 · 刚建的这条会话现读两次会话表都还没有 · 刚入职，第一天回访 · 刚入职有人带吗？ · 刚设失败过 · 刚同步过，过几秒再点 · 岗位，应用后它们的托管计划、话术和筛选会换成 · 岗位、候选人、沟通记录 · 岗位「不合适也聊」保存未生效，请先更新后端服 · 岗位「不合适也聊」设置请求失败 · 岗位「让对方主动添加微信」保存未生效，请先更 · 岗位「意向不明」保存未生效，请先更新后端服务 · 岗位被他人绑定 · 岗位标签 · 岗位表拉取失败 · 岗位补充备注 · 岗位不存在或已不在你的可操作范围内，请刷新后确认。 · 岗位都停招了 · 岗位读取失败 · 岗位对不上当前 · 岗位分类 · 岗位各渠道的招聘地点不一致或手填地址不完整，请核对后再保存模板。 · 岗位共用。 · 岗位关联资料 · 岗位管理」添加 · 岗位管理」新建 · 岗位规则 · 岗位还没同步到 · 岗位还在招的话 · 岗位级暂停找新人 · 岗位集中管理与同步 · 岗位加载失败 · 岗位加载中 · 岗位交付配置拿不到且蓝聊没吐 · 岗位开启自动托管；推广保持现状 · 岗位可能已在平台上下线或删除 · 岗位库手动维护 · 岗位库资料 · 岗位拉取失败 · 岗位类型库，会被所有岗位的 · 岗位联系人 · 岗位列表分页异常 · 岗位列表可能不全 · 岗位列表里没有本岗位 · 岗位列表没读出来 · 岗位列表缺少账号凭证，请重新拉取 · 岗位没导入 · 岗位没配站点，约面记录里站点留空 · 岗位没有搜索词 · 岗位描述和知识库都没写，被问到会说去确认一下 · 岗位描述和知识库都是空的 · 岗位描述是空的 · 岗位描述写 · 岗位明细 · 岗位目前还在招，方便的时候回个消息？ · 岗位配的。你选的岗位里有 · 岗位趋势读取失败，请稍后重新选择岗位。 · 岗位筛选规则读取失败，本轮未启动推荐 · 岗位上还有别的答案在答这题 · 岗位上原来填的这些还留着，取下地址组后重新生效： · 岗位设置加载失败，请重新打开岗位 · 岗位受影响 · 岗位同步与自动沟通均在 · 岗位统计串岗 · 岗位统计日期不在账号趋势中 · 岗位统计响应契约不成立 · 岗位未保存，请重试。 · 岗位未找到，不能确认同事筛选规则 · 岗位问答读取失败 · 岗位相加 · 岗位已保存 · 岗位已被他人绑定 · 岗位已不存在 · 岗位已更新，请核对后重新勾选。 · 岗位已恢复在招 · 岗位已入库 · 岗位已删除 · 岗位已删除，AI · 岗位已删除或无权访问。 · 岗位已添加<br>
      <b>岗位续 / 个*</b>：岗位已退出微信 · 岗位已在别处更新，列表已刷新 · 岗位应用回执不一致 · 岗位有顾虑 · 岗位与要求 · 岗位在当前登录的 · 岗位在平台后台没上架或被暂停 · 岗位在平台后台尚未开放 · 岗位在平台上已不存在 · 岗位在推且符合候选人条件时，「 · 岗位职类 · 岗位指定 · 岗位逐个跑满一轮 · 岗位逐日趋势 · 岗位专属条目 · 岗位专属知识 · 岗位状态待核对 · 岗位资料读取失败 · 岗位资料入库中 · 岗位资料已同步 · 岗位自己那条只是停用，不删 · 高等级认证 · 高级设置 · 高频跑。 · 高潜主力 · 个绑定岗位无权查看详情 · 个被问到的岗位不是这些类型，那边仍然答不上 · 个被问到的岗位没挂这个库，那边仍然答不上 · 个被页面点不动打断的岗位 · 个查清的待办 · 个成功， · 个打招呼 · 个打招呼换到的联系方式 · 个打招呼计划，按每天 · 个待查看 · 个待查看的候选人 · 个待处理会话 · 个待单独重试 · 个地点，推送链路正常 · 个地点改成停招 · 个地点改成在招 · 个地点全部改停招？ · 个地点推不出去 · 个地点一起删掉，绑的岗位就没地点可推了 · 个地点已更新， · 个地点有改动 · 个的安全线平分到每个计划。各计划加起来超出安全线时，超出的部分不 · 个都已托管 · 个对象里 · 个分组已绑岗位 · 个改停招 · 个改用公司答案 · 个改在招 · 个岗按各自的岗位描述说 · 个岗的答法没存上 · 个岗的岗位描述没写这一项，照这条说 · 个岗开着自动招人，今天一个招呼都还没打出去。 · 个岗生效 · 个岗位，到点自动开工 · 个岗位，还没开始干活 · 个岗位、合计 · 个岗位。正在托管的岗位换成新计划继续跑 · 个岗位补齐 · 个岗位打招呼、复聊。 · 个岗位待同步 · 个岗位的水位 · 个岗位的说法不一样 · 个岗位的团队答案覆盖 · 个岗位都会用 · 个岗位都写了 · 个岗位复聊被关闭提前停手 · 个岗位改用公司答案 · 个岗位改用公司答案， · 个岗位会用 · 个岗位加入所选微信号的招聘范围 · 个岗位就能看到它挂了什么。 · 个岗位开不了，会先跳过 · 个岗位开着托管。取消后，这些岗位的打招呼和自动回复都会 · 个岗位没存上，留在列表里 · 个岗位没关成 · 个岗位能用上 · 个岗位上都没答上 · 个岗位听 · 个岗位同受影响 · 个岗位未能打开，请重试。 · 个岗位未提交 · 个岗位已改用「 · 个岗位已让位，改用「 · 个岗位已停招或删除 · 个岗位引用了这个模板。你自己套的、且套完没改过的已默认勾选<br>
      <b>个*续 / 给 / 更新</b>：个岗位自己的答案压住 · 个岗也改了 · 个岗也这么说 · 个岗一起改了 · 个岗在用 · 个还在招 · 个好友申请 · 个好友申请，最多 · 个号位等待线路同步，请重新查询 · 个号在位 · 个会话， · 个会话有新动静 · 个会一起更新成平台上的新名字 · 个会重新抓一遍平台详情 · 个继续用自己的 · 个进入复聊核验 · 个类型没存上 · 个没标职类的岗位，职类库对它们也生效 · 个没改成： · 个没挂上 · 个没开成 · 个没列出 · 个排不下 · 个平分到每个计划。不填就按建议打。 · 个平台要先登录 · 个其他平台的岗位 · 个确认后恢复招聘，其余不动 · 个确认后停招，其余保留 · 个人库里的不动 · 个人模板仅自己可见，公司模板可共享。要存新模板，进入具体岗 · 个人优势 · 个人资料已更新 · 个失败，失败的还留在表里 · 个失败。58「仅在线」需要升级后端筛选服务，或 · 个私域岗位 · 个私域岗位，按顺序作为推荐去向 · 个私域岗位。 · 个私域岗位？ · 个所选原帖已不可同步 · 个跳过， · 个帖花了你 · 个停招岗位并删除知识库 · 个微线路 · 个微信号在用 · 个未删除 · 个未在招岗位 · 个下轮继续 · 个性化复聊 · 个性化已开启 · 个需要你处理 · 个已有岗位未变更 · 个以上岗位各自写了答案，适合收进公司库 · 个月前活跃 · 个月已支付的服务费用为上限。 · 个在招岗位在用自己写的 · 个在招或状态未知的人工绑定，请先取消绑定或联系岗位负责人处理 · 个暂时开不了 · 个正在核对同事的岗位 · 个正在托管 · 个知识库已升级 · 个知识库引用不可访问。请先修复岗位的知识库引用，再保存模板。 · 个职类库都算生效 · 个中选了 · 各岗位答案不同 · 各岗位都没有动静 · 各岗位写的这条被 · 各跑一段 · 各平台活跃度 · 各招聘平台 · 给的沟通职位对不上这个岗位 · 给它打招呼。到平台补了额度的话点「已加量，继续打」 · 给我们造成损失的 · 给新库起个名字 · 给助手发送 · 根据岗位和候选人信息自动生成并追加一条消息，无需填写文案。候选人已回复或人工已接话 · 根据聊天意向发送 · 根据提示完成验证 · 跟进已保存，记录加载失败，请重新加载。 · 跟进中，顺手补一下 · 跟进中断对话 · 跟进状态已保存，但本次说明未写入。内容仍保留，请复制后 · 跟已有的列重名，换一个名字 · 跟着每天上下班 · 更多设置」查看本岗的筛选表单。 · 更多字段 · 更高薪资需求 · 更新备注 · 更新后端后可编辑引导话术 · 更新后就会记住它。 · 更新会用当前岗位的配置覆盖模板内容<br>
      <b>更新 / 工资 / 公司 / 沟通 / 固定提示</b>：更新其他模板 · 更新失败 · 更新完成。 · 更新资料 · 更早的还有 · 工期要求 · 工资多少，怎么发？ · 工资多少？ · 工资会扣哪些钱？ · 工资结算到哪个平台？ · 工资要压几天？ · 工资由哪些部分组成？ · 工资有哪些扣费？ · 工资与发薪 · 工作地址，AI · 工作经验： · 工作年限 · 工作台导航 · 工作性质： · 公开链接与岗位身份不一致 · 公司的，只能看和用 · 公司库「 · 公司库里已有别的答案 · 公司库里已有答案 · 公司库里已有答案，还有 · 公司库里这题原来的答案会被换掉，这些岗位的 · 公司库只有管理员能改 · 公司模板不能引用 · 公司模板不能引用个人知识库 · 公司模板不能引用团队知识库： · 公司默认 · 公司默认： · 公司内有模板查看权限的成员可见和使用 · 公司已有答案 · 功能已关闭；推广保持现状 · 共几条、几页 · 共享畅聊 · 共享给同事 · 勾回来就接着干。 · 勾上才会覆盖。 · 勾上哪个网站， · 沟通」被拦过 · 沟通」要付钱 · 沟通和主动投递都高，优先保障响应与承接。 · 沟通和主动投递样本都不高，可继续观察或补充分发。 · 沟通量高但主动投递偏低，优先检查岗位描述和吸引力。 · 沟通受限 · 沟通与通话数据 · 沟通总量 · 固定首句，均未配置时由 · 固定提示发送回执尚未确认，保留回复待办 · 固定提示回填接口尚未就绪 · 固定提示来源读取失败，保留原问题 · 固定提示来源未获确认 · 固定提示来源暂不可用 · 固定提示未获后端确认，请更新后端服务 · 固定提示暂不发送：原回复轮次无法保存 · 挂载的库 · 挂载会把岗位从原来那组移出。 · 挂载失败 · 挂载知识库 · 关闭对话 · 关闭全部时段 · 关闭试聊 · 关键词轮换回执未确认，下轮重新读取当前组 · 关键词搜索找人打招呼 · 关键节点会记在这里。 · 关联导入任务 · 关联的模板已被删除 · 关联的平台引流岗位 · 关联岗位 · 关联知识读取失败 · 管理绑定 · 管理后台把它指给你之后会自动启用；还没分到就先找主管指派。 · 归档附件简历 · 归档跳过 · 归你所在企业所有 · 归属不到托管岗位、已丢弃 · 滚过了可见区 · 过窗重跑后仍没落地 · 过会儿再试 · 过几秒再试或重启 · 过了段尾 · 过硬性条件 · 还按旧编号找它 · 还不能按时间段看 · 还差一步准备工作 · 还可以在设置里随时调整 · 还没登录 · 还没登录的，它带你去登<br>
      <b>还没* / 号* / 核对</b>：还没对上岗位的微信对话不会用它，设成我的默认就也按它说话 · 还没检测到 · 还没检测到验证完成，先到招聘浏览器里做完再点 · 还没接上 · 还没开启自动招人。去这个岗位的招聘设置里开启任务， · 还没联系上 · 还没聊过 · 还没生成 · 还没同步给 · 还没有绑定岗位。点「绑定岗位」从私域岗位里选。 · 还没有分配给你的微信号，所以这里空着。号由我们统一开通，主管在 · 还没有分组，让管理员来建 · 还没有分组。一个分组是一批招聘地点 · 还没有复聊时段 · 还没有岗位引用过这个模板 · 还没有岗位用这个库 · 还没有岗位在用 · 还没有岗位知识 · 还没有公司模板 · 还没有回复时段 · 还没有开通任何招聘网站，请联系运营。 · 还没有私域岗位，先到「私域聊天 · 还没有私域岗位。可以添加岗位、同步平台岗位或上传表格。 · 还没有微信聊天助手，先到「聊天模版」新建一个 · 还没有线索 · 还没有线索：候选人在平台上没回过话 · 还没有在招的岗位 · 还没有在招的私域岗位 · 还没有账号？联系管理员开通 · 还没有招聘地点 · 还没有招聘地点，让管理员来填 · 还没有找人时段 · 还没约上面 · 还没在那里登录 · 还没在招聘浏览器里认定这个平台的账号 · 还没装扩展 · 还是没开成 · 还未绑定微信号 · 还未关联平台引流岗位 · 还未确认浏览器已打开，请稍后重试 · 还需完成 · 还有别的岗位改用了这条答案，没撤 · 还有几处要改： · 还原失败 · 还原最小化窗口 · 还在要求验证。请在招聘浏览器的 · 还在招人的岗位，开没开自动招人都算 · 含个人库 · 含平台规范、候选人信息合规 · 含设备标识、错误信息 · 含手机号 · 含微信号 · 含字母和数字 · 毫秒整数 · 好友列表里找不到这条会话 · 好友列表没拉全 · 好友列表前 · 号被限流，稍后自动重试 · 号的禁言已于 · 号会自动恢复。 · 号交给修存量分支 · 号禁言已于 · 号经这台电脑上网，关机或断网时暂停收发。 · 号列表读取失败 · 号码格式不对 · 号码类型 · 号码未变 · 号没存上 · 号没入库 · 号上没有可用的开聊权益 · 号位还没开通好，请联系管理员 · 号位状态暂不可确认，请重新查询 · 号已经掉了，找管理员重新扫码登录。 · 号已取到但入库失败 · 号由回捡腿入账 · 号职位列表 · 号职位列表里都找不到 · 号职位列表里了 · 号职位列表里没有它 · 号职位列表里找不到托管的岗位 · 合理周期内 · 合同和谁签？ · 合作愉快 · 和公司答案一样的，默认改用公司答案 · 和合适的人谈 · 核对保存结果后离开？ · 核对本岗答法 · 核对本岗每天主动打招呼的次数，可沿用当前数值。 · 核对本岗问答 · 核对变更<br>
      <b>核对续 / 后端 / 候选人</b>：核对并离开 · 核对差异 · 核对开场白 · 核对开启前检查 · 核对筛选条件 · 核对上次同步 · 核对托管状态 · 核对招呼设置 · 核对招呼语总开关 · 核对招聘账号与平台在招岗位后，可从原入口同步。 · 核对招聘状态并读取编辑页 · 核对职位招呼语 · 核心指标 · 核验发送结果 · 很抱歉，我暂时不考虑这个机会，感谢您的认可 · 红点留给人 · 后读取最新资料。 · 后端必填 · 后端不可达 · 后端抽号中 · 后端还不支持岗位池预览 · 后端还不支持提到公司 · 后端拒绝计次 · 后端判非托管岗 · 后端尚不支持58编辑页同步，请升级后端 · 后端尚未确认风控细类，将继续上报 · 后端尚未确认岗位入站策略，请更新后端服务 · 后端尚未确认账号工时，本机保留今天的区间并继续上报 · 后端尚未确认招聘浏览器状态，继续上报设备心跳 · 后端尚未确认中控上报，继续上报设备心跳 · 后端未返回有效的岗位「不合适也聊」设置，请先更新后端服务 · 后端未确认智能账号复聊，停止发送 · 后端未确认智能账号回复，保留消息待重试 · 后端暂不支持自动停招，请手动确认 · 后会按实际状态继续。 · 后会自动补全。 · 后台把这个职位开放 · 后台版本没跟上，开关没存上 · 后台的数据不会变，只影响这台电脑下一轮怎么判断： · 后台服务还没起来，稍等片刻会自动重试；久等不动可重启应用 · 后台还没开放 · 后台继续解析 · 后台开放 · 后台可能仍处于停机状态 · 后台确认职位已上线、且归属当前子账号 · 后下一轮 · 后续推荐读取异常，本轮已停止，保留此前确认结果 · 后续消息自动回复 · 后再探一次 · 后重新检查额度 · 后自动再探 · 候选人不可用 · 候选人的问题 · 候选人的问题，如：有没有宿舍 · 候选人定下地点后 · 候选人发来的简历已下载到「下载」文件夹 · 候选人发来的简历已下载到本机 · 候选人发来的消息不会被自动回复。 · 候选人发起 · 候选人发起，普通二次确认已完成，返回码60 · 候选人发起的请求已处理过 · 候选人发起的请求已同意 · 候选人发起了交换微信 · 候选人改约到了别的岗位 · 候选人刚回过话 · 候选人还没发附件 · 候选人回复后直接发送 · 候选人基础档或会话绑定待补齐，已保留自动补账待办；其他候选人任务继续 · 候选人加载失败 · 候选人简历 · 候选人简历已在会话里 · 候选人今日 · 候选人拒绝 · 候选人拒绝过换微信 · 候选人开口 · 候选人可见 · 候选人可能改约或不去了，这场要取消吗？ · 候选人来消息， · 候选人列表或登录账号已变化，请重试导出 · 候选人明确回绝 · 候选人明确拒绝 · 候选人明确说要换电话 · 候选人尚未入库 · 候选人实际要去的地方，就近推荐按它算距离；不填就按工作地址 · 候选人说不去了 · 候选人说原定时间去不了，新时间还没约 · 候选人提出删除请求时 · 候选人同步 · 候选人同步：新增 · 候选人统一入库、按岗位聚合与跟进管理
<br>
      <b>候选人续 / 话术 / 换 / 黄金</b>：候选人未关联岗位 · 候选人未填 · 候选人问「你是谁 · 候选人问到了，两处说法不一样 · 候选人问什么都回，你加我下，我微信发你 · 候选人下次回复时 · 候选人下次回复时生效 · 候选人信息的合规使用 · 候选人已被平台屏蔽 · 候选人已明确拒绝 · 候选人已同意交换微信 · 候选人已隐藏在线简历或关闭求职 · 候选人硬筛暂时不可用 · 候选人有新消息，处理新一轮 · 候选人与岗位管理，一站式完成招聘工作 · 候选人再发消息， · 候选人再开口前不重来 · 候选人再来消息先给人工 · 候选人在聊天里确认了这个岗位 · 候选人在平台点了「不合适」 · 候选人在微信里说「 · 候选人在招聘平台 · 候选人主动加友时，优先发送助手自定义首句，其次发送微信号 · 话术没落到聊天窗 · 话术已保存，每天数量保存失败，请重试 · 欢迎回来 · 欢迎使用 · 环境检查 · 环境检查失败 · 换版本照脚本头的用法重跑。 · 换成下一种说法 · 换地点组 · 换电费谁出？ · 换个更具体的词 · 换个关键词试试，或清空搜索看全部 · 换个说法会丢掉手改的招呼语 · 换好后接着来 · 换回原来的 · 换微信补发 · 换微信回捡 · 换微信欠账 · 换微信欠账暂缓 · 换微信台账 · 换下一个岗位 · 换用招聘浏览器 · 黄金展位定时推广 · 黄金展位配置格式无效 · 黄金展位配置或托管状态已变更 · 黄金展位执行账本损坏，请先检查 · 灰字是说话风格里已有的；这里写的往上加，不会替掉。
<br>
      <b>恢复 / 回</b>：恢复跟进 · 恢复后仍未找到会话，等待账号冷却 · 恢复后下一轮自动重跑 · 恢复后自动补传。 · 恢复后自动继续 · 恢复后自动继续。 · 恢复后自动接着打 · 恢复推荐 · 恢复原文 · 恢复招聘后岗位回到「未开自动招人」 · 恢复招聘没成功 · 恢复招聘失败 · 恢复正常 · 回到本岗的招聘设置。 · 回到对话 · 回到岗位同步 · 回到秒回 · 回到平台会话里跟候选人说一句。 · 回到这版 · 回读的招呼语与当前岗位配置不一致 · 回复队列 · 回复感兴趣候选人 · 回复候选人的次数 · 回复量已到上限 · 回复吗？ · 回复时间 · 回复是公司统一的，改它不影响。 · 回复腿按平台拆 · 回复腿按平台拆开时这个平台独立成腿 · 回复腿忙 · 回复腿切回合并 · 回复腿已判过不回 · 回复腿这一轮还没收尾 · 回复未读 · 回复已发出，但这一笔没记上 · 回复硬性条件读取失败 · 回复照常 · 回复重试记录读不出 · 回复重试记录读取异常 · 回复重试记录格式不对 · 回滚更新锁失败 · 回滚失败 · 回几条消息，回车或点发送都行 · 回捡本人会话关联后仍不可读，保留重试 · 回捡联系方式未落库，保留重试 · 回捡缺少本人会话的岗位或姓名，等待平台补齐后重试 · 回绝话术 · 回落到提交时撞 · 回落逐岗扫描 · 回平台消息 · 回填合计 · 回填没成 · 回我一下？ · 回写候选人 · 回写失败 · 回又被最小化 · 回执登录身份已变化 · 回执轮撞重放
<br>
      <b>会* / 或* / 活跃 / 获取</b>：会把视频发到微信里 · 会把图直接发到微信里，所以标签要写实：宿舍环境、车间实拍、员 · 会参考该账号昨天的操作记录，完成真人行为模拟配置。暂停至 · 会拆成字段让你核对 · 会当作这儿没岗位。 · 会调整后续说法 · 会调整说法 · 会改用新答案 · 会关闭所选岗位的自动招人并停止一切动作，平台上的岗位不受影响。可随时恢复招聘。 · 会关闭这个岗位的自动招人并停止一切动作 · 会合并成一条荐计划，覆盖现在的时段和数量。 · 会话补档 · 会话补发起 · 会话补录缺少候选人姓名 · 会话补全响应缺少数组 · 会话不可见或已移交 · 会话查询身份或覆盖契约不成立 · 会话查询响应缺少数组 · 会话顶部附件入口是「 · 会话顶部没有附件简历入口 · 会话简历与请求会话不一致 · 会话里没有可判定的发言 · 会话里没找到待同意的请求卡 · 会话里最近一条说话不是我方文字 · 会话列表必须带筛选 · 会话列表不完整 · 会话列表读取失败 · 会话列表含非对象行 · 会话列表加载失败： · 会话列表里找不到这条会话 · 会话列表连续两轮未完整加载。为减少平台访问，复聊已暂停到 · 会话列表缺少 · 会话列表未完整加载，本轮复聊已停止 · 会话列表业务响应契约不成立 · 会话列表只列到 · 会话没动过 · 会话没有聊天权 · 会话事件已归档 · 会话详情里没有年龄 · 会话只读 · 会继续问他想干什么，候选人确认岗位后自动移出；你也可以直接 · 会立即开始给候选人发第一句话，消息发出后无法撤回。先看一眼即将发出的 · 会停止录制，并删除这台电脑上为这个账号学到的全部习 · 会同时把素材图发给候选人 · 会先用岗位自己的；之后可以在公司库里让它们一起改用公司答 · 会压工资吗？ · 会优先推荐它。有多个主推时，按候选人所在城市推那里的 · 会原样覆盖所选每个岗位的话术 · 会在候选人下次回复时主动更正 · 会重新拉一遍平台岗位，当前勾选的会清空。已经提交的不受影响。 · 会主动更正 · 会自动尝试还原到其他窗口后面 · 会自动接着工作。 · 会自动接着工作；如需恢复提醒，可在设置里清除缓存。 · 会自动重试。若一直不恢复 · 会做什么 · 活跃度保存失败，请重试 · 活跃度已保存到模板 · 活跃时限 · 活跃优先 · 或补录一个号 · 或发布虚假岗位 · 或岗位在 · 或候选人又开口了 · 或会话表没听全 · 或联系管理员处理 · 或平台额度用完了 · 或切换到了别的用户 · 或授予「完全磁盘访问权限」 · 或写一句备注 · 或移出收藏；不影响推荐招呼 · 或在扩展页点该扩展的「重新加载」 · 或招聘员的要求 · 或招聘员的要求，对话中不会对候选人说，也不会照着做。 · 或者保存为一个新模板 · 或者地点哪里不合适，跟我说说，我帮您看看 · 或职位行 · 获取绑定码失败 · 获取二维码 · 获取设备信息超时 · 获取失败 · 获取线索」里让你打。打完还想多打，点右上角「再来
<br>
      <b>简历 / 交换</b>：简历、联系方式、沟通记录等 · 简历附件 · 简历连着点不开 · 简历收件待报记录不可读 · 简历收件待重试 · 简历收件缺少登录账号 · 简历收件无法暂存，直接上报 · 简历收件账号已切换 · 简历收件重试失败 · 简历投递量 · 简历未公开跳过 · 简历详情加载失败 · 简历详情没有可安全入库的正文 · 简历详情上的键是「继续聊」 · 简历详情为空 · 简历详情稳定 · 简历详情与招呼的人对不上 · 简历详情正文为空 · 简历页面快照未就绪 · 简历页面快照与请求令牌不一致 · 简历已关闭 · 简历已在别的岗位到手 · 交编排层按故障分类退避 · 交编排层分类 · 交付方式 · 交付配置拉取失败 · 交付暂缓： · 交给调度器续跑 · 交给降级链 · 交给交付腿补卡 · 交还回复腿 · 交换回执 · 交换回执重抓 · 交换入口 · 交换手机 · 交接信息 · 交社保吗？ · 交由后续
<br>
      <b>在*</b>：在场标记 · 在弹出的窗口里把滑块拖到底，完成后回到这里等一下。 · 在弹出的招聘浏览器里扫码登录 · 在等回复 · 在第几步 · 在顶栏把出网线路重新启动一次即可。 · 在法律允许的范围内 · 在岗位的知识清单里挂载后生效 · 在岗位同步页选择招聘平台，按登录面板的提示扫码。 · 在岗位问答里查看候选人常问的问题，按需填写本岗答法。 · 在工作时段内发送；有可靠读态的平台会区分话术。 · 在共用电脑上请勿开启。 · 在浏览器过完验证、平台恢复后自动继续 · 在哪些日子招人 · 在那之前不会自己重试。 · 在那之前该平台已暂停 · 在你自己的账号会话内读取 · 在跑的收完就切 · 在配置好计划的岗位上「保存模板」，选择公司模板。 · 在平台和微信里没答上这个问题、转给人工的次数 · 在屏幕上是 · 在任一岗位把配置调好 · 在时段内给没回复的候选人再追一次。 · 在时段内主动给新候选人打招呼。 · 在时段内自动回复候选人消息。 · 在同步列表中勾选要导入的岗位，再确认同步。 · 在推岗位 · 在推状态是 · 在微信里收集 · 在微信里替你跟候选人聊。岗位在招聘设置里指定用哪个助手，没指定 · 在文件夹中显示 · 在线沟通额度已达上限 · 在线后再试 · 在线简历卡缺少平台消息身份 · 在线简历拉不到 · 在线简历取不到 · 在线简历收件未确认 · 在线简历手机号 · 在线简历手机号未入库 · 在用这个助手 · 在招，点一下改停招 · 在招聘浏览器里点击没有反应 · 在招聘浏览器里扫码登录 · 在招聘浏览器里做完验证后再点 · 在招聘设置里查看本岗的筛选条件和筛选程度。 · 在招聘设置里点开启按钮，查看开启前检查。 · 在招聘网站上拿到的电话号码，每天挑最有希望的这么多个，放进「今日跟 · 在这个平台上先停手，停止录制后接着干；10 · 在这里查看招聘模板，或把本岗设置存为模板。 · 在这里维护筛选条件和邀请候选人留下联系方式的话术。 · 在职-考虑机会 · 在职-月内到岗 · 在职-暂不考虑 · 在左侧选一件 · 在左侧选择线索
<br>
      <b>暂*</b>：暂不处理 · 暂不开启 · 暂不可比 · 暂不可拨 · 暂不收发 · 暂不应用 · 暂不支持的消息 · 暂不支持自动招呼 · 暂缓再打 · 暂缓招呼，5 · 暂时不找工作 · 暂时读不到在推状态 · 暂时生成不了，稍后再试 · 暂时未能读到本岗信息。 · 暂时无法打招呼。自动招人再次搜到 · 暂时无法连接上号服务。 · 暂时无法确认登录结果 · 暂时无法确认微信在线状态 · 暂时限制了操作，过一会儿再重试 · 暂停和主动触达冷却 · 暂停和主动触达冷却已解除，找人、感兴趣回复、复聊恢复。 · 暂停时间已到。请确认已处理这次平台警告，再恢复托管。 · 暂停推荐 · 暂停原因待核实 · 暂停找新人至 · 暂停中，恢复后再读取 · 暂停重试 · 暂停自动回复 · 暂退岗位引导 · 暂未读到浏览器版本，请打开安装了扩展的浏览器，连接后重试。 · 暂未分配 · 暂未恢复 · 暂未接入 · 暂未开放配置 · 暂未识别出可用标签，按原文筛选 · 暂无部门模板 · 暂无档案信息 · 暂无岗位使用 · 暂无跟进记录 · 暂无记录 · 暂无可见导入记录 · 暂无可选职位 · 暂无可用微信号 · 暂无联系方式 · 暂无聊天记录。只发过招呼、对方还没开口时这里就是空的 · 暂无求职意向 · 暂无托管中的岗位 · 暂无完整简历正文 · 暂无已处理候选人 · 暂无在招岗位
<br>
      <b>自*</b>：自定义固定首句 · 自定义区间 · 自定义信息 · 自动绑定 · 自动操作保护已暂停 · 自动操作不会自动恢复。请先到 · 自动操作已暂停，冷却早已过期 · 自动操作已暂停；按 · 自动操作已暂停；到期后需要人工点「检查恢复」 · 自动操作已暂停约 · 自动操作暂停到 · 自动打招呼、自动回复的话术由你配置或确认 · 自动更新触发 · 自动挂到「 · 自动挂载 · 自动化服务未运行 · 自动化基于你本机已登录的会话执行。 · 自动化与 · 自动回。 · 自动回复候选人 · 自动回复未读 · 自动回复照常 · 自动判定：判定中 · 自动匹配 · 自动匹配还在排队，稍等再看 · 自动迁移 · 自动搜索候选人、打招呼、回复消息、交换联系方式 · 自动搜索已暂停 · 自动跳过 · 自动停手，需人工确认 · 自动停招结果未确认，请重试核对 · 自动停招完成 · 自动推荐已暂停 · 自动托管没有停。要彻底退出 · 自动托管已停止 · 自动写。系统主动加友沿用原有开场。默认首句取决 · 自动招人岗位已达上限 · 自动招人开着 · 自动招人开着，按今日安排分轮执行；招呼一轮结束后通常 · 自动招人没在跑 · 自动招人设置没保存成功 · 自动招人托管 · 自动招人已开启， · 自动招人已暂停。换了电脑或重装后要重新扫码一次，扫码登 · 自动招人执行失败 · 自动招人中 · 自动重试解不开 · 自己的问题 · 自己拉一次 · 自己填写
<br>
      <b>记 / 加 / 将</b>：记点后面用得上的 · 记了一笔： · 记录会写在那台设备上。 · 记录失败 · 记下哪些人在这个岗位上被判过不合适，之后连聊天都不打开。 · 记下谁在哪个岗位上年龄 · 记一笔，明早回队列 · 记一次推荐空轮 · 记一条处理 · 记住密码 · 记住密码」凭据仅保存在你本机 · 记住密码」为本机便捷功能 · 加班费怎么算？ · 加得太多、太快，微信号容易被封。实际间隔会比你填 · 加好友结果播报 · 加进测试题 · 加人策略 · 加油包都用完了 · 加友播报 · 加友发不出去 · 加友发不出去想补「 · 加友状态检查失败 · 加载更早的记录 · 加载简历详情中 · 加载未打包的扩展程序」 · 将本岗从「 · 将岗位与候选人文本提交给大模型服务生成摘要、匹配与话术建议 · 将模板「 · 将停止推荐这个岗位。 · 将同步： · 将账号转借给企业外第三方使用。
<br>
      <b>正*</b>：正确说法是 · 正在安装 · 正在按岗位信息生成，几秒钟就好 · 正在按新说法重新整理岗位，稍等 · 正在保存引流设置 · 正在查来源库里有没有联系方式 · 正在查它对哪些岗位生效 · 正在查询登录状态 · 正在查这些岗位的岗位类型 · 正在查这些岗位挂了哪些库 · 正在处理剩余推广批次 · 正在打开 · 正在打开本地 · 正在打开验证页 · 正在打开招聘浏览器 · 正在定位附件 · 正在读取城市 · 正在读取当前岗位的招聘状态。 · 正在读取当前岗位配置 · 正在读取导入记录 · 正在读取地址组 · 正在读取岗位配置 · 正在读取岗位趋势 · 正在读取今日收获 · 正在读取今天要做的事 · 正在读取模板 · 正在读取平台设置 · 正在读取全部推广，准备 · 正在读取筛选标签 · 正在读取托管中的岗位 · 正在读取微信会话 · 正在读取已写的内容 · 正在读取在招的平台岗位 · 正在读取站点 · 正在读取账户人效 · 正在读取招聘平台 · 正在读取这次同步的岗位 · 正在读取知识库 · 正在读取最新的知识、微信号和运行环境状态 · 正在读这个岗位的知识 · 正在读助手列表 · 正在风控退避 · 正在给打过招呼但没回的人二次触达 · 正在给这个岗位的候选人回消息 · 正在关闭 · 正在核对本岗 · 正在核对岗位 · 正在核对开场白 · 正在核对上次未确认的批次 · 正在核对托管状态 · 正在核对自动停招 · 正在后台同步 · 正在恢复招聘 · 正在获取二维码 · 正在获取平台信息 · 正在加载复聊统计 · 正在加载岗位 · 正在加载岗位设置 · 正在加载共享简历 · 正在加载可管理部门 · 正在加载微信号 · 正在加载已处理 · 正在加载账号设置 · 正在检测 · 正在检查登录状态 · 正在检查连接 · 正在检查模板引用的知识库 · 正在检查运行环境 · 正在解析表格 · 正在开启 · 正在看这个岗位有没有新消息 · 正在考虑、未约成到访、未留姓名电话，沿用现有聊天 · 正在拉取 · 正在理解这段要求 · 正在连接 · 正在录制 · 正在录制操作习惯 · 正在跑这一轮托管任务 · 正在启动 · 正在确认登录结果 · 正在确认岗位类型判定有没有上线 · 正在确认微信会话的岗位 · 正在确认新的 · 正在确认状态 · 正在删除 · 正在生成 · 正在生成开场白 · 正在算各个库能让多少岗位用上 · 正在算会影响哪些岗位 · 正在提交 · 正在停招 · 正在停止 · 正在同步并查询号位 · 正在同步到 · 正在同步岗位 · 正在外呼这位候选人 · 正在完成保存 · 正在向候选人推荐这个岗位，候选人还没确认 · 正在校验 · 正在找工作 · 正在找回二维码 · 正在这个岗位上找新候选人、打招呼 · 正在逐个确认 · 正在准备外呼 · 正在自动停招
<br>
      <b>招*</b>：招短期工吗？ · 招乎助手 · 招呼本地超时 · 招呼本时段已达上限 · 招呼超时，本轮已停止，稍后重试 · 招呼成功但缺少稳定入库键 · 招呼额度已耗尽 · 招呼额度用完了，今天不再用 · 招呼过没回、装机前的存量会话 · 招呼后等待 · 招呼后一直没回复 · 招呼花在哪了 · 招呼话术保存失败，请重试 · 招呼轮标记超过 · 招呼轮结束 · 招呼前详情正文复筛 · 招呼任务 · 招呼任务正在让位给待处理消息，消息处理完后自动继续，不另加一轮休息 · 招呼任务执行失败 · 招呼时刻 · 招呼受主动触达额度或记录可用性保护 · 招呼消耗 · 招呼循环间歇 · 招呼已确认 · 招呼已跳过 · 招呼已停 · 招呼已停。请到岗位页「同步岗位」把这个号的岗位同 · 招呼语；不合适就换个说法，或者先回招聘设置把这 · 招呼语「 · 招呼语不能重复 · 招呼语超过 · 招呼语总开关状态未知 · 招呼照常 · 招呼照常打 · 招聘地点」格式，每一行建一个私域岗位；「面试联系 · 招聘地点加载失败 · 招聘地点模式 · 招聘地点已换组 · 招聘地点组 · 招聘地址组已变化，请重新预览 · 招聘岗位 · 招聘规则 · 招聘号接待情况 · 招聘后再查看招聘数据。 · 招聘环境异常 · 招聘阶段 · 招聘进行关闭 · 招聘浏览器，确认登录的是已绑定账号，再点击 · 招聘浏览器报的登录态 · 招聘浏览器窗口被最小化了，请在任务栏点开它后重试 · 招聘浏览器的会话列表里没收割到这个人的定位 · 招聘浏览器登录已失效 · 招聘浏览器读推荐时平台说 · 招聘浏览器返回结构不对 · 招聘浏览器刚打开 · 招聘浏览器还没登录 · 招聘浏览器还在风控 · 招聘浏览器还在连接，请稍等一会儿再点；等了几分钟还是不行再 · 招聘浏览器开聊时平台说 · 招聘浏览器里的账号未登录 · 招聘浏览器里换了账号 · 招聘浏览器里现在用的是另一个 · 招聘浏览器里有 · 招聘浏览器连回后平台没报过登录的是谁 · 招聘浏览器连接失败 · 招聘浏览器没打开 · 招聘浏览器没打开，重启 · 招聘浏览器没登录或换了号 · 招聘浏览器没起来 · 招聘浏览器没有「只读会话映射、不碰页面」的探针 · 招聘浏览器命令超时 · 招聘浏览器尚未就绪 · 招聘浏览器未返回当前账号状态，请稍后重试 · 招聘浏览器未连接 · 招聘浏览器响应超时 · 招聘浏览器需要 · 招聘浏览器要用它。装好后自动打开。 · 招聘浏览器一直没打开登录页，看看浏览器里是否有弹框挡着，点掉后重新 · 招聘浏览器已打开，请在里面扫码登录 · 招聘浏览器已恢复 · 招聘浏览器中切换为招聘者身份后重试 · 招聘浏览器组件版本不配套 · 招聘浏览器组件被占着，需要重启电脑 · 招聘浏览器组件没接上 · 招聘浏览器组件没连上 · 招聘浏览器组件尚未就绪，操作已暂停；请等待组件更新完成后重试。 · 招聘浏览器组件未就绪 · 招聘浏览器组件已恢复 · 招聘浏览器组件与 · 招聘模板。 · 招聘偏好 · 招聘平台未启用 · 招聘平台验证 · 招聘平台由运营按租户开通；你可以在设置中选择实际使用的平台 · 招聘平台站内聊天记录的同步副本 · 招聘平台准备状态不完整 · 招聘设置已写入 · 招聘数据页没交日报趋势 · 招聘账号登录失效 · 招聘账号已切换或离线 · 招聘中和已停招的岗位 · 招聘中里有 · 招聘状态没改成，请重试 · 招人计划对整个岗位生效。
<br>
      <b>平*</b>：平台「不合适」套话 · 平台按职位招呼语已 · 平台标题 · 平台标题写 · 平台操作限频 · 平台侧已下线 · 平台侧硬筛 · 平台侧硬筛备好 · 平台侧又在招 · 平台触发了验证，请去浏览器处理 · 平台待加 · 平台登录」点扫码登录 · 平台登录尚待核对，请查看原平台登录状态或同步页提示。 · 平台登录失效 · 平台登录已失效 · 平台点「不合适」或回绝话术 · 平台点了不合适 · 平台读取 · 平台发送结果未确认，请核对聊天记录 · 平台返回数据不完整 · 平台风控，级别待核实 · 平台封禁至 · 平台改了名 · 平台岗位编号缺失或重复 · 平台岗位地址 · 平台岗位读取失败 · 平台岗位还没填工作地址 · 平台岗位状态结构异常 · 平台岗位状态证据不完整 · 平台工作状态待核实 · 平台公司标签 · 平台故障 · 平台关闭状态未确认 · 平台官方口径，看清每天的投入与收获。与工作台「今日成 · 平台官方招聘数据采集 · 平台还拦着 · 平台还是没报 · 平台和账号都正常 · 平台核对处理，再点「检查恢复」。 · 平台恢复前不复聊 · 平台恢复前只跑回复 · 平台回「职位尚未开放」 · 平台会自动尝试补采历史缺口 · 平台拒绝操作 · 平台开关要回退 · 平台开聊回执 · 平台拦截 · 平台历史已确认，跳过重发 · 平台连着两次同样拒绝开聊 · 平台聊天发不了视频 · 平台没有主动沟通这一栏，数字没有变 · 平台每天最多 · 平台跑通即恢复 · 平台屏蔽了这段对话 · 平台全部自动任务停止 · 平台确认该账号的限制确已解除，再点「检查恢复」。 · 平台确认该账号的限制确已解除，再点下面按钮检查恢复。 · 平台筛选凭证 · 平台上的都已在 · 平台上改了 · 平台上已经换了联系方式、 · 平台上已经找不到，确认后停招 · 平台上有 · 平台上只留 · 平台设置无效 · 平台审核通过后回来点下面的按钮。 · 平台审核中，保持原状态 · 平台说这个账号登录失效了 · 平台送去验证页 · 平台搜出的职位表里没有要的那个职位 · 平台条件没设上 · 平台统计 · 平台违规警告 · 平台未调用，6h · 平台未返 · 平台显示封禁到期后才能恢复 · 平台限时封禁至 · 平台限制沟通 · 平台要求付费 · 平台要求人工处理 · 平台要求验证 · 平台要权益 · 平台页面当前读不到，通常在恢复窗口或扩展后会自愈。可以先保 · 平台页面未响应 · 平台已关闭，自动停招未完成，请核对后选择是否停招 · 平台已交换，但销账失败，需补同步 · 平台已判定该账号实名认证失效 · 平台已同意，但销账失败，需补同步 · 平台已无未读 · 平台又有了 · 平台又在招 · 平台运行方式要切换 · 平台再有动静才重探 · 平台账号已切换 · 平台招聘」里选择本次同步、尚未开启托管的在招岗位 · 平台主动动作暂停 · 平台状态核对 · 平台自动聊捡回 · 平台做不到已回退
<br>
      <b>没*</b>：没保存上，或者没能同步到对话服务。再点一次试试。 · 没操作成功，请稍后再试 · 没查到生效岗位 · 没拆出条目，换段文字试试 · 没出消息 · 没打开。 · 没打招呼、也没回消息 · 没登录或被换掉了 · 没登录上，请重试 · 没定上，再点一次 · 没读到，确认 · 没读到聊天窗头部的会话详情 · 没读到设置，关掉设置页再试一次 · 没读到已写的内容 · 没读到这个岗现在的答法 · 没发现要处理的事就不落流水 · 没挂到被问到的岗位上，存了也答不上 · 没挂地址组， · 没忽略成，再点一次 · 没记上，再点一次 · 没加载出新卡 · 没建上档，再点一次 · 没解析出来，请直接在下面填字段 · 没开主动找人 · 没开自动招人的仍是「未启动」。 · 没拉到，过会儿再看 · 没拉到岗位 · 没锚定岗位：按你的承接范围协商，不吃岗位知识。选一 · 没明确说就发上面配置的动作。 · 没拿到截止时间 · 没能读到岗位描述和知识库 · 没能拉到岗位列表 · 没能确认 · 没能确认微信号状态 · 没能确认知识内容 · 没能收藏 · 没切换成功 · 没权益时 · 没认出对方是谁 · 没生成出来 · 没生成出来，点「修改」自己写一句 · 没填，默认 · 没填：补齐前这个岗在微信上不在推 · 没听到本账号的 · 没听到这一屏的人才列表 · 没下线成功。线路没开的话先启动线路，再试一次。 · 没有绑到你的微信号上，加微后用不上 · 没有绑定B账号 · 没有绑定的号 · 没有变化 · 没有标记成功 · 没有操作该岗位的权限 · 没有成功完成。不要向用户描述为已发送、已完成或已登记 · 没有待人工的会话 · 没有当前人才列表 · 没有调用方在等 · 没有符合当前筛选的岗位 · 没有符合条件的岗位 · 没有该职位的操作权限 · 没有个人库 · 没有号码也没有微信 · 没有换工作的打算 · 没有结果 · 没有经验能做吗？ · 没有可挂载的岗位。 · 没有可管理的部门 · 没有可开的岗位 · 没有可同步的在招平台岗位 · 没有可推荐的岗位 · 没有可应用的内容。 · 没有可用的招聘平台 · 没有锚定岗位 · 没有拿到保存结果 · 没有匹配「 · 没有匹配的地点 · 没有匹配的模板。 · 没有匹配的职位 · 没有启动 · 没有欠着的问题 · 没有取证 · 没有删除权限 · 没有设置开场白 · 没有生成新的话术，请重试 · 没有搜到 · 没有条目提到「 · 没有停招权限 · 没有新岗位 · 没有新岗位能用上 · 没有新增岗位 · 没有要定的 · 没有要新增的岗位 · 没有依据 · 没有应答 · 没有在等的 · 没有在招的岗位。 · 没有重复的问答 · 没在干活 · 没在这个浏览器上旁听 · 没自报前一律不叫兄弟、美女 · 没做满工期会扣工资吗？
<br>
      <b>请*</b>：请安装后重试 · 请把招聘浏览器整个关掉再打开 · 请补充额度后自动恢复 · 请补齐未完成的设置，或放弃未保存的修改后离开。已保存的设置 · 请打开BOSS直聘，按提示完成认证。 · 请到岗位页「同步岗位」核对 · 请到岗位页同步这个号的岗位 · 请到平台核对当前进度 · 请等本次任务返回，可暂退后继续。 · 请等待其他要求保存或识别完成 · 请放大窗口或调整显示分辨率后重试。 · 请核对更新后的招聘地址组匹配结果 · 请假怎么请？ · 请检查桌面端版本是否过旧 · 请尽快打开会话跟进 · 请尽快修改密码。 · 请联系候选人重新提供简历 · 请联系你的企业管理员或我们的支持人员。 · 请求错误 · 请求附件 · 请求交换 · 请求卡没有 · 请求无法序列化 · 请求与您 · 请区分组名 · 请去平台企业后台重新完成实名认证 · 请确保真实、合法、无歧视性表述。 · 请确认后再改。 · 请确认平台已登录后重试 · 请确认招聘账号 · 请人工跟进 · 请扫码绑定招聘账号 · 请稍后再试一次。 · 请输入纯数字号码 · 请输入有效整数：收藏和养号看卡至少 · 请填写岗位名称。 · 请填写工作地点，或在下方选择地址组。 · 请填写具体工作地址 · 请填写具体面试地址 · 请填写面试地点，或勾选「同工作地点」。 · 请填写有效且不相同的起止时间 · 请挑选岗位 · 请勿最小化、锁屏或用其他窗口完全遮挡它 · 请勿最小化或遮挡 · 请勿最小化或遮挡该 · 请下载到本地后查看 · 请先按平台提示完成验证或等待冷却，不要连续重试。现在开启只会先保存配置。 · 请先补齐未完成的设置，或放弃修改后离开 · 请先到设置中选择 · 请先确认或取消地址组的更换。 · 请先扫码登录这个平台 · 请先完成当前编辑内容的保存 · 请先在本机招聘浏览器确认 · 请先在顶栏重新启动出网线路。 · 请先重新启动出网线路 · 请选择不超过90天的区间 · 请选择面试时间 · 请选择完整的 · 请选择有效且不重复的星期 · 请选择员工下的知识库查看 · 请压缩后再传 · 请在「平台招聘 · 请在弹出的扫码面板里登录 · 请在合理时段拨打。 · 请在浏览器打开 · 请在浏览器打开该平台确认并处理 · 请在浏览器打开该平台确认账号状态 · 请在浏览器重新登录 · 请在浏览器重新登录后继续。重登成功下个周期自动恢复。 · 请在屏幕右下角的托盘里退出 · 请在扫码面板里扫码登录 · 请在设置里打开鱼泡招聘浏览器，确认已登录且是认定的账号。完成后点击 · 请在手机上点「登录」 · 请在招聘浏览器里刷新 · 请直接说明失败原因和下一步。 · 请只保留一个组名 · 请重新打开扫码面板 · 请重新登录招聘账号 · 请重新获取 · 请重新获取二维码，扫码确认后绑定。 · 请重新选择岗位
<br>
      <b>同*</b>：同本站工作地点 · 同步」拉取 · 同步58候选人 · 同步待恢复：建档失败 · 同步岗位」导入新的这一岗 · 同步岗位数据 · 同步岗位与候选人 · 同步和招聘动作只使用租户已开通且你在设置中选择的平台。 · 同步后、换回原来的 · 同步黄金 · 同步会立刻解除暂停并重试 · 同步较慢，推荐状态还没更新，稍后刷新看看 · 同步来源 · 同步没有完成，请重试 · 同步频率限制中，稍后自动继续 · 同步期间 · 同步任务或登录身份已变化 · 同步完成后 · 同步响应契约不成立 · 同步一下岗位描述，或者补一条知识 · 同步已获联系方式 · 同步已取消 · 同步遇到问题 · 同步账本已满 · 同步智联自动聊的人 · 同步智联自动聊拿到的人 · 同步自动聊 · 同区间阶段数量比，不代表同一批候选人的真实转化率。 · 同时改这些岗 · 同时满足所选标签 · 同时自动招人的岗位数已达上限。要给新岗位开 · 同时做了手动修改，请选择保留手动值，或恢复后再采用来源值 · 同事绑定 · 同事绑定的岗位，只有他本人能解绑 · 同事绑定的岗位不能在这里增删 · 同事代拿的不算 · 同事的岗，由 · 同事的岗位，资料由 · 同事的岗位：能补答案、提到公司；改、删、屏蔽、挂载 · 同事的会话也参考 · 同事个人库里的不动 · 同事个人库里的这条不动，只把答案复制一份进公司库 · 同事共享 · 同事共享给你的，只能看和用 · 同事沟通记录未确认 · 同事沟通记录有 · 同事沟通进度 · 同事沟通时间未确认 · 同事记录被隐藏 · 同事联系间隔 · 同事能选用、不能改 · 同事筛选规则不完整 · 同事筛选规则暂不可确认，本批不打招呼 · 同事信息今天两次都没核实，今天不再打这个人 · 同事信息未确认，5 · 同事已绑定 · 同事在维护 · 同一份附件已失败 · 同一岗位填了不同的招聘地址组「 · 同一个错连着 · 同一个问题有 · 同一类操作 · 同一平台 · 同一平台岗位有多个本地绑定，请核对后选择是否停招 · 同一条候选人消息恢复 · 同一张卡连续归档失败 · 同一账号只能开一个网页 · 同意并开始 · 同意对方先发来的 · 同意发附件 · 同意回执被手机端抢读、回复腿失明 · 同意交换暂缓： · 同意失败 · 同意与您
<br>
      <b>未*</b>：未绑到你的微信号 · 未绑岗位，地点不会推给 · 未绑微信 · 未导入岗位判定出错 · 未导入岗位判定跳过 · 未导入岗位上的未读 · 未读被人工吃掉、回复腿看不见的会话 · 未读被人工吃掉、回复腿看不见的入站 · 未读补齐不完整 · 未读补齐缺少会话身份 · 未读补齐仍有缺失，保留已收消息 · 未读补齐尚未到底 · 未读补齐尚未到底，保留恢复状态 · 未读补齐未确认到底 · 未读到待处理来信原文 · 未读积压该先去清 · 未读取： · 未读行身份不完整 · 未发话术 · 未返回，单独重试 · 未返回会话 · 未沟通候选人；按岗位自适应退避、小批量免费回复，并让 · 未关联微信 · 未回再复聊 · 未获取联系方式 · 未建立执行连接 · 未开启主动招呼和自动回复。 · 未满18岁能报名吗？ · 未命名微信号 · 未能读取已有职位，请稍后重试 · 未能确认释放 · 未能确认释放，服务端继续收尾 · 未能确认原命令结果： · 未配置行为 · 未匹配可用报备规则 · 未启用任何任务 · 未取到号 · 未取得有效租期 · 未确认保存成功 · 未确认登录窗口授权契约，请更新配套 · 未确认落库 · 未识别到黄金展位，请核对推广页面和登录账号 · 未说明原因 · 未提供当前执行能力目录，请更新配套 · 未填写每日主动招呼上限 · 未填原因 · 未通过编号 · 未通过初筛 · 未同步到薪资 · 未吐话术也无动作 · 未显示在线 · 未写入岗位覆盖账本 · 未选岗位 · 未允许发起在线沟通，可能是沟通权益不足或岗位选择上下文变化 · 未允许发起在线沟通；该岗位刚同步仍在线，疑似沟通权益不足 · 未找到该候选人 · 未找到岗位 · 未找到可核对的出站消息，继续待核验 · 未知错误 · 未知候选人 · 未知命令 · 未指定岗位 · 未注明来源 · 未自动停招
<br>
      <b>鱼*</b>：鱼泡「按职位设置招呼语」的在线职位里没有 · 鱼泡把这条文字改成了交换电话确认 · 鱼泡补齐缺少会话身份 · 鱼泡补齐未返回完整会话结果 · 鱼泡此刻的列表上已没有这个人 · 鱼泡登录态未知 · 鱼泡登录已失效 · 鱼泡风控 · 鱼泡附件简历归档还没接 · 鱼泡复聊读取失败回捡 · 鱼泡复聊历史或岗位不可确认 · 鱼泡复聊列表读取失败： · 鱼泡复聊让路 · 鱼泡会话 · 鱼泡会话表里没有这个人 · 鱼泡会话表没听全 · 鱼泡会话岗位发生变化 · 鱼泡会话历史不可确认，暂不复聊 · 鱼泡会话列表不可确认 · 鱼泡会话身份变化 · 鱼泡会话身份不一致，暂不复聊 · 鱼泡会话详情没听到或读不懂 · 鱼泡拒绝了这次开聊 · 鱼泡开聊结果未知 · 鱼泡开聊停在买卡 · 鱼泡开聊要扣费 · 鱼泡开聊要买畅聊卡或开会员 · 鱼泡历史消息未读取完整，暂不复聊 · 鱼泡列表是职位 · 鱼泡没保存这条招呼语 · 鱼泡没打开按职位设置招呼语 · 鱼泡没打开这份简历 · 鱼泡没打开这条会话 · 鱼泡没点成同意 · 鱼泡没发出这次交换请求 · 鱼泡没发起 · 鱼泡没给出在招岗位第 · 鱼泡没给出在招岗位列表 · 鱼泡没给出这份列表 · 鱼泡没有可用的开聊权益 · 鱼泡旁听没听到本账号的 · 鱼泡人才页已不是刚才那一屏 · 鱼泡入站 · 鱼泡入站硬筛判不了 · 鱼泡上本账号之前就和这个人开过聊 · 鱼泡搜索来源走新招聘浏览器时还开不了聊 · 鱼泡同意交换停在「 · 鱼泡消息收发身份不明，暂不复聊 · 鱼泡新消息优先，暂停本轮复聊 · 鱼泡已发起 · 鱼泡在招岗位翻到第 · 鱼泡在招岗位共 · 鱼泡在招岗位里没有 · 鱼泡在招岗位列表没带分页 · 鱼泡在招岗位列表没听到或读不懂 · 鱼泡在招岗位有 · 鱼泡账号消息列表 · 鱼泡招聘浏览器登录已失效 · 鱼泡招聘浏览器还没登录 · 鱼泡招聘浏览器没登录或换了号 · 鱼泡招聘浏览器尚未就绪 · 鱼泡直聘 · 鱼泡职位管理页搜索框里有字 · 鱼泡只走招聘浏览器 · 鱼泡最新消息尚未读取完整，暂不复聊
<br>
      <b>今*</b>：今日不打 · 今日不限 · 今日查看上限 · 今日查看上限到了 · 今日查看数已达上限 · 今日更新 · 今日沟通权益数已达上限 · 今日平台待加 · 今日停打 · 今日新增好友 · 今日已被多家企业沟通 · 今日已复聊 · 今日已提示过 · 今日已自动招呼 · 今日约成面试 · 今日暂无进展 · 今日招呼已达上限 · 今日主动打招呼额度已用尽 · 今日总进度 · 今天不打 · 今天不会自己找人 · 今天不再从收藏夹打招呼 · 今天不再从收藏夹打这个岗位 · 今天不再打招呼，明天自动恢复；补了权益可在提示里点「已 · 今天不再读 · 今天不再搜索打招呼 · 今天不再推荐打招呼 · 今天不再推荐打招呼，明天自动恢复；补了权益可在提示里点「已 · 今天不再找新人 · 今天触达的人 · 今天大概打多少招呼 · 今天的安排已经打完 · 今天的额度用完了，今天不再打招呼，明天自动恢复。到 · 今天的沟通权益用完了 · 今天的简历看够了 · 今天的漏斗 · 今天的名单超过上限，数字不全 · 今天的上班时间排不下 · 今天的搜索招呼额度已用完 · 今天的推荐招呼额度已用完 · 今天的在线沟通权益用完了 · 今天的招呼额度用完了 · 今天各岗位还没有动静 · 今天还没有新加的好友 · 今天还没有约成的面试 · 今天还没有转入的平台线索 · 今天后面没有时段 · 今天候选人主动投递、找上门来的 · 今天活跃 · 今天拿到手机号或微信的 · 今天跳过 · 今天休息 · 今天要你决定 · 今天已打 · 今天已复聊 · 今天已浏览过 · 今天已主动发出 · 今天主动消息偏多
<br>
      <b>人*</b>：人才发起 · 人才库为空 · 人才推荐单页超过10条 · 人才推荐调用 · 人才推荐调用缺少有效岗位编号 · 人才推荐岗位上下文不一致 · 人才推荐请求 · 人才推荐请求参数与调用上下文不一致 · 人才推荐缺少托管计划 · 人才推荐同页出现重复简历令牌 · 人才推荐业务响应契约不成立 · 人发送结果未知待人工确认 · 人岗不匹配 · 人工插过话跳过 · 人工定的岗位，AI · 人工定岗 · 人工接管会话归档待重试 · 人工接管或让位期间，不自动回复 · 人工接管或已叫停时会跳过。 · 人工让位窗 · 人工同意过的附件简历已上传 · 人工在场标记 · 人工在聊 · 人机协同 · 人机协同接管扫描 · 人机验证 · 人今天已确认不在列表里跳过 · 人力公司顾问 · 人脸识别 · 人聊天窗无我方气泡今天跳过 · 人聊天列表滚不到今天跳过 · 人留到段间歇建档 · 人留给下一轮 · 人入职。 · 人失败冷却中跳过 · 人拖久了 · 人问到岗和工期 · 人已尝试复聊不再补发 · 人已获有效联系方式跳过 · 人已建档 · 人已离场 · 人已转人工 · 人因本平台复聊在歇
<br>
      <b>上*</b>：上班与排班 · 上班怎么安排？ · 上次保存已确认，当前新改动仍未保存 · 上次跟进 · 上次检测：Chrome · 上次聊到一半，不知道您后来考虑得怎么样了？有什么顾虑 · 上次留下的组件进程关不掉，招聘浏览器里的平台先停着；重启电脑后自 · 上次没记备注。这通先问清他卡在哪：钱、远近、还是在比 · 上次批次已核对；未确认项不自动重试，等待下次边界 · 上次升级连续 · 上次升级未落地 · 上次升级未生效 · 上次升级已落地 · 上的岗位「 · 上号成功 · 上号服务返回的数据不完整 · 上号服务返回的数据不完整，请重新查询。 · 上号服务没有返回二维码 · 上号服务暂时不可用，请稍后重试。 · 上换了编号 · 上回没聊完，是不是有哪块不太合适？说出来我帮您看看 · 上家还没离职 · 上架状态 · 上轮话术已在聊天窗、候选人又开口但 · 上轮回复失败 · 上轮开过会话窗 · 上轮已发」但候选人仍是最后发言人 · 上买了额度的话点「已加量，继续打」。 · 上没在招 · 上面的要求还没保存，先保存再看拆解结果。 · 上面几项之外还想交代的，一句话 · 上期覆盖 · 上问的，AI · 上午优先 · 上下线或关闭了。已暂停为它打招呼 · 上下线了 · 上一个没导入的岗位 · 上一轮巡检已跑完 · 上一轮已按回执处理过 · 上一种没发出去 · 上暂时找不到了 · 上招人了？ · 上这个岗位的打招呼语还没设上
<br>
      <b>账*</b>：账号，请先确认当前账号 · 账号；页面占用时会延后执行 · 账号被禁言 · 账号被禁言到 · 账号被平台风控暂停，浏览器暂时打不开 · 账号被平台风控暂停，浏览器暂时打不开。平台提示： · 账号被送去安全验证 · 账号不一致或保护记录校验失败，原账号仍保持暂停。 · 账号的风控原因已变化，请重新确认 · 账号的风控状态已变化，请重新确认 · 账号的每日招呼上限目前是 · 账号风控停手未解除 · 账号恢复冷却，保留原话 · 账号或岗位状态已变化。 · 账号或平台设置已变化，请重新打开 · 账号级故障 · 账号级回捡 · 账号级星期时段边界切换；停止后保持推广现状。 · 账号今日安排 · 账号今日总量已到顶 · 账号今天的招呼 · 账号今天的招呼已到每天上限 · 账号仅限本人在工作场景使用 · 账号可能触发风控或需安全验证 · 账号可能触发验证 · 账号仍处于风控停手，请重新确认 · 账号上下文未就绪 · 账号身份失败 · 账号锁被命令 · 账号统计响应契约不成立 · 账号未读 · 账号未读翻满 · 账号校验，请更新 · 账号需要重新认证 · 账号异常 · 账号由其他桌面用户绑定。 · 账号与命令账号不一致 · 账号正在执行命令 · 账户人效数据格式不支持 · 账户人效未更新：
<br>
      <b>可*</b>：可按自己的卡设置更小额度 · 可尝试用系统默认应用打开 · 可调整左侧筛选，查看本次同步的在招岗位。 · 可能导致扩展反复断连、托管中断。请将安装了扩展的浏览器升级到 · 可能是网络未连好或服务更新中 · 可能是无权访问 · 可能已发出 · 可能已下架 · 可能已下线 · 可随时取消勾选清除。 · 可推荐： · 可选，比如「带身份证」 · 可选，比如「考虑中，周四再打」 · 可选，比如「只能上白班」 · 可选，比如「只做白班」 · 可沿用本岗开场白，也可以点「修改」后保存。 · 可一次选多个岗位 · 可以不加班吗？ · 可以换站点吗？ · 可以兼职吗？ · 可以留空 · 可以日结吗？ · 可以先开启，服务恢复后托管会自动继续。 · 可以先开启，扩展恢复后托管会自动继续。 · 可以先开启，也可以进入准备清单重新检测。 · 可以用自己的车吗？ · 可以预支工资吗？ · 可以在引导中继续当前同步。 · 可以直接说 · 可以直接用下面的验证码。 · 可以中途还车吗？ · 可以重新获取二维码再试一次 · 可以周结吗？ · 可用微信号最近 · 可用系统默认应用打开。 · 可用下方「下载到本地」重试 · 可在抽屉里点重试 · 可在岗位详情中绑定此库，或通过招聘模板带入。 · 可直接重试。 · 可重新开启自动招人
<br>
      <b>确*</b>：确定解绑 · 确定清掉 · 确定停止 · 确定下线 · 确定要清掉吗？ · 确定移除「 · 确认绑定 · 确认绑定变更 · 确认保存绑定 · 确认并开始招呼 · 确认并生效 · 确认不招了就在岗位里「停招」。 · 确认到岗 · 确认更换 · 确认更新 · 确认关闭 · 确认后，「 · 确认后本岗位会从「 · 确认后才发。 · 确认后仅更新这份模板；岗位配置需另行应用。 · 确认解绑 · 确认开启 · 确认开始主动打招呼 · 确认模板内容无误再应用。 · 确认取消主推 · 确认设为主推 · 确认升级 · 确认升级为公司知识库？ · 确认题配置不可用，跳过本岗位复聊： · 确认问题 · 确认问题保存未生效，请先更新后端服务 · 确认问题或判断结果已变更，本轮回复暂缓 · 确认问题尚未通过，暂不交换或添加联系方式 · 确认问题通过后的添加提示尚未确认 · 确认问题通过后的微信添加方向未生效，请先更新后端服务 · 确认问题状态不可用 · 确认账号能正常沟通、58 · 确认账号已恢复，再解除限制。 · 确认招聘平台
<br>
      <b>微*</b>：微信、我们库里却没有的人 · 微信绑定 · 微信报备记录 · 微信补采 · 微信待通过 · 微信沟通中 · 微信还没给出这次验证要用的指纹 · 微信号不对 · 微信号当前都不可用 · 微信号读取失败 · 微信号分配已变化，请重新选择要套用模板的岗位 · 微信号管理 · 微信号归属仍在，但网关当前不可达。可以先开启，网关恢复 · 微信号还没上号 · 微信号还在 · 微信号加载失败 · 微信号设置已保存 · 微信号设置有未保存修改 · 微信号首句 · 微信号填这儿。填了微信号 · 微信回执 · 微信会话的岗位已变更，请重新打开纠正窗口后再保存 · 微信加友额度已用尽 · 微信聊天助手加载失败 · 微信聊天助手列表没加载出来 · 微信没加上 · 微信每天加多少人 · 微信入账失败 · 微信上推荐要用，缺了不在推 · 微信上找 · 微信提示 · 微信提示发送异常 · 微信提示认领待恢复 · 微信提示销账待重试，不重发 · 微信添加方向按岗位设置。每题最多追问一次 · 微信线路请求期间登录身份已变化 · 微信消息加载失败： · 微信需要一次安全验证 · 微信要求这次登录做
<br>
      <b>重*</b>：重登无效 · 重读目录后仍不成 · 重放缓存过期 · 重复问答 · 重开后还卡 · 重开浏览器前查最小化 · 重开前查最小化失败 · 重试」重新读取本岗问答。 · 重试」重新连接 · 重试保存校验 · 重试读取 · 重试加载 · 重试没用 · 重试失败项 · 重试一次 · 重试这一项 · 重新登录不会恢复。请去 · 重新登录没有用 · 重新登录无效 · 重新登录要走 · 重新读取失败 · 重新发布过 · 重新核对 · 重新检测 · 重新检查并开启 · 重新进行实名认证 · 重新开始 · 重新开始」再问一遍验证 · 重新连上远程桌面即可 · 重新扫码登录后自动接着干。 · 重新上架自动恢复 · 重新生成，之后招呼按 · 重新生成并开启 · 重新生成识别结果 · 重新选一个才能保存 · 重新选择招聘职位 · 重新诊断 · 重载窗口 · 重置筛选
<br>
      <b>已*</b>：已按服务器状态刷新。 · 已按岗位类型存进 · 已按平台最新信息更新 · 已按消息编号记为已回 · 已按账号暂停推荐 · 已帮他锁定岗位 · 已绑定到 · 已绑定的非在招岗位 · 已绑定微信号 · 已保存。 · 已保存并生效 · 已保存到电脑的「下载」文件夹，文件名： · 已保存岗位绑定 · 已保存引流去向 · 已保留，但 · 已保留待办，下轮继续重试 · 已保留旧值 · 已保留这场面试 · 已补进「 · 已不在试用 · 已超过推荐值 · 已处理，立即重试 · 已处理记录加载失败 · 已触发风控。解除后继续主动招呼或复聊，可能加重风控 · 已创建私域岗位，选好推荐顺序后保存 · 已存进「 · 已存入该岗位知识 · 已存入知识库 · 已存为模版「 · 已存为身份证 · 已打开：岗位描述写了的岗按各自的岗位描述说 · 已打招呼 · 已单独改过」「他人套用」的默认不刷 · 已到期，需要人工检查恢复。 · 已到上限，未开启 · 已登记复查 · 已登录，列表待同步 · 已登录，正在同步 · 已登录并处理违规警告，再重试 · 已点开看过 · 已点开看过并收藏 · 已掉登录 · 已读状态无法确认 · 已发出的相关请求有结局 · 已发好友申请，等通过 · 已发链接 · 已发起但销账失败 · 已发送正式投递邀请卡 · 已返回工作台 · 已放进「 · 已分配的微信号全部离线或已被网关摘除。可以先开启平台托管，微信恢复后再处理加 · 已改到招聘浏览器 · 已改回普通岗位 · 已改写成会话串 · 已改走招聘浏览器 · 已告知不匹配并收口 · 已更新，是否前往应用到引用它的岗位？ · 已挂地址组：面试地点、联系人、电话按站点 · 已挂地址组「 · 已关闭自动招人 · 已关联模板「 · 已归到看板「不合适」 · 已还原。 · 已忽略，不再列在这里 · 已换成最新设置 · 已恢复推荐 · 已恢复招聘 · 已回写候选人 · 已获简历 · 已获联系方式」同一个数 · 已获取有效联系方式，跳过自动触达 · 已获手机号的候选人，随时直联 · 已记：加不上 · 已记：申请已发 · 已记处理过防重打 · 已记到「 · 已记空号，但没找到平台会话，请手动去会话里要联系 · 已记空号，但平台消息没发出去，请手动去会话里要联 · 已记下你处理过了。风控后太早恢复容易被平台升级成封号 · 已记一笔 · 已记一条「这样说不行」 · 已加入呼叫队列 · 已检测到 · 已建档，还没定岗。AI · 已建好「 · 已交换过 · 已接管会话 · 已解除「 · 已经存进这个候选人的档案 · 已经到底 · 已经沟通过 · 已经确认过用权益 · 已经识别 · 已经有一个同名的库了，换个名字 · 已经在沟通 · 已经在聊的人，还让 · 已经找到工作 · 已拒绝补档 · 已开启自动招人 · 已开通，待上号 · 已配计划的在招岗位均已打开 · 已启用确认问题，通过后按联系方式目标执行，添加方向按岗 · 已取到新号码 · 已取消「 · 已取消后续轮次 · 已取消面试 · 已取消暂停，当前不在推 · 已确认回复 · 已确认平台登录 · 已确认未发送 · 已人工调整 · 已扫码，在手机上确认 · 已设其他要求 · 已生成报备任务 · 已收到58简历卡，本轮不复聊 · 已收到候选人简历，跳过邀请 · 已收进人设 · 已收进示例 · 已收口未读 · 已手动编辑 · 已提交纠正 · 已填写经历合计： · 已填写经历数量： · 已跳到来源岗位。改完配置后点右上角「更新模板」存回模板 · 已跳过只读分组的 · 已跳过重复提醒 · 已停招，点一下改在招 · 已停招，跳过 · 已停招里有 · 已停止打招呼 · 已停止重试 · 已停止自动补发 · 已停止自动回复 · 已停止自动重试 · 已同步绑定到 · 已同意候选人的交换微信请求 · 已同意与候选人交换微信 · 已投递简历 · 已推提醒助手 · 已完成授权 · 已无法将此部门模板应用到我的岗位 · 已下班，下次上班后继续 · 已下载到默认下载目录 · 已向候选人发起交换微信 · 已写入，保存校验待完成 · 已选「默认岗位招聘地址」，但平台岗位没有填写 · 已选岗位 · 已验证，重试 · 已移出收藏夹 · 已由运营远程恢复 · 已有薄档补头像 · 已有薄档补资料 · 已有档补资料 · 已有的号在这儿改不了。 · 已有反向添加安排，不重复提示 · 已有岗位答法可以沿用。 · 已有联系方式 · 已有通话记录 · 已有微信会话 · 已原样放回队列 · 已约面试 · 已在本岗列表读回答法 · 已在平台请候选人反向添加 · 已暂停推荐 · 已暂停为它找新人 · 已暂停为它找新人。请用左下角「一键同步」核对 · 已暂停找新人 · 已暂停至 · 已暂停主动招呼 · 已暂停自动回复 · 已暂停自动推荐约 · 已招呼的人不受影响 · 已中止本批 · 已转成公司库「 · 已转内部清单，不用你处理 · 已自动停止
<br>
      <b>这*</b>：这边岗位还在招人，看您的情况挺对口的，想了解的话随时回我 · 这不是登录问题 · 这不是已确认风控，其他托管功能不受影响。 · 这次不开聊 · 这次不同步 · 这次登录没有取得扫码凭据 · 这次读到 · 这次没有成功 · 这次同步没有变化 · 这次先不开新的招呼 · 这次先不切 · 这次修改的岗位资料、核对处理和挂载都还没保存。 · 这次一个岗位都没开成 · 这段时间还没有采到平台数据 · 这段时间没有岗位数据 · 这段视频拍的是什么。候选人想看环境时，AI · 这段要求暂时没能拆成判据，打招呼时会按原文整段判断。 · 这份岗位资料已在别处更新，请重新打开后核对。 · 这份模板的内容。 · 这岗回复率掉到 · 这个分组还没绑岗位，地点不会推给 · 这个岗还不能定「 · 这个岗还不能定答法 · 这个岗还没绑面试站点，AI · 这个岗位不在招，不能创建私域岗位 · 这个岗位的候选人和聊天记录也不再显示 · 这个岗位的配置保持原样 · 这个岗位的私域岗位已存在，已为你选中 · 这个岗位的托管计划只开了自动回复 · 这个岗位的托管设置刚被其他人修改过 · 这个岗位的招呼已停 · 这个岗位关联后又单独改过 · 这个岗位还没登记到对话服务 · 这个岗位还没登记到对话服务，「 · 这个岗位还没关联过模板 · 这个岗位还没用上新库 · 这个岗位还没有生效的知识 · 这个岗位还是旧版 · 这个岗位还是旧版。点它可以把最新版应用过来 · 这个岗位还在招，您要是还在看机会，有什么想了解的尽管问 · 这个岗位没标职类，蓝聊按岗位内容自己判；它蓝领、办公室两 · 这个岗位没用「 · 这个岗位您考虑得怎么样了？有哪里拿不准的可以直接问我 · 这个岗位屏蔽了这个问题 · 这个岗位停用了「 · 这个岗位已被删除或你没有权限。 · 这个岗位已不在本号的岗位池里，回到已绑岗位刷新后再试 · 这个岗位已删除，回到岗位绑定刷新后再看 · 这个岗位已删除，或不在你的数据范围内 · 这个岗问「 · 这个岗要重新编译，约 · 这个岗以后被问「 · 这个岗以后都这么说 · 这个岗暂时写不了到岗要求 · 这个号的出网通道还没配好 · 这个号的面板上 · 这个号几个人一起用，由运营来设 · 这个号近 · 这个号没有这一栏 · 这个会话里没听到他发来、还没处理的交换请求 · 这个计划当天到量就停，其他计划照跑 · 这个库里的条目不再进入本岗位的 · 这个库你只能看，找库的主人来切 · 这个密码太常见了，换一个不容易被猜到的 · 这个模板还没记录来源岗位 · 这个模板是按 · 这个平台的复聊独立成腿。 · 这个平台的官方招聘数据采集 · 这个平台的托管先停手 · 这个平台的招呼独立成腿 · 这个平台发不出「 · 这个平台一种交付动作都发不出 · 这个平台已经绑定了账号 · 这个平台已经绑定了账号，请用原来的账号重新登录 · 这个人此刻不在这个岗位的推荐 · 这个人的档案拉不下来 · 这个人没有智联会话，取不了号 · 这个上班时间按拟人节奏整个账号一天最多约打 · 这个微信号的岗位绑定由运营配置，当前只能查看 · 这个微信号已不可用 · 这个微信号已不在你能用的范围内，回到岗位绑定刷新后再试 · 这个位置上已经登着一个号了 · 这个问题该怎么回 · 这个账号此刻不在任何一个浏览器上 · 这个助手改过： · 这会儿还没到验证那一步。 · 这会儿我这边不方便发好友申请 · 这几个岗位还没判出岗位类型 · 这几列按自定义信息导入： · 这几条被识别为写给 · 这句就该补进知识库 · 这句是你自己写的。换个说法会把它清掉、交回 · 这可能是谁 · 这里可以切换智能或自定义计划，调整招聘时段和招呼次数。 · 这里写的条件必须是简历卡片上能看到的，比如「有销售经验」。「个人能力强」这类 · 这里只解除 · 这轮没跑通 · 这轮没说话 · 这是厂里直招吗？ · 这台登着招聘浏览器的号但还没拉起过 · 这台电脑还没登录 · 这台电脑上没找到官方版 · 这台电脑上运行 · 这套风格自带： · 这题太难了 · 这条不行 · 这条不行」对谁生效 · 这条后端未计次 · 这条路对该候选人无效 · 这条命令没走到招聘浏览器 · 这条线路的凭据过期了 · 这条线路上还没有号位，请联系管理员。 · 这条招呼语已被修改，请在最新内容上重试 · 这位候选人不属于当前岗位所在的平台 · 这位候选人是早期同步的数据 · 这些地方还写着别的： · 这些岗位本轮水位不推 · 这些岗位停用自己写的，改用公司库「 · 这些岗位下一轮恢复找新人 · 这些岗位也会从微信号的岗位池和平台岗位的引流去向中移除。 · 这些岗位在平台上改了名 · 这些岗位自己写了这一题，AI · 这些岗位自己也写了这题，AI · 这样才能开始招聘动作。 · 这样后续才能开展招聘动作。首次同步可能要等几十秒。 · 这样回答 · 这一遍没跑通 · 这一段打完了 · 这一段没取到 · 这一段没有人 · 这一类今天没有了 · 这一路先不跑 · 这一轮到此为止 · 这一轮第 · 这一轮收尾 · 这一轮先停下 · 这一批被撤了 · 这一条没发 · 这一条没做 · 这一下不发 · 这一下要付钱才能继续 · 这一下要花沟通权益 · 这一页是第 · 这张卡已连续归档失败 · 这张图拍的是什么。候选人聊到相关内容 · 这周一个招呼都没打出去 · 这组地点一个在招的都没有，AI · 这组可以加列、改列名、删列，对全组地点一起生效；空格
<br>
      <b>页*</b>：页待重试 · 页面，再点恢复。 · 页面不画这一行 · 页面不可见 · 页面不可见或点不动 · 页面不可见或没加载出来 · 页面不应答：可能已崩溃，也可能挂着原生对话框 · 页面不在前台 · 页面不在推荐牛人 · 页面点不动了，正在重新打开浏览器，开好后点「重试」 · 页面点不动了，正在重新打开浏览器，稍后自动继续 · 页面读不到 · 页面读不到，已停手 · 页面刚才点不动，这个岗位没读到，点「重试」再来一次 · 页面还没读到登录的是谁。请在招聘浏览器里刷新一下 · 页面环境暂不可用 · 页面卡死 · 页面卡住 · 页面卡住了 · 页面落到了登录页 · 页面没动 · 页面没应答 · 页面请关掉，同一个账号只能开一个网页。 · 页面若停在别的模块请切回招聘工作台 · 页面上的文字、你按了哪个键和聊天内容。录制期间 · 页面上点「重连」 · 页面上开着「 · 页面上没有验证框的话，刷新一下 · 页面上有人正在输入 · 页面完成验证；页面上没有验证框的话，刷新一下 · 页面完成验证或认证 · 页面未渲染 · 页面异常暂停 · 页面有没有提示，没有就点下面按钮恢复。 · 页面注入 · 页仍未到底 · 页时对不上 · 页找它们。纯读判定
<br>
      <b>收*</b>：收藏夹「沟通」要付钱 · 收藏夹开不了聊 · 收藏夹开聊没成 · 收藏夹里的人要付费才能开聊 · 收藏夹页读不出来 · 收藏夹页平台说 · 收藏夹招呼 · 收藏列表开聊 · 收藏列表里 · 收藏列表里的人发起 · 收藏上限 · 收藏行没带定位 · 收藏页未提供本岗位的筛选选项，本批未打招呼或移出收藏；不影响推荐招呼 · 收藏页未提供岗位筛选，无法确认本岗位的收藏范围，本批未打招呼 · 收到「已绑定」即完成 · 收到的联系方式 · 收到分享 · 收到回复」同一个数 · 收到时间 · 收发受影响 · 收割会话定位 · 收工。今天联系了 · 收件补扫 · 收件补扫待恢复 · 收件历史 · 收件历史待重试 · 收件历史返回不完整 · 收件历史放弃这一版 · 收件历史缺少完整性标记 · 收件历史仍有缺口 · 收件列表 · 收起处理步骤 · 收起趋势 · 收起全部岗位 · 收这一轮
<br>
      <b>条*</b>：条被覆盖或关掉 · 条被覆盖或屏蔽 · 条被平台隐藏，按同事碰过不打 · 条读列表等请求结局到截止 · 条放进公司库后又被改过，没撤 · 条复查没跑到 · 条含联系方式，不能复制进全公司 · 条含联系方式，不能进全公司 · 条含联系方式，不能全部岗位生效 · 条好友申请。平台托管可以继续，额度滚动恢复后再发送 · 条话术没落到聊天窗 · 条话术已在聊天窗 · 条会话补档失败 · 条旧记录缺少招聘账号归属，已保留，暂停自动补发 · 条留了公司库原来的答案 · 条没复制过去 · 条没回成 · 条没人回 · 条没选：用新的还是留原来的 · 条命令鼠标事件没应答 · 条内容将一并删除。 · 条旁听层读不全 · 条确认新发出的推荐招呼才结束观察，最晚 · 条入库失败，已留在预览里 · 条时段规则 · 条说话习惯 · 条特殊规矩 · 条下轮继续 · 条下轮再发 · 条要真人或其它 · 条已在聊天窗 · 条招呼和复聊 · 条招呼和复聊，量大容易被 · 条招呼语换个说法 · 条这样写 · 条重试行迁入来信队列失败
<br>
      <b>下*</b>：下班时间 · 下次启动会再迁一次 · 下次上班前不再自动操作 · 下个周期重试 · 下界口径 · 下可开启，切回智能排序时自动关闭。 · 下拉此刻 · 下拉里有同名岗位 · 下轮会重新核对 · 下轮立刻到期 · 下轮再迁 · 下轮再试 · 下轮重判 · 下面两种任选一种完成即可 · 下面有必须先补齐的配置，补齐后再点开启。 · 下批按已经在沟通再移 · 下批再试 · 下线后停止收发，再用要重新扫码上号。确定？ · 下线这个 · 下一步可以编辑和试聊，点「保存并启用」后创建助手。 · 下一次招呼 · 下一轮复查再试一次 · 下一轮生成就会参考 · 下一轮重新拉 · 下一轮自动招人会重新看一遍。 · 下一时段继续 · 下一时段接着打 · 下载后用 · 下载简历联系量 · 下载简历量 · 下载空白模版 · 下载失败 · 下载完成 · 下载完双击安装，装好这里自动继续 · 下载新版
<br>
      <b>你*</b>：你此前已确认过，本次不再拦截。恢复后 · 你的登录密码强度不足 · 你的微信号我这边搜不到，你加我吧，我通过。加上后按你的位置匹配 · 你的修改仍保留。 · 你的义务 · 你的账号信息 · 你的招聘伙伴 · 你的租户内的业务数据 · 你还没设默认助手 · 你还没有可用的微信号 · 你还没有自己的微信号，有了之后可以在这里调。 · 你继续使用即视为接受。 · 你看不到这个模版 · 你可随时停止使用 · 你可在产品内删除对应数据 · 你没有能改的共享库 · 你没有权限看这一页，正在返回 · 你们中介吗 · 你名下的号没有全部在这条线路上，另外那些号的出网口不是这里 · 你确认对该账号拥有合法使用权。 · 你手上这版是从 · 你搜一下我的微信号加我吧，我看到就通过。加上后按你的位置匹配最近 · 你搜一下我的微信号加我吧，我通过。加上后按你的位置匹配最近的工作 · 你填的上限 · 你通过本产品获取的候选人信息 · 你已接管这段对话 · 你应妥善保管密码 · 你应遵守相应平台的用户协议与使用规范。自动化操作可能触发平台风控 · 你在聊，AI · 你在哪」时的答法。都可以不填，不填就不提。 · 你直接搜一下我的微信号加我吧，我通过。加上后按你的位置匹配最近的工作 · 你自己登录的招聘平台账号 · 你自己回了消息，AI
<br>
      <b>每*</b>：每半分钟一轮 · 每次遇到都这样 · 每档可写多条，发送时随机取一条，同一批人不会都收到同 · 每隔几十秒自动巡检一轮 · 每个岗都要重新编译，约 · 每个岗位的答案都不一样 · 每个选中日按北京时间 · 每个职位每日沟通有上限 · 每人只追一次 · 每人最多复聊轮数 · 每人最多同时自动招人 · 每人最多追 · 每日复聊上限 · 每日复聊上限统一在「58平台设置」中配置，所有 · 每日招呼不限量 · 每日总数不封顶 · 每日最多申请 · 每天按建议量 · 每天大概打多少 · 每天多少钱？ · 每天几点到几点上班？ · 每天上几个小时？ · 每天自动抽定复聊时段，按账号全部消息列表跟进；新消息优先。 · 每天最多打多少招呼 · 每条最多 · 每条最多几句 · 每小时上限 · 每小时最多 · 每一条近 · 每账号、每平台的全部岗位共享每日计数；同平台当 · 每周要来满 · 每周只来两三天行不行
<br>
      <b>我*</b>：我帮您看看。 · 我的默认： · 我发过了 · 我方出现新回复或缺少安全补发依据，停止补发 · 我方微信号不在他手里 · 我方最后 · 我方最后发言 · 我方最后发言但红点连挂 · 我加你好友了，你通过一下 · 我家附近能安排吗？ · 我近吗」时 · 我们不承担由此产生的间接损失。 · 我们不会将你或候选人的信息用于广告 · 我们不会收集你的招聘平台密码 · 我们处理的信息 · 我们对你的全部赔偿责任以你所在企业过去 · 我们会在产品内尽力做频控与保护。 · 我们将同步清理服务端副本与备份 · 我们仅按 · 我们可能随功能演进更新本协议 · 我们通过浏览器扩展操作各招聘平台 · 我们通过租户隔离、角色权限、访问审计等措施保护数据 · 我们有权追偿。 · 我确认要应用到这 · 我已处理，恢复 · 我已处理，检查恢复 · 我已核对 · 我已阅读并同意 · 我这边帮您看看。 · 我这边加你没加上，你加我吧，我通过。加上后按你的位置匹配 · 我这边今天加人到上限了，加不上你 · 我这边微信这会儿加不了人
<br>
      <b>开*</b>：开场白还没生成好 · 开场白没生成好 · 开场白生成中 · 开场白已生成 · 开窗时没认出 · 开发版连着生产 · 开发预览 · 开关回退收工 · 开关没拨成功 · 开关切换失败，请重试 · 开聊要花钱 · 开门后续装 · 开启后，仅向已读我方最新消息的候选人复聊，适用 · 开启后，招聘浏览器会记录你在这个平台页面上的鼠 · 开启后自动补上，也可以点「修改」自己写一句 · 开启前检查没跑完 · 开启前请至少添加一个时间段 · 开启全部时段 · 开上自动招人。 · 开始工作后 · 开始和结束不能是同一个时间 · 开始录制 · 开始时间 · 开始下载 · 开始招人 · 开始之前 · 开始自动更新 · 开通私域岗位时按原来的平台岗位自动换过来的 · 开页没见回执卡 · 开自动招人之前你点过「继续」的那些微信提醒，之后就只剩一行灰
<br>
      <b>全*</b>：全部被硬条件预筛淘汰 · 全部标签 · 全部不限 · 全部打招呼 · 全部改在招 · 全部岗位，判过又有新消息的 · 全部岗位候选人 · 全部岗位默认生效 · 全部入库 · 全部停招 · 全部推广来源 · 全部推荐状态 · 全部完成 · 全部微信号 · 全部账号 · 全部招聘号 · 全部招聘状态 · 全部重新开始 · 全部状态 · 全岗位感兴趣列表缺少 · 全岗位感兴趣预取批次与当前岗位不一致 · 全公司范围的账号才能不选岗位试聊 · 全公司默认 · 全公司生效 · 全平台未读会话 · 全选本人套用且未修改的岗位 · 全选当前结果 · 全选当前列表 · 全选筛选结果 · 全选在招 · 全账号未读翻满
<br>
      <b>先*</b>：先不关门 · 先不取消 · 先不再刷新 · 先不自动还原 · 先处理，也可以继续开启，恢复后 · 先从招聘平台同步进来， · 先存到岗位上 · 先打收藏过的人 · 先打一个再让位 · 先关掉一些岗位再开。 · 先关掉一些岗位再套。 · 先接住他最后说的那件事 · 先录一段再开 · 先配好计划再存。 · 先匹配再决定回不回 · 先去会话里核对 · 先筛后看 · 先说什么吸引人 · 先停掉当前正在招人的那条 · 先停一停 · 先推荐后搜索 · 先问什么、后问什么、什么时候约人 · 先选一个答案 · 先用左下角「一键同步」把平台上的岗位同步进来 · 先有AI接待，首次取得真实电话或微信前无人工 · 先在别处退出这个号 · 先在上面选个岗位 · 先暂停复聊 · 先暂停主动招呼和复聊 · 先只能看今天
<br>
      <b>一*</b>：一般送多远？ · 一般在哪一片送？ · 一次最多发几条 · 一次最多看 · 一单多少钱？ · 一岗就拿了 · 一个订阅只能由一个消费者读取 · 一个岗位只能挂一组招聘地点 · 一个月休几天？ · 一键同步」可立刻重试。 · 一键同步核对 · 一键托管 · 一键托管」，登录招聘平台并核对要同步的岗位。 · 一句。留空发系统默认文案。 · 一轮的流程同 · 一起撤销 · 一人一句 · 一天大概有多少单？ · 一天最多发申请 · 一下没点；平台此刻画的是 · 一线蓝领 · 一项都没有 · 一小时后从第 · 一行一个站点 · 一行一条，15 · 一行一条，加在自带的 · 一直不恢复请把招聘浏览器整个关掉再打开 · 一直没恢复的话请手动点开 · 一周跟进 · 一周跟进配置未完整保存
<br>
      <b>有*</b>：有班车吗？ · 有保底收入吗？ · 有多个「 · 有多个可用的招聘地址组叫「 · 有岗位已从「 · 有岗位已删除或不是你的私域岗位 · 有更高优命令在等 · 有公积金吗？ · 有红点未读的照旧走自动回复腿。 · 有结果才会落到下面的流水里 · 有结果才落到下面的流水里 · 有可打的人但一个没打成 · 有人发消息就立刻转成「回复中」 · 有任务在跑，跑完就自动更新 · 有商业保险吗？ · 有什么想问的随时找我 · 有私域岗位已删除或不是你的，请重新选择 · 有宿舍吗？ · 有未保存的修改 · 有未完成的设置 · 有纹身能报名吗？ · 有问题要处理 · 有下一时段 · 有效沟通量 · 有行缺少必填信息，请补齐后重新上传 · 有兴趣的话回我一声就行 · 有意向后 · 有在途命令 · 有住宿押金吗？ · 有组件在试用
<br>
      <b>职*</b>：职类没标注，确认不了 · 职类未标注 · 职位不存在」标记 · 职位不在线 · 职位不在线或当前账号无该职位操作权限 · 职位不在招聘中 · 职位类别 · 职位列表编号缺失或跨页重复 · 职位列表不完整 · 职位列表翻页没到第 · 职位列表跨页重复 · 职位列表连续读取未完成 · 职位列表缺页 · 职位列表完整条数与总数不一致 · 职位列表未读取完整 · 职位列表页码、总数或结束标记不一致 · 职位列表页面快照契约不成立 · 职位列表总数无效 · 职位没开放 · 职位名称 · 职位同步没有启动 · 职位下拉里连着两轮找不到这个岗位 · 职位下拉里没有要的那个职位 · 职位下拉里没有这一岗 · 职位下拉里搜不到 · 职位下拉里搜不到这一岗 · 职位详情 · 职位招呼语设置状态或正文缺失 · 职位状态列表结构或完整性未知
<br>
      <b>仅*</b>：仅办公室岗 · 仅表示最近一次应用记录，不代表全部配置都来自此模板。 · 仅打在线 · 仅对当前岗位生效。主动投递或发消息的人不符合筛选条件，也 · 仅符合筛选条件 · 仅符合条件 · 仅复聊已读 · 仅挂载的岗位 · 仅管理者可复制，副本保持原归属 · 仅归档事件，不触发回复 · 仅换微信可用 · 仅记录本台设备 · 仅解除本机主动招呼和复聊的当天停手限制，保留当天计数和网站出错后的暂停。BOS · 仅可查看，无法导入。 · 仅蓝领岗 · 仅填写是 · 仅限用于本企业的招聘目的。你应遵守 · 仅用于候选人筛选 · 仅用于你所在企业的招聘业务。 · 仅在线候选人 · 仅在线推荐分页契约或会话不一致，已停止本轮 · 仅在线招呼缺少推荐会话 · 仅在线招呼需要升级后端筛选服务 · 仅在线招呼需要支持在线检查和分页会话的CLI版本 · 仅支持招聘浏览器，旧 · 仅自动回复 · 仅自己可见和使用
<br>
      <b>只*</b>：只等人点恢复 · 只读扫描推广来源，关联已有候选人；不触发沟通。 · 只给被问到的 · 只给这个岗位用，不进知识库 · 只给这个岗位用，不进知识库。候选人问「在哪儿上班」「离 · 只给自己人看的备注，候选人看不到；负责人信息填上面的交接信 · 只跟进该号首次开启后新加、且已回过话的候选人。正在聊、已约成面试 · 只关乎这一岗的失败 · 只进我自己的会话 · 只看我创建的 · 只看在招 · 只能查看，不会再自动打招呼、回消息 · 只能试微信：这个助手只在微信里聊，招聘平台上的自动 · 只清红点 · 只是说法或语气不好 · 只算你自己名下岗位的主动打招呼；联系方式是打招呼之后你自己拿到的 · 只提示一次 · 只添加好友 · 只显示前 · 只写说话习惯和例句，具体内容 · 只在真接管时发消息。 · 只招男性 · 只招女性 · 只重试失败的 · 只追最近 · 只做国庆几天的不收 · 只做主动更正、不禁提原话
<br>
      <b>用*</b>：用不上的自动继续用自己的 · 用餐时长 · 用的风格 · 用的是岗位那条 · 用工形式 · 用公司的 · 用户关闭了该岗位的托管 · 用户关闭了该岗位的托管或「复聊」开关 · 用户关闭了该岗位的托管或「主动招呼」开关 · 用户名、姓名 · 用户确认 · 用户所在城市 · 用默认应用打开 · 用平台岗位自带的招聘地址回答候选人，平台改地址后同步岗位即自动跟随。 · 用上的条目 · 用手机扫码 · 用手上这 · 用微信搜索并添加助手号 · 用系统给微信配的那套 · 用一句话描述想找什么样的人 · 用于登录与权限控制。 · 用于跟进候选人与还原沟通上下文。 · 用于排障与改进产品。
<br>
      <b>选*</b>：选岗对不上 · 选好岗位，像候选人那样问一句试试 · 选了「手动填写地址」，但还没填详细地址，AI · 选了时间时 · 选了用自己的 · 选填，如带身份证、找王经理 · 选一个岗位类型 · 选一个公司库 · 选一个结果 · 选一个库 · 选一个问题 · 选一个在招岗位。 · 选择本页全部岗位 · 选择地点 · 选择或新建一个知识库 · 选择框底部「文件夹」栏 · 选择框里按 · 选择流程模板后可查看和调整步骤。 · 选择一个在招岗位 · 选择知识库 · 选这个文件夹 · 选职位层里没有本岗位 · 选职位层里选不到本岗位 · 选职位层里选不到岗位 · 选中的岗位里有
<br>
      <b>来*</b>：来日方长 · 来信补齐待重试 · 来信补齐完成 · 来信读取待重试 · 来信队列保存失败 · 来信队列登记退避失败 · 来信队列放弃 · 来信队列放弃标记保存失败 · 来信队列放行标记保存失败 · 来信队列确认失败 · 来信队列已不挂这条 · 来信归档缺少岗位或候选人身份 · 来信归档暂缓 · 来信身份待补齐，已保留 · 来信销账暂未写盘 · 来信与当前账号不符 · 来源，职位： · 来源平台未记录 · 来源同步 · 来源信息 · 来源职位 · 来源资料待核对 · 来源资料已更新，请重新打开岗位核对。 · 来这个岗位聊天的人
<br>
      <b>浏*</b>：浏览模式一张简历都没点开 · 浏览器、照平时操作，就会接着录 · 浏览器版本过低 · 浏览器不出画面 · 浏览器插件没连上 · 浏览器插件已自动更新到 · 浏览器登录账号已改变，原流程已结束或正在释放 · 浏览器环境异常 · 浏览器开回来了 · 浏览器可能刚打开 · 浏览器扩展的站点访问权限被限制 · 浏览器扩展没连上 · 浏览器扩展未连接 · 浏览器扩展未连接，自动招人暂时无法工作 · 浏览器扩展有新版本 · 浏览器里登录的不是预期账号 · 浏览器没开回来 · 浏览器没能打开，请稍后再试 · 浏览器显示空间不足 · 浏览器已打开，但里面登录的不是当前绑定的账号 · 浏览器有相同地址的多个目标 · 浏览器正被别的操作占用，请稍后再试 · 浏览器组件未就绪，请重启
<br>
      <b>模*</b>：模板不存在或服务尚不支持单独保存活跃度，请刷新或升级后重试 · 模板不在可应用范围 · 模板操作所属账号已改变 · 模板的主体是计划 · 模板读取失败 · 模板更新后，可手动选择岗位重新应用；不会自动同步。 · 模板更新时不会自动盖掉你的改动 · 模板加载失败 · 模板内容过多，请减少话术或其他内容后重试 · 模板内容为空或已不兼容 · 模板内容无误再开。 · 模板请求所属账号已改变 · 模板未保存复聊话术 · 模板未保存目标平台的复聊话术 · 模板已被更新，请重新打开后修改 · 模板已更新 · 模板已经没了 · 模板引用保持不变。 · 模板引用了不可访问的知识库 · 模板有更新 · 模版没存上 · 模版没生成出来，再点一次试试 · 模版名字
<br>
      <b>智*</b>：智联「沟通中」里平台自带自动聊已经拿到电话 · 智联「搜索畅聊卡」额度已用尽 · 智联补档 · 智联处于故障退避窗口内 · 智联打招呼额度已用尽 · 智联风控 · 智联过期缺口无法补回 · 智联换微信回捡 · 智联回执 · 智联入站硬筛判不了 · 智联搜索 · 智联搜索上限 · 智联搜索招呼额度已耗尽 · 智联推荐 · 智联推荐开聊额度已用尽 · 智联推荐上限 · 智联推荐招呼额度已耗尽 · 智联云电话是虚拟号 · 智联招呼额度耗尽 · 智联只按推荐找人，不再按搜索打招呼 · 智能份额 · 智能复聊生成未通过，跳过 · 智能复聊时段，暂停打招呼
<br>
      <b>要*</b>：要按新要求重来请点「重新生成」。 · 要参加早会吗？ · 要穿无尘服吗？ · 要点的地方在屏幕外 · 要健康证吗？ · 要看显微镜吗？ · 要你拍板 · 要爬楼送上去吗？ · 要清掉下面 · 要求人工处理，请在58页面查看提示 · 要求扫码授权定位 · 要求协议 · 要求验证，自动操作已暂停 · 要人处理 · 要扫码登录 · 要先解锁聊天室 · 要先完成安全验证或实名认证，在平台处理好后点重试 · 要先做一次验证：到招聘浏览器里完成后，点「已验证，重试 · 要在微信电脑版完成验证 · 要在智联聊天设置里补设 · 要找的人 · 要重新学一遍
<br>
      <b>无*</b>：无尘衣要求 · 无法打开 · 无法读取「下载」文件夹 · 无法读取本机设备标识，请重启客户端 · 无法读取岗位，请检查网络后重新加载。 · 无法读取岗位当前状态，请重试核对 · 无法核对页面输入内容 · 无法加载远程 · 无法确认拉取结果属于所选平台账号 · 无法确认是否已发起开聊 · 无法确认托管微信号分配情况 · 无法确认微信会话的可编辑岗位 · 无法确认占用仍有效 · 无法暂存业务回执 · 无岗位数组 · 无固定文本可预览 · 无可用工作时段 · 无匹配结果 · 无权查看此范围 · 无微信操作权限 · 无需配置。要发统一话术
<br>
      <b>新*</b>：新版本只保留所选流程的步骤和固定材料。历史版本仍可恢复。 · 新建地点 · 新建的分组还没绑岗位，导入后要去绑定，地点才会推给 · 新建分组「 · 新建岗位类型库「 · 新建公司库 · 新建基础档 · 新建了这个库 · 新建完整简历 · 新建微信聊天助手 · 新库名称 · 新库名称，如：分拣仓储通用 · 新来的消息和「对我感兴趣」也不会自动处理。请到岗位页 · 新拿到的号 · 新人有补贴吗？ · 新消息优先，复聊让位 · 新用上的岗位 · 新增地点，敲名字回车 · 新增条目 · 新招呼后追加 · 新招呼后追加消息
<br>
      <b>残片 /</b>：/被一层盖住了 · /本机库会话表 · /不消耗 · /侧栏上此刻没有 · /畅聊卡 · /触发风控 · /此刻列表上没有这个人 · /到了命令截止 · /的手机号 · /的微信号 · /登录态可能已失效 · /登录状态已失效 · /等页面画下一帧 · /点职位下拉里的 · /顶下线 · /对不齐 · /否确认题 · /岗位列表 · /高等级认证 · /更新模板 · /关键词 · /加油包都用完了 · /简历等 · /简历已 · /今日沟通达上限 · /今日已被多家企业沟通 · /扩展异常 · /拦截页 · /连回浏览器时页面一直不应答 · /聊天加油包 · /聊天列表点不开候选人 · /令牌不一致 · /浏览器还没回话 · /浏览器有相同地址的多个目标 · /没有绑定B账号 · /没有该职位的操作权限 · /没在这个浏览器上旁听 · /面试已有结果 · /命令行长度无效 · /平台说这个账号登录失效了 · /平台搜出的职位表里没有要的那个职位 · /平台显示 · /请求中 · /人才推荐平台说不 · /人工插过话跳过 · /尚未开放 · /失败原因 · /实名认证 · /搜索聊加油包 · /网络抖 · /违规警告 · /未找到该候选人 · /先不自动还原 · /限时封禁 · /协议不兼容 · /形态不符 · /验证码 · /验证页 · /页面不画这一行 · /页面不可见 · /页面不在推荐牛人 · /页面上开着 · /页面上有人正在输入 · /已处理 · /已发出的相关请求有结局 · /已回绝 · /已交换过 · /余额不足 · /域名校验 · /允许访问您的位置 · /在屏幕上是 · /暂无可选职位 · /账号正在执行命令 · /招呼已跳过 · /招呼语 · /招聘浏览器没起来 · /照声明页面会发 · /职位不在线 · /职位下拉里没有要的那个职位 · /资质认证失效 · /左侧菜单上此刻没有
<br>
      <b>聊*</b>：聊出的岗位编号 · 聊过几句后失联 · 聊过几句就没下文的人，隔一阵再问一句。刚回过消息的不发，留给 · 聊后失联 · 聊了，明天再跟 · 聊天步骤 · 聊天步骤和适用岗位是运营配的底子；节奏不填就按说话风格自带的。 · 聊天窗无教育行 · 聊天额度 · 聊天服务未保留身份设置，请重新载入后重试。 · 聊天记录加载失败 · 聊天加油包 · 聊天列表点不开候选人 · 聊天模版没读到 · 聊天收集 · 聊天未归档、归档水位不推 · 聊天未归档、归档水位未推 · 聊天选岗预览 · 聊下来候选人的硬性条件对不上这个岗 · 聊着聊着没音了
<br>
      <b>天*</b>：天本岗位已处理过 · 天都被用上过 · 天还没打上 · 天后自动不回。 · 天候选人问过、AI · 天会话表里没有 · 天没被命中 · 天没有改动 · 天内不再点 · 天内不再点他 · 天内打过招呼的人 · 天内的联系人 · 天内的招呼 · 天内已毙 · 天内已打过招呼 · 天前活跃 · 天一次都没被 · 天已采集 · 天已处理过 · 天最多选
<br>
      <b>原*</b>：原地址组 · 原独立地址保留在岗位信息里 · 原独立地址与岗位联系人 · 原话补发 · 原获取人 · 原记录未动 · 原来的人设模板已被删除 · 原命令应答不是有效对象 · 原命令应答缺少合法且完整的目标结果 · 原模板已不可用 · 原年龄条件： · 原始获取 · 原填写已保留 · 原文已保存，识别结果读取失败 · 原文已另存 · 原文已在别处更新，请在最新结果上调整标签 · 原文已在别处更新，请重新打开核对 · 原文已在别处更新，已显示最新内容 · 原先选的部分岗位已不可用，保存时会去掉 · 原组会立刻少一个生效岗位。
<br>
      <b>消*</b>：消息分不出收发方 · 消息分页账号变化 · 消息过于频繁有封号风险 · 消息或资格已变化，本轮不追发 · 消息框里没发出的字先发出或清掉 · 消息里没有附件卡 · 消息历史不全 · 消息历史不完整 · 消息历史超过1000条，拒绝返回截断历史 · 消息历史超过25页，拒绝返回不完整历史 · 消息历史分页游标停滞 · 消息历史没翻到顶 · 消息收件身份与会话不符 · 消息无法解析 · 消息页面在读取时发生变化，本轮复聊已跳过，未发送消息。 · 消息页契约不完整 · 消息已发出 · 消息已经发出去了 · 消息长连接在线
<br>
      <b>推*</b>：推广列表不完整 · 推广列表记录标识不可靠 · 推广执行失败 · 推荐池可能已被捞尽 · 推荐池已捞尽 · 推荐里没有能打的人 · 推荐两条独立 · 推荐聊talent · 推荐入口开聊额度 · 推荐筛选维度表 · 推荐行缺少完整 · 推荐页读不出来 · 推荐页职位下拉里没有本岗位 · 推荐招呼回执待同步，随建档队列重试 · 推荐照常打 · 推荐状态稍后更新 · 推送托盘配置失败 · 推送有新消息
<br>
      <b>最*</b>：最低年龄 · 最低学历 · 最短要干几天 · 最多设置 · 最高年龄 · 最高学历 · 最后一道检查没放行 · 最近待人工接管 · 最近的工作地点。 · 最近更新没拉到 · 最近活跃在 · 最近三条 · 最近应用： · 最能出活。 · 最晚几号前到岗 · 最小化，自动招人继续跑；直接退出会把自动招人一 · 最新版，重启浏览器后重新检测。 · 最新优先
<br>
      <b>去*</b>：去报表页 · 去补岗位资料 · 去补站点 · 去定答法 · 去定一下 · 去岗位设置里打开「主动找人」 · 去岗位页 · 去岗位页「同步岗位」导入后开自动招人 · 去聊天管理绑岗 · 去聊天模版 · 去浏览器重新登录 · 去平台后台开放职位后自动恢复 · 去平台招聘 · 去同步」会拉取设置中已选择的平台；稍后可在设置 · 去托管计划切「固定话术」。 · 去招聘设置开启任务 · 去重跳过
<br>
      <b>扫*</b>：扫进来的不是这个账号，请用原来的账号扫码 · 扫码绑定我的 · 扫码登录后自动接上。 · 扫码登录后自动接上。日常 · 扫码登录前还原失败 · 扫码登录撞上最小化 · 扫码方式不属于该账号平台 · 扫码后在手机上确认登录 · 扫码面板已关闭 · 扫码期间登录人或绑定已变化 · 扫码认证 · 扫码验证 · 扫码账号所属平台不符，请使用所选平台的招聘账号扫码。 · 扫码账号与发起登录的平台不一致 · 扫完自动继续 · 扫完自动接着干 · 扫招聘浏览器里定位框上的二维码
<br>
      <b>停*</b>：停掉本轮剩余招呼 · 停留会话核对读不出，已放下 · 停留会话核对缺身份，已放下 · 停下来；岗位和设置都会留着，把 · 停招的地点 · 停招没成功 · 停招人工绑定 · 停招失败 · 停止本轮剩余岗位 · 停止此来源 · 停止后， · 停止后台子进程后开始安装 · 停止录制后不再因录制停手 · 停止录制后接着来 · 停止招人 · 停止重连 · 停止子进程失败
<br>
      <b>主*</b>：主动触达记录无法读取或保存，已暂停招呼和复聊；请联系支持检查本机存 · 主动触达冷却中，找人、感兴趣回复和复聊暂停到 · 主动给候选人打的招呼 · 主动沟通额度 · 主动沟通额度没读到 · 主动沟通量 · 主动沟通权益已用尽 · 主动投递，不合适也聊： · 主动投递高、沟通规模较低，优先快速承接候选人。 · 主动投递新会话 · 主动招呼、自动回复、复聊均已停止 · 主动招呼和复聊已暂停 · 主动招呼和复聊已暂停；自动回复状态独立确认 · 主动招呼失败 · 主推岗位必须是本号已绑定的岗位 · 主推已调整 · 主要功能包括
<br>
      <b>面*</b>：面板切换 · 面试电话 · 面试电话不可用 · 面试后多久能上岗？ · 面试后记结果 · 面试快到了，还没确认出发 · 面试联系电话」两列都没有时用「负责人」「电话」 · 面试联系人不可用 · 面试时间已过，到没到面没记 · 面试信息 · 面试须知 · 面试要带什么证件？ · 面试要提前报备吗？ · 面试已过 · 面试资料
<br>
      <b>搜*</b>：搜地点、地址 · 搜模板名 · 搜索必含词 · 搜索畅聊卡」额度或放宽岗位条件可扩大候选池 · 搜索岗位 · 搜索岗位、地址、联系人或标签 · 搜索岗位、公司、地点或编号 · 搜索岗位名称、城市或标签 · 搜索岗位名称、城市或地址 · 搜索结果 · 搜索来源不跑 · 搜索入口开聊额度 · 搜索失败，稍后再试 · 搜问题或答案 · 搜姓名或岗位
<br>
      <b>小*</b>：小蓝在，人就在 · 小蓝招聘 · 小蓝助手 · 小时，仍无人恢复 · 小时，自动操作不会自动恢复。请先到 · 小时，自动操作仍处于暂停 · 小时才算失联 · 小时后会自动再试。 · 小时内不再还原 · 小时仍没回成 · 小时仍未回复才复聊 · 小时已发送 · 小时已申请 · 小时再试 · 小时自动再试一次 · 小时自动重试一次
<br>
      <b>再*</b>：再次返回风控会重新暂停。 · 再打下一个 · 再到招聘浏览器的 · 再点「我已处理 · 再点检查恢复。原账号仍保持暂停。 · 再点一次忽略 · 再点一次确认删除 · 再复查一次 · 再给要招的岗位开托管 · 再给要招的岗位开托管。 · 再加一天 · 再开下一轮 · 再跑一遍这段 · 再双击桌面图标打开 · 再用右上角「更新模板」覆盖它。 · 再重试绑定
<br>
      <b>找*</b>：找不到打招呼按钮 · 找不到对应岗位记录 · 找不到可用的招聘地址组「 · 找不到新人 · 找不到与「 · 找到的候选人会陆续出现在这里 · 找负责人 · 找人、回复、复聊接着跑。 · 找人打招呼、回消息、要联系方式，这些它来盯；你只管 · 找人来源 · 找人顺序 · 找人暂时打不动 · 找我们。 · 找运营。 · 找运营核对。 · 找这条会话时
<br>
      <b>接*</b>：接待后留资 · 接管并重试 · 接管回复。红点被人吃掉后回复腿看不见这批会话 · 接管失败 · 接管巡检 · 接管影子 · 接近会话列表中的目标 · 接口结果未知，禁止自动重试 · 接口探针判定 · 接上后自动继续 · 接收拨打所需的号码与话术。 · 接收去除不必要字段的文本内容用于生成 · 接受与您 · 接下来它和你一起招人，每天的进展都记在这页。 · 接下来想
<br>
      <b>托*</b>：托管不再因录制停手 · 托管的还是原来那个号的岗位 · 托管第一个岗位 · 托管号可能离线 · 托管恢复后下一轮自动继续 · 托管计划已修改 · 托管继续 · 托管结果待核对 · 托管名额已满：每人最多 · 托管跑通一轮 · 托管配置中 · 托管停着 · 托管已关闭 · 托管暂停中，本条未派发 · 托管中的岗位没读出来
<br>
      <b>看*</b>：看不到这个岗位的关联知识 · 看不到这个岗位的资料 · 看到您的经历和我们在招的岗位挺匹配 · 看各岗位的答案 · 看公司的答案 · 看简历连续失败 · 看看这个岗 · 看看这三样里有什么 · 看了简历 · 看了没回 · 看门狗触发 · 看门狗强制取消 · 看完整对话 · 看页面此刻停在哪一页
<br>
      <b>连*</b>：连发够数 · 连发后歇 · 连接或认证超时 · 连接已断开，登录结果未确认 · 连接已关闭 · 连接中断，请稍后重试。 · 连接中断，正在重试 · 连上后自动继续 · 连续读取失败退避中 · 连续接管 · 连续接管无人插话 · 连续拒绝了几次操作，自动操作已暂停 · 连续无新消息退避中 · 连着用一会儿
<br>
      <b>删*</b>：删除后，使用此模板的岗位会改用默认助手，已复制 · 删除后不可恢复，所选岗位的候选人和聊天记录也不再显示； · 删除后它会从所有微信号的岗位池里移除，平台岗位的引流去向里也不再有它。 · 删除后这条时段不可恢复。 · 删除没成功 · 删除模版 · 删除模版「 · 删除失败，已保留勾选，可重试。 · 删除选中的 · 删除这条时段 · 删掉这段 · 删掉这条 · 删掉这条自定义信息 · 删掉这一列
<br>
      <b>提*</b>：提高上限并保存 · 提高账号每天上限？ · 提供岗位同步、候选人管理、自动沟通、电话外呼等核心功 · 提供线路 · 提交未确认，请刷新状态 · 提前点无效。 · 提前重试无效。 · 提取详情 · 提示「当前职位尚未开放」 · 提示「职位不存在」 · 提示「职位尚未开放」 · 提示保留 · 提现要手续费吗？ · 提醒由助手号「
<br>
      <b>知*</b>：知识、微信号和运行环境已检查完成。确认后开启 · 知识加载失败 · 知识库读取失败 · 知识库服务尚未支持新导入，请更新服务后重试 · 知识库服务需更新后才能保存，请联系管理员 · 知识库关联已调整，保存岗位后生效 · 知识库还在匹配，岗位描述也是空的 · 知识库加载失败 · 知识库检查失败，为避免保存出不可用模板，请关闭弹窗后重 · 知识库升级失败 · 知识库使用权限已变化，请重新打开岗位核对。 · 知识库写 · 知识库引用不可访问或已删除。请先修复引用，或取消勾选 · 知识数据读取失败。为避免带着未知配置开跑，请稍后重新检查
<br>
      <b>继*</b>：继续安装 · 继续编辑 · 继续岗位引导 · 继续跟进 · 继续沟通；主动推荐和打招呼仍按筛选条件执行。 · 继续沟通失败 · 继续回复 · 继续开启会使用平台默认招呼语，容易显得像机器人；开启后仍可随时修改。 · 继续录制 · 继续你的招聘工作 · 继续选择 · 继续应用 · 继续主动招呼和复聊
<br>
      <b>联*</b>：联系方式不能进全公司 · 联系方式待补充 · 联系方式进度已变化，本轮旧话术暂缓 · 联系方式人数 · 联系方式失败 · 联系方式未入库 · 联系方式状态不可用，请先更新后端服务 · 联系方式状态暂不可确认 · 联系方式状态暂不可确认，暂缓本次自动触达 · 联系方式状态暂不可用 · 联系管理员更新服务。 · 联系人待补 · 联系上了
<br>
      <b>仍*</b>：仍处于托管暂停 · 仍检测到低版本，请确认升级的是正在运行招聘扩展的浏览器 · 仍然保存 · 仍然撤销 · 仍然开启 · 仍然有效 · 仍未检测到已开通的招聘平台 · 仍用自己答案的岗位 · 仍有在途命令 · 仍在后台运行 · 仍在默认招聘平台里，再点「检查恢复」 · 仍在默认招聘平台里，再检查恢复。 · 仍在确认，请查看招聘浏览器里登录的
<br>
      <b>其*</b>：其他费用 · 其他岗位不受影响 · 其他问题 · 其他要求」改过了，当前用的还是你手动调整的那份； · 其他要求原文 · 其他已明确要求 · 其他账号会话，只读 · 其余本轮跳过 · 其余留到刷新后 · 其余留给下一轮 · 其中收藏夹 · 其中头像
<br>
      <b>前*</b>：前半句是让 · 前本岗位不点开简历 · 前不开下一轮 · 前不再读它 · 前不再试 · 前的列表 · 前端包切换中 · 前端平台与岗位不一致 · 前面给您打过招呼，可能消息多被刷下去了，这个岗位还在招， · 前面有通话进行中 · 前生效计划取最高上限。 · 前先不点开了
<br>
      <b>取*</b>：取不到号 · 取出网线路失败 · 取附件简历 · 取消当前结果 · 取消更换 · 取消挂载 · 取消后，「 · 取消全选 · 取消剩余轮次 · 取消我的默认 · 取消这场面试 · 取消这场面试？
<br>
      <b>缺*</b>：缺口清单拉取失败 · 缺面试地址 · 缺面试时间 · 缺少岗位编号，未发送邀请卡 · 缺少岗位或招呼语 · 缺少公开详情 · 缺少简历或岗位 · 缺少可信账号上下文 · 缺少平台页面访问权限 · 缺少请求参数 · 缺少详细地址或招聘地址组 · 缺少有效请求级简历令牌
<br>
      <b>需*</b>：需付费购买 · 需更新后端服务 · 需人工加 · 需人工重装 · 需要1到20个会话ID · 需要固定在线多久？ · 需要确认扣费 · 需要身份验证 · 需要验证 · 需要验证码 · 需在系统设置中给 · 需在智联消耗「查看电话」权益
<br>
      <b>结*</b>：结构化简历 · 结构化资料补档 · 结果不知道 · 结果数量不齐 · 结果说不清 · 结果未知，本会话 · 结果未知，自动停手 · 结果形态不符 · 结束时间 · 结束时间需晚于开始时间 · 结算规则
<br>
      <b>解*</b>：解绑并删除 · 解绑后，「 · 解绑后停止托管，确定？ · 解绑失败 · 解绑这个号 · 解除绑定 · 解除回执与确认的风险记录不符，请重新确认 · 解除限制有风险 · 解封那天不再找新人 · 解析完成 · 解析状态待确认
<br>
      <b>手*</b>：手动标记 · 手动返回 · 手动挂载 · 手动招呼 · 手机号不对 · 手机号入账 · 手机号已复制 · 手机收到的验证码 · 手里的知识 · 手填招聘地址 · 手写招呼语未完整保存
<br>
      <b>写*</b>：写到岗要求 · 写的人多的排前面，其次看 · 写过这题的岗位都停招或删了 · 写类别不写数字：钱怎么结 · 写你会对候选人说的话 · 写盘失败 · 写清楚正确口径 · 写完点「解析」或直接点到别处，AI · 写一句答法 · 写一句再保存 · 写一下候选人问的是什么
<br>
      <b>应*</b>：应答编号与原命令不一致 · 应用到部门岗位 · 应用到该岗位 · 应用到岗位 · 应用到这些岗位？ · 应用到这些岗位会替换现有计划，今天已打的招呼会计入新计划的当日上限。 · 应用后会立刻按新计划继续跑 · 应用后立即启动计划 · 应用内容 · 应用消息 · 应用最新版会盖掉这些改动。点它去处理。
<br>
      <b>之*</b>：之后可把新版本重新应用到引用它的岗位。只有模板创建人能更新。 · 之后推进 · 之后也没再开口 · 之后再点「检查恢复」，提前点无效。 · 之后再点「检查恢复」。 · 之后再点「我已处理 · 之后自动托管会继续 · 之后自动招人会继续 · 之间的整数 · 之前给您发过一条消息不知您看到没，这边职位还在招，看您挺合适的，方便的话 · 之前跟您聊了两句就没下文了，是还有哪块不太放心吗？方便的话跟我说说
<br>
      <b>里*</b>：里打开登录页失败 · 里的复聊上限。 · 里的旧名字 · 里调整。 · 里还没有的人。 · 里还是旧名字。勾选后重新绑定即可刷新 · 里停招了，但平台上这次又拉到了。勾上的会放回「招 · 里停招了、平台上又在招，确认后恢复招聘 · 里已经有这个问题 · 里做不了。请在这台电脑的微信客户端登录这个号，完
<br>
      <b>留*</b>：留到下批 · 留给那个岗位 · 留给人工 · 留空将发平台默认招呼语 · 留空使用默认话术 · 留空用系统默认那句 · 留联系方式 · 留资读取期间登录身份已变化 · 留资回执与当前登录身份或会话不符 · 留资时间
<br>
      <b>切*</b>：切到智能 · 切换到「 · 切换到本机 · 切换登录设备 · 切换后，原设备会退出登录并停止托管。 · 切换后接着来 · 切换后立即生效，适用于本岗位的所有主动找人时段。 · 切换后整个界面马上就变 · 切回串行后再换 · 切走再回来
<br>
      <b>实*</b>：实际吃到 · 实际恢复后仍未找到会话 · 实际会改发「 · 实名认证失效，已停手 · 实名认证暂停 · 实名认证暂停中，本条未派发 · 实名失效 · 实名验真 · 实名暂停中 · 实柱为本期，虚线为上期；展示沟通总量与主动投递的每
<br>
      <b>是*</b>：是否继续将模板「 · 是否继续应用？ · 是否流水线 · 是否启用 · 是否先保存当前微信号的修改？ · 是否需要住宿 · 是没读到 · 是什么班次？ · 是专送还是众包？ · 是坐着做还是站着做？
<br>
      <b>照*</b>：照常回，7 · 照常入库回复 · 照常筛选 · 照常收尾 · 照旧让路 · 照平时那样连着用十来分钟 · 照平时那样用就行，停止录制后做到的会点亮 · 照声明页面会发「会话设置」 · 照我的习惯做 · 照这么说
<br>
      <b>您*</b>：您好，不好意思，这次这个岗位不太合适，就不打 · 您好，不好意思哈，这个岗位跟您这边不太合适， · 您好，前面咱们聊过这个岗位，您这边还有兴趣吗 · 您好，想问下您对这个岗位还有想法吗？要是待遇 · 您好，之前给您留过言，不知道是不是没顺手看到 · 您好呀，岗位这边还在招，之前的消息您要是没留意 · 您好呀，这边还等着您的回复 · 您好呀，之前聊的那个岗位还在招，您要是还在考虑 · 您留的电话打不通
<br>
      <b>输*</b>：输出不可解析 · 输出不是合法 · 输出不是完整 · 输出结构不识别 · 输出空数组 · 输出为空 · 输出为空或非 · 输出意外 · 输出中断
<br>
      <b>文*</b>：文档无法在窗口内预览 · 文件不存在 · 文件分块与记录不符 · 文件分块长度无效 · 文件信息无效 · 文件已被移动或删除 · 文件与文件夹 · 文件暂时取不到 · 文职办公
<br>
      <b>资*</b>：资料不全 · 资料不完整 · 资料部分同步 · 资料更新 · 资料没写 · 资料缺项 · 资料已同步，等待 · 资料已有更新，草稿仍保留。请复制需要的内容，放弃修改 · 资料已有更新，草稿仍保留。请复制需要的内容，再放弃修
<br>
      <b>命*</b>：命令编号不能为空 · 命令不属于该账号平台 · 命令等到截止都没有应答 · 命令还没开始跑 · 命令没执行 · 命令失败 · 命令已中止 · 命中统计从
<br>
      <b>拿*</b>：拿不到任何地址。点「改一下」补上。 · 拿不到他的会话定位 · 拿到号时间 · 拿到联系方式但在线简历取不到 · 拿到联系方式的时间 · 拿候选人最近一条消息 · 拿来回答的次数 · 拿这个岗的常见问题挨个问它，看答的是不是这个岗的事。
<br>
      <b>期*</b>：期间不会打招呼、也不会回消息。 · 期间的新消息平台不会再报未读 · 期望地点： · 期望地区 · 期望地区： · 期望工种 · 期望薪资： · 期望职位：
<br>
      <b>尚*</b>：尚不支持窗口授权，请更新配套 · 尚不支持可靠的 · 尚未恢复 · 尚未确认完成过岗位同步 · 尚未确认在当前租户的可用平台范围内，托管可能暂时不会执行。 · 尚未设置引流去向 · 尚未识别 · 尚未同步到
<br>
      <b>设*</b>：设默认失败 · 设为「在所有网站上」后继续 · 设为公司答案 · 设为默认 · 设职位招呼语 · 设置筛选未确认 · 设置引流去向 · 设置助手
<br>
      <b>试*</b>：试聊的推理过程只对全公司范围的账号开放 · 试聊调试 · 试聊里点「收进示例」也会记到这 · 试聊助手： · 试试，还不行就重启电脑。 · 试用到点还没连上过 · 试用中报了不认识的命令 · 试直接来站点，底薪3000加提成
<br>
      <b>所*</b>：所属部门 · 所属公司 · 所述提供存储与处理。 · 所以必须先在 · 所以没有招呼进度。想让它主动打招呼 · 所有人同一句，在「复聊话术」里填写。 · 所在地： · 所在平台的岗位下打招呼。
<br>
      <b>退*</b>：退避窗撤除 · 退避开窗 · 退出程序 · 退出托管 · 退出引导 · 退出应用 · 退回联系上 · 退回默认浏览器
<br>
      <b>外*</b>：外部报名名单加来的好友不推这个岗；普通加微照常推。 · 外部导入记录 · 外部名单不推： · 外地能不能考虑 · 外呼打不通 · 外呼的通话状态、意向标签与必要的通话记录 · 外呼仅可用于招聘意向沟通 · 外呼上限
<br>
      <b>位*</b>：位后点右上角「保存模板」。 · 位候选人，请缩小筛选范围 · 位候选人的基础档和会话绑定已完成，完整简历待自动补全；不影响继续处理其他 · 位验证码 · 位已免费回复的 · 位已招呼候选人的基础档或会话绑定待补齐，已保留自动补账待办；其他候选人任务继续 · 位真实未读消息。 · 位置共享
<br>
      <b>行*</b>：行不是对象 · 行没有地点名，会跳过 · 行没有地点名已跳过 · 行没有候选人姓名 · 行缺少编号或标题 · 行是地点，列是字段，回车跳到下一行。「候选人可见 · 行只读，将跳过 · 行字段疑似变更
<br>
      <b>移*</b>：移出收藏夹未成 · 移出收藏夹未确认 · 移除第二个问题 · 移除候选人 · 移除全部问题 · 移除筛选内已选 · 移到模板里的地点组。 · 移过来，那边少了这个岗位
<br>
      <b>转*</b>：转成公司库后归属改为公司， · 转给了同事 · 转化话术要求 · 转化目标 · 转人工后已回复 · 转正后工资多少？ · 转正失败 · 转正时已不在试用
<br>
      <b>桌*</b>：桌面不替人点 · 桌面不替人点第二下 · 桌面不替人付钱 · 桌面端没接归档 · 桌面端账号未识别 · 桌面现在没人连着 · 桌面应用 · 桌面账号已变更
<br>
      <b>拒*</b>：拒绝访问 · 拒绝记录暂不可用，本轮只回复、不交换： · 拒绝静默丢行 · 拒绝了你的交换微信请求 · 拒绝歧视 · 拒绝挽回 · 拒绝挽回暂缓
<br>
      <b>卡*</b>：卡片可重试 · 卡片上没有的信息， · 卡片数据里是岗位 · 卡上是「继续沟通」 · 卡上暂未读到对方微信号 · 卡上早就聊过 · 卡早已同意
<br>
      <b>蓝*</b>：蓝聊action · 蓝领粗筛不适用 · 蓝领粗筛即匹配 · 蓝领粗筛通过 · 蓝领岗多聊工种、排班、吃住；文职岗多聊工作内容、单双休 · 蓝领入站 · 蓝领招聘，快人一步
<br>
      <b>历*</b>：历史补档，不加友 · 历史会话 · 历史卡片补扫 · 历史扫描受限 · 历史设置 · 历史同步 · 历史引用，需核对
<br>
      <b>例*</b>：例如：常年在微信上跟工人聊 · 例如：到了直接联系我就行 · 例如：非常理解你的心情 · 例如：你愿意学习餐饮服务吗？ · 例如：你做过餐饮服务吗？ · 例如：苏州仓储小桔 · 例如：一次只问一个问题
<br>
      <b>年*</b>：年龄、性别这类条件放进共享库会替别的岗位筛人 · 年龄不符 · 年龄不限 · 年龄均未读到 · 年龄有什么要求？ · 年前活跃 · 年以内经验
<br>
      <b>配*</b>：配车要交押金吗？ · 配了也不会发。 · 配送车怎么解决？ · 配送平台 · 配置或托管已停止 · 配置没有变化，无需更新。 · 配置已变化
<br>
      <b>认*</b>：认不出该用哪个 · 认不出候选人 · 认不出是哪一张 · 认不出招聘浏览器里的 · 认不出这个人在会话列表的哪一行 · 认出库内候选人 · 认可地点
<br>
      <b>它*</b>：它不是用沟通权益的扣费点 · 它可能已经在 · 它每天按节奏替你招人 · 它是谁、怎么说话 · 它是这个号的主推。 · 它推给哪些岗位 · 它在凭空说
<br>
      <b>跳*</b>：跳过本轮 · 跳过回退性推进 · 跳过统计 · 跳过推荐 · 跳过邀请卡 · 跳过找新人 · 跳过这个岗位
<br>
      <b>统*</b>：统规矩，这里怎么改都不会越过。 · 统计的起止时刻要是 · 统计岗位超过100页 · 统计岗位列表响应契约不成立 · 统计岗位缺少纯数字编号或标题 · 统计没听到这一趟的应答 · 统计日期范围无效
<br>
      <b>团*</b>：团队数据视图 · 团队运行观测版本未得到确认 · 团队运行上报未得到确认 · 团队运行数据格式不支持 · 团队知识库不能升级为公司库 · 团队知识库不适用于当前部门或模板范围，请重新选择。 · 团队知识优先于公司知识，请到对应团队库维护。
<br>
      <b>为*</b>：为什么不合适 · 为什么交给你： · 为什么离职 · 为什么没过 · 为什么停手 · 为什么延，比如：家里有事 · 为什么这么说
<br>
      <b>也*</b>：也不会出售给任何第三方。 · 也从推荐找人打招呼 · 也打招呼 · 也可以填手机号 · 也捞「聊过几句后失联」的人 · 也无替代动作 · 也用到这些岗
<br>
      <b>以*</b>：以后别直接关掉远程桌面窗口 · 以后不再提示这个岗位 · 以后答： · 以上。装好新版后自动打开。 · 以下岗位今日已打过招呼 · 以下微信提示你此前已确认过，不再重复提醒 · 以下行需要修正后再导入
<br>
      <b>由*</b>：由本部门或上级主管管理 · 由本号岗位池选岗 · 由持久收件箱补齐 · 由独立的 · 由该账号下的岗位共用。 · 由企业管理员创建 · 由原平台岗位生成
<br>
      <b>至*</b>：至少保留一条标签；清空原文可停用其他要求 · 至少干满 · 至少还剩 · 至少开启一种找人方式 · 至少选一天 · 至少选择一个当前租户已开通的招聘平台 · 至少要选一个网站
<br>
      <b>扩*</b>：扩展连接 · 扩展没连上， · 扩展页打开「Orange-CLI · 扩展页点它的「重新加载」 · 扩展装过但被关了 · 扩展装了但还没连上
<br>
      <b>录*</b>：录后自动继续。 · 录用了，入职日到了 · 录用判断由你作出。 · 录制操作习惯已停止 · 录制已暂停 · 录制暂停
<br>
      <b>免*</b>：免得没读到的岗位被当成下线 · 免费工作餐 · 免费沟通全站 · 免费回复入口出现权益或购买提示 · 免费零食 · 免责与责任限制
<br>
      <b>哪*</b>：哪块有顾虑的话说一声，咱们再聊聊 · 哪里不好 · 哪里不好？该怎么说？ · 哪里不清楚的我再跟您说说 · 哪里说错了 · 哪天发工资？
<br>
      <b>判*</b>：判错号退回 · 判定需要真人处理 · 判断不了。 · 判断的情况，后半句是要它做的事，不是台词。 · 判过对方开过口 · 判为「上轮已发」但实际没发出去
<br>
      <b>批*</b>：批次账号不一致 · 批量绑定微信 · 批量操作结果无法确认 · 批量操作正在执行，请等待本轮结果 · 批量读取已读状态 · 批量岗位操作
<br>
      <b>企*</b>：企微线路 · 企业版，登好后点重试 · 企业服务终止后 · 企业后台重新提交实名认证 · 企业认证 · 企业微信需要输入验证码
<br>
      <b>清*</b>：清除搜索 · 清除学到的 · 清除学到的操作习惯 · 清掉模版填的，自己从头写 · 清掉之后这些人下一轮要重新看一遍，会比平时慢，也会占用网站的查看和打招呼 · 清空选择
<br>
      <b>求*</b>：求职期望 · 求职意向低 · 求职意向高 · 求职意向中 · 求职者违规 · 求职状态
<br>
      <b>日*</b>：日常维护 · 日均较上期持平 · 日均较上期新增 · 日平台原值。 · 日前能到岗就行 · 日志数据
<br>
      <b>筛*</b>：筛的是「窗口内回过话」 · 筛的是「窗口内拿到过号」 · 筛选，请补齐平台年龄区间；平台暂按年龄不限查 · 筛选答案不符合，已停止后续跟进 · 筛选待办存储失败 · 筛选时注意什么
<br>
      <b>稍*</b>：稍等或重启应用。 · 稍后继续 · 稍后再开 · 稍后再试一次。也可以直接手写。 · 稍后自动补上 · 稍后自己设置
<br>
      <b>时*</b>：时不强行比较。 · 时不再追加。 · 时段一开就把当天的量放出来连着打。 · 时间边界 · 时间边界已变化，等待当前状态对齐 · 时效窗不够时会自动放宽。
<br>
      <b>首*</b>：首次打招呼话术 · 首次加上微信当天为第 · 首岗托管引导 · 首岗引导 · 首个岗位已开启托管 · 首页最多显示
<br>
      <b>添*</b>：添加第二个问题 · 添加后打招呼语 · 添加后继续聊天 · 添加确认问题 · 添加时段 · 添加一条
<br>
      <b>通*</b>：通道暂不支持纠正 · 通过后按你的位置匹配最近的工作地点、把面试时间定下来。 · 通过后才能开启托管。 · 通过浏览器扩展操作招聘平台。自动招人保持开启，扩展恢复后会自动继续 · 通用设置有修改尚未保存 · 通知的截止时间，到期后人工点「检查恢复」
<br>
      <b>完*</b>：完成当前操作 · 完成人机验证，待账号恢复正常后重试 · 完成同步 · 完成下面 · 完成验真 · 完成引导
<br>
      <b>项*</b>：项差异待核对 · 项当前值 · 项岗位同步操作 · 项来源值 · 项目经历 · 项下的告知、保护与响应义务。
<br>
      <b>修*</b>：修复前收到的简历不会丢 · 修改」查看本岗问答，按缺项补充。 · 修改」打开本岗的筛选表单。 · 修改引流去向 · 修改助手名称 · 修好后自动开始，不用再点开启
<br>
      <b>虚*</b>：虚拟号，几天就过期，只能人打 · 虚拟号，只能回拨，别存 · 虚拟号会轮换 · 虚拟号受原招聘账号限制 · 虚拟号已过期 · 虚招岗位
<br>
      <b>学*</b>：学历补档 · 学历不符合，之后就不再看他了。 · 学历之一 · 学完之前，这些岗位照常用原来的答案 · 学习你的操作习惯 · 学习我的操作习惯
<br>
      <b>硬*</b>：硬筛不过按设置保留 · 硬筛负缓存命中 · 硬筛回绝 · 硬筛失败 · 硬筛未通过 · 硬筛异常
<br>
      <b>整*</b>：整段粘进来 · 整个号，分给 · 整库转公司 · 整库转公司「 · 整批推荐行性别 · 整页重进
<br>
      <b>走*</b>：走到哪了 · 走新招聘浏览器期间不采 · 走招聘浏览器时「 · 走招聘浏览器时还没接「 · 走招聘浏览器时手动招呼要知道是哪个岗位 · 走招聘浏览器时手动招呼只能对推荐
<br>
      <b>检*</b>：检测到你在招聘平台回过 · 检测到平台风控、沟通受限，或同一业务入口5分钟内累计3 · 检查岗位托管是否开着、招聘平台页面是否正常 · 检查更新失败 · 检查环境
<br>
      <b>建*</b>：建不了档已丢弃 · 建档，等定岗 · 建议调低岗位每日招呼上限和「58平台设置」里的复聊上限 · 建议删到只剩说错的那句 · 建议用标准
<br>
      <b>禁*</b>：禁言后降速观察中，暂不发 · 禁言已到期 · 禁止猜测参数 · 禁止行为 · 禁止用于骚扰、营销或其他与招聘无关的用途
<br>
      <b>客*</b>：客户端不支持这类任务 · 客户端停止了托管调度 · 客户端要换新版本 · 客户端已重新启动，执行结果未确认 · 客户端运行日志
<br>
      <b>两*</b>：两边都在 · 两边都在，不动 · 两处说法不一样，AI · 两次输入的新密码不一致 · 两次至少隔
<br>
      <b>密*</b>：密码不能包含用户名或手机号 · 密码不能是纯数字，请加入字母 · 密码不能是纯字母，请加入数字或符号 · 密码不能是连续的字母或数字 · 密码不能是同一个字符重复
<br>
      <b>明*</b>：明日额度恢复后自动继续 · 明日重试 · 明天的任务已经排好 · 明天恢复 · 明天自动接着发
<br>
      <b>默*</b>：默认不勾 · 默认步骤 · 默认取平台读到的招呼权益。加卡后点重新读取或直接修改。平台数据只 · 默认首句取决于微信号配置和 · 默认只一次
<br>
      <b>那*</b>：那边是系统内记录，这里是平台原值。 · 那边有时要十几秒，请稍等 · 那边暂时没同步上，候选人再问时请人工确认 · 那条在替它答 · 那一层上写着「职位管理
<br>
      <b>内*</b>：内本账号不再尝试 · 内不再补发 · 内不再试收藏夹 · 内不重试 · 内的时间
<br>
      <b>入*</b>：入回复队列 · 入站补档 · 入站筛选待办尚未完成 · 入站硬筛或补档判不了 · 入职，明天回访
<br>
      <b>剩*</b>：剩下的人这一轮不再读 · 剩余额度不代表待复聊人数。每 · 剩余复聊额度 · 剩余会话下轮继续 · 剩余缺口
<br>
      <b>数*</b>：数据归属与知识产权 · 数据拉不到，这里不会拿 · 数据中心「全部职位」下拉里没有这个职位 · 数据中心职位表缺少 · 数据中心职位表声称有
<br>
      <b>填*</b>：填面试时间，保存就进「已邀约」 · 填入你能确认的答案，再点「保存」。 · 填写」保存你能确认的答案，等原列表读回后继续 · 填写原文 · 填写知识库的用途
<br>
      <b>现*</b>：现在答「 · 现在开启也发不出招呼 · 现在没空 · 现在没有托管中的岗位 · 现在已开
<br>
      <b>线*</b>：线路断了，返回重新启动后再扫码。 · 线路没连上，点「重新启动」试试。 · 线路上还有别人的 · 线路未连通，请先启动线路 · 线路已停
<br>
      <b>预*</b>：预览聊天选岗 · 预览首句 · 预览职位 · 预支金额 · 预支一次能拿多少钱？
<br>
      <b>运*</b>：运行服务未连接 · 运行异常 · 运营配好的 · 运营已把 · 运营已远程解除
<br>
      <b>直*</b>：直接改，改过之后不会再被自动覆盖。 · 直接重新点击你刚才的操作即可继续。 · 直聘、智联招聘 · 直聘后，如果浏览器询问是否允许访问此设备上的其 · 直聘完成认证。
<br>
      <b>进*</b>：进入复聊时段，停止打招呼 · 进入岗位后点右上角「保存模板」，默认仅自己可见。 · 进入平台招聘 · 进入账号复聊时段，暂停打招呼
<br>
      <b>拉*</b>：拉清单失败 · 拉取超时，请在招聘电脑查看进度 · 拉取详情失败 · 拉托管岗位
<br>
      <b>轮*</b>：轮没有新的可招呼候选人 · 轮末叫醒补跑 · 轮末叫醒补跑。 · 轮只是候选人不在线而收尾
<br>
      <b>落*</b>：落登录页 · 落定跳过 · 落看板「不合适」 · 落执行日志
<br>
      <b>秒*</b>：秒后自动更新，点「稍后」可跳过 · 秒没有响应 · 秒没有新数据 · 秒内没连上本机招聘浏览器组件
<br>
      <b>目*</b>：目标不可用 · 目标岗位没有模板首次招呼语对应的平台。 · 目标岗位尚未核对完整 · 目标仍不可操作
<br>
      <b>旁*</b>：旁听层与本机库里都没有这条会话 · 旁听到的登录态 · 旁听没听到这一屏的职位选项 · 旁账过期清理
<br>
      <b>让*</b>：让路给招呼轮 · 让路闸不可信 · 让位窗满 · 让这些岗位停用自己的那条，改用这里的答案
<br>
      <b>升*</b>：升级档等了 · 升级后，这些个人知识库将对全公司成员可见并可被 · 升级后自动恢复 · 升级聊天服务后可选
<br>
      <b>生*</b>：生产只读 · 生成成功后会替换当前的人工标签。 · 生成的摘要、匹配分、话术建议仅供参考 · 生成闸暂缓
<br>
      <b>使*</b>：使用本岗原有的招人计划和开启入口。 · 使用当前同步 · 使用权限，请联系管理员 · 使用原独立地址
<br>
      <b>鼠*</b>：鼠标点击没有反应 · 鼠标没应答 · 鼠标没应答时 · 鼠标事件没有应答
<br>
      <b>私*</b>：私域岗位读取失败 · 私域岗位没建成，请重试 · 私域岗位只对蓝领租户开放 · 私域聊天导航
<br>
      <b>随*</b>：随机安排一次。 · 随模板同步 · 随时可以再启用。 · 随时联系
<br>
      <b>岁*</b>：岁超岗位上限 · 岁低于岗位下限 · 岁还要吗？ · 岁年龄区间，最低年龄不得大于最高年龄。
<br>
      <b>他*</b>：他还没看过消息，一句话叫醒他 · 他问的是 · 他应用和服务，请点左侧的「屏蔽」。 · 他在平台上最后说的
<br>
      <b>网*</b>：网络恢复 · 网络可能卡住了 · 网络暂时不可用，请稍后重试。 · 网站访问权限
<br>
      <b>维*</b>：维度表无法设置 · 维护，这里只能查看 · 维护地点 · 维护岗位资料
<br>
      <b>系*</b>：系统会自动去加好友。 · 系统拒绝读取「下载」文件夹 · 系统理解 · 系统每天自己排几段、什么时候打，像真人上班。
<br>
      <b>详*</b>：详情「继续聊」 · 详情复筛 · 详细地址必填，没有它算不了「离你最近」 · 详细工作地址
<br>
      <b>像*</b>：像跟同事说话一样写：站点叫什么、在哪、去哪面试、工资多少。 · 像候选人那样问一句，如：有宿舍吗 · 像加了微信但不知道他投的哪个岗 · 像筛人条件
<br>
      <b>引*</b>：引流去向读取失败 · 引擎判转人工 · 引用，且不能直接恢复为个人知识库；现有岗位和 · 引用了一条消息
<br>
      <b>约*</b>：约了面试 · 约时间再聊 · 约一个具体的到访时间 · 约一小时
<br>
      <b>怎*</b>：怎么回、怎么处理 · 怎么结算？ · 怎么说」最多 · 怎么找人
<br>
      <b>住*</b>：住宿当天能安排吗？ · 住宿费用 · 住宿需求 · 住宿怎么收费？
<br>
      <b>追*</b>：追过就不再打扰。 · 追加话术最多 · 追满次数或招呼超出时效窗就停 · 追人话术
<br>
      <b>组*</b>：组件版本不匹配 · 组件版本过旧 · 组件更新到配套版本或重启 · 组内暂无站点
<br>
      <b>做*</b>：做不了「 · 做过餐饮或商超，最近一份工作做满半年以上 · 做完点下面按钮马上恢复。 · 做完手上这一步就停，这段不算你的
<br>
      <b>基*</b>：基础模板 · 基础配置已经就绪，但还有一些暂时不影响开启的问题。你可以 · 基础资料
<br>
      <b>经*</b>：经你授权 · 经你账号发生的操作视为你本人行为。 · 经验不限
<br>
      <b>就*</b>：就不耽误您时间了，祝您早日找到合适的工作 · 就会开始找人 · 就在哪个网站上帮你招人。
<br>
      <b>了*</b>：了解风险，仍要解除 · 了解情况 · 了解什么信息
<br>
      <b>离*</b>：离开后这些修改会丢失。 · 离职扣款 · 离职-随时到岗
<br>
      <b>立*</b>：立即更新 · 立即更新」后自动下载安装并重启，不用你操作。 · 立即重试」
<br>
      <b>列*</b>：列表是筛过的 · 列表行没带定位 · 列表已不是刚才那份
<br>
      <b>排*</b>：排除同事聊过 · 排到它会自动开始 · 排队没轮到
<br>
      <b>匹*</b>：匹配的分组编号，请核对表格。 · 匹配判定 · 匹配问题
<br>
      <b>启*</b>：启动进程退出 · 启动线路后点「上号」扫码登录。 · 启用这一步
<br>
      <b>强*</b>：强制定位框关不掉 · 强制取消并放行 · 强制收尾
<br>
      <b>如*</b>：如不使用58平台，可在设置-租户招聘平台中点击5 · 如临时限制、封禁 · 如页面提示安全验证请完成
<br>
      <b>什*</b>：什么情况 · 什么时候交社保？ · 什么时候可以面试？
<br>
      <b>失*</b>：失败的还保持勾选 · 失败后等待 · 失联捞回
<br>
      <b>适*</b>：适用产品 · 适用岗位、说话节奏、打招呼和追人、特殊规矩 · 适用岗位与节奏
<br>
      <b>宿*</b>：宿舍距离 · 宿舍离厂区多远？ · 宿舍啥样
<br>
      <b>索*</b>：索要电话 · 索要简历 · 索要卡已发起
<br>
      <b>体*</b>：体检费用 · 体检要多少钱？ · 体检要求
<br>
      <b>图*</b>：图标，启动线路后上号。 · 图片超过 · 图片条目不能提到公司
<br>
      <b>薪*</b>：薪资、补贴这类数字多半因岗而异，确认对目标库 · 薪资、地点但没改岗位名的，系统看不出来。勾上 · 薪资标准
<br>
      <b>延*</b>：延期到岗 · 延期提醒 · 延期未确认，请重新加载后核对。
<br>
      <b>业*</b>：业务数据存储在我们位于中国境内的服务器 · 业务数据在企业服务存续期间保留 · 业务响应失败
<br>
      <b>因*</b>：因第三方平台调整、网络故障、不可抗力导致的服务中断或数据 · 因你违反本协议 · 因违规已被平台屏蔽
<br>
      <b>展*</b>：展开处理步骤 · 展开自带的 · 展示所选区间的平台岗位原值；环比按岗位有数日的日均值计算，覆盖不足
<br>
      <b>占*</b>：占比都在同一平台里比。 · 占用已到期 · 占用已结束或正在收尾
<br>
      <b>张*</b>：张畅聊卡 · 张卡缺性别 · 张搜索畅聊卡
<br>
      <b>真*</b>：真扫红点 · 真扫一次红点 · 真实手机号
<br>
      <b>执*</b>：执行被打断 · 执行超时 · 执行设备未连接
<br>
      <b>指*</b>：指定的平台账号无效 · 指定的平台账号已变化或未就绪 · 指示灯更新失败
<br>
      <b>中*</b>：中断等待 · 中间页面没快过 · 中途切去别的窗口，再切回来
<br>
      <b>周*</b>：周六、周日约六成 · 周末少打一些 · 周前活跃
<br>
      <b>逐*</b>：逐个岗位串行抓取，岗位多时要等几分钟。 · 逐人生成话术 · 逐日投入产出
<br>
      <b>装*</b>：装好后自动继续 · 装好后自动重新打开。 · 装上扩展。
<br>
      <b>状*</b>：状态复核不一致，本次未重复提交；等待下次时段或人工处理 · 状态复核完成，已符合当前时段 · 状态上报失败，将在下一轮重试
<br>
      <b>字*</b>：字段读取契约异常： · 字段缺失拦截 · 字母或下划线开头
<br>
      <b>坐*</b>：坐班文职 · 坐等简历 · 坐席忙或未就绪
<br>
      <b>积*</b>：积分不足 · 积分框上
<br>
      <b>及*</b>：及以上学历 · 及以下学历
<br>
      <b>即*</b>：即将重启 · 即可升级。
<br>
      <b>技*</b>：技能不够 · 技能与亮点
<br>
      <b>健*</b>：健康不过 · 健康证可以入职后补吗？
<br>
      <b>降*</b>：降级固定话术 · 降级试「
<br>
      <b>节*</b>：节假日、短期收不收 · 节假日怎么放？
<br>
      <b>桔*</b>：桔子招聘 · 桔子招聘蓝领版
<br>
      <b>旧*</b>：旧回复记录隔离写盘失败 · 旧模板活跃度：
<br>
      <b>距*</b>：距上次「无需回复」无新消息 · 距上次扫描不足节流间隔
<br>
      <b>空*</b>：空闲后会自动拨出 · 空闲时少扫列表
<br>
      <b>控*</b>：控制台，请联系我们 · 控制台暂时连不上，请稍后再试
<br>
      <b>扣*</b>：扣搜索加油包 · 扣推荐额度
<br>
      <b>库*</b>：库里已有号 · 库里原本缺这一样
<br>
      <b>跨*</b>：跨出口不补 · 跨来源靠
<br>
      <b>领*</b>：领到前序计划结转额 · 领取中控任务
<br>
      <b>另*</b>：另外还会说给 · 另一条复聊腿正在跑
<br>
      <b>流*</b>：流程执行失败且释放未确认 · 流失了也算
<br>
      <b>门*</b>：门店地址 · 门店服务
<br>
      <b>名*</b>：名额还是满的 · 名额已满或冷却期内
<br>
      <b>昵*</b>：昵称、邮箱、所属租户与角色权限 · 昵称与姓名相近
<br>
      <b>聘*</b>：聘浏览器窗口再点 · 聘中」；自动招人不会自己打开，要不要跑仍由你
<br>
      <b>普*</b>：普工、分拣、骑手 · 普工模板
<br>
      <b>骑*</b>：骑手模板 · 骑手配送
<br>
      <b>欠*</b>：欠账超过 · 欠账队列
<br>
      <b>渠*</b>：渠道的首次招呼语不一致，请统一后再保存模板。 · 渠道没保存成功，请重试
<br>
      <b>任*</b>：任务超过 · 任务卡死超
<br>
      <b>申*</b>：申请间隔和时段 · 申请时段
<br>
      <b>深*</b>：深夜不对平台做自动操作 · 深夜硬闸前后托管不跑、试用判不出好坏
<br>
      <b>省*</b>：省市区县 · 省整轮空耗
<br>
      <b>识*</b>：识别结果尚未保存或已变化，请重试；仍失败时重新打开核对 · 识别结果已变化，请核对最新内容后保存
<br>
      <b>事*</b>：事件晚到、回调已注销 · 事件未交付：
<br>
      <b>视*</b>：视频处理中 · 视频上传失败
<br>
      <b>说*</b>：说的工资是到手的吗？ · 说的时候，注意什么
<br>
      <b>套*</b>：套餐权益 · 套用我的模版
<br>
      <b>违*</b>：违规警告已变化，请重新确认 · 违禁词、发消息上限、不合适的人先筛掉，这些是系
<br>
      <b>问*</b>：问题改过，和公司那条不是同一个问题 · 问题和答案都要填
<br>
      <b>细*</b>：细条昨天此刻前触达的 · 细条昨天同一时刻为止
<br>
      <b>想*</b>：想接着用原号，在招聘浏览器里切回它，再在 · 想接着用原号就在招聘浏览器里切回
<br>
      <b>向*</b>：向企业用户提供。你点击「登录」即表示已阅读并同意本协议 · 向新候选人打招呼后，AI
<br>
      <b>协*</b>：协议变更与终止 · 协作产出
<br>
      <b>姓*</b>：姓名、年龄、地区、工作经历、期望等 · 姓名与电话
<br>
      <b>性*</b>：性别不限 · 性别要求
<br>
      <b>续*</b>：续期超时 · 续期失败
<br>
      <b>验*</b>：验证码、操作过频或平台拒绝 · 验证码已提交，稍等
<br>
      <b>意*</b>：意向度分析中 · 意向求职者
<br>
      <b>隐*</b>：隐私与安全性 · 隐私政策
<br>
      <b>又*</b>：又停在这一层上 · 又在当前
<br>
      <b>于*</b>：于本岗位所有复聊时段。 · 于微信号和会话，不提供固定预览。
<br>
      <b>与*</b>：与附件简历 · 与筛选无关
<br>
      <b>远*</b>：远程视频认证 · 远程桌面断开了
<br>
      <b>云*</b>：云电话取号 · 云电话虚拟号
<br>
      <b>粘*</b>：粘贴导入 · 粘贴路径
<br>
      <b>站*</b>：站点读取失败 · 站点停招
<br>
      <b>助*</b>：助理配置中的固定材料 · 助手读取失败
<br>
      <b>撞*</b>：撞过风控 · 撞上风控
<br>
      <b>租*</b>：租车多少钱？ · 租车没跑满会扣钱吗？
<br>
      <b>昨*</b>：昨天此刻 · 昨晚拿到的号，等了一夜
<br>
      <b>左*</b>：左边选一个助手，或新建。 · 左侧菜单上此刻没有「
<br>
      <b>作*</b>：作为招聘方 · 作用域已结束
<br>
      <b>几*</b>：几点下班？
<br>
      <b>计*</b>：计数勿静默
<br>
      <b>间*</b>：间了，祝您找工作顺利
<br>
      <b>兼*</b>：兼捞失联
<br>
      <b>捡*</b>：捡回联系方式会关掉
<br>
      <b>见*</b>：见弹出提示
<br>
      <b>叫*</b>：叫醒让过路的复聊
<br>
      <b>阶*</b>：阶段效率
<br>
      <b>截*</b>：截至昨日
<br>
      <b>介*</b>：介入记录；历史记录可能不完整。
<br>
      <b>精*</b>：精确补账
<br>
      <b>纠*</b>：纠正提交失败
<br>
      <b>居*</b>：居住区域
<br>
      <b>举*</b>：举手了，等你回复
<br>
      <b>句*</b>：句手打了。
<br>
      <b>具*</b>：具体做什么工作？
<br>
      <b>觉*</b>：觉得您很适合这个岗位，感兴趣的话，可以投递一份简历。
<br>
      <b>考*</b>：考勤周期
<br>
      <b>壳*</b>：壳说不用换了
<br>
      <b>框*</b>：框上原话
<br>
      <b>拦*</b>：拦下浏览器前进
<br>
      <b>老*</b>：老模板可以从下面挑一个更新
<br>
      <b>冷*</b>：冷却只保留在内存态
<br>
      <b>利*</b>：利用本产品从事违法违规活动
<br>
      <b>路*</b>：路径已经无法定位
<br>
      <b>幂*</b>：幂等去重
<br>
      <b>描*</b>：描述一并更新
<br>
      <b>某*</b>：某个网站连着出错之后先停一会儿，免得白折腾。
<br>
      <b>能*</b>：能预支工资吗？
<br>
      <b>逆*</b>：逆向、破解、干扰本产品或绕过其安全与频控机制
<br>
      <b>爬*</b>：爬取、导出候选人数据用于招聘以外的用途
<br>
      <b>跑*</b>：跑哪个平台？
<br>
      <b>碰*</b>：碰过页面
<br>
      <b>凭*</b>：凭据仅保存在你的电脑上
<br>
      <b>屏*</b>：屏幕可用区
<br>
      <b>起*</b>：起才有数据
<br>
      <b>气*</b>：气泡之间的停顿被撤了
<br>
      <b>千*</b>：千万元块岁以
<br>
      <b>迁*</b>：迁移标记写不进
<br>
      <b>区*</b>：区县市旗
<br>
      <b>扰*</b>：扰您了，祝您早日找到满意的工作
<br>
      <b>容*</b>：容易被当成机器人。
<br>
      <b>若*</b>：若日常在另一台电脑上运行
<br>
      <b>少*</b>：少给它们一些，多给
<br>
      <b>涉*</b>：涉及岗位：
<br>
      <b>身*</b>：身份证未收
<br>
      <b>审*</b>：审核通过后回来点「我已处理
<br>
      <b>甚*</b>：甚至导致账号封禁。建议先在
<br>
      <b>食*</b>：食宿保障
<br>
      <b>受*</b>：受影响动作待核实
<br>
      <b>授*</b>：授权后自动补传。
<br>
      <b>双*</b>：双选岗位或微信联系状态已变更
<br>
      <b>水*</b>：水电费怎么算？
<br>
      <b>顺*</b>：顺延下一个
<br>
      <b>瞬*</b>：瞬时失败
<br>
      <b>探*</b>：探针无动静
<br>
      <b>腾*</b>：腾出名额后开启
<br>
      <b>题*</b>：题有问题
<br>
      <b>替*</b>：替你配好了
<br>
      <b>挑*</b>：挑个岗位开
<br>
      <b>投*</b>：投递驱动型
<br>
      <b>晚*</b>：晚班最晚跑到几点？
<br>
      <b>温*</b>：温和问一句哪里不合适，给他个台阶
<br>
      <b>勿*</b>：勿清空记录。
<br>
      <b>吸*</b>：吸引力待优化
<br>
      <b>习*</b>：习惯已学会
<br>
      <b>显*</b>：显示已关联的
<br>
      <b>限*</b>：限制沟通。建议调低岗位每日招呼上限和「58平台设
<br>
      <b>响*</b>：响应与请求令牌不一致
<br>
      <b>心*</b>：心跳更新失败
<br>
      <b>信*</b>：信息如何使用
<br>
      <b>形*</b>：形象不合
<br>
      <b>休*</b>：休息怎么安排？
<br>
      <b>须*</b>：须为有效的正数
<br>
      <b>渲*</b>：渲染未就绪
<br>
      <b>押*</b>：押金什么时候退？
<br>
      <b>严*</b>：严格交付
<br>
      <b>沿*</b>：沿用已锚岗位
<br>
      <b>养*</b>：养号看卡上限
<br>
      <b>邀*</b>：邀请到访
<br>
      <b>疑*</b>：疑似下线
<br>
      <b>异*</b>：异常行为
<br>
      <b>英*</b>：英文字母识别
<br>
      <b>右*</b>：右上角打开「开发者模式」
<br>
      <b>余*</b>：余下下轮继续
<br>
      <b>语*</b>：语音外呼服务
<br>
      <b>允*</b>：允许访问「下载」文件夹
<br>
      <b>载*</b>：载入新版本
<br>
      <b>早*</b>：早就聊过跳过
<br>
      <b>造*</b>：造成的后果由你承担
<br>
      <b>摘*</b>：摘要，打开详情查看简历和沟通记录。
<br>
      <b>长*</b>：长白班说明
<br>
      <b>政*</b>：政策更新与联系
<br>
      <b>支*</b>：支持的网站都已经开通了。
<br>
      <b>值*</b>：值得看一眼。
<br>
      <b>置*</b>：置位回执未确认
<br>
      <b>注*</b>：注意：没开自动招人的岗位也会被一起开跑。确认
<br>
      <b>抓*</b>：抓取岗位详情
<br>
      <b>专*</b>：专注岗位不接着补跑
<br>
      <b>子*</b>：子进程已停止
<br>
      <b>阻*</b>：阻塞删除
<br>
      <b>兙*</b>：兙兡嗧桛烪瓧瓰瓱瓼甅
<br>
      <b>/*</b>：/半年 · /本周 · /到岗 · /短期 · /封禁 · /干满 · /刚刚 · /回复 · /每周 · /门店 · /面议 · /昵称 · /配置 · /频繁 · /屏蔽 · /日结 · /扫码 · /时薪 · /行业 · /应届 · /中技 · /昨日
<br>
      <b>已*</b>：已采用 · 已等 · 已读到 · 已改名 · 已关门 · 已记「 · 已加载 · 已将「 · 已交回 · 已聚合 · 已拦下 · 已录 · 已落定 · 已拿 · 已屏蔽 · 已取过 · 已全选 · 已收款 · 已收起 · 已推荐 · 已选中 · 已在途
<br>
      <b>未*</b>：未按 · 未打开 · 未改写 · 未回写 · 未加上 · 未开始 · 未开页 · 未锚定 · 未授权 · 未停招 · 未托管 · 未下单 · 未选中 · 未知。 · 未注册
<br>
      <b>不*</b>：不补发 · 不补卡 · 不弹框 · 不加了 · 不开窗 · 不停机 · 不同意 · 不限。 · 不新鲜
<br>
      <b>个*</b>：个不在 · 个回调 · 个可开 · 个排后 · 个匹配 · 个渠道 · 个全选 · 个上限 · 个停用
<br>
      <b>没*</b>：没聊通 · 没列到 · 没权限 · 没停成 · 没问到 · 没兴趣 · 没资料
<br>
      <b>上*</b>：上次： · 上个月 · 上海 · 上轮前 · 上午多 · 上一版 · 上撞到
<br>
      <b>无*</b>：无标签 · 无法从 · 无法和 · 无返回 · 无话头 · 无输出 · 无锡
<br>
      <b>发*</b>：发布地 · 发送」 · 发送到 · 发微信 · 发我 · 发薪日
<br>
      <b>去*</b>：去登录 · 去接手 · 去开启 · 去修复 · 去修改 · 去应用
<br>
      <b>停*</b>：停手超 · 停手了 · 停用后 · 停在第 · 停招后 · 停招中
<br>
      <b>下*</b>：下次： · 下个月 · 下轮补 · 下午多 · 下线中 · 下载中
<br>
      <b>待*</b>：待定岗 · 待简历 · 待命中 · 待培育 · 待验真
<br>
      <b>后*</b>：后端按 · 后过期 · 后面试 · 后启用 · 后退
<br>
      <b>打*</b>：打断这 · 打够 · 打开中 · 打扰了
<br>
      <b>等*</b>：等插件 · 等窗 · 等满 · 等前置
<br>
      <b>点*</b>：点不了 · 点到过 · 点到了 · 点下方
<br>
      <b>号*</b>：号补采 · 号掉线 · 号歇到 · 号已存
<br>
      <b>天*</b>：天津 · 天命中 · 天缺口 · 天之外
<br>
      <b>条*</b>：条后面 · 条示例 · 条未读 · 条照用
<br>
      <b>我*</b>：我发起 · 我沟通 · 我加他 · 我看过
<br>
      <b>补*</b>：补附件 · 补聊天 · 补确认
<br>
      <b>大*</b>：大连 · 大兴」 · 大约
<br>
      <b>工*</b>：工餐 · 工程师 · 工作中
<br>
      <b>共*</b>：共录 · 共情 · 共享号
<br>
      <b>将*</b>：将绑定 · 将沿用 · 将以下
<br>
      <b>看*</b>：看过的 · 看过我 · 看好你
<br>
      <b>离*</b>：离家近 · 离校- · 离职了
<br>
      <b>南*</b>：南昌 · 南京 · 南宁
<br>
      <b>人*</b>：人未回 · 人未接 · 人写的
<br>
      <b>岁*</b>：岁数 · 岁以上 · 岁以下
<br>
      <b>听*</b>：听不见 · 听得见 · 听懂了
<br>
      <b>页*</b>：页该岗 · 页说共 · 页重扫
<br>
      <b>在*</b>：在求职 · 在推进 · 在校生
<br>
      <b>只*</b>：只补后 · 只对我 · 只支持
<br>
      <b>总*</b>：总裁 · 总监 · 总经理
<br>
      <b>比*</b>：比如问 · 比心
<br>
      <b>别*</b>：别手改 · 别重发
<br>
      <b>传*</b>：传视频 · 传图片
<br>
      <b>答*</b>：答案里 · 答疑
<br>
      <b>导*</b>：导出中 · 导入中
<br>
      <b>到*</b>：到岗： · 到岗了
<br>
      <b>登*</b>：登录名 · 登录中
<br>
      <b>多*</b>：多半在 · 多地址
<br>
      <b>防*</b>：防空耗 · 防重复
<br>
      <b>福*</b>：福利 · 福州
<br>
      <b>改*</b>：改分组 · 改结果
<br>
      <b>公*</b>：公里 · 公司级
<br>
      <b>归*</b>：归纳 · 归纳为
<br>
      <b>海*</b>：海口 · 海外
<br>
      <b>含*</b>：含地址 · 含金额
<br>
      <b>合*</b>：合肥 · 合伙人
<br>
      <b>记*</b>：记离职 · 记问题
<br>
      <b>检*</b>：检测中 · 检查中
<br>
      <b>仅*</b>：仅本人 · 仅名字
<br>
      <b>开*</b>：开工了 · 开启中
<br>
      <b>冷*</b>：冷静 · 冷却后
<br>
      <b>免*</b>：免扣 · 免匹配
<br>
      <b>内*</b>：内推 · 内执行
<br>
      <b>你*</b>：你定的 · 你攒的
<br>
      <b>起*</b>：起不来 · 起停掉
<br>
      <b>扫*</b>：扫到第 · 扫一扫
<br>
      <b>试*</b>：试拉第 · 试了
<br>
      <b>收*</b>：收藏的 · 收藏了
<br>
      <b>说*</b>：说出去 · 说通勤
<br>
      <b>太*</b>：太老 · 太原
<br>
      <b>同*</b>：同步中 · 同组
<br>
      <b>嫌*</b>：嫌薪资 · 嫌远
<br>
      <b>项*</b>：项任务 · 项资料
<br>
      <b>小*</b>：小程序 · 小蓝桔
<br>
      <b>需*</b>：需去 · 需要该
<br>
      <b>续*</b>：续签 · 续退避
<br>
      <b>应*</b>：应届生 · 应用中
<br>
      <b>占*</b>：占了 · 占用行
<br>
      <b>重*</b>：重庆 · 重新约
<br>
      <b>主*</b>：主导航 · 主任
<br>
      <b>转*</b>：转向 · 转账
<br>
      <b>最*</b>：最老 · 最少
<br>
      <b>按*</b>：按放行
<br>
      <b>澳*</b>：澳门
<br>
      <b>绑*</b>：绑定中
<br>
      <b>傍*</b>：傍晚多
<br>
      <b>报*</b>：报备中
<br>
      <b>被*</b>：被拦下
<br>
      <b>本*</b>：本进程
<br>
      <b>笔*</b>：笔记
<br>
      <b>变*</b>：变差
<br>
      <b>并*</b>：并履行
<br>
      <b>博*</b>：博士后
<br>
      <b>侧*</b>：侧默认
<br>
      <b>查*</b>：查看「
<br>
      <b>拆*</b>：拆条中
<br>
      <b>常*</b>：常州
<br>
      <b>成*</b>：成都
<br>
      <b>触*</b>：触控板
<br>
      <b>串*</b>：串号
<br>
      <b>纯*</b>：纯读。
<br>
      <b>次*</b>：次没成
<br>
      <b>粗*</b>：粗筛过
<br>
      <b>错*</b>：错误码
<br>
      <b>弹*</b>：弹持久
<br>
      <b>店*</b>：店员
<br>
      <b>定*</b>：定到「
<br>
      <b>丢*</b>：丢结果
<br>
      <b>董*</b>：董事
<br>
      <b>动*</b>：动作：
<br>
      <b>冻*</b>：冻结
<br>
      <b>额*</b>：额度满
<br>
      <b>非*</b>：非法
<br>
      <b>分*</b>：分享人
<br>
      <b>复*</b>：复聊中
<br>
      <b>赶*</b>：赶集
<br>
      <b>岗*</b>：岗让位
<br>
      <b>高*</b>：高职
<br>
      <b>给*</b>：给第
<br>
      <b>挂*</b>：挂载库
<br>
      <b>广*</b>：广州
<br>
      <b>逛*</b>：逛一逛
<br>
      <b>贵*</b>：贵阳
<br>
      <b>哈*</b>：哈尔滨
<br>
      <b>还*</b>：还开着
<br>
      <b>和*</b>：和其中
<br>
      <b>核*</b>：核对中
<br>
      <b>画*</b>：画像
<br>
      <b>换*</b>：换个号
<br>
      <b>会*</b>：会答：
<br>
      <b>获*</b>：获取中
<br>
      <b>技*</b>：技工
<br>
      <b>济*</b>：济南
<br>
      <b>加*</b>：加进来
<br>
      <b>嘉*</b>：嘉兴
<br>
      <b>架*</b>：架构师
<br>
      <b>件*</b>：件旧账
<br>
      <b>建*</b>：建库中
<br>
      <b>阶*</b>：阶段轨
<br>
      <b>接*</b>：接管中
<br>
      <b>结*</b>：结果空
<br>
      <b>解*</b>：解绑中
<br>
      <b>今*</b>：今日共
<br>
      <b>近*</b>：近期
<br>
      <b>经*</b>：经壳在
<br>
      <b>静*</b>：静默满
<br>
      <b>旧*</b>：旧后端
<br>
      <b>就*</b>：就答
<br>
      <b>决*</b>：决定。
<br>
      <b>均*</b>：均为空
<br>
      <b>卡*</b>：卡了
<br>
      <b>扣*</b>：扣除
<br>
      <b>快*</b>：快递
<br>
      <b>昆*</b>：昆明
<br>
      <b>拉*</b>：拉取中
<br>
      <b>了*</b>：了啦哈
<br>
      <b>历*</b>：历史近
<br>
      <b>连*</b>：连续约
<br>
      <b>录*</b>：录制中
<br>
      <b>脉*</b>：脉脉
<br>
      <b>锚*</b>：锚定「
<br>
      <b>每*</b>：每人追
<br>
      <b>名*</b>：名片
<br>
      <b>明*</b>：明细见
<br>
      <b>目*</b>：目标是
<br>
      <b>能*</b>：能否
<br>
      <b>匿*</b>：匿名
<br>
      <b>年*</b>：年经验
<br>
      <b>宁*</b>：宁波
<br>
      <b>判*</b>：判重放
<br>
      <b>批*</b>：批让位
<br>
      <b>拼*</b>：拼图
<br>
      <b>前*</b>：前内
<br>
      <b>青*</b>：青岛
<br>
      <b>清*</b>：清好了
<br>
      <b>请*</b>：请回到
<br>
      <b>求*</b>：求简历
<br>
      <b>取*</b>：取于
<br>
      <b>全*</b>：全国
<br>
      <b>缺*</b>：缺失等
<br>
      <b>确*</b>：确认来
<br>
      <b>让*</b>：让后端
<br>
      <b>认*</b>：认出的
<br>
      <b>厦*</b>：厦门
<br>
      <b>筛*</b>：筛除
<br>
      <b>申*</b>：申诉
<br>
      <b>沈*</b>：沈阳
<br>
      <b>生*</b>：生效面
<br>
      <b>师*</b>：师傅」
<br>
      <b>石*</b>：石家庄
<br>
      <b>时*</b>：时段外
<br>
      <b>实*</b>：实得
<br>
      <b>视*</b>：视频号
<br>
      <b>首*</b>：首选
<br>
      <b>数*</b>：数据按
<br>
      <b>顺*</b>：顺延到
<br>
      <b>司*</b>：司机
<br>
      <b>思*</b>：思考中
<br>
      <b>搜*</b>：搜索中
<br>
      <b>算*</b>：算工资
<br>
      <b>它*</b>：它做了
<br>
      <b>提*</b>：提交中
<br>
      <b>推*</b>：推荐中
<br>
      <b>退*</b>：退出码
<br>
      <b>拖*</b>：拖动条
<br>
      <b>微*</b>：微信就
<br>
      <b>潍*</b>：潍坊
<br>
      <b>温*</b>：温州
<br>
      <b>文*</b>：文明
<br>
      <b>五*</b>：五险
<br>
      <b>武*</b>：武汉
<br>
      <b>误*</b>：误会了
<br>
      <b>西*</b>：西安
<br>
      <b>息*</b>：息栏
<br>
      <b>先*</b>：先不在
<br>
      <b>香*</b>：香港
<br>
      <b>歇*</b>：歇着到
<br>
      <b>新*</b>：新加坡
<br>
      <b>行*</b>：行无
<br>
      <b>休*</b>：休息日
<br>
      <b>修*</b>：修改「
<br>
      <b>徐*</b>：徐州
<br>
      <b>选*</b>：选一问
<br>
      <b>学*</b>：学士
<br>
      <b>巡*</b>：巡检中
<br>
      <b>烟*</b>：烟台
<br>
      <b>研*</b>：研究生
<br>
      <b>要*</b>：要求用
<br>
      <b>也*</b>：也接受
<br>
      <b>以*</b>：以下称
<br>
      <b>引*</b>：引用：
<br>
      <b>隐*</b>：隐私号
<br>
      <b>硬*</b>：硬筛过
<br>
      <b>优*</b>：优先找
<br>
      <b>原*</b>：原名
<br>
      <b>远*</b>：远程撤
<br>
      <b>暂*</b>：暂缓到
<br>
      <b>长*</b>：长沙
<br>
      <b>招*</b>：招谁
<br>
      <b>整*</b>：整批走
<br>
      <b>郑*</b>：郑州
<br>
      <b>执*</b>：执行中
<br>
      <b>直*</b>：直豆
<br>
      <b>职*</b>：职高
<br>
      <b>至*</b>：至今
<br>
      <b>智*</b>：智联或
<br>
      <b>中*</b>：中山
<br>
      <b>种*</b>：种答案
<br>
      <b>周*</b>：周二
<br>
      <b>珠*</b>：珠海
<br>
      <b>逐*</b>：逐岗需
<br>
      <b>专*</b>：专科
<br>
      <b>追*</b>：追一下
<br>
      <b>准*</b>：准备中
<br>
      <b>字*</b>：字时
<br>
      <b>自*</b>：自治区
<br>
      <b>走*</b>：走交付
<br>
      <b>做*</b>：做事
<br>
      <b>壳*</b>：小蓝桔招乎 · 应用仍在后台运行窗口已收进托盘 · 先在顶栏把线路启动起来 · 招聘浏览器组件先不拉起 · 个微企微 · 启动用内置资源 · 本次蓝桔运行内不再自动拉起 · 试用先停 · 直接退出收进托盘 · 用安装包自带的 · 招聘浏览器组件起不来 · 但组件不配套 · 其余一律不在小蓝桔里做 · 不阻断升级 · 上次升级有文件被占用 · 那次升级可能没有落地 · 升级安装中 · 按清单退回内置资源 · 本机没有这条线路 · 蓝桔起来时如果线路没在跑 · 这台电脑上的出网线路是用户启动的 · 出网线路起不来 · 别的线路不受影响 · 不认领线路 · 试用期拉起 · 试用中用不了 · 试用起不来 · 试用没过 · 试用让位之后没有启用着的
    </div>
    <div class="kv-line"><span>模拟桥总闸</span><b>${app.bridgePaused ? 'bridge/PAUSED 仍在，不发招呼、不加友、不同步平台' : '总闸文件不在'}</b></div>
    <p class="hint muted">这一行读的是本机 bridge/PAUSED 文件。文件在时，自动节拍、待招呼队列、再来、加友、外呼、群发、岗位同步都会停，平台原值不上报，回复不同步，外部导入任务不推进，登录态和异常也不记，受控浏览器和扫码页也不开，导入任务也不新建，群播和报备任务也不建，扩展也不连接，简历也不分享，当天额度也不清零，待发名单也不加入；这里没有恢复按钮。</p>
    <div class="kv-line"><span>托管运行</span><b>总闸开着时只记状态</b></div>
    <p class="hint muted">登录失效先开 15 分钟阶梯退避，手动撤窗后下一扇仍是 15 分钟，阶梯不加长。回复可以最新优先，也可以等最久的先回。打开即失败记 0/5，发到一半记 1/5。平台故障时每 30 秒只记账、不探平台；收件箱优先则实扫 0 页，然后空闲 10 分钟。定时器重算数量仍是 14，不接着触发循环；招呼还在跑时只排队再跑。退出返回成功，仍记为需要登录。当前登录状态已失效时同样停下。仅归档事件，不触发回复。窗口内没有可招呼的岗位时招呼循环直接结束。回复不再占优先级之后，接管扫描和复聊恢复。聊天连接从被踢变成未知时，尚未观察到当前账号的聊天连接。登录状态也可以是未知。打开会话未执行时，排队和执行分开记，重试仍是 0/5。收件箱挂起放开时记下已挂分钟和尝试次数。出网工具空闲 30 分钟后自己退出，这里不拉起它。今天只剩已过时段时，整天额度排不下，招呼和回复开着也不在窗口内招呼。停放满了以后可以捎带取出，已完成的会话可以再入队，待处理数不必单调下降。同一条招聘通道一次只处理一个会话，通道忙就继续等，拿到之前不打开会话。本轮回复分开记成功条数、失败条数、命令次数、排队秒数和执行秒数。回复按打开、闸门、筛选、附上、回合、发送六步记时，这里不发送。未绑定和平台默认是两种记法。硬筛挑了年龄时，邀请只记账不发出。学历只回填档次，不记学校。硬筛通过后做零模型粗登记，阶段停在沟通中。交付首选换微信时只记选择，不发出。生成下一句之前先归档已有聊天，再数这一轮对方说了几句，归档本身不触发回复。这一分钟的命令次数和失败次数分开记，不补发。招呼语确认写下后只等通道，不写到平台。联系方式还是待定、问题清单是空的时不追问。这一轮没有要简历。入站范围停在这个岗位。账号登录异常时聊天被踢下线，这里不重新登录。BOSS 今天 08:50–21:35 上班，58 今天 08:50–21:42 上班。通道挂上智联、58、鱼泡，回复锁是关的，不因为上班就回复。退避窗到点会自己结束，回复接着按等最久的先回，不连着重算定时器。上一扇是到点结束的，再失败就加到 30 分钟；手动撤过的下一扇仍是 15 分钟。同一封隔了一扇退避又被挑中时，上次命令没执行，尝试次数仍是 0/5，不累加。发到一半才会进到 1/5。本地行为读取结论是否、平台请求 0 次的，不写进主日志。登录退避开着时，招呼和打开会话停下，故障扫描仍每 30 秒记一轮，不探平台，也不等这扇窗结束。分钟汇总可以晚一点才写，这一分钟可以只有打开会话、没有发消息，不补发。招呼循环按自己的钟走，大约 20 分钟看一眼，不跟着退避窗的到点走。退避开着也照点看，窗口内没有岗位就结束，不打开平台。收件箱挂起放开不撤登录退避，也不开始回复。线索阶段只记账，不推进，不收集手机号或微信号。个人数据在故障退避窗里跳过采集，不探平台。出网工具空闲退出后，下一次调用本来会把它拉起来。这里不拉起它。窗口最小化时不还原窗口，这一轮推荐招呼跳过，不发。接管复聊排到窗口外就停下，下一轮延后，不打开会话，不探平台。这一段招呼额度到期时记下应付个数，已发仍是 0，窗口内没有岗位就不打开平台。环境退避是 5 分钟，窗口还最小化着就不还原，回复 0/1、失败记 0，重试仍是 0/5。环境退避也可以还没到 5 分钟就按自动撤除，阶梯保持不变。这里不还原窗口。登录失效时命令未执行，退避重新打开仍是 15 分钟，回复 0/1、失败记 1，重试仍是 0/5。这里不重新登录。登录状态随后可以记为未知，原因是空的，这不撤掉这扇退避。今日跟进按等最久的先回记下 8 个，已等 70 分钟，不打开会话。岗位管理写着招呼循环大约每 10 分钟看一眼，窗口内没有岗位就不打开平台。团队运行记下这一分钟 50 秒里打开会话 1 次、失败 1 次，是登录失效，不补发。这里不打开平台、不发消息。个人数据这一轮看见 BOSS 还在故障退避里，到 21:03，本轮跳过采集，不探平台。团队运行记下上一扇到点后再失败，登录退避加到 30 分钟，到 21:33，排队 0.0 秒 + 执行 5.0 秒，不重新登录。这一分钟改记成 45 秒，打开会话 1 次、失败 1 次，耗时 4983 毫秒，是登录失效，不补发。今日跟进改记来信队列已等 85 分钟，待处理 8 个，都在 10 分钟到 2 小时，不打开会话。岗位管理改记 21:03 这一眼窗口内没有可招呼的岗位，不打开平台。团队运行记下退出返回成功，仍记为需要登录，不撤掉这扇 30 分钟退避，不重新登录。随后仍是当前登录状态已失效，这扇 30 分钟退避也不撤。今日跟进记下接管复聊排到窗口外，下一轮延后 47814 秒，不打开会话，不探平台。团队运行记下托管定时器重算，数量仍是 14，不接着触发循环，不打开会话，不探平台。出网工具空闲 30 分钟后自己退出，下一次调用本来会把它拉起来，这里不拉起它，也不打开会话。今日跟进记下两封挂起放开，身份对不上，一封 57 分钟、一封 58 分钟，都试过 4 次，不撤登录退避，也不开始回复。团队运行记下这一分钟 50 秒里会话列表 1 次、失败 1 次，耗时 15 毫秒，是登录失效，不补发。今日跟进记下两封身份还没齐，这一轮先放下，就绪 0，停放 0，不开始回复。团队运行记下这一分钟 52 秒里打开会话 1 次、失败 1 次，耗时 32 毫秒，是窗口最小化，不补发，也不还原窗口。环境退避在 20:43 打开，还没到 5 分钟就按自动撤除，阶梯保持不变，这里不还原窗口。今日跟进记下空闲捎带取出 7 个，还停着 193 个，随后只归档，不触发回复。</p>
    <div class="kv-line"><span>人工回复后暂停</span><b>${esc(String(work.humanYieldMinute || 5))} 分钟</b></div>
    <div class="sec-t mt16">今天能不能从平台拉到人</div>
    ${readinessHtml(st.readiness)}
    <div class="sec-t mt16">每天最多用多少</div>
    <div class="kv-line"><span>BOSS 每天最多用多少</span><b><input id="set-boss" class="input num" type="number" min="1" max="300" value="${esc(String(caps.bossGreetPerDay || 100))}"> 个</b></div>
    <p class="hint muted">${esc(pcapLine('boss', 'BOSS'))}<button class="linkbtn" data-act="plat-cap-read" data-p="boss">重新读取</button></p>
    <div class="kv-line"><span>58 每天最多用多少</span><b><input id="set-wg" class="input num" type="number" min="1" max="300" value="${esc(String(caps.wgGreetPerDay == null ? 100 : caps.wgGreetPerDay))}"> 个</b></div>
    <p class="hint muted">${esc(pcapLine('58', '58'))}<button class="linkbtn" data-act="plat-cap-read" data-p="58">重新读取</button></p>
    ${sites.includes('yupao') ? `<div class="kv-line"><span>鱼泡每天最多用多少</span><b><input id="set-yupao" class="input num" type="number" min="1" max="300" value="${esc(String(caps.yupaoGreetPerDay == null ? 80 : caps.yupaoGreetPerDay))}"> 个</b></div>
    <p class="hint muted">${esc(pcapLine('yupao', '鱼泡'))}<button class="linkbtn" data-act="plat-cap-read" data-p="yupao">重新读取</button></p>` : ''}
    <div class="kv-line"><span>今天已经用掉</span><b>${esc(String(md.limit.used || 0))} 个</b></div>
    <div class="sec-t mt16">今日跟进里，每天给你排多少个新电话</div>
    <div class="kv-line"><span>每天</span><b><input id="set-call" class="input num" type="number" min="0" max="200" value="${esc(String(caps.callPerDay || 30))}"> 个</b></div>
    <div class="mt8"><button class="btn primary" data-act="save-set">保存额度</button></div>
    <div class="kv-line mt16"><span>微信设置</span><button class="linkbtn" data-act="set-goto-wx">微信号、加好友、跟进计划（微信每天加 ${esc(String(caps.wechatPerDay || 20))} 人在这里设）›</button></div>`;

  const display = `
    <div class="sec-t">界面语言</div>
    <p class="hint">切了立刻生效：顶栏四项、左栏六项、页面标题、账号菜单、设置里这四个分栏名会马上变英文。候选人姓名、岗位名、跟进记录这些是业务数据，仍是中文——原版英文界面下这些字段也是中文数据，不翻。正文段落还没逐句翻，所以英文状态下是中英混排，这里如实写清楚，不假装整站已经英文化。</p>
    <div class="seg-row mt8">
      <button class="btn ${(disp.language || 'zh-CN') === 'zh-CN' ? 'primary' : ''}" data-act="set-lang" data-lang="zh-CN">简体中文</button>
      <button class="btn ${disp.language === 'en-US' ? 'primary' : ''}" data-act="set-lang" data-lang="en-US">English</button>
    </div>
    <div class="sec-t mt16">主题</div>
    <div class="seg-row">
      ${[['default', '默认'], ['workwear', '工装蓝'], ['warm', '暖白'], ['national', '国庆']].map(([k, t]) => `<button class="btn ${(disp.theme || 'default') === k ? 'primary' : ''}" data-act="set-theme" data-theme="${k}">${t}</button>`).join('')}
    </div>
    <p class="hint mt8">点一下立刻换色并记住，下次打开还是这套。</p>
    <div class="sec-t mt16">关闭窗口时</div>
    <p class="hint">本程序常驻后台运行：关掉这个浏览器窗口，自动招呼仍会继续。</p>`;

  const sel = S.maintSel || {};
  ['skip', 'unfit', 'faulted', 'muted'].forEach((k) => { if (!md[k]) md[k] = { count: 0, people: [] }; });
  const selKeys = ['skip', 'unfit', 'faulted', 'muted'].filter((k) => sel[k]);
  const selAll = selKeys.length === 4;
  const nTag = (n) => (n ? '<span class="mt-tag">' + n + '</span>' : '<span class="mt-tag none">没有</span>');
  const mtRow = (k, title, tagHtml, hint, people) => `
    <div class="mt-row${sel[k] ? ' on' : ''}" data-act="maint-sel" data-k="${k}">
      <span class="mt-box${sel[k] ? ' on' : ''}"></span>
      <div class="mt-main">
        <div class="mt-h"><b>${title}</b>${tagHtml}</div>
        <p class="hint">${hint}</p>
        ${people ? '<p class="mt-people">' + people + '</p>' : ''}
      </div>
    </div>`;
  const skipPeople = (md.skip.people || []).map((x) => esc(x.name) + '（' + esc(String(x.why || '').slice(0, 14)) + '）').join('、');
  const unfitPeople = (md.unfit.people || []).map((x) => esc(x.name)).join('、');
  const faultPeople = (md.faulted.people || []).map((x) => esc(x.name) + '（' + esc(x.why) + '）').join('、');
  const mutePeople = (md.muted.people || []).map((x) => esc(x.title)).join('、');

  const maint = `
    <div class="sec-t">BOSS 主动招呼和复聊</div>
    <div class="row-between">
      <span class="hint">${md.limit.on ? '今天已经打过招呼，可以解开重来。' : '当前没有当天停手限制。'}</span>
      <button class="btn" data-act="maint-clear" data-what="limit" ${md.limit.on ? '' : 'disabled'}>解除当天限制</button>
    </div>
    <div class="sec-t mt16">让招乎重新看一遍这些人</div>
    ${mtRow('skip', '因为岗位要求被跳过的人', nTag(md.skip.count) + '<span class="mt-sub">7 天后自己消失</span>', '把岗位要求放宽之后清一下，之前被跳过的人才会重新看一遍。', skipPeople)}
    ${mtRow('unfit', '你标过「不合适」的人', nTag(md.unfit.count) + '<span class="mt-sub">6 小时后自己消失</span>', '把人从「不合适」拖回「沟通中」之后清一下，不然 6 小时内招乎还是不理他。', unfitPeople)}
    <div class="sec-t mt16">让自动招人立刻再试一次</div>
    ${mtRow('faulted', '网站出错后的暂停', nTag(md.faulted.count) + '<span class="mt-sub">不会自己消失</span>', '网站恢复了（比如你重新登录过）就清一下，马上再试。', faultPeople)}
    ${mtRow('muted', '被你关掉的微信提醒', nTag(md.muted.count) + '<span class="mt-sub">不会自己消失</span>', '清了之后，下次开自动招人这些提醒会再出现。', mutePeople)}
    <div class="row-between mt16">
      <button class="btn sm" data-act="maint-selall">${selAll ? '全不选' : '全选'}</button>
      <button class="btn sm primary" data-act="maint-clear-sel" ${selKeys.length ? '' : 'disabled'}>清掉选中的${selKeys.length ? '（' + selKeys.length + '）' : ''}</button>
    </div>
    <p class="hint mt8">这四类都是真数据：①托管扫到被岗位要求挡掉的人会记一条流水（7 天清一次）；②标「不合适」会给他 6 小时冷却，这期间 AI 不复聊、也不替他接话；③风控/被按住的托管腿 2 小时后会自己恢复；④静默的是团队运行里点过「已处理 / 稍后再说」的风险。</p>
    <div class="sec-t mt16">AI 静默</div>
    <div class="row-between">
      <span class="hint">人工接手过的候选人，AI 会先安静一阵（${esc(String(work.humanYieldMinute || 5))} 分钟）。现在有 ${esc(String(md.paused.count || 0))} 个人在静默${md.paused.people && md.paused.people.length ? '：' + md.paused.people.map((x) => esc(x.name)).join('、') : ''}。</span>
      <button class="btn" data-act="maint-clear" data-what="pause" ${md.paused.count ? '' : 'disabled'}>让 AI 马上回来</button>
    </div>`;
  const about = `
    <div class="kv-line"><span>桌面客户端</span><b>亿招通 ${esc(app.version || '2.21.0')}（网页版）</b></div>
    <div class="kv-line"><span>对照壳</span><b>招乎 ${esc(app.shellTarget || '1.1.20')} · ${esc(app.shellLabel || '小蓝桔招乎')}</b></div>
    <p class="hint muted">小蓝桔招乎。应用仍在后台运行窗口已收进托盘，这边没有原生托盘。先在顶栏把线路启动起来这件事不做：出网线路不自动拉起，招聘浏览器组件先不拉起。个微企微不在这里连接。</p>
    <div class="kv-line"><span>内置资源</span><b>启动用内置资源</b></div>
    <div class="kv-line"><span>出网线路</span><b>本次蓝桔运行内不再自动拉起</b></div>
    <div class="kv-line"><span>本机线路</span><b>本机没有这条线路</b></div>
    <p class="hint muted">蓝桔起来时如果线路没在跑，这边也不补拉。这台电脑上的出网线路是用户启动的那种，不认领线路。出网线路起不来不会从这里重试。别的线路不受影响。</p>
    <div class="kv-line"><span>试用包</span><b>试用先停</b></div>
    <p class="hint muted">「试用期拉起」不做。试用中用不了、试用起不来、试用没过，都不在这里重开。试用让位之后没有启用着的。</p>
    <div class="kv-line"><span>外壳组件</span><b>用安装包自带的</b></div>
    <p class="hint muted">招聘浏览器组件起不来这件事不在这里发生：组件不在本进程拉起。但组件不配套时也不混用。其余一律不在小蓝桔里做。</p>
    <div class="kv-line"><span>浏览器插件</span><b>${esc(app.extVersion || '未安装 · 本机用采集器脚本上报')}</b></div>
    <div class="kv-line"><span>自动操作引擎</span><b>Node ${esc(app.node || '—')} · 托管轮询</b></div>
    <div class="kv-line mt16"><span>自动安装更新</span><b>没有 · 本地文件，重启服务就是最新</b></div>
    <div class="kv-line"><span>壳的升级</span><b>不阻断升级</b></div>
    <p class="hint muted">上次升级有文件被占用、那次升级可能没有落地，都不在这个网页里重装。升级安装中不会从这里开始。按清单退回内置资源也不做。</p>
    <div class="sec-t mt16">检查更新</div>
    <div class="row-between"><span class="hint">当前 ${esc(app.version || '')} · 构建于 ${esc(app.built || '—')}</span><button class="btn" data-act="app-update">立即检查</button></div>
    <div class="sec-t mt16">运行信息</div>
    <div class="kv-line"><span>服务</span><b>PID ${esc(String(app.pid || '—'))} · Node ${esc(app.node || '—')} · 端口 ${esc(String(app.port || 8799))}</b></div>
    <div class="kv-line"><span>已运行</span><b>${esc(app.uptime || '—')}</b></div>
    <div class="kv-line"><span>数据文件</span><b>${esc(app.dbPath || 'data/db.json')}</b></div>
    <div class="kv-line"><span>数据大小</span><b>${esc(String(Math.round((app.dataBytes || 0) / 1024)))} KB</b></div>
    <div class="kv-line"><span>开机自启</span><b>${app.autostart ? '已开（开机自动跑）' : '没开'}</b></div>
    <p class="hint mt8">${esc(app.note || '')}</p>
    <div class="mt16 seg-row"><button class="btn" data-act="app-backup">备份数据</button></div>`;
  const body = tab === 'display' ? display : tab === 'maint' ? maint : tab === 'about' ? about : recruit;

  return `<div class="modal-mask" data-act="set-close">
    <div class="modal wide set-modal" data-stop="1">
      <header><h3>设置</h3><button class="x" data-act="set-close">×</button></header>
      <div class="body">
        <div class="set-wrap">
          <nav class="set-nav">
            ${tabBtn('recruit', esc(t('招聘')))}${tabBtn('display', esc(t('显示')))}${tabBtn('maint', esc(t('维护')))}${tabBtn('about', esc(t('关于')))}
          </nav>
          <div class="set-body">${body}</div>
        </div>
      </div>
    </div>
  </div>`;
}

function assistantBoard() {
  const b = S.boot || {};
  const d = candState.personal || {};
  const t = d.today || {};
  const trend = d.trend || [];
  const cards = d.asstCards || [];
  const cardHtml = cards.map((c) => `<div class="asst-card${Number(c.cur) === 0 ? ' zero' : ''}" title="${esc(c.note || '')}">
      <div class="asst-card-k">${esc(c.label)}</div>
      <div class="asst-card-v">${c.cur}<i>${esc(c.unit)}</i>${Number(c.cur) === 0 ? '<span class="asst-badge zero">暂无</span>' : (c.pct == null ? '' : `<span class="asst-badge${c.pct < 0 ? ' down' : ''}">${c.pct >= 0 ? '↑' : '↓'} ${Math.abs(c.pct)}%</span>`)}</div>
      <div class="asst-card-avg">过去 7 天日均 ${c.avgText} ${esc(c.unit)}</div>
      <div class="asst-bar"><span>今日</span><b><i style="width:${c.todayPct}%"></i></b></div>
      <div class="asst-bar"><span>日均</span><b><i style="width:${c.avgPct}%"></i></b></div>
    </div>`).join('');
  const running = (b.hostingToday && b.hostingToday.opened) || 0;
  // §85 #5：第三段改用「微信 N 个号」原版口径后，slot 只留在别处使用，这里不再引用
  const overdue = (b.brief && b.brief.today && b.brief.today.overdue) || 0;
  const interviews = (b.brief && b.brief.today && b.brief.today.interviews) || 0;
  const onboard = (b.brief && b.brief.today && b.brief.today.onboard) || 0;
  const stuck = (b.brief && b.brief.today && b.brief.today.stuck) || 0;
  const remaining = b.remaining || 0;
  // 「停手等你」只数真要人做决定的：面试逾期（改期/标清楚）、今天该报到（到没到）、
  // 今天面试（确认时间）。对话卡住是「该催一下」，不进这个数，单独写在后面。
  const pending = overdue + interviews + onboard;
  const pbit = [];
  if (overdue) pbit.push(overdue + ' 个面试时间已过还没确认');
  if (interviews) pbit.push(interviews + ' 个今天面试');
  if (onboard) pbit.push(onboard + ' 个今天该报到');
  if (stuck) pbit.push('另有 ' + stuck + ' 段对话卡住（该催一下，不在上面这条数里）');
  const pendingText = pbit.length ? pbit.join(' · ') : ('队列里还有 ' + remaining + ' 件待跟进');
  const nowD = new Date();
  const wk = '日一二三四五六'[nowD.getDay()];
  const subline = `${nowD.getMonth() + 1}月${nowD.getDate()}日星期${wk}`;
  return `<div class="asst-board">
    <div class="asst-board-head">
      <div class="asst-t"><h1>亿招通助手</h1><span>${subline}</span></div>
      <span class="asst-pill${running ? '' : ' stop'}" title="复刻口径：N = 当前开着托管的岗位数；原版第二段是任务数或上次巡检时间">${running ? `在干活 · ${running} 个岗位在自动招人` : '已停手'} · 微信 ${S.boot.wechat && S.boot.wechat.bound ? 1 : 0} 个号</span>
    </div>
    <div class="asst-sec"><b>今日收获</b><span>对比过去 7 个完整自然日的日均值</span></div>
    <div class="asst-cards">${cardHtml}</div>
    <a class="asst-pending" href="#/today">
      <div><b>招乎停手等你 ${pending} 条</b><span>${pendingText}</span></div>
      <span class="asst-go">去处理</span>
    </a>
  </div>`;
}

function renderAssistant() {
  const thread = S.assistant;
  return `<div class="main">
    <div class="assistant">
      ${assistantBoard()}
      <div class="thread${thread.length ? '' : ' is-empty'}" id="thread">
        ${thread.length ? thread.map((m, i) => `<div class="row ${m.role === 'me' ? 'right' : 'left'}" style="display:flex">
          <div class="msg-meta">
            <div class="bubble">${inlineReasonLink(esc(m.text), m, i)}</div>
            ${(m.following && m.following.total) ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:6px"><span class="brief-lb">在跟</span><button class="brief-chip follow" data-act="brief-follow" data-mid="${i}" title="看组里在跟的 ${m.following.total} 个人，按阶段排">组里 ${m.following.total} 个在跟</button></div>` : ''}
            ${(m.late || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">待确认</span>${m.late.map((x) => `<button class="brief-chip overdue" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="打开 ${esc(x.name)} 的跟进记录，改期或确认面试结果">${esc(x.name)}<i>${lateText(x.minutesLate)}</i></button>`).join('')}</div>` : ''}
            ${(m.todo || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">去处理</span>${m.todo.map((x) => `<button class="brief-chip ${x.kind}" data-act="brief-cand" data-id="${esc(x.candidateId)}">${esc(x.name)}<i>今天面试</i></button>`).join('')}</div>` : ''}
            ${(m.stale || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">静了</span>${m.stale.map(staleChip).join('')}</div>` : ''}
            ${(((m.yesterday || {}).drops) || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">少做</span>${((m.yesterday || {}).drops).map((x) => `<button class="brief-chip drop" data-act="brief-member" data-name="${esc(x.name)}" title="看 ${esc(x.name)} 名下在跟的候选人，确认是不是真少了">${esc(x.name)}<i>${x.prev - x.cur} 条没了</i></button>`).join('')}</div>` : ''}
            ${(m.idle || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">没动手</span>${m.idle.map((x) => `<button class="brief-chip idle" data-act="brief-member" data-name="${esc(x.name)}" title="看 ${esc(x.name)} 名下在跟的 ${x.following} 个候选人">${esc(x.name)}<i>${x.following} 个在跟</i></button>`).join('')}</div>` : ''}
            ${(m.lostPositions || []).filter((x) => x.count >= 2).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">流失岗位</span>${(m.lostPositions || []).filter((x) => x.count >= 2).map((x) => `<button class="brief-chip lost" data-act="brief-pos" data-id="${esc(x.positionId)}" title="去「${esc(x.title)}」看这个岗位的历史流失">${esc(x.title)}<i>${x.count} 人</i></button>`).join('')}</div>` : ''}
            ${(m.lost || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">流失</span>${m.lost.map((x) => (x.gone ? `<span class="brief-chip lost gone" title="${esc(x.name)} 的档案不在库里了，只剩这条流失记录">${esc(x.name)}<i>${esc(x.reason)}</i></span>` : `<button class="brief-chip lost" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="看 ${esc(x.name)} 为什么走（${esc(x.reason)}）">${esc(x.name)}<i>${esc(x.reason)}</i></button>`)).join('')}</div>` : ''}
            ${(m.lostReasons || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">流失原因</span>${(m.lostReasons || []).map((x) => `<button class="brief-chip lost" data-act="brief-lost-reason" data-reason="${esc(x.reason)}" data-mid="${i}" title="看「${esc(x.reason)}」走的 ${x.count} 个人">${esc(x.reason)}<i>${x.count} 人</i></button>`).join('')}</div>` : ''}
            ${(m.hires || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">入职</span>${(m.hires || []).map((x) => `<button class="brief-chip hire" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="看 ${esc(x.name)} 的档案和跟进记录">${esc(x.name)}<i>入职</i></button>`).join('')}</div>` : ''}
            ${(m.stuck || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">卡住</span>${(m.stuck || []).map((x) => `<button class="brief-chip stuck" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="${esc(x.why)}，最后一句「${esc(x.lastText)}」">${esc(x.name)}<i>${x.kind === 'no-reply' ? '没人接' : `连发 ${x.tailN || 2} 条`}</i></button>`).join('')}</div>` : ''}
            ${((m.iv || {}).missedList || []).length ? `<div class="brief-todo" style="border:0;padding-left:0;margin-top:4px"><span class="brief-lb">没到</span>${((m.iv || {}).missedList || []).map((x) => `<button class="brief-chip noshow${x.cold ? ' cold' : ''}" data-act="brief-cand" data-id="${esc(x.candidateId)}" title="${x.cold ? `约完之后没再联系过他，点开看是不是漏了跟进` : `看 ${esc(x.name)} 的档案，确认是没来还是没记`}">${esc(x.name)}<i>${x.cold ? '没到·断线' : '没到'}</i></button>`).join('')}</div>` : ''}
            <div class="msg-time" style="${m.role === 'me' ? 'text-align:right' : ''}">${hhmm(m.at)}</div>
          </div>
        </div>`).join('') : `
          <div class="hello">
            <div class="hello-mark">${ICON.spark}</div>
            <h1>亿招通，一招就到位</h1>
            <p>我是亿招通助手，可以帮你查今天的活、看岗位、改自动招人的设置。</p>
          </div>
          <div class="hint-lead">试试这样问</div>
          <div class="hint-grid">
            ${[['昨天做得怎么样？'], ['今天还剩多少活？'], ['现在在招哪些岗位？'], ['自动招人的设置是什么？'], ['微信额度还有多少？']]
              .map(([t]) => `<button class="hint-card" data-hint="${esc(t)}">${esc(t)}</button>`).join('')}
          </div>`}
      </div>
      <div class="composer">
        <div class="box">
          <textarea id="asst-input" placeholder="问亿招通助手…（Enter 发送）"></textarea>
          <button class="btn primary" data-act="asst-send">${ICON.send} 发送</button>
        </div>
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 知识库 ------------------------------ */
const kn = {
  data: null,
  tab: 'home',        // home | lib | pos | sites | gaps（§57 按库组织）
  libId: '',        // 当前点开的库
  sedOpen: false,   // 岗位沉淀里「停招 / 已删」展开
  q: '',
  district: '',
  group: '',   // 招聘地点按客户/厂分组筛选，空串表示全部
  sort: 'default',
  posId: '',        // 从「岗位沉淀」点进来时只看这个岗位的问答
  posTitle: '',
  skipConfirm: false,  // default | used | unused
  hl: '',           // 从聊天里的「引自…」跳过来时高亮的那条
  modal: null,      // {kind:'site'|'qa'|'import', draft, tab, text, rows, parsed}
  resume: null,     // {candidate, resume, z, page}
};

/* ------------------------------ 托管 / 一键开启 / 模板 ------------------------------ */
const host = {
  data: null,           // GET /api/hosting
  panel: null,          // {open, search, filter}
  oc: null,             // {open, picked, mode, greetPerDay, checks, pre}
  tpl: null,            // {open, data, tab, pick, applyTo[], positionId, saveName, saveScope}
  result: null,         // GET /api/one-click
  members: null,        // 可选的岗位负责人
  posEdit: null,        // {open, id, form}
  posQa: null,          // {open, id, title, list, error, saving}
  posNew: null,         // {open, form, error, saving}
};

/* 打开「一键开启托管」时和改选岗位时，都重新跑一次预检 */
async function ocPreflight() {
  if (!host.oc || !host.oc.open) return;
  const r = await postSafe('/api/one-click/preflight', { ids: host.oc.picked || [] });
  if (!r.ok) return;
  host.oc.checks = r.data.checks || [];
  host.oc.pre = r.data;
  if (host.oc.open) await render();
}

function renderOcModal() {
  const o = host.oc;
  if (!o || !o.open) return '';
  const st = host.data || { cap: 5, used: 0, positions: [] };
  const picked = o.picked || [];
  const left = Math.max(0, st.cap - st.used);
  const rows = (st.positions || []).map((p) => {
    const checked = picked.includes(p.id);
    const blocked = p.paused || p.hosted;
    const tag = p.hosted
      ? '<span class="tag ok">已托管</span>'
      : (p.paused ? '<span class="tag skip">已停招</span>' : '');
    return `<label class="oc-row ${blocked ? 'dim' : ''}">
      <input type="checkbox" data-stop data-oc-pick="${esc(p.id)}" ${checked ? 'checked' : ''} ${blocked ? 'disabled' : ''}>
      <span class="oc-main">
        <span class="oc-title">${esc(p.title)}</span>
        <span class="oc-sub">${esc(p.customer)} · ${esc(p.platformsLabel || '')}${p.hosted ? ` · 今日已打 ${p.used}/${p.greetPerDay || 30}` : ''}</span>
      </span>
      ${tag}
    </label>`;
  }).join('');
  const checks = (o.checks || []).map((c) => `<div class="chk ${c.level}">
      <span class="cdot"></span>
      <div><div class="t">${esc(c.title)}</div><div class="b">${esc(c.body)}</div></div>
    </div>`).join('');
  const blockedByCheck = (o.checks || []).some((c) => c.level === 'block');
  const intro = o.checking
    ? '<div class="muted" style="margin-bottom:10px">正在读取最新的知识、招聘地点、微信号和运行环境状态…</div>'
    : '<div class="muted" style="margin-bottom:10px">开启前检查 · 对齐招乎 1.1.19 OneClickEnableDialog（本机预检，不解闸自动打招呼）</div>';
  return `<div class="modal-mask" data-act="oc-close">
    <div class="modal wide" data-stop>
      <header><h3>一键开启托管</h3><button class="x" data-act="oc-close">×</button></header>
      <div class="body">
        ${intro}
        <div class="oc-head"><b>开哪些岗位</b>
          <span class="muted">已选 ${picked.length} / 最多 ${st.cap} 个 · 已托管 ${st.used} 个 · 还能开 ${left} 个</span>
        </div>
        <div class="hp-tools" style="margin:8px 0 10px">
          <button class="btn sm ghost" data-act="oc-all" data-mode="openable">全选可开</button>
          <button class="btn sm ghost" data-act="oc-all" data-mode="none">全不选</button>
          ${(typeof posSel !== 'undefined' && posSel && posSel.size) ? '<button class="btn sm ghost" data-act="oc-all" data-mode="pos">用岗位页已勾选的 ' + posSel.size + ' 个</button>' : ''}
        </div>
        <div class="oc-list">${rows}</div>
        <div class="oc-mode">
          <div class="muted" style="font-size:12px;margin-bottom:6px">怎么打</div>
          <label class="mode-card ${o.mode !== 'advanced' ? 'on' : ''}">
            <input type="radio" name="ocmode" data-stop data-oc-mode="smart" ${o.mode !== 'advanced' ? 'checked' : ''}>
            <span><b>智能</b><span class="rec">荐</span>
              <span class="d">按平台作息招人和回复，周末少打。</span></span>
          </label>
          <label class="mode-card ${o.mode === 'advanced' ? 'on' : ''}">
            <input type="radio" name="ocmode" data-stop data-oc-mode="advanced" ${o.mode === 'advanced' ? 'checked' : ''}>
            <span><b>自定义</b><span class="d">自己定每岗每天打多少，时段先按上下班走。</span></span>
          </label>
          ${o.mode === 'advanced' ? `<div class="oc-greet">
            <span class="muted">每岗每天</span>
            <input type="number" min="1" max="200" value="${o.greetPerDay || 30}" data-stop id="oc-greet">
            <span class="muted">个 · 多岗加起来超过每天 ${(host.data && host.data.greetLine) || 60} 个的安全线，超出的部分不打</span>
          </div>` : ''}
        </div>
        ${checks ? `<div class="oc-checks"><div class="muted" style="font-size:12px;margin-bottom:6px">开启前检查</div>${checks}</div>` : ''}
      </div>
      <footer>
        <button class="btn ghost" data-act="oc-close">取消</button>
        <button class="btn primary" data-act="oc-go" ${(!picked.length || blockedByCheck) ? 'disabled' : ''}>
          ${blockedByCheck ? '预检未通过' : `一键开启${picked.length ? ` ${picked.length} 个` : ''}`}
        </button>
      </footer>
    </div>
  </div>`;
}

function hostPos(id) {
  return ((host.data && host.data.positions) || []).find((p) => p.id === id) || null;
}

function hostingBadge(id) {
  const p = hostPos(id);
  if (!p) return '';
  if (p.hosted) {
    const w = p.window || {};
    if (p.paused) return `<span class="hbadge warn" title="岗位已暂停，自动招人跟着停"><i></i>已暂停</span>`;
    // 深夜硬闸 / 风控暂停（模拟层新增状态，与后端 hostingTick 对齐）
    if (p.state === 'night') return `<span class="hbadge off" title="深夜硬闸：0 点到 6 点不对平台做自动操作，6 点后自动恢复">深夜停手</span>`;
    if (p.state === 'risk') return `<span class="hbadge warn" title="平台疑似风控，托管暂停中，2 小时后自动恢复"><i></i>风控暂停</span>`;
    if (p.state === 'sleeping') return `<span class="hbadge off" title="自动招人已开启——现在不在工作时段，${w.next ? w.next + ' 开工' : '下个工作时段继续'}">休息中</span>`;
    if (p.state === 'off') return `<span class="hbadge off" title="已过今天的上班时段，明天到点自动继续">已下班</span>`;
    if (p.state === 'capped') return `<span class="hbadge warn" title="今日招呼 ${p.used}/${p.greetPerDay}，打满了，次日归零"><i></i>今天打满了</span>`;
    return `<span class="hbadge run" title="自动招人运行中${w.until ? `，到 ${w.until}` : ''}"><i></i>招人中</span>`;
  }
  return `<span class="hbadge off" title="没开自动招人">${p.paused ? '已停招' : '未开启'}</span>`;
}

function hostToggle(id, lg) {
  const p = hostPos(id);
  const on = !!(p && p.hosted);
  const noPlan = !!(p && !p.greetPerDay && !p.hosted);
  const title = noPlan
    ? '还没配过计划 —— 先进岗位配好计划再开'
    : (on ? '关掉这个岗位的自动招人' : '打开这个岗位的自动招人');
  return `<button class="toggle ${on ? 'on' : ''} ${lg ? 'lg' : ''}" data-act="host-toggle" data-id="${esc(id)}" ${noPlan ? 'disabled' : ''} title="${esc(title)}"><i></i></button>`;
}

function planSummary(p) {
  if (!p) return '—';
  if (!p.hosted && !p.greetPerDay) return '还没配过计划';
  const mode = p.mode === 'advanced' ? '自定义' : '智能';
  const win = (p.windows || []).map((w) => `${w.start}–${w.end}`).join(' / ');
  const used = p.hosted ? `今日 ${p.used || 0}/${p.greetPerDay || 30} · ` : '';
  return `${used}${mode} · 每岗每天约 ${p.greetPerDay || 30} 个${p.replyOn ? ' · 自动回复' : ''}${win ? ` · ${win}` : ''}`;
}

function renderHostPanel() {
  const pn = host.panel;
  if (!pn || !pn.open) return '';
  const st = host.data || { cap: 5, used: 0, positions: [] };
  const q = (pn.search || '').trim().toLowerCase();
  const list = (st.positions || []).filter((p) => {
    if (pn.filter === 'on' && !p.hosted) return false;
    if (pn.filter === 'off' && p.hosted) return false;
    if (!q) return true;
    return [p.title, p.customer, p.city].join(' ').toLowerCase().includes(q);
  });
  const hpSel = host.panel.sel || new Set();
  const rows = list.length ? list.map((p) => `<div class="hp-row">
      <label style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">
        <input type="checkbox" data-stop data-hp-pick="${esc(p.id)}" ${hpSel.has(p.id) ? 'checked' : ''} ${p.paused ? 'disabled' : ''}>
        <div class="hp-main">
          <div class="hp-title">${esc(p.title)} ${hostingBadge(p.id)}</div>
          <div class="hp-sub">${esc(p.customer)} · ${esc(p.platformsLabel || '')} · ${esc(planSummary(p))}</div>
        </div>
      </label>
      ${p.paused ? '<span class="tag skip">已停招</span>' : hostToggle(p.id, true)}
    </div>`).join('') : '<div class="empty-state">没有匹配的岗位。</div>';
  const ng = (candState.runtime && candState.runtime.nightGate) || S.nightGate || null;
  const nightStrip = ng ? `<div class="note ${ng.active ? 'warn' : ''}" style="margin-bottom:10px">
      <b>${esc(ng.title || '深夜闸')}</b> · ${esc(ng.body || '深夜硬闸：0 点到 6 点不对平台做自动操作，6 点后自动恢复')}
      <span class="muted" style="margin-left:8px">恢复 ${esc(ng.resumeAt || '06:00')}</span>
    </div>` : `<div class="note" style="margin-bottom:10px"><b>深夜硬闸</b> · 0 点到 6 点不对平台做自动操作，6 点后自动恢复</div>`;
  return `<div class="modal-mask" data-act="host-panel-close">
    <div class="modal wide" data-stop>
      <header><h3>托管开关</h3><button class="x" data-act="host-panel-close">×</button></header>
      <div class="body">
        ${nightStrip}
        <div class="muted" style="font-size:12.5px;line-height:1.7">开 = 启用岗位已配好的全部计划，到点自动开跑；关 = 立即停下该岗位的自动招人。</div>
        <div class="hp-tools">
          <div class="seg">
            <button class="${pn.filter === 'all' ? 'on' : ''}" data-act="hp-filter" data-f="all">全部</button>
            <button class="${pn.filter === 'on' ? 'on' : ''}" data-act="hp-filter" data-f="on">托管中</button>
            <button class="${pn.filter === 'off' ? 'on' : ''}" data-act="hp-filter" data-f="off">未开</button>
          </div>
          <input id="hp-q" data-stop placeholder="搜岗位（名称 / 客户 / 地点）" value="${esc(pn.search || '')}">
          <button class="btn sm ghost" data-act="host-all" data-on="1">全部打开</button>
          <button class="btn sm ghost" data-act="host-all" data-on="0">全部关闭</button>
          <button class="btn sm primary" data-act="host-bulk" data-on="1">开启所选</button>
          <button class="btn sm ghost" data-act="host-bulk" data-on="0">关闭所选</button>
        </div>
        <div class="hp-list">${rows}</div>
        <div class="muted" style="font-size:12px;margin-top:10px">已开 ${st.used} / 最多 ${st.cap} 个 · 已勾选 ${(host.panel.sel && host.panel.sel.size) || 0} 个</div>
      </div>
      <footer><button class="btn ghost" data-act="host-panel-close">关闭</button></footer>
    </div>
  </div>`;
}

function renderTplModal() {
  const tp = host.tpl;
  if (!tp || !tp.open) return '';
  const d = tp.data || { items: [] };
  const items = (d.items || []).filter((t) => (tp.tab === 'mine' ? t.isMine : true));
  const list = items.length ? items.map((t) => `<div class="tpl-row">
      <div class="tpl-main">
        <div class="tpl-name">${esc(t.name)}
          <span class="tag ${t.scope === 'company' ? 'ok' : ''}">${t.scope === 'company' ? '公司模板' : '个人模板'}</span>
          ${t.refCount ? `<span class="tag">引用中 ${t.refCount}</span>` : ''}
          ${t.driftCount ? '<span class="tag warn">已单独改过</span>' : ''}
        </div>
        <div class="tpl-sub">${esc(t.author)} · 应用 ${t.applications || 0} 次 · 来源岗位：${esc(t.sourceTitle || '未记录')} · ${esc(((t.payload && t.payload.greeting) || '')).slice(0, 22)}…</div>
      </div>
      <button class="btn sm" data-act="tpl-apply" data-id="${esc(t.id)}">应用</button>
    </div>`).join('')
    : `<div class="empty-state">${tp.tab === 'mine' ? '你还没有个人模板 —— 在下面把当前岗位存成一个。' : '还没有模板 —— 在下面把当前岗位存成一个。'}</div>`;

  let pick = '';
  if (tp.pick) {
    const tpl = (d.items || []).find((x) => x.id === tp.pick);
    const ps = (host.data && host.data.positions) || [];
    const prs = ps.map((p) => {
      const on = (tp.applyTo || []).includes(p.id);
      return `<label class="oc-row">
        <input type="checkbox" data-stop data-tpl-pick="${esc(p.id)}" ${on ? 'checked' : ''}>
        <span class="oc-main"><span class="oc-title">${esc(p.title)}</span>
        <span class="oc-sub">${esc(p.customer)} · ${esc(p.platformsLabel || '')}${p.hosted ? ' · 正在托管' : ''}</span></span>
      </label>`;
    }).join('');
    pick = `<div class="tpl-pick">
      <div class="tpl-pick-head"><b>应用「${esc(tpl ? tpl.name : '')}」到岗位</b>
        <button class="btn sm ghost" data-act="tpl-all">全选</button></div>
      <div class="oc-list">${prs}</div>
    </div>`;
  }

  return `<div class="modal-mask" data-act="tpl-close">
    <div class="modal wide" data-stop>
      <header><h3>招聘模板</h3><button class="x" data-act="tpl-close">×</button></header>
      <div class="body">
        <div class="muted" style="font-size:12.5px;line-height:1.7">把当前岗位的招聘设置、首次招呼语、聊天助手及岗位业务设置存为个人或公司模板。</div>
        <div class="toolbar" style="margin:12px 0 0">
          <div class="seg">
            <button class="${tp.tab === 'mine' ? '' : 'on'}" data-act="tpl-tab" data-f="hot">热门模板</button>
            <button class="${tp.tab === 'mine' ? 'on' : ''}" data-act="tpl-tab" data-f="mine">我的模板</button>
          </div>
        </div>
        ${pick}
        ${pick ? '' : `<div class="tpl-list">${list}</div>`}
        ${tp.positionId ? `<div class="tpl-save">
          <div class="muted" style="font-size:12.5px;margin-bottom:8px">把当前岗位存成模板</div>
          <div class="tpl-save-row">
            <input id="tpl-name" data-stop placeholder="模板名称，如「白班门店」" value="${esc(tp.saveName || '')}">
            <select id="tpl-scope" data-stop>
              <option value="personal" ${tp.saveScope !== 'company' ? 'selected' : ''}>个人模板</option>
              <option value="company" ${tp.saveScope === 'company' ? 'selected' : ''}>公司模板</option>
            </select>
            <button class="btn sm" data-act="tpl-save">保存模板</button>
          </div>
          ${tp.saveError ? `<div class="note warn" style="margin-top:8px">${esc(tp.saveError)}</div>` : ''}
          <div class="muted" style="font-size:11.5px;margin-top:6px">保存走 /api/b/hosting-templates。模板招呼语条数、空行或重复内容有误时不入库；模板首次招呼语超出该平台字数上限（BOSS直聘 100、智联招聘 500、58同城 40、鱼泡 100）也不入库。首次招呼语未保存、聊天助手或岗位业务设置未完整保存、手填招聘地址未完整保存，都停在保存前。未分配托管微信号，模板里没有其他可应用的设置时，不存空模板。58 每日复聊上限沿用「58平台设置」。</div>
        </div>` : ''}
      </div>
      <footer>
        ${tp.pick
    ? `<button class="btn ghost" data-act="tpl-back">返回模板</button>
       <button class="btn" data-act="tpl-commit" ${!(tp.applyTo || []).length ? 'disabled' : ''}>应用到 ${(tp.applyTo || []).length} 个岗位</button>`
    : '<button class="btn ghost" data-act="tpl-close">关闭</button>'}
      </footer>
    </div>
  </div>`;
}

function renderPosEdit() {
  const st = host.posEdit;
  if (!st || !st.open) return '';
  const f = st.form || {};
  const owners = (host.members || []).map((m) => `<option value="${esc(m.name)}" ${f.owner === m.name ? 'selected' : ''}>${esc(m.name)}${m.role ? `（${esc(m.role)}）` : ''}${m.me ? ' · 我' : ''}</option>`).join('');
  const row = (label, key, ph, extra = '') => `<div class="field">
      <div class="k">${label}</div>
      <input class="input" id="pe-${key}" data-stop value="${esc(f[key] == null ? '' : f[key])}" placeholder="${esc(ph || '')}" ${extra}>
    </div>`;
  return `<div class="modal-mask" data-act="pos-edit-close">
    <div class="modal wide" data-stop>
      <header><h3>编辑岗位</h3><button class="x" data-act="pos-edit-close">×</button></header>
      <div class="body">
        <div class="muted" style="font-size:12.5px;line-height:1.7">改完点保存立刻生效：岗位卡片、候选人筛选、招聘话术里的岗位信息都跟着变。</div>
        <div class="grid c2" style="margin-top:12px">
          ${row('岗位名称', 'title', '如：月薪6500包装员 无重活 带薪培训', 'maxlength="40"')}
          ${row('客户 / 厂区', 'customer', '如：龙华·富泰华工业园', 'maxlength="40"')}
          ${row('工作地点', 'city', '如：深圳·龙华', 'maxlength="24"')}
          ${row('综合月薪', 'salary', '如：6500–8000 元/月', 'maxlength="30"')}
          ${row('工价', 'pay', '如：19 元/小时 + 全勤 300', 'maxlength="40"')}
          ${row('需求人数', 'headcount', '正整数，不能小于已入职人数', 'inputmode="numeric"')}
          <div class="field">
            <div class="k">负责人</div>
            <select class="input" id="pe-owner" data-stop>${owners}</select>
          </div>
          <div class="field">
            <div class="k">招聘状态</div>
            <select class="input" id="pe-status" data-stop>
              <option value="招聘中" ${f.status === '招聘中' ? 'selected' : ''}>招聘中（继续收简历）</option>
              <option value="暂停" ${f.status === '暂停' ? 'selected' : ''}>暂停（不再派新线索，自动招人跟着关）</option>
            </select>
          </div>
          <div class="field">
            <div class="k">微信聊天助手</div>
            <select class="input" id="pe-asst" data-stop>
              <option value="">不指定（用默认助手）</option>
              ${(S.boot.settings.assistants || []).map((a) => `<option value="${esc(a.id)}" ${(a.bindPositions || []).includes(st.id) ? 'selected' : ''}>${esc(a.name)}${a.enabled ? '（已启用）' : '（未启用）'}</option>`).join('')}
            </select>
            <div class="hint">候选人都加微信后由此助手接待；这里改了会同步到「聊天设置 → 微信聊天助手」的岗位绑定。</div>
          </div>
          <div class="field">
            <div class="k">招聘地址分组（组下所有地点都能推这个岗位）</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
              ${knGroups().length ? knGroups().map((g) => {
                const on = (st.groupIds || []).includes(g.id);
                return `<button class="btn sm ${on ? 'primary' : ''}" data-act="pe-gpos-toggle" data-gid="${esc(g.id)}" data-stop>${esc(g.name)}${(g.posIds || []).length ? `（${g.posIds.length}）` : ''}</button>`;
              }).join('') : '<span class="muted">还没有分组，先去「知识库 → 招聘地点」建</span>'}
            </div>
            <div class="hint">和「知识库 → 招聘地点 → ⚙ 整组绑岗位」是同一份数据，两边都能改。</div>
          </div>
        </div>
        ${st.error ? `<div class="note warn" style="margin-top:4px">${esc(st.error)}</div>` : ''}
      </div>
      <footer>
        <button class="btn ghost" data-act="pos-edit-close">取消</button>
        <button class="btn primary" data-act="pos-save" data-id="${esc(st.id)}" ${st.saving ? 'disabled' : ''}>${st.saving ? '保存中…' : '保存'}</button>
      </footer>
    </div>
  </div>`;
}

function renderPosQa() {
  const st = host.posQa;
  if (!st || !st.open) return '';
  const list = st.list || [];
  const hl = st.hl || '';
  const rows = list.map((it, i) => `<div class="qa-row${hl && hl === (it.q || '') ? ' hl' : ''}" data-i="${i}">
      <input class="input" id="qa-q-${i}" data-stop value="${esc(it.q || '')}" placeholder="候选人常问的问题（如：有没有夜班）" maxlength="40">
      <textarea class="input" id="qa-a-${i}" data-stop rows="2" placeholder="这个岗位怎么答——会直接拿去回候选人" maxlength="200">${esc(it.a || '')}</textarea>
      <div class="qa-side">
        ${(it.flags || []).length ? `<div class="qa-flag-note">被标 ${(it.flags || []).length} 次</div>` : ''}
        ${it.hits
          ? `<button class="qa-hits can" data-act="qa-hits" data-i="${i}" data-stop title="看看被 AI 用在哪几位候选人身上">用过 ${it.hits} 次</button>`
          : `<div class="qa-hits">未用过</div>`}
        <button class="btn sm ghost" data-act="qa-del" data-i="${i}" data-stop>删除</button>
      </div>
    </div>`).join('');
  return `<div class="modal-mask" data-act="pos-qa-close">
    <div class="modal wide" data-stop>
      <header><h3>岗位问答${st.title ? ` · ${esc(st.title)}` : ''}</h3><button class="x" data-act="pos-qa-close">×</button></header>
      <div class="body">
        <div class="muted" style="font-size:12.5px;line-height:1.75">AI 回候选人时<strong>先用这里的答案</strong>——同一个问题，岗位自己的说法比知识库的通版更准；这里没有的才回落到知识库。空行存的时候会被丢掉。</div>
        <div style="margin-top:12px">${rows || '<div class="muted" style="padding:6px 0">这个岗位还没有专属问答。</div>'}</div>
        <button class="btn sm" data-act="qa-add">+ 加一条</button>
        ${st.error ? `<div class="note warn" style="margin-top:10px">${esc(st.error)}</div>` : ''}
      </div>
      <footer>
        <button class="btn ghost" data-act="pos-qa-close">取消</button>
        <button class="btn primary" data-act="pos-qa-save" ${st.saving ? 'disabled' : ''}>${st.saving ? '保存中…' : '保存'}</button>
      </footer>
    </div>
  </div>`;
}

function renderPosNew() {
  const st = host.posNew;
  if (!st || !st.open) return '';
  const f = st.form || {};
  const owners = (host.members || []).map((m) => `<option value="${esc(m.name)}" ${f.owner === m.name ? 'selected' : ''}>${esc(m.name)}${m.role ? `（${esc(m.role)}）` : ''}${m.me ? ' · 我' : ''}</option>`).join('');
  const row = (label, key, ph, extra = '') => `<div class="field">
      <div class="k">${label}</div>
      <input class="input" id="pn-${key}" data-stop value="${esc(f[key] == null ? '' : f[key])}" placeholder="${esc(ph || '')}" ${extra}>
    </div>`;
  return `<div class="modal-mask" data-act="pos-new-close">
    <div class="modal wide" data-stop>
      <header><h3>新建岗位</h3><button class="x" data-act="pos-new-close">×</button></header>
      <div class="body">
        <div class="muted" style="font-size:12.5px;line-height:1.75">先建成「招聘中」的空岗位：没有候选人、没有需求说明，也不带自动招人计划。建完可以补说明、配计划再开托管。</div>
        <div class="grid c2" style="margin-top:12px">
          ${row('岗位名称', 'title', '如：月薪6500包装员 无重活 带薪培训', 'maxlength="40"')}
          ${row('客户 / 厂区', 'customer', '如：龙华·富泰华工业园（可不填）', 'maxlength="40"')}
          ${row('工作地点', 'city', '如：深圳·龙华', 'maxlength="24"')}
          ${row('综合月薪', 'salary', '如：6500–8000 元/月', 'maxlength="30"')}
          ${row('工价', 'pay', '如：19 元/小时 + 全勤 300', 'maxlength="40"')}
          ${row('需求人数', 'headcount', '正整数', 'inputmode="numeric"')}
          <div class="field">
            <div class="k">负责人</div>
            <select class="input" id="pn-owner" data-stop>${owners}</select>
          </div>
        </div>
        ${st.error ? `<div class="note warn" style="margin-top:4px">${esc(st.error)}</div>` : ''}
      </div>
      <footer>
        <button class="btn ghost" data-act="pos-new-close">取消</button>
        <button class="btn primary" data-act="pos-new-save" ${st.saving ? 'disabled' : ''}>${st.saving ? '创建中…' : '创建'}</button>
      </footer>
    </div>
  </div>`;
}

/* 时间戳 → 本地「2026-11-18 20:20」 */
function stampLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(0, 16).replace('T', ' ');
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function renderOneClickResult() {
  const d = host.result;
  const last = d && d.last;
  const head = `<div class="page-head">
      <div><div class="page-title">${esc(t('一键开启托管'))}</div>
        <div class="page-sub">${last ? `${esc(stampLabel(last.at))} · ${last.mode === 'advanced' ? '自定义' : '智能'}节奏` : '还没有记录'}</div></div>
      <div class="right"><button class="btn sm ghost" data-act="go-positions">去岗位管理</button>
        <button class="btn sm" data-act="go-today">去工作台看动态</button></div>
    </div>`;
  if (!last) {
    return `<div class="main">${head}<div class="page-body"><div class="empty-state">还没有一键开启的记录</div></div></div>`;
  }
  const opened = last.openedDetail || [];
  const leads = last.leads || 0;
  const skipped = last.skippedDetail || [];
  const openedRows = opened.length ? opened.map((p) => `<div class="oc-res-row">
      <div><div class="oc-title">${esc(p.title)}</div>
        <div class="oc-sub">${esc(p.customer)} · ${esc(p.platformsLabel || '')} · ${esc(planSummary(p))}</div></div>
      ${p.paused ? '<span class="hbadge warn"><i></i>已暂停</span>' : (p.state === 'running' || !p.state ? '<span class="hbadge run"><i></i>招人中</span>' : `<span class="hbadge off">${p.state === 'sleeping' ? '休息中' : p.state === 'capped' ? '今天打满了' : '已下班'}</span>`)}
    </div>`).join('') : '<div class="empty-state" style="padding:18px">这次一个都没开成</div>';
  const skippedRows = skipped.length ? skipped.map((s) => `<div class="oc-res-row">
      <div><div class="oc-title">${esc((s.position && s.position.title) || s.positionId)}</div>
        <div class="oc-sub">${esc(s.text || '')}</div></div>
      <span class="tag skip">${esc(({ already: '已托管', archived: '已停招', quota: '名额已满', noPlans: '没配计划', risk: '平台说这个账号被风控了', intercept: '页面落在了平台的拦截页', parse: '岗位解析失败', detail: '解析详情失败', store: '落库失败', storePending: '落库未确认', greeted: '本轮已招呼过这个人', offline: '候选人此刻不在线', continueChat: '平台按钮已是「继续沟通」', platformReject: '平台拒绝了这次招呼', privacy: '简历隐私设置' })[s.reason] || '跳过')}</span>
    </div>`).join('') : '';
  const capped = skipped.some((s) => s.reason === 'quota');
  return `<div class="main">
    ${head}
    <div class="page-body">
      <div class="grid c2" style="margin-bottom:14px">
        <div class="stat"><div class="k">这次开启</div><div class="v">${opened.length}</div><div class="d">个岗位开始自动招人${leads ? ` · 已拉回 ${leads} 条线索` : ''}</div></div>
        <div class="stat"><div class="k">跳过</div><div class="v">${skipped.length}</div><div class="d">${capped ? `托管名额已满（最多 ${last.cap} 个）` : (skipped.length ? '没开成的原因在下面' : '一个都没跳过')}</div></div>
      </div>
      <div class="section">
        <header><h3>已开启</h3><div class="right">${opened.length} 个</div></header>
        <div class="body tight">${openedRows}</div>
      </div>
      ${skipped.length ? `<div class="section" style="margin-top:14px">
        <header><h3>跳过的 ${skipped.length} 个</h3><div class="right">没开成</div></header>
        <div class="body tight">${skippedRows}</div>
      </div>` : ''}
      ${capped ? '<div class="muted" style="margin-top:12px;font-size:12.5px">先到「托管开关」里关掉一个岗位，腾出名额后再开。</div>' : ''}
      <div class="section" style="margin-top:14px"><header><h3>招呼跳过原因字典 · 模拟层</h3>
        <div class="right muted">对齐招乎 dispatch · 不解闸</div></header>
        <div class="body"><div class="muted" style="line-height:1.8;font-size:12.5px">
          页面落在了平台的拦截页 · 本轮已招呼过这个人 · 候选人此刻不在线 · 此刻列表上对上 / 此刻列表上没有这个人 ·
          平台按钮已是「继续沟通」 · 平台拒绝了这次招呼 · 平台摆框要人确认 · 平台要人确认 · 平台要扣沟通权益 ·
          平台码 · 平台没收下 · 平台没收下这条 · 平台没收下职位卡 ·
          简历隐私 / 简历隐私设置 · 会话简历没听到 · 简历详情没听到 · 没听到候选人发来的交换卡 ·
          没有分页条 · 翻不到第 · 对我感兴趣第 · 沟通过 · 换了令牌又出现 ·
          编辑页缺少标题或职位描述 · 编辑页没听到这个岗位的已存资料 · 不另发起 · 批量开启 ·
          黄金展位 / 黄金展位pro / 黄金Pro · 没说是哪个框 · 列表已重新拉过 ·
          目标编号只用于已关闭或审核中的职位核对 ·
          驱动暂不支持 · 驱动只读招聘中、已关闭或审核中的职位 ·
          缺少岗位号 · 缺少会话或岗位 · 缺少会话或消息 · 缺少简历令牌 · 缺少简历令牌或岗位 ·
          人才推荐第 · 人才推荐平台说不 · 认不出的层 · 认不回 · 认不准 · 筛选没拨上 ·
          推广列表第 · 推广列表应答 · 推广列表这几行没交定位 · 推广模式 ·
          推荐会话已变化 · 推荐列表里没有这一行 · 未读到新招呼会话记录 ·
          未取得本次职位状态，请重新同步 · 无法确认岗位追加消息设置 ·
          页没拉到 · 页面被别的层挡住 · 页面没让提交 · 页面上的框要人拿主意 · 页面已不在那张列表上 · 页应答读不懂 ·
          一下没点 · 在线沟通 · 账号已变化 · 招呼成了但没拿到会话号 · 招呼结果未知 ·
          这个岗位沟通过他了 · 这个简历令牌不在此刻的列表上 · 这个人不在此刻的列表里了 ·
          这个人的样子没记下 · 这一行的定位没记下 · 职位列表第 ·
          职位总数未知或读取期间已变化，请重新同步 ·
          /沟通过 · /简历隐私 · /没有分页条 · /平台码
        </div></div></div>
      ${(() => {
        const hist = (d && d.history) || [];
        if (!hist.length) return '';
        const openHist = !!candState.ocHistOpen;
        const reasonMap = { already: '已托管', archived: '已停招', quota: '名额已满', noPlans: '没配计划', risk: '平台说这个账号被风控了', intercept: '页面落在了平台的拦截页', parse: '岗位解析失败', detail: '解析详情失败', store: '落库失败', storePending: '落库未确认', greeted: '本轮已招呼过这个人', offline: '候选人此刻不在线', continueChat: '平台按钮已是「继续沟通」', platformReject: '平台拒绝了这次招呼', privacy: '简历隐私设置' };
        return `<div class="section" style="margin-top:14px"><header><h3>最近几次一键开启</h3>
          <div class="right"><button class="linkbtn" data-act="oc-hist-toggle">${openHist ? '收起' : '展开'} · ${hist.length}</button></div></header>
          ${openHist ? `<div class="body tight">${hist.map((h) => `<div class="oc-res-row">
            <div><div class="oc-title">${esc(stampLabel(h.at))} · ${h.mode === 'advanced' ? '自定义' : '智能'}</div>
              <div class="oc-sub">开启 ${h.opened || 0} · 跳过 ${h.skipped || 0}${h.leads ? ' · 线索 ' + h.leads : ''} · ${esc(h.syncSim || '资料同步完成')}</div>
              ${(h.skippedReasons || []).length ? '<div class="muted" style="font-size:12px">跳过原因：' + h.skippedReasons.map((r) => esc(reasonMap[r] || r)).join('、') + '</div>' : ''}
            </div></div>`).join('')}</div>` : ''}
        </div>`;
      })()}
    </div>
  </div>`;
}

function knStats() {
  return (kn.data && kn.data.stats) || { sites: 0, hiring: 0, qa: 0, enabled: 0, hits: 0 };
}

function knMatch(s) {
  const q = kn.q.trim().toLowerCase();
  if (!q) return true;
  return [s.name, s.address, s.interviewAddr, s.owner, s.phone, s.note, s.district].join(' ').toLowerCase().includes(q);
}

function knSites() {
  return ((kn.data && kn.data.sites) || []).filter((s) => (!kn.district || s.district === kn.district)
    && (!kn.group || (s.group || '未分组') === kn.group) && knMatch(s));
}

function knQaList() {
  const q = kn.q.trim().toLowerCase();
  if (kn.q) {
    /* 搜索优先：搜的时候不去按岗位卡，不然搜不到人 */
  }
  const rows = ((kn.data && kn.data.qa) || []).filter((x) => {
    const hitQ = !q || (x.q + ' ' + x.a + ' ' + x.source).toLowerCase().includes(q);
    /* 岗位沉淀点进来时只留这个岗位的；搜索词一起给的时候以搜索为准 */
    const hitPos = !kn.posId || q || x.positionId === kn.posId;
    const hitLib = !kn.libId || (x.libId || '') === kn.libId;
    return hitQ && hitPos && hitLib;
  });
  if (kn.sort === 'used') return rows.slice().sort((a, b) => (b.hits || 0) - (a.hits || 0));
  if (kn.sort === 'unused') return rows.slice().sort((a, b) => (a.hits || 0) - (b.hits || 0));
  return rows;
}

function knDistricts() {
  return Array.from(new Set(((kn.data && kn.data.sites) || []).map((s) => s.district).filter(Boolean)));
}

// §64 招聘地址归到哪个站点：地点上只存 deptId，名字现取——部门改名，地点跟着显示新名，不会留下旧名。
function knDepts() { return (kn.data && kn.data.depts) || []; }
function knDeptName(id) {
  const hit = knDepts().find((d) => d.id === String(id || ''));
  return hit ? String(hit.name || '') : '';
}
// 下拉选项：两级排，子站点前面缩进；不选就是「不挂站点」
function knDeptOptions(sel) {
  const list = knDepts();
  const tops = list.filter((d) => !d.parentId);
  const kids = (pid) => list.filter((d) => d.parentId === pid);
  const one = (d, child) => `<option value="${esc(d.id)}"${String(sel || '') === d.id ? ' selected' : ''}>${child ? '　└ ' : ''}${esc(d.name)}</option>`;
  const body = tops.map((d) => one(d, false) + kids(d.id).map((c) => one(c, true)).join('')).join('');
  return `<option value=""${sel ? '' : ' selected'}>（不挂站点）</option>` + body;
}

function knSiteTable() {
  const rows = knSites();
  if (!rows.length) return `<div class="empty-state">没有匹配的招聘地点</div>`;
  return `<div class="table-wrap"><table class="table kn-table">
    <thead><tr>
      <th style="width:132px">站点名称</th><th style="width:96px">分组</th><th style="width:104px">归属站点</th><th style="width:58px">所在区</th><th style="min-width:118px">详细地址</th>
      <th style="width:120px">面试地址</th><th style="width:56px">站长</th><th style="width:100px">电话</th>
      <th style="width:44px">需求</th><th style="width:104px">薪资待遇</th><th style="width:74px">班次工时</th>
      <th style="width:62px">年龄</th><th style="width:96px">住宿</th><th style="width:54px">在招</th>
      <th style="min-width:76px">确认于</th>
      <th style="min-width:86px">内部备注</th>
    </tr></thead>
    <tbody>${rows.map((s) => `<tr class="${kn.hl === s.id ? 'hl' : ''}" ${kn.hl === s.id ? 'style="background:rgba(74,125,255,.10)"' : ''} data-act="kn-edit" data-kind="site" data-id="${esc(s.id)}">
      <td><b>${esc(s.name)}</b>${s.imported ? `<span class="stage s7" style="margin-left:6px">导入</span>` : ''}</td>
      <td class="muted">${esc(s.group || '未分组')}${knSiteUnbound(s) ? ` <span class="stage s3" title="还没绑岗位，AI 推不出去">未绑</span>` : ''}</td>
      <td class="muted">${knDeptName(s.deptId) ? esc(knDeptName(s.deptId)) : '<span class="muted">—</span>'}</td>
      <td class="muted">${esc(s.district || '—')}</td>
      <td class="muted" style="max-width:132px;overflow:hidden;text-overflow:ellipsis" title="${esc(s.address)}">${esc(s.address || '—')}</td>
      <td class="muted" style="max-width:120px;overflow:hidden;text-overflow:ellipsis" title="${esc(s.interviewAddr)}">${esc(s.interviewAddr || '—')}</td>
      <td>${esc(s.owner || '—')}</td>
      <td class="num muted">${esc(s.phone || '—')}</td>
      <td class="num">${s.headcount || 0}</td>
      <td class="muted">${esc(s.salary || '—')}</td>
      <td class="muted">${esc(s.shift || '—')}</td>
      <td class="muted">${esc(s.age || '—')}</td>
      <td class="muted" style="max-width:96px;overflow:hidden;text-overflow:ellipsis" title="${esc(s.dorm)}">${esc(s.dorm || '—')}</td>
      <td>${s.hiring ? `<span class="stage s5">在招</span>` : `<span class="stage s6">暂停</span>`}</td>
      <td class="muted">${s.confirmedAt ? (knSiteStale(s) ? `<span class="stage s3">${knSince(s.confirmedAt)}</span>` : knSince(s.confirmedAt)) : '<span class="stage s3">没确认过</span>'}</td>
      <td class="muted" style="max-width:96px;overflow:hidden;text-overflow:ellipsis" title="${esc(s.note)}">${esc(s.note || '—')}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

// 知识库三层：公司 / 团队 / 我的。原版一个知识库页就分这三层，谁的答案归谁，
// 层之间 AI 一视同仁地用（取的是整个库），但人得知道自己改的是哪一层。
function knLayers() {
  const rows = (kn.data && kn.data.layers) || [];
  if (rows.length) return rows;
  const all = (kn.data && kn.data.qa) || [];
  return [
    { key: 'company', label: '公司知识库', hint: '全公司通用，谁都能看', count: all.filter((x) => x.layer === 'company').length },
    { key: 'team', label: '团队知识库', hint: '这个组的人一起用', count: all.filter((x) => x.layer === 'team').length },
    { key: 'mine', label: '我的知识库', hint: '只有你自己在用', count: all.filter((x) => !x.layer || x.layer === 'mine').length },
  ];
}
const knLayerOf = (x) => (x && ['company', 'team', 'mine'].includes(x.layer) ? x.layer : 'mine');
function knLayerName(k) { const L = knLayers().find((x) => x.key === k); return (L && L.label) || '我的知识库'; }
// 问答挂在哪个岗位上：岗位沉淀那一页就是按这个字段数的，改之前得让人先能看见
function knPosList() {
  const rows = (kn.data && kn.data.positions) || [];
  if (rows.length) return rows;
  return (S.boot.positions || []).map((p) => ({ id: p.id, title: p.title, status: p.status || '' }));
}
function knPosName(id) {
  if (!id) return '';
  const p = knPosList().find((x) => x.id === id);
  return (p && p.title) || '（岗位已删）';
}

// 我的岗位沉淀：岗位上沉下来多少条问答。原版这个 tab 上面还有一行「停招·已删 N 个」，
// 意思是岗位删了答案别跟着丢——所以已删/停招的也列出来，只是灰着。
function knSediment() {
  const s = (kn.data && kn.data.sediment) || { rows: [], hiring: 0, stopped: 0, orphan: 0, total: 0 };
  const q = kn.q.trim().toLowerCase();
  const rows = (s.rows || []).filter((r) => !q || String(r.title || '').toLowerCase().includes(q));
  const head = `<div class="kn-sed-head">
    <span>${s.hiring} 个在招岗位 · ${s.stopped} 个停招/已删${s.orphan ? ` · ${s.orphan} 条问答挂在不存在的岗位上` : ''}</span>
    <span class="muted">共 ${s.total || 0} 条问答已经归到岗位</span>
  </div>`;
  if (!rows.length) return head + `<div class="empty-state">没有匹配的岗位</div>`;
  return head + `<div class="table-wrap"><table class="table">
    <thead><tr><th>岗位</th><th style="width:100px">状态</th><th style="width:110px">沉淀问答</th><th style="width:120px">最近更新</th><th style="width:120px">操作</th></tr></thead>
    <tbody>${rows.map((r) => `<tr>
      <td><b>${esc(r.title)}</b></td>
      <td>${r.hiring ? '<span class="stage s5">在招</span>' : `<span class="stage s6">${esc(r.status || '停招')}</span>`}</td>
      <td class="num">${r.qa ? `${r.qa} 条` : '<span class="muted">还没有</span>'}</td>
      <td class="muted">${r.updatedAt ? knSince(r.updatedAt) : '—'}</td>
      <td><button class="btn sm ghost" data-act="kn-sed-qa" data-id="${esc(r.id)}" data-title="${esc(r.title)}">看这个岗位的问答</button></td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function knQaCardOne(x) {
  return `<div class="kn-card ${x.enabled ? '' : 'off'}${kn.hl && (kn.hl === x.id || kn.hl === x.q) ? ' hl' : ''}">
    <div class="kn-card-head">
      <div class="kn-q">${esc(x.q)}</div>
      <span class="tag ${x.enabled ? 'ok' : 'skip'}">${x.enabled ? 'AI 可用' : 'AI 跳过'}</span>
    </div>
    <div class="kn-a">${esc(x.a)}</div>
    <div class="kn-meta">来源：${esc(x.source || '—')}${x.positionId ? ` · <span class="kn-qpos">岗位 · ${esc(knPosName(x.positionId))}</span>` : ''} · ${x.hits
      ? `<button class="kn-hits-btn" data-act="kn-hits" data-kind="knowledge" data-id="${esc(x.id)}" data-q="${esc(x.q)}" title="看看被 AI 用在哪几位候选人身上">命中 ${x.hits} 次</button>${x.lastHitAt ? ` · 最近 ${stampLabel(x.lastHitAt)}` : ''}`
      : '还没被用过'}${(x.flags || []).length ? ` · <span class="qa-flag-note">被标 ${(x.flags || []).length} 次答得不好</span>` : ''}</div>
    <div class="kn-ops">
      <select class="select sm" data-act="kn-layer" data-id="${esc(x.id)}" title="这条答案归哪一层：公司通用 / 这个组一起用 / 只有自己用">
        ${knLayers().map((L) => `<option value="${L.key}" ${knLayerOf(x) === L.key ? 'selected' : ''}>${esc(L.label)}</option>`).join('')}
      </select>
      <select class="select sm kn-possel" data-act="kn-qpos" data-id="${esc(x.id)}" title="这条答案挂在哪个岗位下：岗位沉淀按这个数">
        <option value="" ${!x.positionId ? 'selected' : ''}>不挂岗位</option>
        ${knPosList().map((p) => `<option value="${esc(p.id)}" ${x.positionId === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}
      </select>
      <button class="btn sm ghost" data-act="kn-toggle" data-id="${esc(x.id)}">${x.enabled ? '让 AI 跳过' : '恢复引用'}</button>
      <button class="btn sm ghost" data-act="kn-edit" data-kind="qa" data-id="${esc(x.id)}">编辑</button>
      <button class="btn sm ghost" data-act="kn-del" data-kind="qa" data-id="${esc(x.id)}">删除</button>
    </div>
  </div>`;
}

// 问答按三层分开摆：同一层里再按搜索/排序筛。原版就是这个结构。
function knQaCards() {
  const list = knQaList();
  if (!list.length) return kn.posId
    ? `<div class="empty-state">「${esc(kn.posTitle || '这个岗位')}」还没有沉下来问答。<br/><span class="muted">候选人问到的事，写进知识库后可以挂到岗位上——岗位沉淀数的就是这些。</span></div>`
    : `<div class="empty-state">还没有问答条目，点右上角「拆条导入」把资料整理进来</div>`;
  const groups = knLayers().map((L) => ({ ...L, rows: list.filter((x) => knLayerOf(x) === L.key) }));
  return groups.filter((g) => g.rows.length).map((g) => `<div class="kn-layer-block">
    <div class="kn-layer-head">
      <b>${esc(g.label)}</b>
      <span class="kn-layer-hint">${esc(g.hint || '')}</span>
      <span class="muted" style="margin-left:auto">${g.rows.length} 条</span>
    </div>
    <div class="kn-grid">${g.rows.map(knQaCardOne).join('')}</div>
  </div>`).join('');
}

function knUnusedCount() {
  const list = (kn.data && kn.data.qa) || [];
  return list.filter((x) => x.enabled !== false && !(x.hits > 0) && !x.lastHitAt).length;
}

function renderKnowledge() {
  const view = kn.tab || "home";
  const pane = view === "sites" ? knSitesPane() : view === "gaps" ? knGapsPane() : view === "lib" ? knLibPane() : view === "pos" ? knPosPane() : knHomePane();
  return `<div class="main kn-page"><div class="page-body kn-body">${knRailHTML()}<div class="kn-main">${pane}</div></div></div>`;
}

// 知识库按「库」为单位（§57，照原版 #/knowledge 的骨架）：左栏 公司/团队/我的 三层各挂若干库 +
// 我的岗位沉淀 + 同事；右栏默认是「待补缺口 + 最近更新」，点某个库才看库里的条目。
function knLibs() { return (kn.data && kn.data.libs) || []; }
function knLibById(id) { return knLibs().find((l) => l.id === id) || null; }
function knSortFn() {
  return (a, b) => {
    if (kn.sort === "used") return (b.hits || 0) - (a.hits || 0);
    if (kn.sort === "unused") return (a.hits || 0) - (b.hits || 0);
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  };
}
function knLibRows(libId) {
  const q = kn.q.trim().toLowerCase();
  return ((kn.data && kn.data.qa) || []).filter((x) => (x.libId || "") === libId
    && (!q || (String(x.q) + " " + String(x.a) + " " + String(x.source || "")).toLowerCase().includes(q))).sort(knSortFn());
}
function knPosRows(pid) {
  const q = kn.q.trim().toLowerCase();
  return ((kn.data && kn.data.qa) || []).filter((x) => (x.positionId || "") === pid
    && (!q || (String(x.q) + " " + String(x.a) + " " + String(x.source || "")).toLowerCase().includes(q))).sort(knSortFn());
}
function knRailLayer(layer, label, canNew, emptyText) {
  const rows = knLibs().filter((l) => l.layer === layer);
  const newBtn = canNew ? `<button class="kn-mini" data-act="kn-lib-new" data-layer="${layer}">新建知识库</button>` : "";
  return `<div class="kn-sec"><b>${esc(label)}</b>${newBtn}</div>`
    + (rows.length
      ? rows.map((l) => `<button class="kn-lib${kn.tab === "lib" && kn.libId === l.id ? " on" : ""}" data-act="kn-lib" data-id="${esc(l.id)}"><span>${esc(l.name)}</span><i>${l.count || 0}</i></button>`).join("")
      : `<div class="kn-empty">${esc(emptyText)}</div>`);
}
function knRailPosRow(r) {
  return `<button class="kn-lib${kn.tab === "pos" && kn.posId === r.id ? " on" : ""}" data-act="kn-pos" data-id="${esc(r.id)}" data-title="${esc(r.title)}" title="${esc(r.title)}"><span>${esc(r.title)}</span><i>${r.qa || 0}</i></button>`;
}
function knRailHTML() {
  const sed = (kn.data && kn.data.sediment) || { rows: [], hiring: 0, stopped: 0 };
  const hiring = (sed.rows || []).filter((r) => r.hiring);
  const stopped = (sed.rows || []).filter((r) => !r.hiring);
  const members = (kn.data && kn.data.team && kn.data.team.members) || 0;
  const sites = kn.tab === "sites";
  return `<aside class="kn-rail">
    <nav class="kn-nav">
      <button class="${sites ? "" : "on"}" data-act="kn-view" data-v="home">知识库</button>
      <button class="${sites ? "on" : ""}" data-act="kn-view" data-v="sites">招聘地址</button>
      <a href="#/chat-settings">微信设置</a>
    </nav>
    <div class="kn-rail-body">
      ${knRailLayer("company", "公司知识库", false, "还没有知识库")}
      ${knRailLayer("team", "团队知识库", true, "暂无团队知识库")}
      ${knRailLayer("mine", "我的知识库", true, "还没有知识库")}
      <div class="kn-sec"><b>我的岗位沉淀</b><span>${sed.hiring || 0} 个在招</span></div>
      ${hiring.length ? hiring.map(knRailPosRow).join("") : `<div class="kn-empty">没有在招岗位</div>`}
      ${stopped.length ? `<button class="kn-fold" data-act="kn-sed-toggle">${kn.sedOpen ? "▾" : "▸"} 停招 / 已删 ${stopped.length} 个</button>${kn.sedOpen ? stopped.map(knRailPosRow).join("") : ""}` : ""}
      <div class="kn-sec"><b>同事</b><span>${members} 人</span></div>
    </div>
  </aside>`;
}
function knSearchHead(placeholder, right) {
  return `<div class="kn-top">
    <label class="search kn-search">${ICON.search}<input id="kn-q" placeholder="${esc(placeholder)}" value="${esc(kn.q)}" /><kbd>⌘K</kbd></label>
    <div class="kn-top-r">${right || ""}</div>
  </div>`;
}
function knRecentHTML() {
  const rows = (kn.data && kn.data.recent) || [];
  if (!rows.length) return `<div class="kn-empty">最近 14 天没有新增的条目</div>`;
  return `<div class="kn-recents">${rows.slice(0, 6).map((r) => `<div class="kn-recent" data-act="kn-edit" data-kind="qa" data-id="${esc(r.id)}">
    <div class="kr-t">${esc(r.by)} 新增「${esc(r.q)}」</div>
    <div class="kr-s">${r.positionId ? esc(knPosName(r.positionId)) : "不挂岗位"}</div>
    <div class="kr-a">${r.at ? knSince(r.at) : ""}</div>
  </div>`).join("")}</div>`;
}
function knHomePane() {
  const gaps = knGaps();
  const st = knStats();
  return knSearchHead("搜条目：候选人问过的话、关键词，如「夜班」「社保」", `<a class="btn sm ghost" href="#/chat-settings">聊天设置 ›</a>`)
    + `<div class="kn-home">
      <div class="kn-home-l">
        <div class="kn-h2">待补缺口 <b>${gaps.length}</b> 个问题${gaps.length ? `<button class="linkbtn" data-act="kn-view" data-v="gaps">全部缺口 ›</button>` : ""}</div>
        <div class="kn-gap-wrap">${gaps.length ? knGapCards() : `<div class="empty-state">没有答不上来的问题。<br/><span class="muted">候选人问到库里没有的事，会自动记在这里。</span></div>`}</div>
      </div>
      <div class="kn-home-r">
        <div class="kn-stats">
          <button class="kn-stat" data-act="kn-view" data-v="gaps"><b>${gaps.length}</b><span>待补缺口</span><i>›</i></button>
          <button class="kn-stat" data-act="kn-view" data-v="sites"><b>${st.sites}</b><span>招聘地点</span><i>›</i></button>
        </div>
        <div class="kn-h2">最近更新<span>近 14 天</span></div>
        ${knRecentHTML()}
      </div>
    </div>`;
}
function knSortSelect() {
  return `<select class="select sm" id="kn-sort" style="width:150px">
    <option value="default" ${kn.sort === "default" ? "selected" : ""}>默认顺序</option>
    <option value="used" ${kn.sort === "used" ? "selected" : ""}>用得最多的排前</option>
    <option value="unused" ${kn.sort === "unused" ? "selected" : ""}>没被用过的排前</option>
  </select>`;
}
function knSkipBtn() {
  const n = knUnusedCount();
  if (!n) return "";
  return kn.skipConfirm
    ? `<button class="btn sm primary" data-act="kn-skip-unused" title="这 ${n} 条一次都没被 AI 用过">确认跳过 ${n} 条</button><button class="btn sm ghost" data-act="kn-skip-cancel">取消</button>`
    : `<button class="btn sm" data-act="kn-skip-unused" title="把一次都没被 AI 引用过的条目转成「AI 跳过」">跳过没用过的 ${n} 条</button>`;
}
function knLibPane() {
  const lib = knLibById(kn.libId);
  if (!lib) return knHomePane();
  const rows = knLibRows(lib.id);
  return knSearchHead("搜这个库里的问题、答案", `${knSortSelect()}${knSkipBtn()}<button class="btn sm" data-act="kn-import">拆条导入</button><button class="btn sm primary" data-act="kn-new" data-kind="qa">新建问答</button>`)
    + `<div class="kn-lib-head"><b>${esc(lib.name)}</b><span class="kn-layer-pill">${esc(knLayerName(lib.layer))}</span><span class="muted">${rows.length} 条${lib.hits ? ` · 累计命中 ${lib.hits} 次` : ""}</span><button class="linkbtn" data-act="kn-lib-rename" data-id="${esc(lib.id)}" data-name="${esc(lib.name)}">改名</button></div>
    <div class="section"><header><h3>库里的条目</h3><div class="right">${rows.length} 条</div></header>
    <div class="body" id="kn-list"><div class="kn-grid">${rows.length ? rows.map(knQaCardOne).join("") : `<div class="empty-state">这个库还没有条目。点右上角「新建问答」，或者把别的库里的条目挪过来。</div>`}</div></div></div>`;
}
function knPosPane() {
  const rows = knPosRows(kn.posId);
  if (!kn.posId) return knHomePane();
  return knSearchHead("搜这个岗位下的问题、答案", `${knSortSelect()}<button class="btn sm" data-act="kn-import">拆条导入</button><button class="btn sm primary" data-act="kn-new" data-kind="qa">新建问答</button>`)
    + `<div class="kn-lib-head"><b>${esc(kn.posTitle || knPosName(kn.posId))}</b><span class="kn-layer-pill">岗位沉淀</span><span class="muted">${rows.length} 条</span><button class="linkbtn" data-act="kn-pos-clear">返回知识库</button></div>
    <div class="section"><header><h3>这个岗位沉淀下来的问答</h3><div class="right">${rows.length} 条</div></header>
    <div class="body" id="kn-list"><div class="kn-grid">${rows.length ? rows.map(knQaCardOne).join("") : `<div class="empty-state">这个岗位还没有沉下来问答。</div>`}</div></div></div>`;
}
function knSitesPane() {
  const st = knStats();
  return knSearchHead("搜站点、地址、站长、电话", `<select class="select" id="kn-district" style="width:140px"><option value="">全部区县</option>${knDistricts().map((d) => `<option value="${esc(d)}" ${kn.district === d ? "selected" : ""}>${esc(d)}</option>`).join("")}</select><button class="btn sm" data-act="kn-import">拆条导入</button><button class="btn sm primary" data-act="kn-new" data-kind="site">新建站点</button>`)
    + `<div class="kn-chips"><span class="muted">分组</span>
      <button class="btn sm ${!kn.group ? "primary" : ""}" data-act="kn-group" data-g="">全部 ${knSitesAll().length}</button>
      ${knSiteGroups().map((g) => `<button class="btn sm ${kn.group === g ? "primary" : ""}" data-act="kn-group" data-g="${esc(g)}">${esc(g)} ${knSitesAll().filter((s) => (s.group || "未分组") === g).length}</button>`).join("")}
      <button class="btn sm" data-act="kn-new-group">＋ 新建分组</button>${kn.group && kn.group !== "未分组" ? `<button class="btn sm" data-act="kn-group-edit" data-g="${esc(kn.group)}">编辑分组</button>` : ""}</div>
    ${knSiteTodoCard()}
    <div class="section"><header><h3>招聘地址</h3><div class="right">${knSites().length} / ${st.sites} 条</div></header>
    <div class="body tight" id="kn-list">${knSiteTable()}</div></div>`;
}
function knGapsPane() {
  const gaps = knGaps();
  const asked = gaps.reduce((n, g) => n + (g.count || 0), 0);
  return knSearchHead("搜问题", `<button class="btn sm ghost" data-act="kn-view" data-v="home">‹ 回知识库首页</button>`)
    + `<div class="section"><header><h3>答不上来的问题</h3><div class="right">${gaps.length} 个问题 · 近 30 天被问 ${asked} 次</div></header>
    <div class="body"><div class="kn-gap-wrap">${knGapCards()}</div></div></div>`;
}

// 知识缺口：AI 没答上来的问题。按问过几次排，次数就是「该补的优先级」。
function knGaps() {
  return (kn.data && kn.data.gaps) || [];
}
function knSince(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '—';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}
function knGapsAll() {
  return (kn.data && kn.data.gaps) || [];
}
function knClusters() {
  return (kn.data && kn.data.clusters) || [];
}
// 已并进「相似问法」的那些，就不在下面再单列一遍——同一件事出现两次，人只会烦
function knGapCards() {
  const rows = knGaps();
  const clustered = new Set();
  knClusters().forEach((c) => c.members.forEach((m) => clustered.add(m.key)));
  const singles = rows.filter((g) => !clustered.has(g.key));
  const clu = knClusters();
  const clusterPart = clu.length ? `<div class="gap-clusters">
    <div class="gap-cl-head">相似问法 · ${clu.length} 组</div>
    ${clu.map((c) => `<div class="gap-card cluster">
      <div class="gap-top">
        <div class="gap-q">${esc(c.question)}</div>
        <div class="gap-n">这 ${c.members.length} 种问法是一件事<i>合计 ${c.count} 次</i></div>
      </div>
      <div class="gap-meta">
        <span>最近 ${knSince(c.lastAt)}</span>
        ${c.positionTitle ? `<span>· ${esc(c.positionTitle)}</span>` : ''}
      </div>
      <div class="gap-members">
        ${c.members.map((m) => `<span class="gap-m">${esc(m.question)}<i>${m.count}</i></span>`).join('')}
      </div>
      <div class="gap-act">
        <button class="btn sm primary" data-act="kn-gap-answer" data-key="${esc(c.key)}" data-pid="${esc(c.pid || '')}">写一条答案</button>
        <button class="btn sm ghost" data-act="kn-gap-try" data-q="${esc(c.members[0] ? c.members[0].question : '')}">去试聊</button>
        ${c.pid ? `<button class="btn sm ghost" data-pos-open="${esc(c.pid)}">去这个岗位</button>` : ''}
        <button class="btn sm ghost" data-act="kn-gap-dismiss" data-key="${esc(c.key)}">忽略</button>
        <span class="muted" style="font-size:12px">写一条就够，AI 会用这一条回答上面所有问法</span>
      </div>
    </div>`).join('')}
  </div>` : '';

  if (!rows.length) {
    return `<div class="empty-state">还没有答不上来的问题。<br/>
      <span class="muted">候选人问到知识库里没有的东西时，会自动记在这里——不用你回想「刚才谁问了什么」。</span></div>`;
  }
  return `${clusterPart}<div class="gap-list">${singles.map((g) => {
    const who = (g.samples || [])[0];
    return `<div class="gap-card">
      <div class="gap-top">
        <div class="gap-q">${esc(g.question)}</div>
        <div class="gap-n">问过 ${g.count} 次${g.count >= 3 ? '<i>该补了</i>' : ''}</div>
      </div>
      <div class="gap-meta">
        <span>最近 ${knSince(g.lastAt)}</span>
        ${g.positionTitle ? `<span>· ${esc(g.positionTitle)}</span>` : ''}
        ${who && who.name ? `<span>· 最近问的是 ${esc(who.name)}</span>` : ''}
      </div>
      <div class="gap-act">
        <button class="btn sm primary" data-act="kn-gap-answer" data-key="${esc(g.key)}" data-pid="${esc(g.pid || '')}">写答案</button>
        <button class="btn sm ghost" data-act="kn-gap-try" data-q="${esc(g.question)}">去试聊</button>
        ${g.pid ? `<button class="btn sm ghost" data-pos-open="${esc(g.pid)}">去这个岗位</button>` : ''}
        <button class="btn sm ghost" data-act="kn-gap-dismiss" data-key="${esc(g.key)}">忽略</button>
      </div>
    </div>`;
  }).join('')}</div>`;
}

function refreshKnList() {
  const box = document.getElementById('kn-list');
  if (!box) return;
  if (kn.tab === 'sites') box.innerHTML = knSiteTable();
  else if (kn.tab === 'gaps') box.innerHTML = `<div class="kn-gap-wrap">${knGapCards()}</div>`;
  else if (kn.tab === 'lib') box.innerHTML = `<div class="kn-grid">${knLibRows(kn.libId).map(knQaCardOne).join('')}</div>`;
  else if (kn.tab === 'pos') box.innerHTML = `<div class="kn-grid">${knPosRows(kn.posId).map(knQaCardOne).join('')}</div>`;
  else box.innerHTML = `<div class="kn-grid">${knQaList().map(knQaCardOne).join('')}</div>`;
  applyViewerGate(); // §8.4-2（#31）：知识库局部重画不走 bottomChat，这里单独补挂 viewer 写门
  const inp = document.getElementById('kn-q');
  if (inp && inp.value !== kn.q) inp.value = kn.q;
}

/* -------- 知识库弹窗 -------- */
const SITE_EDIT_FIELDS = [
  ['name', '站点名称'], ['group', '所属分组'], ['district', '所在区'], ['city', '城市'], ['address', '详细地址'],
  ['interviewAddr', '面试地址'], ['owner', '站长'], ['phone', '电话'], ['headcount', '需求人数'],
  ['salary', '薪资待遇'], ['shift', '班次工时'], ['age', '年龄要求'], ['dorm', '住宿'], ['note', '内部备注'],
];

// 招聘地点分组：按客户/厂分组维护，绑了岗位 AI 才推
// 分组是能整组绑岗位的独立实体（对齐原版：岗位侧选分组，组下所有地点都能推）
function knGroups() {
  const gs = (kn.data && kn.data.groups) || [];
  if (gs.length) return gs;
  // 兜底：服务端还没回 groups 时，用站点里的分组名临时拼一份，别让下拉空掉
  const names = [...new Set(((kn.data && kn.data.sites) || []).map((s) => s.group || '未分组'))];
  return names.map((n, i) => ({ id: 'tmp' + i, name: n, customer: '', posIds: [] }));
}
function knGroupOf(name) {
  return knGroups().find((g) => g.name === (name || '未分组')) || null;
}
// 一个地点能推给哪些岗位 = 地点自己绑的 ∪ 它所属分组绑的
function knSitePosIds(s) {
  const own = (s && s.posIds) || [];
  const g = knGroupOf(s && s.group);
  return Array.from(new Set([...own, ...((g && g.posIds) || [])]));
}

/* ---------- AI 推地点：助手绑的岗位 ∩ 招聘地址（和服务端 placesForPosIds 同口径） ----------
   聊天设置里要先看见「这个助手到底能推哪几个地点」，再进试聊验证。
   口径只有一条：地点自己绑了这个岗位，或者地点所属分组整组绑了这个岗位。 */
function asstPlaceSet(a) {
  const groups = (kn.data && kn.data.groups) || [];
  const sites = (kn.data && kn.data.sites) || [];
  const groupOf = (name) => groups.find((g) => g.name === (name || '未分组')) || null;
  const bound = ((a && a.bindPositions) || []).map(String).filter(Boolean);
  const fb = String((((S.boot.settings || {}).caps) || {}).fallbackDefaultPos || '');
  const posIds = bound.length ? bound : (fb ? [fb] : []);
  const want = new Set(posIds);
  const list = [];
  const skipped = [];
  sites.forEach((s) => {
    const g = groupOf(s.group);
    const own = (s.posIds || []).map(String).filter((x) => want.has(x));
    const grp = ((g && g.posIds) || []).map(String).filter((x) => want.has(x));
    if (!own.length && !grp.length) return;
    const row = Object.assign({}, s, { via: own.length ? 'site' : 'group', groupName: s.group || '未分组' });
    if (s.hiring === false) skipped.push(row); else list.push(row);
  });
  return {
    posIds,
    source: bound.length ? 'bind' : (fb ? 'fallback' : 'none'),
    positions: (S.boot.positions || []).filter((p) => want.has(String(p.id))),
    sites: list,
    skipped,
    count: list.length,
  };
}

// 现在有在招地点的岗位（地点自绑 + 所属分组整组绑都算）——「一键绑上」用这个
function knPlaceablePosIds() {
  const set = new Set();
  ((kn.data && kn.data.sites) || []).forEach((s) => {
    if (s.hiring === false) return;
    const g = knGroupOf(s.group);
    (s.posIds || []).forEach((x) => set.add(String(x)));
    ((g && g.posIds) || []).forEach((x) => set.add(String(x)));
  });
  return set;
}

/* ---------- 同名岗位的显示名 ----------
   演示数据里有两条「仓库拣货员 日结」，chips 里光看标题分不出是谁家的。
   后缀优先级：分组名 > 客户名（「待补客户」这类占位不算）> 城市 > 序号。
   只有同标题出现两次及以上才加后缀，不重名的岗位原样显示。 */
function posNames() {
  const map = new Map();
  const groups = (kn.data && kn.data.groups) || [];
  const sites = (kn.data && kn.data.sites) || [];
  const suffixOf = (p) => {
    const g = groups.find((x) => (x.posIds || []).map(String).includes(String(p.id)));
    if (g && g.name && g.name !== '未分组') return g.name;
    const s = sites.find((x) => (x.posIds || []).map(String).includes(String(p.id)));
    if (s && s.group && s.group !== '未分组') return s.group;
    const c = String(p.customer || '').trim();
    if (c && !/待补|未填|平台同步/.test(c)) return c.includes('·') ? c.split('·').pop().trim() : c;
    const city = String(p.city || '').replace(/^深圳[·\s]*/, '').trim();
    return city || '';
  };
  const buckets = new Map();
  (S.boot.positions || []).forEach((p) => {
    const t = String(p.title || p.name || '');
    if (!buckets.has(t)) buckets.set(t, []);
    buckets.get(t).push(p);
  });
  buckets.forEach((arr, title) => {
    if (arr.length < 2) { arr.forEach((p) => map.set(p.id, title)); return; }
    const raws = arr.map(suffixOf);
    arr.forEach((p, i) => {
      // 后缀还是撞车（同名同客户同城）就退到序号，至少能分辨是两个岗
      const dup = raws.filter((x) => x === raws[i]).length > 1;
      map.set(p.id, `${title} · ${!raws[i] || dup ? i + 1 : raws[i]}`);
    });
  });
  return map;
}
function posName(p, map) {
  if (!p) return '';
  const m = map || posNames();
  return m.get(p.id) || p.title || p.name || '';
}

function knSiteGroups() {
  // 分组实体 + 站点上出现过的分组名，两边并起来——刚建还没放地点的分组也要显示，不然建完就找不到了
  const g = new Set(knGroups().map((x) => x.name));
  (knSitesAll() || []).forEach((s) => g.add(s.group || '未分组'));
  return Array.from(g);
}
function knSitesAll() {
  return (kn.data && kn.data.sites) || [];
}
// 超过 3 天没确认的地点要提醒——原版是每天一次全部确认
function knSiteStale(s) {
  if (!s.confirmedAt) return true;
  return Date.now() - new Date(s.confirmedAt).getTime() > 3 * 86400000;
}
function knSiteUnbound(s) {
  return !knSitePosIds(s).length;
}

// 待处理卡：没绑岗位推不出去 / 超过 3 天没确认，两件事分开给按钮
function knSiteTodoCard() {
  const all = knSitesAll();
  const unbound = all.filter(knSiteUnbound);
  const stale = all.filter(knSiteStale);
  if (!unbound.length && !stale.length) return '';
  const n = (unbound.length ? 1 : 0) + (stale.length ? 1 : 0);
  return `<div class="note warn" style="margin:0 16px 12px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
    <b>${n} 件事要处理</b>
    ${unbound.length ? `<span>${unbound.length} 个地点没绑岗位——候选人在微信里问「在哪上班」时，AI 只能回「我确认下再发你」</span><button class="btn sm" data-act="kn-fix-unbound">去绑定</button>` : ''}
    ${stale.length ? `<span>${stale.length} 个地点超过 3 天没确认</span><button class="btn sm primary" data-act="kn-confirm-all">今日全部确认</button>` : ''}
  </div>`;
}

function memberByName(name) {
  // #19：S.data 从未赋值（死引用）；候选池换成启动即有的 S.boot.brief 与团队页缓存
  const pools = [candState.team && candState.team.brief, S.boot && S.boot.brief];
  (S.assistant || []).forEach((m) => { if (m.idle) pools.push({ idle: m.idle }); });
  for (const b of pools) {
    const hit = ((b && b.idle) || []).filter((x) => x.name === name)[0];
    if (hit) return hit;
  }
  return null;
}

// 「多久没联系」：名单的目的是找出「该动但没动」的人，光有阶段看不出来
// 库里一条记录都没有时：刚进来的线索说「还没联系过」，已经推进过的只能说「库里没记录」
// ——不能凭「没有跟进流水」就断言「没人联系过他」，那是在替系统编事实
function touchText(min, stage) {
  const early = stage === '平台线索' || stage === '人才库' || stage === '待审核';
  if (min === null || min === undefined) return early ? '还没联系过' : '库里没记录';
  if (min < 60) return '刚刚联系过';
  if (min < 1440) return `${Math.floor(min / 60)} 小时前`;
  return `${Math.floor(min / 1440)} 天前`;
}

function renderFollowCard() {
  const p = S.followCard;
  if (!p) return '';
  const rows = (p.list || []).map((c) => {
    const cold = c.idleMinutes === null || c.idleMinutes === undefined || c.idleMinutes >= 3 * 1440;
    return `<tr data-act="brief-cand" data-id="${esc(c.id)}" style="cursor:pointer">
      <td><b>${esc(c.name)}</b></td><td>${esc(c.owner || '—')}</td>
      <td><span class="stage ${stageClass(c.stage)}">${esc(stageLabel(c))}</span></td>
      <td class="num">${c.at ? esc(dayLabel(c.at)) : '—'}</td>
      <td class="num"${cold ? ' style="color:rgb(180 83 9);font-weight:600"' : ''} title="${esc((c.idleMinutes === null || c.idleMinutes === undefined) ? '库里没有这个人的跟进记录和聊天记录' : '最近一次跟进或聊天：' + (c.last || ''))}">${esc(touchText(c.idleMinutes, c.stage))}</td>
      <td class="num">${esc(c.phone || '—')}</td></tr>`;
  }).join('');
  const more = p.total > p.list.length ? `（共 ${p.total} 个，这里列前 ${p.list.length} 个）` : '';
  return `<div class="modal-mask" data-act="follow-close">
    <div class="modal" style="width:min(720px,94vw)" data-stop="1">
      <header>组里在跟的 ${p.total} 个人 <span class="muted" style="margin-left:8px;font-weight:400">${more}</span>
        <button class="x" data-act="follow-close" style="margin-left:auto">×</button></header>
      <div class="body">
        <p class="muted" style="margin:0 0 10px">按阶段排，越靠前越该动；同一阶段里有面试时间的按时间早的在前，没有面试时间的按「多久没联系」排，静得久的在前。点一行看详情。</p>
        ${rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>姓名</th><th>负责人</th><th>阶段</th><th>面试时间</th><th>最近跟进</th><th>手机号</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="muted">组里现在没有在跟的人。</div>'}
      </div>
      <footer><button class="btn" data-act="follow-close">关闭</button></footer>
    </div></div>`;
}

function renderMemberCard() {
  const m = S.memberCard;
  if (!m) return '';
  const rows = (m.candidates || []).map((c) => `<tr data-act="brief-cand" data-id="${esc(c.id)}" style="cursor:pointer">
      <td><b>${esc(c.name)}</b></td><td>${c.age ? c.age + ' 岁' : '—'}</td><td class="num">${esc(c.phone || '—')}</td><td><span class="stage ${stageClass(c.stage)}">${esc(stageLabel(c))}</span></td></tr>`).join('');
  return `<div class="modal-mask" data-act="member-close">
    <div class="modal" style="width:min(640px,94vw)" data-stop="1">
      <header>${esc(m.name)} <span class="stage ${m.following ? 's6' : 's5'}" style="margin-left:8px">${esc(m.role || '成员')}</span>
        <button class="x" data-act="member-close" style="margin-left:auto">×</button></header>
      <div class="body">
        <p class="muted" style="margin:0 0 10px">昨天没有跟进记录。名下在跟 ${m.following} 个候选人${m.following ? '，点一行看详情。' : '——手上确实没有在跟的人，不是漏做。'}</p>
        ${rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>姓名</th><th>年龄</th><th>手机号</th><th>阶段</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
      </div>
      <footer><button class="btn" data-act="member-close">关闭</button></footer>
    </div></div>`;
}

function renderPromiseCard() {
  const m = S.promiseCard;
  if (!m) return '';
  const brief = LAST_CARD_BRIEF || LAST_BRIEF || {};
  const list = (brief.promises || []);
  const opts = Array.from(new Set([...(brief.groups || []).map((g) => g.label), ...list.map((x) => x.customer)].filter(Boolean)));
  const rows = list.map((x) => `<tr>
      <td><b>${esc(x.customer || '未标客户')}</b></td>
      <td>${esc(x.text)}</td>
      <td class="num">${x.days === 0 ? '今天' : x.days + ' 天前'}${x.late ? ' <span class="stage s3">拖了一周</span>' : ''}</td>
      <td><button class="btn" data-act="promise-done" data-id="${esc(x.id)}">做完了</button></td>
    </tr>`).join('');
  return `<div class="modal-mask" data-act="promise-close">
    <div class="modal" style="width:min(680px,94vw)" data-stop="1">
      <header>对客户的承诺 <span class="muted" style="margin-left:8px;font-weight:400">${list.length} 条没做完</span>
        <button class="x" data-act="promise-close" style="margin-left:auto">×</button></header>
      <div class="body">
        <p class="muted" style="margin:0 0 10px">答应过的事记在这里，做完之前每周的周报都会把它带出来（也会跟着「按客户」复制出去）。超过 7 天没做的标红：<b>拖着的承诺比没许的承诺更伤</b>。</p>
        ${rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>客户 / 厂区</th><th>答应的事</th><th>记了多久</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="muted">还没有没做完的承诺。</div>'}
        <div style="margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <select id="promise-cust" style="max-width:200px">${opts.map((o) => `<option ${o === m.customer ? 'selected' : ''}>${esc(o)}</option>`).join('')}${opts.length ? '' : '<option>未标客户</option>'}</select>
          <input id="promise-text" placeholder="答应客户的事，一句话（如：再补 5 个包装工，周三前到位）" style="flex:1;min-width:240px" maxlength="80">
          <button class="btn primary" data-act="promise-add">记下来</button>
        </div>
      </div>
      <footer><button class="btn" data-act="promise-close">关闭</button></footer>
    </div></div>`;
}

function renderLostReasonCard() {
  const g = S.lostReasonCard;
  if (!g) return '';
  const rows = (g.people || []).map((x) => {
    // 「原岗位」能点：这张表最有用的是反查——某个岗位来的人如果全死在同一个原因，
    // 要能一键跳到那个岗位看它的历史流失，而不是在名单里用眼睛数。
    const posCell = x.positionId
      ? `<button class="pos-link" data-act="lost-reason-pos" data-id="${esc(x.positionId)}" title="看这个岗位的历史流失">${esc(x.positionTitle || '看岗位')}</button>`
      : esc(x.positionTitle || '—');
    const cells = `<td><b>${esc(x.name)}</b></td>
      <td class="num">${esc(dayLabel(x.at) || '—')}</td>
      <td>${esc(x.owner || '—')}</td>
      <td>${posCell}</td>
      <td>${x.gone ? '<span class="muted">档案已不在库里</span>' : '<span class="stage s5">在库里</span>'}</td>`;
    return x.gone || !x.candidateId
      ? `<tr>${cells}</tr>`
      : `<tr data-act="brief-cand" data-id="${esc(x.candidateId)}" style="cursor:pointer">${cells}</tr>`;
  }).join('');
  return `<div class="modal-mask" data-act="lost-reason-close">
    <div class="modal" style="width:min(720px,94vw)" data-stop="1">
      <header>流失原因 · ${esc(g.reason)} <span class="muted" style="margin-left:8px;font-weight:400">${g.count} 人</span>
        <button class="x" data-act="lost-reason-close" style="margin-left:auto">×</button></header>
      <div class="body">
        <p class="muted" style="margin:0 0 10px">昨天因为这些原因走的人都在这里。点一行看这个人的详情；<b>原岗位能点</b>——跳过去看那个岗位的历史流失（来的人是不是都死在同一个原因）。「档案已不在库里」的只剩这条流失记录。</p>
        ${rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>姓名</th><th>走的时间</th><th>负责人</th><th>原岗位</th><th>档案</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="muted">这批人没有明细。</div>'}
      </div>
      <footer><button class="btn" data-act="lost-reason-close">关闭</button></footer>
    </div></div>`;
}

function renderKnModal() {
  const m = kn.modal;
  if (!m) return '';
  const pn = posNames();   // 同名岗位带上客户/城市后缀
  const close = `<button class="btn" data-act="kn-close">关闭</button>`;
  // 新建 / 改名「库」（§57）：库是归属，不涉及权限
  if (m.kind === 'lib') {
    const d = m.draft || {};
    return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(480px,94vw)" data-stop="1">
      <header>${d.id ? '给知识库改名' : '新建知识库'}</header>
      <div class="body">
        <label class="fg wide"><span>库名</span>
          <input class="input" id="kn-lib-name" value="${esc(d.name || '')}" placeholder="比如：龙华片区常见问题" />
        </label>
        <div class="hint" style="margin-top:8px">${d.id ? '改名不动库里的条目。' : `会建在「${esc(knLayerName(d.layer || 'mine'))}」这一层。库只是归属：公司层谁都能用，团队层这个组一起用，我的层只有自己用；AI 取答案时三层一起取。`}</div>
      </div>
      <footer>
        ${close}
        <button class="btn primary" data-act="kn-lib-save">${d.id ? '保存' : '建库'}</button>
      </footer>
    </div></div>`;
  }
  if (m.kind === 'site') {
    const d = m.draft || {};
    return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(720px,94vw)" data-stop="1">
      <header>${d.id ? '编辑招聘地点' : '新建招聘地点'}</header>
      <div class="body">
        <div class="form-grid">
          ${SITE_EDIT_FIELDS.filter(([k]) => k !== 'group').map(([k, label]) => `<label class="fg ${['name', 'address', 'interviewAddr', 'note'].includes(k) ? 'wide' : ''}">
            <span>${label}</span>
            <input class="input" data-f="${k}" value="${esc(d[k] == null ? '' : d[k])}" />
          </label>`).join('')}
          <label class="fg"><span>所属分组</span>
            <select class="input" data-f="group" style="width:100%">
              ${knGroups().map((g) => `<option value="${esc(g.name)}" ${(d.group || '未分组') === g.name ? 'selected' : ''}>${esc(g.name)}${g.customer ? ' · ' + esc(g.customer) : ''}${(g.posIds || []).length ? `（绑 ${g.posIds.length} 个岗位）` : ''}</option>`).join('')}
              ${knGroups().some((g) => g.name === (d.group || '未分组')) ? '' : `<option value="${esc(d.group || '未分组')}" selected>${esc(d.group || '未分组')}</option>`}
            </select>
          </label>
          <label class="fg"><span>归属站点（组织架构）</span>
            <select class="input" data-f="deptId" style="width:100%">
              ${knDeptOptions(d.deptId)}
            </select>
          </label>
          <label class="fg"><span>是否在招</span>
            <label class="switch ${d.hiring === false ? '' : 'on'}" data-act="kn-hiring">
              <span class="track"><i></i></span><span>${d.hiring === false ? '暂停招聘' : '正在招'}</span>
            </label>
          </label>
        </div>
        <div class="field" style="margin-top:12px">
          <div class="k">绑定岗位（绑了 AI 才把这个地点推给候选人）</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            ${(S.boot.positions || []).length ? (S.boot.positions || []).map((p) => {
              const on = (d.posIds || []).includes(p.id);
              const viaGroup = !on && ((knGroupOf(d.group) || {}).posIds || []).includes(p.id);
              return `<button class="btn sm ${on ? 'primary' : ''}" data-act="kn-pos-toggle" data-pid="${esc(p.id)}" data-stop title="${viaGroup ? '分组已绑，这个地点自动能用' : esc(p.customer || '')}">${esc(posName(p, pn))}${viaGroup ? '（组）' : ''}</button>`;
            }).join('') : '<span class="muted">还没有岗位</span>'}
          </div>
          ${(() => {
            const g = knGroupOf(d.group);
            const via = (g && g.posIds) || [];
            if (via.length) {
              const names = via.map((id) => ((S.boot.positions || []).find((p) => p.id === id) || {}).title).filter(Boolean);
              return `<div class="hint">「${esc(d.group || '未分组')}」分组已整组绑了 ${via.length} 个岗位（${esc(names.join('、') || '—')}），这个地点不单独绑也能推。</div>`;
            }
            return knSiteUnbound(d) ? `<div class="hint">还没绑：这个地点的资料 AI 不会推给候选人。可以在这单独绑，也可以点分组旁的 ⚙ 整组绑。</div>` : '';
          })()}
        </div>
      </div>
      <footer>
        ${d.id ? `<button class="btn" data-act="kn-del" data-kind="site" data-id="${esc(d.id)}">删除</button>` : ''}
        ${close}
        <button class="btn primary" data-act="kn-save-site">保存</button>
      </footer>
    </div></div>`;
  }
  if (m.kind === 'group') {
    const d = m.draft || {};
    return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(640px,94vw)" data-stop="1">
      <header>${d.id ? '编辑分组' : '新建分组'}</header>
      <div class="body">
        <div class="form-grid">
          <label class="fg"><span>分组名称（客户 / 厂）</span><input class="input" data-gf="name" value="${esc(d.name || '')}" placeholder="例：富泰华" /></label>
          <label class="fg"><span>客户全称</span><input class="input" data-gf="customer" value="${esc(d.customer || '')}" placeholder="例：深圳富泰华工业有限公司" /></label>
          <label class="fg wide"><span>内部备注</span><input class="input" data-gf="note" value="${esc(d.note || '')}" placeholder="例：只招两班倒，面试在厂区东门" /></label>
        </div>
        <div class="field" style="margin-top:12px">
          <div class="k">这个分组能推的岗位（组下所有地点自动继承）</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            ${(S.boot.positions || []).length ? (S.boot.positions || []).map((p) => `<button class="btn sm ${(d.posIds || []).includes(p.id) ? 'primary' : ''}" data-act="kn-gpos-toggle" data-pid="${esc(p.id)}" data-stop title="${esc(p.customer || '')}">${esc(posName(p, pn))}</button>`).join('') : '<span class="muted">还没有岗位</span>'}
          </div>
          <div class="hint">原版是在「岗位知识」页右栏选一个招聘地址分组；从分组这边绑效果一样，还能一次管住一组地址。</div>
        </div>
      </div>
      <footer>
        ${d.id ? `<button class="btn" data-act="kn-group-del" data-id="${esc(d.id)}">删除分组</button>` : ''}
        ${close}
        <button class="btn primary" data-act="kn-group-save">保存</button>
      </footer>
    </div></div>`;
  }
  if (m.kind === 'qa') {
    const d = m.draft || {};
    return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(640px,94vw)" data-stop="1">
      <header>${d.id ? '编辑问答' : '新建问答'}</header>
      <div class="body">
        <label class="fg wide"><span>候选人会问</span>
          <input class="input" id="kn-qa-q" value="${esc(d.q || '')}" placeholder="例：包吃吗？" />
        </label>
        <label class="fg wide"><span>AI 该怎么答</span>
          <textarea class="textarea" id="kn-qa-a" style="min-height:120px" placeholder="写清楚，AI 会照着说，不要写没把握的">${esc(d.a || '')}</textarea>
        </label>
        <label class="fg wide"><span>资料来源</span>
          <input class="input" id="kn-qa-src" value="${esc(d.source || '')}" placeholder="例：龙华富泰华岗位资料 · 2026-11-02" />
        </label>
        <label class="fg wide"><span>挂到哪个岗位（可不挂）</span>
          <select class="select" id="kn-qa-pos">
            <option value="" ${!d.positionId ? 'selected' : ''}>不挂岗位——全公司通用的话术</option>
            ${knPosList().map((p) => `<option value="${esc(p.id)}" ${d.positionId === p.id ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}
          </select>
        </label>
        <label class="fg wide"><span>归到哪一层</span>
          <select class="select" id="kn-qa-layer">
            ${knLayers().map((L) => `<option value="${L.key}" ${knLayerOf(d) === L.key ? 'selected' : ''}>${esc(L.label)} · ${esc(L.hint || '')}</option>`).join('')}
          </select>
        </label>
        <label class="switch ${d.enabled === false ? '' : 'on'}" data-act="kn-enabled">
          <span class="track"><i></i></span><span>${d.enabled === false ? 'AI 跳过这条' : 'AI 可以引用'}</span>
        </label>
      </div>
      <footer>
        ${d.id ? `<button class="btn" data-act="kn-del" data-kind="qa" data-id="${esc(d.id)}">删除</button>` : ''}
        ${close}
        <button class="btn primary" data-act="kn-save-qa">保存</button>
      </footer>
    </div></div>`;
  }
  if (m.kind === 'hits') {
    const items = m.items || [];
    return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(700px,94vw)" data-stop="1">
      <header>引用记录 · ${esc(m.q || '')}</header>
      <div class="body">
        <div class="muted" style="font-size:12px;margin-bottom:10px">${m.loading ? '正在查…' : (items.length ? `最近 ${items.length} 次被 AI 用在这几位候选人身上（倒序）` : '还没有被 AI 引用过。')}</div>
        ${items.length ? `<div class="hit-list">${items.map((it) => `<div class="hit-row">
          <div class="hit-when">${stampLabel(it.at)}</div>
          <div class="hit-who">
            <button class="btn sm ghost" data-act="hit-cand" data-id="${esc(it.candidateId || '')}">${esc(it.name || '—')}</button>
            <span class="muted" style="font-size:11.5px">${esc(it.positionTitle || '')}</span>
          </div>
          <div class="hit-text">${esc(it.text || '')}</div>
          <button class="btn sm ghost hit-flag" data-act="qa-flag" data-stop
            data-kind="${esc(m.hitKind || 'knowledge')}" data-id="${esc(m.hitId || '')}"
            data-pid="${esc(m.hitPid || '')}" data-q="${esc(m.q || '')}"
            data-cand="${esc(it.candidateId || '')}" title="这句答得不好，标一下并去改">答得不好</button>
        </div>`).join('')}</div>` : ''}
        ${m.loading ? '' : `<div class="keep-note" style="margin-top:10px">只显示本地还留着的记录：每人最近 ${m.keep || 200} 条${m.archived ? `，更早的 ${m.archived} 条只留了计数` : ''}。命中次数不受影响。</div>`}
      </div>
      <footer>${close}</footer>
    </div></div>`;
  }
  if (m.kind === 'archive') {
    const items = m.items || [];
    const isFu = m.forKind === 'followups';
    return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(700px,94vw)" data-stop="1">
      <header>归档的${isFu ? '跟进记录' : '聊天记录'} · ${esc(m.name || '')}</header>
      <div class="body">
        <div class="muted" style="font-size:12px;margin-bottom:10px">${m.loading ? '正在翻归档…' : (items.length ? `归档里一共 ${m.total} 条，这里列最近的 ${items.length} 条（倒序，只读）` : '归档里没有这个人的记录。')}</div>
        ${items.length ? `<div class="hit-list">${items.map((it) => `<div class="hit-row">
          <div class="hit-when">${stampLabel(it.at)}</div>
          <div class="hit-who"><span class="muted" style="font-size:11.5px">${esc(it.role === 'candidate' ? '候选人' : (it.role === 'manual' || it.manual ? '人工' : 'AI'))}</span></div>
          <div class="hit-text">${esc(it.text || '')}</div>
        </div>`).join('')}</div>` : ''}
        ${m.loading ? '' : `<div class="keep-note" style="margin-top:10px">这些是从 data/archive/${(m.months || ['2026-11'])[0]}.jsonl 里按月归档的老记录，只读，不能在这里改。</div>`}
      </div>
      <footer>${close}</footer>
    </div></div>`;
  }
  // import
  const tab = m.tab || 'qa';
  const rows = m.rows || [];
  const parsed = m.parsed || [];
  return `<div class="modal-mask" data-act="kn-close"><div class="modal" style="width:min(820px,94vw)" data-stop="1">
    <header>拆条导入</header>
    <div class="body">
      <div class="seg" style="margin-bottom:12px">
        <button class="${tab === 'qa' ? 'on' : ''}" data-act="kn-import-tab" data-tab="qa">整理成问答</button>
        <button class="${tab === 'sites' ? 'on' : ''}" data-act="kn-import-tab" data-tab="sites">导入招聘地点表格</button>
      </div>
      <label class="fg wide"><span>${tab === 'qa' ? '粘贴要整理的资料（支持「问：/答：」，也支持整段文字）' : '粘贴表格（从 Excel 直接复制，或逗号分隔；第一行可以是表头）'}</span>
        <textarea class="textarea" id="kn-text" style="min-height:${tab === 'qa' ? '130px' : '110px'}" placeholder="${tab === 'qa' ? '问：包吃吗？\n答：企业提供饭卡 400 元，先吃后扣。' : '站点名称\t所在区\t详细地址\t站长姓名\t站长电话\t需求人数\t薪资待遇\t是否在招'}">${esc(m.text || '')}</textarea>
      </label>
      <div style="display:flex;gap:10px;align-items:center;margin:10px 0">
        <button class="btn" data-act="kn-parse">${tab === 'qa' ? '整理' : '解析表格'}</button>
        <span class="muted" style="font-size:12px">${tab === 'qa' ? '只认写清楚的。仅加班费不生成本题；银行卡和发薪日不算主体；食堂和餐补不能推出是否自费；识字不等于学历要求；产品重量、产线排班不算流水线；培训安排和培训天数不算技能。' : '表头会自动识别，认不出的列会跳过'}</span>
      </div>
      ${tab === 'qa' && parsed.length ? `<div class="muted" style="margin-bottom:8px">${parsed.length} 条待入库</div><div class="kn-parse-list" data-scroll="kn-parse">
        ${parsed.map((it, i) => `<div class="kn-parse-row">
          <input type="checkbox" data-pick="${i}" checked />
          <div style="flex:1">
            <input class="input" data-pq="${i}" value="${esc(it.q)}" style="margin-bottom:6px" />
            <textarea class="textarea" data-pa="${i}" style="min-height:56px">${esc(it.a)}</textarea>
          </div>
        </div>`).join('')}
      </div>` : ''}
      ${tab === 'sites' && rows.length ? `<div class="table-wrap" style="max-height:220px;overflow:auto"><table class="table">
        <thead><tr><th>名称</th><th>区</th><th>地址</th><th>站长</th><th>电话</th><th>需求</th><th>在招</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.district || '')}</td><td class="muted">${esc(r.address || '')}</td>
          <td>${esc(r.owner || '')}</td><td class="num">${esc(r.phone || '')}</td><td class="num">${r.headcount || 0}</td>
          <td>${r.hiring ? '在招' : '暂停'}</td></tr>`).join('')}</tbody></table></div>` : ''}
    </div>
    <footer>
      ${close}
      ${tab === 'qa'
        ? `<button class="btn primary" data-act="kn-commit" ${parsed.length ? '' : 'disabled'}>确认入库 ${parsed.length} 条</button>`
        : `<button class="btn primary" data-act="kn-commit-sites" ${rows.length ? '' : 'disabled'}>导入 ${rows.length} 个站点</button>`}
    </footer>
  </div></div>`;
}

/* ------------------------------ 简历 PDF 预览 ------------------------------ */
const PDF_ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function pdfZoom(dir) {
  const r = kn.resume;
  if (!r) return;
  let i = PDF_ZOOMS.findIndex((z) => Math.abs(z - (r.z || 1.25)) < 0.01);
  if (i < 0) i = 3;
  r.z = PDF_ZOOMS[Math.max(0, Math.min(PDF_ZOOMS.length - 1, i + dir))];
  const sc = document.getElementById('pdf-scroll');
  if (sc) $$('.pdf-paper', sc).forEach((p) => { p.style.zoom = r.z; });
  const lab = document.getElementById('pdf-zoom');
  if (lab) lab.textContent = Math.round(r.z * 100) + '%';
}

function pdfSyncPage() {
  const r = kn.resume;
  const sc = document.getElementById('pdf-scroll');
  if (!r || !sc) return;
  const box = sc.getBoundingClientRect();
  const mid = box.top + box.height / 2;
  let page = 1;
  $$('.pdf-paper', sc).forEach((p, i) => { if (p.getBoundingClientRect().top <= mid) page = i + 1; });
  r.page = page;
  const lab = document.getElementById('pdf-pages');
  if (lab) lab.textContent = `第 ${page} / ${$$('.pdf-paper', sc).length} 页`;
}

function resumePages(res) {
  const b = res.basic || {};
  const it = res.intent || {};
  const kv = [
    ['姓名', b.name], ['性别', b.gender], ['年龄', b.age ? b.age + ' 岁' : ''],
    ['手机号', b.phone], ['籍贯', b.hometown], ['学历', b.education],
  ].filter(([, v]) => v);
  return [
    `<div class="rv-hd">
      <div><div class="rv-name">${esc(b.name || '')}</div>
        <div class="rv-sub">求职意向：${esc(it.position || '')}</div></div>
      <div class="rv-badge">附件简历</div>
    </div>
    <div class="rv-sec"><h4>基本信息</h4>
      <div class="rv-kv">${kv.map(([k, v]) => `<span class="k">${k}</span><span>${esc(v)}</span>`).join('')}</div>
    </div>
    <div class="rv-sec"><h4>求职意向</h4>
      <div class="rv-kv">
        <span class="k">期望岗位</span><span>${esc(it.position || '')}</span>
        <span class="k">期望城市</span><span>${esc(it.city || '')}</span>
        <span class="k">期望薪资</span><span>${esc(it.salary || '')}</span>
        <span class="k">到岗时间</span><span>${esc(it.onboard || '')}</span>
      </div>
    </div>
    <div class="rv-sec"><h4>工作经历</h4>
      ${(res.exp || []).map((e) => `<div class="rv-exp">
        <div class="rv-exp-hd"><b>${esc(e.company)}</b><span class="muted">${esc(e.from)} — ${esc(e.to)}</span></div>
        <div class="rv-exp-sub">${esc(e.role)}</div>
        <div class="rv-exp-note">${esc(e.note || '')}</div>
      </div>`).join('')}
    </div>`,
    `<div class="rv-sec"><h4>技能与证书</h4>
      <ul class="rv-list">${(res.skills || []).map((s) => `<li>${esc(s)}</li>`).join('') || '<li>—</li>'}</ul>
    </div>
    <div class="rv-sec"><h4>自我介绍</h4>
      <p class="rv-para">${esc(res.self || '')}</p>
    </div>
    <div class="rv-sec"><h4>招聘员批注</h4>
      <p class="rv-para muted">此份简历由候选人在平台投递，附件原样存档。面谈时确认：是否能上夜班、住宿是否需要当天安排。</p>
    </div>
    <div class="rv-foot">本页由亿招通导出的预览，原件见附件 ${esc((res.attach || {}).file || '')}</div>`,
  ];
}

function renderResumeViewer() {
  const r = kn.resume;
  if (!r) return '';
  const res = r.resume || {};
  const pages = resumePages(res);
  const att = res.attach || {};
  // 规则版简历摘要（对齐原版「AI 简历摘要」的位置，本地规则拼句，不接大模型）
  const b = res.basic || {};
  const it = res.intent || {};
  // #5：简历字段来自平台投递、外部可控，逐项 esc 后再拼，堵住存储型 XSS
  const sumBits = [
    b.age ? `${esc(b.age)} 岁` : '',
    esc(b.gender || ''),
    b.hometown ? `籍贯 ${esc(b.hometown)}` : '',
    esc(b.education || ''),
    it.expectSalary ? `期望 ${esc(it.expectSalary)}` : '',
    esc(it.experience || ''),
  ].filter(Boolean);
  const summary = sumBits.length ? `摘要：${sumBits.join(' · ')}。${(res.experience || []).length ? `最近一段：${esc(String((res.experience || [])[0].company || (res.experience || [])[0].role || ''))}。` : ''}` : '';
  return `<div class="pdf-mask">
    <div class="pdf-frame">
      <div class="pdf-bar">
        ${summary ? `<span class="muted" style="font-size:12px;max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${summary}</span>` : ''}
        <div style="flex:1"></div>
        <button class="iconbtn" data-act="pdf-out" title="缩小">−</button>
        <span class="pdf-zoom" id="pdf-zoom">${Math.round((r.z || 1.25) * 100)}%</span>
        <button class="iconbtn" data-act="pdf-in" title="放大">+</button>
        <span class="pdf-pages" id="pdf-pages">第 ${r.page || 1} / ${pages.length} 页</span>
        <div style="flex:1"></div>
        <span class="muted" style="font-size:12px">${esc(att.file || '')}${att.size ? ' · ' + esc(att.size) : ''}</span>
        <a class="btn sm" href="/resumes/${esc(r.candidateId)}.pdf" download="${esc(att.file || '简历.pdf')}">下载 PDF</a>
        <button class="btn sm" data-act="close-resume">关闭</button>
      </div>
      <div class="pdf-scroll" id="pdf-scroll" tabindex="0" data-pdf-scroll="1">
        ${pages.map((html, i) => `<div class="pdf-paper" data-page="${i + 1}" style="zoom:${r.z || 1.25}">${html}</div>`).join('')}
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 知识库交互 ------------------------------ */
function knCollectSite() {
  const d = kn.modal && kn.modal.draft;
  if (!d) return null;
  $$('[data-f]').forEach((el) => { d[el.dataset.f] = el.value; });
  return d;
}
function knCollectQa() {
  const d = kn.modal && kn.modal.draft;
  if (!d) return null;
  const q = document.getElementById('kn-qa-q');
  const a = document.getElementById('kn-qa-a');
  const s = document.getElementById('kn-qa-src');
  const ly = document.getElementById('kn-qa-layer');
  const po = document.getElementById('kn-qa-pos');
  if (q) d.q = q.value;
  if (a) d.a = a.value;
  if (s) d.source = s.value;
  if (ly) d.layer = ly.value;
  if (po) d.positionId = po.value;
  return d;
}
function knCollectParsed() {
  const m = kn.modal;
  if (!m || !m.parsed) return;
  m.parsed.forEach((it, i) => {
    const q = document.querySelector(`[data-pq="${i}"]`);
    const a = document.querySelector(`[data-pa="${i}"]`);
    if (q) it.q = q.value;
    if (a) it.a = a.value;
  });
}

async function knSaveSite() {
  const d = knCollectSite();
  if (!d) return;
  if (!String(d.name || '').trim()) { toast('先写站点名称'); return; }
  await api.post('/api/knowledge/site', { site: { ...d, headcount: Number(d.headcount) || 0 } });
  kn.data = await api.get('/api/knowledge');
  kn.modal = null;
  await render({ keepCand: true });
  toast(d.id ? '站点已更新' : '站点已新增');
}

/* 分组：整组绑岗位（组下地点自动继承） */
function knCollectGroup() {
  const d = kn.modal && kn.modal.draft;
  if (!d) return null;
  $$('[data-gf]').forEach((el) => { d[el.dataset.gf] = el.value; });
  return d;
}

async function knSaveGroup() {
  const d = knCollectGroup();
  if (!d) return;
  if (!String(d.name || '').trim()) { toast('分组要有个名字'); return; }
  const r = await postSafe('/api/knowledge/group/save', d);
  if (!r.ok) { toast(r.error || '保存失败'); return; }
  kn.data = await api.get('/api/knowledge');
  kn.modal = null;
  await render({ keepCand: true });
  const n = (d.posIds || []).length;
  toast(`分组「${d.name}」已保存${n ? `，整组绑了 ${n} 个岗位` : ''}`);
}

async function knDeleteGroup(id) {
  const g = knGroups().find((x) => x.id === id);
  if (!g) return;
  if (kn.groupDelConfirm !== id) {
    kn.groupDelConfirm = id;
    toast(`再点一次确认：删除分组「${g.name}」，组下地点会移到「未分组」`);
    return;
  }
  const r = await postSafe('/api/knowledge/group/delete', { id });
  kn.groupDelConfirm = null;
  if (!r.ok) { toast(r.error || '删除失败'); return; }
  kn.data = await api.get('/api/knowledge');
  kn.modal = null;
  await render({ keepCand: true });
  toast('分组已删除，组下地点移到未分组');
}

// 一条问答换层。挪完立刻重画，因为分组是按层分的，原地只改显示会两处都不对。
async function knSetLayer(layer, id) {
  const r = await api.post('/api/knowledge/qa/layer', { id, layer });
  if (!r || r.ok === false) { toast((r && r.error) || '没挪成，再试一次', 'warn'); await render({ keepCand: true }); return; }
  kn.data = await api.get('/api/knowledge');
  await render({ keepCand: true });
  toast('已挪到「' + knLayerName(layer) + '」');
}

// 一条问答换挂岗位：岗位沉淀那一页按 positionId 数，所以这里也要能改、能取消
async function knSetPos(pid, id) {
  const r = await api.post('/api/knowledge/qa/position', { id, positionId: pid });
  if (!r || r.ok === false) { toast((r && r.error) || '没挂上，再试一次', 'warn'); await render({ keepCand: true }); return; }
  kn.data = await api.get('/api/knowledge');
  await render({ keepCand: true });
  toast(pid ? '已挂到「' + knPosName(pid) + '」' : '已取消岗位挂靠');
}

async function knSaveQa() {
  const d = knCollectQa();
  if (!d) return;
  // 在某个库里点「新建问答」时，新条目默认落进这个库；在岗位沉淀里建就默认挂这个岗位（§57）
  if (!d.id && kn.tab === 'lib' && kn.libId) d.libId = kn.libId;
  if (!d.id && kn.tab === 'pos' && kn.posId && !d.positionId) d.positionId = kn.posId;
  if (!String(d.q || '').trim() || !String(d.a || '').trim()) { toast('问题和答案都要写'); return; }
  await api.post('/api/knowledge/qa', { item: d });
  kn.data = await api.get('/api/knowledge');
  kn.modal = null;
  await render({ keepCand: true });
  toast(d.id ? '问答已更新' : '问答已新增');
}

async function knDelete(kind, id) {
  if (!confirm(kind === 'site' ? '删除这个招聘地点？' : '删除这条问答？')) return;
  await api.post(kind === 'site' ? '/api/knowledge/site/delete' : '/api/knowledge/qa/delete', { id });
  kn.data = await api.get('/api/knowledge');
  kn.modal = null;
  await render({ keepCand: true });
  toast('已删除');
}

/* ------------------------------ 人才详情抽屉 ------------------------------ */
// 「他更适合去哪」：不是排行榜，是几条能说出理由的建议。
// 不合适的不藏起来——「为什么不适合」本身也是判断依据。
function matchBlock(c) {
  const rows = c.matches || [];
  if (!rows.length) return '';
  const fitLabel = { '推荐': '推荐', '可以试': '可以试', '不合适': '不合适' };
  return `<div class="mt-block">
    <div class="mt-head">更适合的岗位<span class="muted">按现在库里的岗位算的，理由都写在下面</span></div>
    ${rows.map((m) => `<div class="mt-row ${m.fit === '不合适' ? 'off' : ''}">
      <div class="mt-line">
        <b>${esc(m.title)}</b>
        <span class="mt-fit ${m.fit === '推荐' ? 'good' : m.fit === '不合适' ? 'bad' : ''}">${fitLabel[m.fit] || m.fit}</span>
        <span class="muted">${esc(m.customer || '')}${m.salary ? ` · ${esc(m.salary)}` : ''}</span>
        ${m.fit === '不合适' ? '' : `<button class="btn sm ghost" data-act="mt-switch" data-cand="${esc(c.id)}" data-pos="${esc(m.positionId)}">换到这个岗位</button>`}
      </div>
      <div class="mt-why">
        ${(m.good || []).map((g) => `<span class="mt-g">${esc(g)}</span>`).join('')}
        ${(m.bad || []).map((b) => `<span class="mt-b">${esc(b)}</span>`).join('')}
      </div>
    </div>`).join('')}
  </div>`;
}

// 候选人换岗位：放在「应聘岗位」这一行里，避免再堆一块表单
function posPickerHTML(c) {
  const cur = c.position ? c.position.id : '';
  const all = ((S.boot && S.boot.positions) || []);
  if (!all.length) return '';
  const opts = all.map((p) => {
    const off = p.status !== '招聘中' && p.id !== cur;
    return `<option value="${esc(p.id)}"${p.id === cur ? ' selected' : ''}${off ? ' disabled' : ''}>${esc(posName(p))}${p.status !== '招聘中' ? '（已暂停）' : ''}</option>`;
  }).join('');
  return `<span style="display:inline-flex;gap:6px;align-items:center;margin-left:10px">
    <select class="select sm" id="cand-pos-next">${opts}</select>
    <button class="btn sm ghost" data-act="cand-pos-save" data-cand="${esc(c.id)}">换岗位</button>
  </span>`;
}

// 「静了」的人点开后，从「看到」到「记上」还差一段打字——这里给两个一键，点了直接落一条流水。
// 只有真的很久没动静（或库里一条都没有）才把提示放出来，不然每个人头上都挂一条警告，等于没有警告。
function fuQuickHTML(c) {
  // 已经走的人（不合适 / 流失）不需要「催你去联系」——他不在流程里了；
  // 已经入职的人同理：他已经在厂里了，再催「去联系一下」是废话
  if (LOST_STAGES.includes(c.stage) || c.stage === '已入职') return '';
  const cold = c.idleDays === null || c.idleDays === undefined || c.idleDays >= 3;
  const hint = !cold ? ''
    : c.idleDays === null || c.idleDays === undefined
      ? '库里一条跟进和聊天记录都没有——查一下是不是漏跟了。'
      : `已经 ${c.idleDays} 天没动静了。`;
  const quick = [['已联系，等回复', '已联系，等回复'], ['今天先不动', '今天不动了，明天再看']]
    .map(([label, text]) => `<button class="btn sm" data-act="fu-quick" data-cand="${esc(c.id)}" data-text="${esc(text)}">${esc(label)}</button>`).join('');
  return `${hint ? `<div class="note warn" style="margin:0 0 8px;font-size:12.5px">${esc(hint)} 不想打字就点下面两个：</div>` : ''}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
          <span class="muted" style="font-size:12px;align-self:center">一键记</span>${quick}
        </div>`;
}

// 联系方式交换状态机 + AI 外呼（对齐原版 wx 状态机与 AI 外呼，模拟层数据由后端推进）
function contactCallBlock(c) {
  const ct = c.contact;
  const ctLabel = ct ? CONTACT_LABEL[ct.stage] || ct.stage : '';
  const busy = ct && ['queued', 'requested'].includes(ct.stage);
  const calls = c.calls || [];
  const lastCall = calls[0];
  const callText = lastCall
    ? (lastCall.stage === 'connected' ? `AI 外呼 · 已接通 ${Math.round((lastCall.durationSec || 0) / 60) || 1} 分钟 · 意向=${esc(lastCall.intent || '')}`
      : lastCall.stage === 'calling' ? 'AI 外呼 · 呼叫中…'
      : lastCall.stage === 'no-answer' ? 'AI 外呼 · 没接通' : '')
    : '';
  const ask = c.ask || null;
  // §26 这一行直接说清「按现在的交换时机，他该不该开口了」——不管该不该，人手都能强推
  const askChip = ask && !ask.done
    ? `<span class="chip" title="${esc(ask.why)}" style="color:${ask.due ? 'rgb(var(--c-brand-500))' : 'var(--c-ink-soft,#6b7280)'}">${esc(ask.timing)} · ${ask.due ? '该开口了' : '还没到'}</span>`
    : '';
  return `<div style="font-weight:600;margin:14px 0 6px">微信与外呼</div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
    ${askChip}
    <span class="chip" style="${ct ? '' : 'color:var(--c-ink-soft,#6b7280)'}">${ct ? `加微信：${ctLabel}` : (ct && ct.passive ? '加微信：已请他加我' : '加微信：未发起')}</span>
    <button class="btn sm" data-act="contact-add" data-cand="${esc(c.id)}" ${busy || c.contactAdded ? 'disabled' : ''}>${c.contactAdded || (ct && ct.stage === 'added') ? '再次添加' : (ask && !ask.due ? '手动要微信' : '加微信好友')}</button>
    ${ct && ct.stage === 'queued' ? '<span class="muted" style="font-size:12px">排队中，马上自动提交</span>' : ''}
    ${ct && ct.stage === 'failed' ? '<span class="muted" style="font-size:12px">没加上（对方未通过），可以电话联系</span>' : ''}
  </div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <span class="chip" style="${lastCall ? '' : 'color:var(--c-ink-soft,#6b7280)'}">${lastCall ? callText : 'AI 外呼：未拨打'}</span>
    <button class="btn sm" data-act="callout" data-cand="${esc(c.id)}" ${lastCall && lastCall.stage === 'calling' ? 'disabled' : ''}>${c.phone ? 'AI 电话外呼' : '没有手机号，打不了'}</button>
    <span class="muted" style="font-size:12px">模拟呼叫 30 秒内出结果，接通后按通话时长与意向记跟进流水</span>
  </div>`;
}

// D1 段进度：对齐原版 8 段（平台回复 → 获取线索 → 跟进中 → 已邀约 → 已到面 → 待入职 → 已入职 → 在职）。
// 流失 / 已淘汰 / 人才库 是出口，不占段位；计数口径见 server.js SEG_CHIPS。
const SEG8 = ['平台回复', '获取线索', '跟进中', '已邀约', '已到面', '待入职', '已入职', '在职'];
const SEG_CHIPS8 = [
  { key: 'all', label: '全部' }, { key: 'noreply', label: '未回复' }, { key: 'reply', label: '平台回复' },
  { key: 'lead', label: '获取线索' }, { key: 'following', label: '跟进中' }, { key: 'invited', label: '已邀约' },
  { key: 'interviewed', label: '已到面' }, { key: 'pending_onboard', label: '待入职' }, { key: 'onboarded', label: '已入职' },
  { key: 'active', label: '在职' }, { key: 'lost', label: '流失' }, { key: 'rejected', label: '已淘汰' },
];
function segProgressHTML(c) {
  const seg = c.seg || '';
  const idx = c.segIndex || 0;
  if (!idx) {
    const why = seg === 'lost' ? (c.lostReason ? `流失原因：${c.lostReason}` : '已流失') : (seg === 'rejected' ? '已淘汰（不合适 / 人才库）' : '不在主流程上');
    return `<div class="cand-progress">
      <div class="cp-head"><b>${esc(c.segLabel || stageLabel(c))}</b><span class="muted">${esc(why)}</span></div>
    </div>`;
  }
  const bars = SEG8.map((s, i) => `<span class="bar ${i + 1 < idx ? 'done' : i + 1 === idx ? 'cur' : ''}" title="${esc(s)}"></span>`).join('');
  const entered = c.lastContactAt ? agoText(c.lastContactAt) : '—';
  return `<div class="cand-progress">
    <div class="cp-head"><b>${esc(c.segLabel || stageLabel(c))}</b> · 第 ${idx} / ${c.segTotal || SEG8.length} 段</div>
    <div class="cp-bars">${bars}</div>
    <div class="muted" style="font-size:11.5px;margin-top:5px">进入本段 ${entered}</div>
  </div>`;
}
function railPhoneText(c) {
  if (c.contactAt && c.contactVia !== 'wechat' && c.phone) return `<b class="num">${esc(maskPhone(c.phone))}</b>`;
  if (c.phone) return `平台号 ${esc(maskPhone(c.phone))} · 还没换到手`;
  return '没有电话';
}
function railOpsHTML(c) {
  const got = c.contactAt && c.contactVia !== 'wechat' && c.phone;
  const rows = [];
  if (got) {
    rows.push(`<div class="rail-op"><span class="num">${esc(maskPhone(c.phone))}</span>
      <button class="cell-act call-link" data-act="call-phone" data-phone="${esc(c.phone)}" title="复制号码，可用手机拨打">拨打</button>
      <button class="iconbtn copy" data-act="copy-phone" data-phone="${esc(c.phone)}" title="复制号码">复制</button></div>`);
  } else if (c.phone) {
    const srcLabel = c.contactVia === 'wechat' ? `微信里留的号 ${esc(maskPhone(c.phone))}` : `还没换到手 · 平台号 ${esc(maskPhone(c.phone))}`;
    rows.push(`<div class="rail-op"><span class="muted">${srcLabel}</span>
      <button class="cell-act call-link" data-act="call-phone" data-phone="${esc(c.phone)}" title="复制号码，可用手机拨打">拨打</button>
      <button class="iconbtn copy" data-act="copy-phone" data-phone="${esc(c.phone)}" title="复制号码">复制</button></div>`);
  } else {
    rows.push('<div class="rail-op"><span class="muted">暂无电话</span></div>');
  }
  rows.push(`<div class="rail-op"><span class="muted">${c.wechat ? `微信 ${esc(c.wechat)}` : '未加微信'}</span></div>`);
  return rows.join('');
}
function timelineHTML(c) {
  const tl = c.timeline || [];
  if (!tl.length) return '<div class="muted" style="font-size:12.5px">还没有记录</div>';
  return tl.map((t) => `<div class="tl-row"><span class="num">${esc(t.date)}</span><span class="tl-t">${esc(t.text)}</span></div>`).join('');
}

// D2 下一步 · 逾期/正常框：面试时间已过或静了 3 天以上算逾期，其余按阶段给下一步动作。
function nextStepHTML(c) {
  if (LOST_STAGES.includes(c.stage) || c.stage === '已入职' || c.stage === '人才库') return '';
  const now = Date.now();
  let kind = 'ok', action = '', time = '';
  if (c.interviewAt) {
    const iv = new Date(c.interviewAt).getTime();
    if (isFinite(iv) && iv < now && ['已邀约', '已到面'].includes(c.stage)) {
      kind = 'late'; action = '面试时间已过，确认到面结果'; time = '原定 ' + dayLabel(c.interviewAt);
    } else if (isFinite(iv) && iv >= now) {
      action = '等候选人来面试'; time = dayLabel(c.interviewAt);
    }
  }
  if (!action && c.idleDays != null && c.idleDays >= 3) {
    kind = 'late'; action = `${c.idleDays} 天没动静，建议今天跟进一下`;
  }
  if (!action) action = c.stage === '已邀约' ? '等候选人确认面试' : '等候选人回复，按阶段跟进';
  return `<div class="next-step ${kind}">
    <span class="ns-tag">${kind === 'late' ? '下一步 · 逾期' : '下一步 · 正常'}</span>
    <span class="ns-action">${esc(action)}</span>${time ? `<span class="muted">${esc(time)}</span>` : ''}
  </div>`;
}

// D3 最近聊天卡 + 只读消息流；教育/籍贯/婚姻取自附件简历 basic（无简历则空态，不造数据）。
function chatCardHTML(c) {
  const msgs = c.messages || [];
  if (!msgs.length) return `<div style="font-weight:600;margin:14px 0 6px">最近聊天</div><div class="muted" style="font-size:12.5px">还没有聊天记录</div>`;
  const last = msgs[msgs.length - 1];
  const who = last.role === 'candidate' ? '对方' : '我方';
  const preview = (last.text || '').replace(/\s+/g, ' ').slice(0, 40);
  return `<div class="chat-card">
    <div class="cc-head"><b>最近聊天</b><span class="muted">${who} · ${dayLabel(last.at)}</span></div>
    <div class="cc-preview">${esc(preview)}</div>
    <div class="chat" style="margin-top:10px">
      ${msgs.map((m) => {
        const right = m.role !== 'candidate';
        return `<div class="row ${right ? 'right' : 'left'}"><div class="msg-meta"><div class="bubble">${esc(m.text)}</div><div class="msg-time">${esc(right ? '我方' : '对方')} ${hhmm(m.at)}</div></div></div>`;
      }).join('')}
    </div>
  </div>`;
}

// D4 头部快捷结果条：直接落到阶段（与工作台动作条同一套口径）。
// 文案按原版五个：空号/错号 · 没接通 · 不合适 · 跟进中 · 已邀约（title 里写清楚点下去会发生什么）
const QUICK_RESULT = {
  wrong: { stage: '不合适', reason: '联系不上' },
  noanswer: { stage: '跟进中', note: '没接通，2 小时后再打一次' },
  unfit: { stage: '不合适', reason: '其他' },
  following: { stage: '跟进中' },
  invited: { stage: '已邀约' },
};
// §84 B：原版详情头部那排动作——五个按钮，文案与悬停说明都照原版实测抄：
//   微信加不上 → 2 小时后再试 / 不合适 → 流失 / 已发申请 → 等对方通过，明天再看 / 跟进中 → 明天再跟 / 已邀约 → 去填时间
// 其中「微信加不上」「已发申请」在原版不推进阶段（阶段词表里没这两档），复刻按打标记 + 记跟进处理，kind='mark'。
const CAND_ACTS = [
  ['wxfail', '微信加不上', '', '微信加不上 → 2 小时后再试', 'mark'],
  ['unfit', '不合适', 'danger', '不合适 → 流失', 'stage'],
  ['applied', '已发申请', '', '已发申请 → 等对方通过，明天再看', 'mark'],
  ['following', '跟进中', 'brand', '跟进中 → 明天再跟', 'stage'],
  ['invited', '已邀约', 'ok', '已邀约 → 去填时间', 'stage'],
];
// 复刻自有（原版没有这两个）：空号/错号、没接通。排在原版五个之后并用竖线隔开，不占原版按钮位。
const CAND_ACTS_OWN = [
  ['wrong', '空号 / 错号', 'gray', '回平台重新要联系方式', 'stage'],
  ['noanswer', '没接通', 'gray', '过 2 小时再打一次', 'stage'],
];

function quickResultsHTML(c) {
  if (LOST_STAGES.includes(c.stage) || c.stage === '已入职' || c.stage === '人才库') return '';
  // 按「做什么」分三组，组间用竖线隔开：只打标记 / 推进阶段 / 复刻自有的联系不上。
  // 原来标记类和阶段类交替排，界面上看不出点哪个会改阶段。
  const mark = CAND_ACTS.filter((x) => x[4] === 'mark');
  const stage = CAND_ACTS.filter((x) => x[4] === 'stage');
  const groups = [mark, stage, CAND_ACTS_OWN].filter((g) => g.length);
  const btn = ([k, label, cls, tip, kind]) => `<button class="btn sm ${cls || ''}" title="${esc(tip || '')}" data-act="cand-quick" data-quick="${k}" data-kind="${kind}" data-cand="${esc(c.id)}">${label}</button>`;
  return `<div class="cand-acts">
    ${groups.map((g) => g.map(btn).join('')).join('<span class="cand-acts-sep" aria-hidden="true"></span>')}
  </div>`;
}

// 消息 tab：整段对话，我方每条都能「纠正」——纠正的句子会沉成一条待补缺口，
// 不然 AI 说错的话只能在聊天里重复出现，没人看得见。
function candMsgThreadHTML(c, withFix) {
  const msgs = c.messages || [];
  if (!msgs.length) return '<div class="muted" style="font-size:12.5px">还没有聊天记录</div>';
  return `<div class="chat" style="margin-top:10px">
    ${msgs.map((m, i) => {
      const right = m.role !== 'candidate';
      const fixBtn = right && withFix
        ? ` · <button class="btn sm ghost" style="padding:0 6px;font-size:11px" data-act="msg-fix" data-cand="${esc(c.id)}" data-i="${i}">纠正</button>`
        : '';
      return `<div class="row ${right ? 'right' : 'left'}"><div class="msg-meta"><div class="bubble">${esc(m.text)}</div><div class="msg-time">${esc(right ? '我方' : '对方')} ${hhmm(m.at)}${fixBtn}</div></div></div>`;
    }).join('')}
  </div>`;
}

// 简历 / 消息 两个 tab（对齐原版详情弹窗的分法）：简历页放教育经历、附件简历和一行最近聊天，消息页放整段对话。
function resumeMsgTabsHTML(c) {
  const tab = S.candTab === 'messages' ? 'messages' : 'resume';
  const bt = (k, label) => `<button class="btn sm ${tab === k ? 'primary' : 'ghost'}" data-act="cand-tab" data-v="${k}">${label}</button>`;
  const msgs = c.messages || [];
  const bar = `<div style="display:flex;gap:6px;align-items:center;margin:14px 0 8px">${bt('resume', '简历')}${bt('messages', '消息')}
    ${msgs.length ? `<span class="muted" style="font-size:12px">共 ${msgs.length} 条</span>` : ''}</div>`;
  const fixBox = S.candFix && S.candFix.candId === c.id ? `<div class="kv-note" style="margin:8px 0 0">
      <div class="muted" style="font-size:12px;margin-bottom:6px">要改的是这句：「${esc(String(S.candFix.said || '').slice(0, 60))}」</div>
      <textarea id="fix-note" maxlength="200" placeholder="应该怎么回？写一句，会沉到知识库的待补缺口里">${esc(S.candFix.note || '')}</textarea>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="btn sm primary" data-act="msg-fix-save" data-cand="${esc(c.id)}">记进待补缺口</button>
        <button class="btn sm ghost" data-act="msg-fix-cancel">取消</button>
      </div>
    </div>` : '';
  if (tab === 'messages') return `${bar}<div class="chat-card" style="margin:0">${candMsgThreadHTML(c, true)}</div>${fixBox}`;
  const att = (c.resume && c.resume.attach) || {};
  const resumeCard = c.resume ? `<div class="resume-card">
      <div class="rc-ico">PDF</div>
      <div class="rc-main">
        <div class="rc-name">${esc(att.file || '简历.pdf')}</div>
        <div class="rc-meta">${esc(att.pages || 1)} 页 · ${esc(att.size || '')} · 投递于 ${dayLabel(att.at || c.resume.updatedAt || '')}</div>
      </div>
      <button class="btn sm primary" data-act="open-resume" data-cand="${esc(c.id)}">查看附件简历</button>
    </div>` : '<div class="muted" style="font-size:12.5px">这个人还没上传附件简历</div>';
  const last = msgs.length ? msgs[msgs.length - 1] : null;
  return `${bar}<div class="section" style="margin:0"><div class="body">
    <div style="font-weight:600;margin:0 0 6px">教育经历</div>
    <div class="muted" style="font-size:13px;margin-bottom:10px">${esc(eduLine(c))}</div>
    <div class="chat-card" style="margin:0 0 10px">
      <div class="cc-head"><b>最近聊天</b><span class="muted">${last ? `${last.role === 'candidate' ? '对方' : '我方'} · ${dayLabel(last.at)}` : '还没有记录'}</span></div>
      <div class="cc-preview">${esc(last ? String(last.text || '').replace(/\s+/g, ' ').slice(0, 40) : '—')}</div>
    </div>
    <div style="font-weight:600;margin:0 0 6px">附件简历</div>
    ${resumeCard}
  </div></div>`;
}

function eduLine(c) {
  const b = (c.resume && c.resume.basic) || {};
  const bits = [b.school, b.education, b.major].filter(Boolean);
  if (bits.length) return bits.join(' · ');
  return [b.education || '学历待补', b.hometown].filter(Boolean).join(' · ') || '—';
}

function renderCandidateModal() {
  const c = S.candDetail;
  if (!c) return '';
  const edu = (c.resume && c.resume.basic) || {};
  const initial = String(c.name || '?').slice(0, 1);
  return `<div class="modal-mask" data-act="close-cand">
    <div class="modal cand-modal" data-stop="1">
      <div class="cm-main">
      <header class="cm-head">
        <div class="cm-ava" aria-hidden="true">${esc(initial)}</div>
        <div class="cm-who">
          <div class="cm-name"><b>${esc(c.name)}</b> <span class="muted">${esc(c.gender || '')}</span><span class="cm-badge">${esc(c.platformLabel)}</span></div>
          <div class="cm-sub"><span class="stage ${stageClass(c.stage)}">${esc(c.segLabel || stageLabel(c))}</span>
            <span>${esc([c.gender, edu.school, edu.education, c.age ? c.age + ' 岁' : ''].filter(Boolean).join(' · '))}</span>
            ${c.wechatFailAt ? `<span class="cm-flag warn" title="这个人点过「微信加不上」">微信加不上 · ${esc(dayLabel(c.wechatFailAt))}</span>` : ''}
            ${c.appliedAt ? `<span class="cm-flag info" title="这个人点过「已发申请」，在等平台那边通过">已发申请 · ${esc(dayLabel(c.appliedAt))}</span>` : ''}</div>
        </div>
        <button class="cm-x" data-act="close-cand" title="关闭">×</button>
      </header>
      ${quickResultsHTML(c)}
      <div class="body">
        <div class="kv" style="margin-bottom:12px">
          <span class="k">手机号</span><span class="num">${esc(c.phone || '—')}${c.contactAt && c.contactVia !== 'wechat'
            ? `<span class="muted" style="font-size:11px;margin-left:6px">已换到 · ${esc(dayLabel(c.contactAt))}</span>`
            : (c.phone ? '<span class="muted" style="font-size:11px;margin-left:6px">平台简历号 · 未交换</span>' : '')}</span>
          <span class="k">年龄 / 性别</span><span>${esc(c.age || '')} · ${esc(c.gender || '')}</span>
          <span class="k">学历 / 籍贯</span><span>${esc(edu.education || '—')}${edu.hometown ? ` · ${esc(edu.hometown)}` : ''}</span>
          <span class="k">婚姻</span><span>${esc(edu.marital || '—')}</span>
          <span class="k">应聘岗位</span><span>${esc(c.position ? c.position.title : '—')}${posPickerHTML(c)}</span>
          <span class="k">来源</span><span>${esc(c.platformLabel)}</span>
          <span class="k">微信</span><span>${wechatCell(c)}</span>
        </div>
        ${resumeMsgTabsHTML(c)}
        <div style="display:flex;gap:8px;align-items:center;margin:-4px 0 10px">
          <button class="btn sm" data-act="cand-share" data-cand="${esc(c.id)}">分享给厂里</button>
          <span class="muted" style="font-size:12px">生成一个 7 天有效、不登录也能看的页面；手机号只露头尾</span>
        </div>
        ${contactCallBlock(c)}
        ${shareBoxHTML()}
        <div style="font-weight:600;margin:14px 0 6px">推进到哪一步</div>
        <div class="stage-bar">
          <select class="select" id="stage-next">
            ${(STAGE_LIST).map((x) => `<option value="${esc(x)}"${x === c.stage ? ' selected' : ''}>${esc(stageLabel({stage: x}))}</option>`).join('')}
          </select>
          <select class="select" id="stage-reason" ${LOST_STAGES.includes(c.stage) ? '' : 'disabled'}>
            <option value="">流失原因…</option>
            ${LOST_REASONS.map((x) => `<option value="${esc(x)}"${x === c.lostReason ? ' selected' : ''}>${esc(x)}</option>`).join('')}
          </select>
          <button class="btn sm primary" data-act="stage-save" data-cand="${esc(c.id)}">保存</button>
        </div>
        <div class="muted" style="font-size:12px;margin:0 0 4px">选「不合适 / 流失」时要在右边选一个原因，原因会进团队数据的流失统计。</div>
        <div style="font-weight:600;margin:14px 0 6px">面试时间</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input class="input" id="iv-text" value="${esc(c.interviewAt ? dayLabel(c.interviewAt) : '')}" placeholder="如 11-20 14:30，或 2026-11-20 09:00" style="width:250px" />
          <button class="btn sm primary" data-act="iv-save" data-cand="${esc(c.id)}">保存时间</button>
          ${c.interviewAt ? `<button class="btn sm" data-act="iv-clear" data-cand="${esc(c.id)}">清空</button>` : ''}
        </div>
        <div class="muted" style="font-size:12px;margin:5px 0 0">
          ${c.interviewAt ? `现在定在 ${dayLabel(c.interviewAt)}，人才库和跟进记录里都按这个走。`
            : (['已邀约', '已到面', '待入职'].includes(c.stage) ? '这个人已经邀约了，但还没定面试时间——先跟厂里确认好是哪天几点，再填进来。' : '还没定面试时间。填了会自动记一条跟进记录。')}
        </div>
        <div style="font-weight:600;margin:14px 0 6px">跟进记录</div>
        ${fuQuickHTML(c)}
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
          <input class="input" id="fu-text" maxlength="200" placeholder="记一句：打过电话没接通 / 已加微信发了定位…" style="flex:1" />
          <button class="btn sm primary" data-act="fu-add" data-cand="${esc(c.id)}">记一条</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
          ${['打过电话，没接通', '电话能打通，说考虑一下', '已经加上微信，发了定位', '约好面试时间', '材料不齐，缺身份证照片'].map((x) => `<span class="chip" data-act="fu-chip" data-text="${esc(x)}" style="cursor:pointer">${esc(x)}</span>`).join('')}
        </div>
        ${matchBlock(c)}
        <div style="max-height:180px;overflow:auto">
          ${c.followups.length ? c.followups.map((f) => `<div style="display:flex;gap:10px;font-size:12.5px;padding:5px 0;border-bottom:1px solid rgb(var(--c-line)/.4)">
            <span class="muted num" style="flex:none">${dayLabel(f.at)}</span><span style="flex:1">${esc(f.text)}</span>
            ${f.by ? `<span class="muted" style="flex:none;font-size:11.5px">${esc(f.by)}</span>` : ''}
          </div>`).join('') : `<div class="muted" style="font-size:12.5px">还没有跟进记录</div>`}
        </div>

      </div>
      </div>
      <aside class="cm-rail">
        <section class="rail-sec">
          <h4>操作</h4>
          ${railOpsHTML(c)}
        </section>
        <section class="rail-sec">
          <h4>跟进阶段</h4>
          <div class="rail-kv"><span>电话</span><span>${railPhoneText(c)}</span></div>
          <div class="rail-kv"><span>微信</span><span>${c.wechat ? `已加微信 · ${esc(c.wechat)}` : '未加微信'}</span></div>
          ${segProgressHTML(c)}
          ${nextStepHTML(c)}
        </section>
        <section class="rail-sec">
          <h4>时间线</h4>
          ${timelineHTML(c)}
        </section>
        <section class="rail-sec">
          <h4>工作备注</h4>
          <div class="kv-note">
            <textarea id="cand-note" maxlength="200" placeholder="记录跟进情况、面试安排、评价等…">${esc(c.note || '')}</textarea>
            <span class="muted note-hint">自动保存 · 仅本岗位可见</span>
          </div>
        </section>
      </aside>
    </div>
  </div>`;
}

/* ------------------------------ 渲染调度 ------------------------------ */
async function loadDetail(task) {
  if (!task) { S.detail = null; return; }
  try {
    const c = await api.get('/api/candidates/' + task.candidateId);
    S.detail = { messages: c.messages, aiHosting: c.aiHosting !== false, trimmed: c.trimmed || null };
  } catch { S.detail = { messages: [], aiHosting: true }; }
}

// 列表滚动位置：同一路由重渲染（换筛选里的勾、关弹窗、保存后刷新）不该跳回顶部；换页才回到顶部。
const pageScrollTop = {};
let pageScrollKey = '';
// .page-body 之外的滚动位（聊天窗、微信列表、岗位卡列、知识库解析列表、设置面板）：
// 用 [data-scroll] 标出容器，按「路由 + 容器名」记 scrollTop。
const paneScrollTop = {};
function paneKeyOfRoute() { const r = parseHash(); return r.name + (r.id ? '/' + r.id : ''); }
document.addEventListener('scroll', (e) => {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.scroll) return;
  paneScrollTop[el.dataset.scroll + '@' + paneKeyOfRoute()] = el.scrollTop;
}, true);
function restorePaneScroll(scKey) {
  document.querySelectorAll('[data-scroll]').forEach((el) => {
    const v = paneScrollTop[el.dataset.scroll + '@' + scKey];
    if (v > 0) el.scrollTop = v;
  });
}
async function render(opts = {}) {
  // #20：主链路兜底——任何取数/渲染抛错都提示并留痕，不再静默卡在旧页
  try {
    await renderRoute(opts);
  } catch (err) {
    console.error('[render]', err);
    toast('页面加载失败，刷新重试', 'warn');
  }
}
// #21：路由竞态守卫。入口记下当前 hash；各 await 之后写屏前核对，
// hash 已变（用户切走了）就直接放弃本次渲染，慢响应不再把 B 页画回 A 页。
// 入口 hash 为空时以 '#/today' 为准（boot 会补写默认路由）。
function routeStale(entryHash) {
  return (location.hash || '#/today') !== entryHash;
}
async function renderRoute(opts = {}) {
  const entryHash = location.hash || '#/today';
  // §88 W4：登录门开着且没会话时，任何渲染都先落到登录页，不再往下取业务数据
  if (S.auth && S.auth.enabled && !S.auth.loggedIn) {
    const box = document.getElementById('app');
    if (box) box.innerHTML = renderLogin();
    return;
  }
  if (!S.boot) return;
  const r = parseHash();
  const scKey = r.name + (r.id ? '/' + r.id : '');
  const pbBefore = document.querySelector('.page-body');
  if (pbBefore && pageScrollKey) pageScrollTop[pageScrollKey] = pbBefore.scrollTop;
  const active = r.name === 'position' ? 'positions' : r.name;
  let main = '';
  if (r.name === 'today') {
    S.boot = S.boot || (await api.get('/api/bootstrap'));
    const list = visibleTasks();
    if (!S.selTask || !list.find((t) => t.id === S.selTask.id)) S.selTask = list[0] || null;
    await loadDetail(S.selTask);
    main = renderToday();
  }
  else if (r.name === 'leads') { location.replace('#/candidates'); return; }
  else if (r.name === 'groups') {
    S.groups = await api.get('/api/groups');
    try { S.bluetalk = await api.get('/api/bluetalk-groups/'); }
    catch (e) {
      toast('加载失败：后端没有群运营接口，请更新后端', 'warn');
      S.bluetalk = { groups: [], capability: { enabled: false, demo: false, reason: '后端没有群运营接口，请更新后端' }, history: [] };
    }
    main = renderGroups();
  }
  else if (r.name === 'private-overview' || r.name === 'private') {
    S.privateOverview = await api.get('/api/b/wx/private-overview');
    main = renderPrivateOverview();
  }
  else if (r.name === 'private-chat') {
    try {
      const conv = await api.get('/api/wechat/conversations');
      S.privateChat = { list: Array.isArray(conv) ? conv : (conv.list || []) };
    } catch (e) { S.privateChat = { list: [] }; }
    main = renderPrivateChat();
  }
  else if (r.name === 'private-positions') {
    S.privatePos = await api.get('/api/private-positions');
    main = renderPrivatePositions();
  }
  else if (r.name === 'external-import') {
    S.extImport = await api.get('/api/external-import');
    main = renderExternalImport();
  }
  else if (r.name === 'wx-accounts' || r.name === 'wx') {
    S.wxAccounts = await api.get('/api/wx-accounts');
    main = renderWxAccounts();
  }
  else if (r.name === 'candidates') {
    // §84 A：详情走独立 hash（#/candidates/<id>），和原版 #/candidates/<id>?jobId=… 同构。
    // 这样「切别的页浮层还在、回列表才关」的行为才成立，手输链接也能直接开某个人。
    if (r.id && (!S.candDetail || S.candDetail.id !== r.id)) {
      try { S.candDetail = await api.get('/api/candidates/' + r.id); }
      catch (e) { S.candDetail = null; location.replace('#/candidates'); return; }
    }
    if (!opts.keepCand) await loadCandidates();
    if (candState.view === 'timeline' && !candState.timeline) await loadTimeline();
    main = renderCandidates();
  }
  else if (r.name === 'wechat') {
    if (!candState.wechat.list) candState.wechat.list = await api.get('/api/wechat/conversations');
    try { candState.wechat.chan = await api.get('/api/wechat/channel'); } catch (e) { candState.wechat.chan = null; }
    main = renderWechat();
  }
  // §85 #11：原版微信页的路由名就是 #/contacts（复刻早年叫成 #/wechat）。
  // 内部继续用 #/wechat，但手输原版链接 #/contacts 不再当未知路由回落助手页，而是落到微信页。
  else if (r.name === 'contacts') { location.replace('#/wechat'); return; }
  else if (r.name === 'stats') {
    if (!candState.personal) await loadStats('personal');
    try {
      candState.platStats = await api.get('/api/platform-stats?platform=' + encodeURIComponent(S.platPlatform || 'boss') + '&days=' + (S.platDays || 14));
    } catch (e) { candState.platStats = null; }
    main = renderStats();
  }
  else if (r.name === 'team') {
    // #32：不再「为空才加载」——超过 60s 就重取（简报与统计同一接口返回），与今日页数字保持同步；
    // 用短缓存而不是每次渲染必拉：本页翻页/展开等操作都会重渲染，避免重复请求风暴。
    // 显式刷新/改部门等操作仍走各自的 team=null + loadStats 立即重取，不受 60s 限制。
    if (!candState.team || Date.now() - (candState.teamAt || 0) > 60000) await loadStats('team');
    if (!candState.matrix) {
      try { candState.matrix = await api.get('/api/stats/matrix'); } catch (e) { candState.matrix = null; }
    }
    main = renderTeam();
  }
  else if (r.name === 'team-runtime') {
    candState.runtime = await api.get(runtimeURL());
    candState.runtimeRefreshedAt = Date.now();
    candState.app = await api.get('/api/app/info').catch(() => null);
    candState.update = await api.get('/api/app/update').catch(() => null);
    main = renderRuntime();
  }
  else if (r.name === 'positions') {
    if (!host.data) host.data = await api.get('/api/hosting');
    if (!host.members) host.members = (await api.get('/api/positions')).members || [];
    try { S.posSide = await api.get('/api/pos-side'); } catch (e) { S.posSide = null; }
    // A 项对齐原版：岗位详情走子路由 #/positions/<id>，左侧列表与右侧详情同屏（原版就是两栏）
    if (r.id) {
      if (!candState.posDetail || candState.posDetail.id !== r.id) {
        try {
          candState.posDetail = await api.get('/api/positions/' + r.id);
        } catch (e) {
          // 边界：手输/外链带了不存在的岗位 id——不留一个永远转圈的占位，直接回列表并说清楚
          candState.posDetail = null;
          toast('这个岗位找不到了，已回到岗位列表', 'warn');
          location.replace('#/positions');
          return;
        }
      }
      main = renderPositions(r.id);
    } else {
      candState.posDetail = null;
      main = renderPositions();
    }
  }
  else if (r.name === 'position') {
    // 旧链接兼容：#/position/<id> 一律跳成原版形态 #/positions/<id>
    location.replace('#/positions/' + (r.id || ''));
    return;
  }
  // §85 #13：原版 #/sync 是独立路由——左栏与岗位管理同构（同筛选、同岗位卡、底部〔一键同步〕），
  // 右侧主区是空白（实测关掉浮层后主区无任何文本）。这里照原样做：同源数据、独立页面。
  else if (r.name === 'sync') {
    if (!host.data) host.data = await api.get('/api/hosting');
    if (!host.members) host.members = (await api.get('/api/positions')).members || [];
    main = renderSync();
  }
  else if (r.name === 'one-click') {
    host.result = await api.get('/api/one-click');
    host.data = host.result.hosting;
    main = renderOneClickResult();
  }
  else if (r.name === 'profile') {
    S.profile = await api.get('/api/profile');
    main = renderProfile();
  }
  else if (r.name === 'about') {
    S.appInfo = await api.get('/api/app/info');
    main = renderAbout();
  }
  else if (r.name === 'chat-settings') {
    // §65：微信助手模板卡一直显示，招聘地点要先读；「加好友」展开时要读会话来源通道
    if (!kn.data) { try { kn.data = await api.get('/api/knowledge'); } catch (e) {} }
    if (!candState.wechat.chan) { try { candState.wechat.chan = await api.get('/api/wechat/channel'); } catch (e) {} }
    main = renderSettings();
  }
  else if (r.name === 'resume-sharing') {
    // §83 F：原版的「同步简历」是独立两步向导页，不是人才库里的一个下拉
    if (!S.rsData) S.rsData = await api.get('/api/resume-share');
    main = renderResumeShare();
  }
  else if (r.name === 'assistant') { if (!candState.personal) await loadStats('personal'); main = renderAssistant(); }
  else if (r.name === 'knowledge') {
    if (!kn.data) kn.data = await api.get('/api/knowledge');
    main = renderKnowledge();
  }
  // §83 D1：未知路由一律回落助手页——原版实测 #/foobar、#/interviews、#/field 都改写回落 #/assistant，
  // 复刻以前落 #/today（工作台），同一个手输错误两侧停在不同页面。
  else { location.replace('#/assistant'); return; }

  // #21：所有 await 已结束、即将写 #app——路由已切走就放弃，避免慢响应画回旧页
  if (routeStale(entryHash)) return;
  const withSide = ['today', 'leads', 'candidates', 'wechat', 'stats', 'team', 'team-runtime'].includes(active);
  // §90 #3：横幅挂在顶栏与主体之间，所有路由共用这一处模板，所以每个页面都常驻。
  const baShow = !!(S.browserAlert && S.browserAlert.show);
  document.getElementById('app').innerHTML = `
    ${renderShell()}
    <div id="brow-alert-host">${browserAlertHtml(S.browserAlert)}</div>
    <div class="shell ${withSide ? '' : 'noside'}${baShow ? ' has-alert' : ''}">
      ${withSide ? renderSidebar(active) : ''}
      ${main}
    </div>
    ${renderCandidateModal()}
    ${renderResumeViewer()}
    ${renderHostPanel()}
    ${renderOcModal()}
    ${renderTplModal()}
    ${renderSyncModal()}
    ${renderPosEdit()}${renderPosQa()}${renderPosNew()}
    ${renderMemberCard()}
    ${renderFollowCard()}
    ${renderLostReasonCard()}
    ${renderPromiseCard()}
    ${renderKnModal()}${renderPC()}${renderSetModal()}`;

  // 路由切换时给主视图加一次淡入动画；同视图内的局部重渲染不加，避免闪烁
  if (S._navAnim) {
    const mn = document.querySelector('.shell > .main') || document.querySelector('.main');
    if (mn) mn.classList.add('view-anim');
    S._navAnim = false;
  }
  markNav(navActive(active));
  const pbAfter = document.querySelector('.page-body');
  if (pbAfter) {
    // 按路由各自的键恢复：从别的页回来也回到上次停的位置（同页重渲染同理）。
    if (pageScrollTop[scKey] > 0) pbAfter.scrollTop = pageScrollTop[scKey];
  }
  pageScrollKey = scKey;
  restorePaneScroll(scKey);
  bottomChat();
  const th = document.getElementById('thread');
  if (th) th.scrollTop = th.scrollHeight;
  const sc = document.getElementById('pdf-scroll');
  if (sc) { sc.scrollTop = 0; pdfSyncPage(); } // #27：原式乘 0 恒为 0，意图就是回顶，直写
  if (S.pendScroll) { const sel = S.pendScroll; S.pendScroll = null; scrollToHl(sel); }
  if (host.posQa && host.posQa.hl) scrollToHl('.qa-row.hl');
  if (kn.hl) scrollToHl('.kn-card.hl');
  if (opts.focusReply) { const i = document.getElementById('reply-input'); if (i) i.focus(); }
  if (opts.focusAsst) { const i = document.getElementById('asst-input'); if (i) i.focus(); }
  if (opts.focusTrial) {
    const lg = document.getElementById('trial-log');
    if (lg) lg.scrollTop = lg.scrollHeight;
    const ti = document.getElementById('trial-input');
    if (ti) ti.focus();
  }
  if (opts.keepFocus) {
    const i = document.getElementById(opts.keepFocus);
    if (i) { i.focus(); if (typeof opts.caret === 'number' && i.setSelectionRange) i.setSelectionRange(opts.caret, opts.caret); }
  }
}

async function reloadPositions() {
  S.boot = await api.get('/api/bootstrap');
  host.data = await api.get('/api/hosting');
  host.members = (await api.get('/api/positions')).members || [];
  if (candState.posDetail) candState.posDetail = await api.get('/api/positions/' + candState.posDetail.id);
}

function bottomChat() {
  const ds = document.querySelector('.detail-scroll');
  if (ds) ds.scrollTop = ds.scrollHeight;
  // §8.4-2（#31）：所有写屏路径（renderRoute / patchToday / selectTaskInline / 结果动作条局部重画）
  // 收尾都会走到这里，viewer 写门在这一处统一补挂；非 viewer 会话立即返回，单机行为不变。
  applyViewerGate();
}

function markNav(key) {
  $$('.topnav a').forEach((a) => {
    a.classList.toggle('active', !!a.dataset.nav && a.dataset.nav === key);
  });
}

/* §8.4-2（#31）：团队版只读成员（viewer）前端写门，口径与群配置 canEdit 统一。
   仅当 bootstrap 会话确认 teamRole==='viewer' 时生效；单机 / 本地登录没有 teamRole，行为完全不变。
   服务端 403 兜底保留不动。实现：渲染后按动作清单统一禁用写入口（含局部刷新路径），
   再在捕获阶段对 click / submit / change 兜底拦截，不逐个按钮重写模板。
   界面偏好类（pref-* / 排序筛选等混合浏览动作）不在清单内，仍由服务端 403 兜底。 */
function isViewerSession() {
  return !!(S.boot && S.boot.user && S.boot.user.teamRole === 'viewer');
}
const VIEWER_WRITE_ACTS = new Set(`
  leads-fetch task-undo-push task-reopen toggle-ai send ocr-open ocr-run ocr-save
  agenda-adopt agenda-reset promise-add promise-done asst-send
  cand-share contact-add callout msg-fix msg-fix-save stage-save iv-save iv-clear
  cand-pos-save mt-switch fu-quick fu-add cand-quick bulk-stage-apply bulk-delete rs-confirm
  pos-edit-open pos-save pos-status pos-sync-one pos-delete-one pos-new pos-new-save pos-dup
  pos-qa pos-qa-save pos-bulk-pause pos-bulk-resume pos-bulk-delete pos-resume pos-resume-no
  host-toggle host-all host-bulk pos-sync sync-start sync-finish one-click-go oc-go
  tpl-commit tpl-save toggle-workday pt-add pt-del sc-save
  hunt-mode hunt-kv hunt-quota hunt-save hm-save hunt-set screen-set screen-sel
  kq-save kq-gap-dismiss kq-gap-save qa-flag qa-open
  kn-new kn-new-group kn-group-edit kn-group-save kn-group-del kn-fix-unbound kn-confirm-all
  kn-edit kn-gap-answer kn-gap-dismiss kn-lib-new kn-lib-rename kn-lib-save
  kn-save-site kn-save-qa kn-del kn-toggle kn-skip-unused kn-import kn-parse kn-commit kn-commit-sites
  kn-layer kn-qpos kq-kind kq-place
  groups-demo-on groups-demo-off group-register group-info-save group-host-save group-config-save
  group-sched-save group-broadcast-form group-clear-stale-link group-delete group-broadcast
  group-schedule group-method-del group-task-pause group-task-cancel group-gen group-push
  save-settings save-set set-lang set-theme toggle-day toggle-auto
  new-assistant new-from-template del-assistant set-asst-who toggle-asst-step toggle-asst-pos
  save-assistant enable-assistant save-asst-template asst-bind-places
  line-new line-del toggle-line wxch-mode wxch-save pcch-save ack-save ack-edit
  maint-clear maint-clear-sel set-pos-bulk brow-alert-retry brow-open brow-scan brow-done
  app-pair app-autostart pc-bind wx-ai wx-role wx-send pc-send
  dept-new dept-move dept-del dept-assign dept-leader dept-parent
  risk-ack risk-ack-ok risk-unmute risk-unmute-ok risk-undo acct-mute acct-unmute
  plat-login-set plat-collect plat-pause plat-backfill risk-demo-toggle
  pp-add pp-save pp-edit ei-task ei-add ei-demo-on ei-demo-off ei-task-start ei-task-tick wx-cap
`.trim().split(/\s+/));
const VIEWER_WRITE_SELECTOR = [...VIEWER_WRITE_ACTS].map((a) => `[data-act="${a}"]`)
  .concat(['[data-outcome]', '[data-correct]', '[data-hint]', '[data-lf]', '.hm-sel',
    '#cand-note', '#reply-input', '#asst-input', '#wx-input', '#pc-input',
    '#set-site-1', '#set-site-2', '[data-lang]', '[data-act-file]']).join(',');
function viewerWriteBlocked(el) {
  if (!el || !isViewerSession()) return false;
  const act = el.dataset && el.dataset.act;
  if (act) return VIEWER_WRITE_ACTS.has(act); // 自带动作的按清单判，不被外层写表单连坐（如群表单里的「查看消息」）
  if (el.matches && el.matches(VIEWER_WRITE_SELECTOR)) return true;
  const f = el.closest && el.closest('form[data-act]');
  return !!(f && VIEWER_WRITE_ACTS.has(f.dataset.act));
}
function applyViewerGate() {
  if (!isViewerSession()) return;
  document.querySelectorAll(VIEWER_WRITE_SELECTOR).forEach((el) => {
    if ('disabled' in el) { el.disabled = true; el.title = '只读成员 · 无编辑权限'; }
    else el.setAttribute('aria-disabled', 'true');
  });
  // 写表单里的控件一并禁用（同时挡住回车隐式提交）；自带只读动作的按钮不受影响
  document.querySelectorAll('form[data-act]').forEach((f) => {
    if (!VIEWER_WRITE_ACTS.has(f.dataset.act)) return;
    f.querySelectorAll('input,select,textarea,button').forEach((el) => {
      const a = el.dataset.act;
      if (a && !VIEWER_WRITE_ACTS.has(a)) return;
      el.disabled = true;
      el.title = '只读成员 · 无编辑权限';
    });
  });
}
document.addEventListener('click', (e) => {
  if (!isViewerSession()) return; // 单机 / 非 viewer：直接放行，不跑选择器
  const t = e.target && e.target.closest && e.target.closest(VIEWER_WRITE_SELECTOR + ',form[data-act] button,form[data-act] input');
  if (!t || !viewerWriteBlocked(t)) return;
  e.preventDefault();
  e.stopPropagation();
  toast('只读成员 · 无编辑权限', 'warn');
}, true);
document.addEventListener('submit', (e) => {
  if (!isViewerSession()) return;
  const f = e.target && e.target.closest && e.target.closest('form[data-act]');
  if (!f || !viewerWriteBlocked(f)) return;
  e.preventDefault();
  e.stopPropagation();
  toast('只读成员 · 无编辑权限', 'warn');
}, true);
document.addEventListener('change', (e) => {
  if (!isViewerSession() || !viewerWriteBlocked(e.target)) return;
  e.preventDefault();
  e.stopPropagation();
  toast('只读成员 · 无编辑权限', 'warn');
}, true);

/* ------------------------------ 交互 ------------------------------ */
/* 键盘可达：任务行与会话行是 div，不是原生按钮，补 Enter / 空格触发；焦点样式由 :focus-visible 统一给出 */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const t = e.target.closest('.task,[data-act="wx-open"],tr[data-cand]');
  if (!t) return;
  e.preventDefault();
  t.click();
});

async function importCsvFile(file, url, okMsg) {
  if (!file) return;
  let text = '';
  try { text = await file.text(); }
  catch (_) { toast('表格读取失败', 'warn'); return; }
  if (!String(text || '').trim()) { toast('表格读取失败', 'warn'); return; }
  toast('读取中…');
  const r = await postSafe(url, { csv: text });
  if (!r.ok) { toast(r.error || '表格读取失败', 'warn'); return; }
  const n = (r.imported || 0) + (r.updated || 0);
  const detail = r.updated ? `（新增 ${r.imported || 0} · 更新 ${r.updated || 0} · 本次转入 ${r.imported || 0}）` : `（本次转入 ${n}）`;
  toast(okMsg.replace('{n}', String(n || r.imported || 0)) + detail);
  return r;
}
document.addEventListener('change', async (e) => {
  const batchSel = e.target && e.target.closest ? e.target.closest('select[data-act="ei-batch"]') : null;
  if (batchSel) {
    candState.eiBatch = String(batchSel.value || '');
    await render();
    return;
  }
  const reportWxSel = e.target && e.target.closest ? e.target.closest('select[name="reportWx"]') : null;
  if (reportWxSel && candState.groupSel && candState.groupSel.config) {
    candState.groupSel.config.reportWx = reportWxSel.value;
    if (reportWxSel.value === '__manual__') candState.groupSel.config.reportWxManual = candState.groupSel.config.reportWxManual || '';
    await render();
    return;
  }
  const inp = e.target && e.target.closest ? e.target.closest('input[data-act-file]') : null;
  if (!inp || !inp.files || !inp.files[0]) return;
  const kind = inp.dataset.actFile;
  if (kind === 'pp-import') {
    await importCsvFile(inp.files[0], '/api/private-positions/import', '已导入 {n} 条私域岗位');
    S.privatePos = await api.get('/api/private-positions');
    await render();
  } else if (kind === 'ei-import') {
    await importCsvFile(inp.files[0], '/api/external-import/import', '已导入 {n} 条名单');
    S.extImport = await api.get('/api/external-import');
    await render();
  }
  inp.value = '';
});
document.addEventListener('submit', async (e) => {
  const form = e.target && e.target.closest ? e.target.closest('form[data-act]') : null;
  if (!form) return;
  const act = form.dataset.act;
  if (act !== 'pp-add' && act !== 'pp-save' && act !== 'ei-add' && act !== 'ei-task' && act !== 'wx-cap' && act !== 'group-config-save' && act !== 'group-broadcast-form' && act !== 'group-sched-save' && act !== 'group-info-save' && act !== 'group-host-save' && act !== 'group-register') return;
  e.preventDefault();
  const fd = new FormData(form);
  const body = Object.fromEntries(fd.entries());
  const refreshGroupSel = async (id, configHint) => {
    S.bluetalk = await api.get('/api/bluetalk-groups/');
    const detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/history');
    const g = ((S.bluetalk && S.bluetalk.groups) || []).find((x) => x.id === id);
    candState.groupSel = {
      open: true, group: g || (candState.groupSel && candState.groupSel.group),
      history: detail.list || [], tasks: detail.tasks || [], config: detail.config || configHint,
    };
    await render();
  };
  if (act === 'group-register') {
    const name = String(body.name || '').trim();
    if (!name) { toast('请先搜索并确认微信群', 'warn'); return; }
    candState.groupCreating = true;
    await render();
    try {
      const r = await postSafe('/api/bluetalk-groups/demo/register', {
        name, kind: form.dataset.kind === 'report' ? 'report' : 'hosted',
      });
      if (!r.ok) { toast(r.error || '登记失败', 'warn'); return; }
      toast(r.reused ? '群已存在，接着配置' : '已登记，接着配播什么');
      S.bluetalk = r.groups ? r : (r.data && r.data.groups ? r.data : await api.get('/api/bluetalk-groups/'));
      const g = r.group || (r.data && r.data.group) || ((S.bluetalk.groups || []).find((x) => x.name === name));
      if (g) {
        try { if (!S.wxAccounts) S.wxAccounts = await api.get('/api/wx-accounts'); } catch (_) {}
        const detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(g.id) + '/history').catch(() => ({ list: [], tasks: [], config: null }));
        candState.groupSel = { open: true, group: g, history: detail.list || [], tasks: detail.tasks || [], config: detail.config || null };
      }
    } finally { candState.groupCreating = false; await render(); }
    return;
  }
  if (act === 'group-info-save' || act === 'group-host-save') {
    const id = form.dataset.id;
    if (candState.groupReportBusy) { toast('请等待当前报备操作完成', 'warn'); return; }
    candState.groupReportBusy = true;
    await render();
    try {
      body.saveKind = act === 'group-host-save' ? 'host' : 'info';
      if (body.reportWx === '__manual__' && body.reportWxManual) body.reportWxManual = String(body.reportWxManual).trim();
      const r = await api.patch('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/configs', body);
      if (!r || !r.config) { toast('服务端未确认保存，请刷新后重试', 'warn'); }
      else if (body.name && r.group && r.group.name && r.group.name !== body.name) {
        toast('服务端保存的群信息不一致', 'warn');
      } else toast(act === 'group-host-save' ? '群播设置已保存' : '群信息已保存');
      await refreshGroupSel(id, r && r.config);
    } catch (err) {
      const msg = String(err.message || '');
      if (/404|not found|不支持/i.test(msg)) toast('后端尚未支持群报备配置，请更新后重试', 'warn');
      else toast(msg || '操作失败，请重试', 'warn');
    }
    finally { candState.groupReportBusy = false; await render(); }
    return;
  }
  if (act === 'group-config-save') {
    const id = form.dataset.id;
    if (candState.groupReportBusy) { toast('请等待当前报备操作完成', 'warn'); return; }
    candState.groupReportBusy = true;
    await render();
    try {
      const submitter = e.submitter;
      if (submitter && (submitter.getAttribute('data-create-method') === '1' || submitter.name === 'createMethod')) {
        body.saveKind = 'create-method';
        body.createMethod = true;
      } else {
        body.saveKind = 'method';
      }
      const box = form.querySelector('input[name="phoneMask"]');
      if (box) body.phoneMask = box.checked;
      const r = await api.patch('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/configs', body);
      if (!r || !r.config) { toast('服务端未确认保存，请刷新后重试', 'warn'); return; }
      if (body.saveKind === 'method' && body.format && r.config.format && r.config.format !== body.format) {
        toast('服务端未完整保存报备方式', 'warn');
      } else if (body.reportWx && r.config.reportWx == null) {
        toast('服务端未保存报备微信', 'warn');
      } else {
        toast(body.saveKind === 'create-method' ? '已创建报备方式' : '报备方式已保存');
      }
      await refreshGroupSel(id, r.config);
    } catch (err) { toast(err.message || '操作失败，请重试', 'warn'); }
    finally { candState.groupReportBusy = false; await render(); }
    return;
  }
  if (act === 'group-sched-save') {
    const id = form.dataset.id;
    const text = String(body.text || '').trim();
    if (!text) { toast('消息格式不能为空，且不能超过 2000 字', 'warn'); return; }
    if (text.length > 2000) { toast('消息格式不能为空，且不能超过 2000 字', 'warn'); return; }
    const r = await postSafe('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/tasks', {
      type: 'schedule', cron: body.cron || '每天 10:00', text,
      intervalMin: Number(body.intervalMin) || 60,
    });
    if (!r.ok) { toast(r.error || '保存失败', 'warn'); return; }
    toast('定时群播已记入演示规则（本机不真发）');
    candState.groupSched = null;
    S.bluetalk = await api.get('/api/bluetalk-groups/');
    if (candState.groupSel && candState.groupSel.group && candState.groupSel.group.id === id) {
      const detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/history');
      candState.groupSel.history = detail.list || [];
      candState.groupSel.tasks = detail.tasks || [];
    }
    await render();
    return;
  }
  if (act === 'group-broadcast-form') {
    const id = form.dataset.id;
    const r = await postSafe('/api/bluetalk-groups/demo/' + encodeURIComponent(id) + '/broadcast', { text: body.text });
    if (!r.ok) { toast(r.error || '播发失败', 'warn'); return; }
    toast(`已发一张岗位卡 · 演示播发已记账 · ${r.job_number || (r.data && r.data.job_number) || ''}`);
    S.bluetalk = await api.get('/api/bluetalk-groups/');
    const detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/history');
    if (candState.groupSel) {
      candState.groupSel.history = detail.list || [];
      candState.groupSel.tasks = detail.tasks || [];
    }
    await render();
    return;
  }
  if (act === 'pp-add') {
    const r = await postSafe('/api/private-positions', body);
    if (!r.ok) { toast(r.error || '保存失败', 'warn'); return; }
    toast('已新增私域岗位');
    S.privatePos = await api.get('/api/private-positions');
    await render();
    return;
  }
  if (act === 'pp-save') {
    const id = form.dataset.id;
    try {
      await api.patch('/api/private-positions/' + encodeURIComponent(id), body);
      toast('已保存');
      candState.ppEdit = null;
      S.privatePos = await api.get('/api/private-positions');
      await render();
    } catch (err) { toast(err.message || '保存失败', 'warn'); }
    return;
  }
  if (act === 'ei-task') {
    const cap = Number(body.dailyCap);
    const iv = Number(body.intervalMin);
    if (!Number.isFinite(cap) || cap < 1 || !Number.isFinite(iv) || iv < 1) {
      toast('请填写有效的每日上限和间隔', 'warn'); return;
    }
    if (!body.wxAccountId) { toast('请选择执行微信和通过后处理方式 · 无法添加', 'warn'); return; }
    if (String(body.applyScript || '').length > 200) { toast('每条申请话术最多 200 字', 'warn'); return; }
    const r = await postSafe('/api/external-import/tasks', body);
    if (!r.ok) {
      toast(/额度|quota|转交/i.test(String(r.error || '')) ? '无法读取可转条数和接收号额度，请重试。' : (r.error || '无法添加'), 'warn');
      return;
    }
    toast('已创建演示任务（不真发）');
    S.extImport = await api.get('/api/external-import');
    candState.eiTab = 'task';
    candState.eiStep = 3;
    await render();
    return;
  }
  if (act === 'wx-cap') {
    const id = form.dataset.id;
    try {
      await api.patch('/api/wx-accounts/' + encodeURIComponent(id), {
        alias: body.alias,
        todayCap: Number(body.todayCap),
        intervalMin: Number(body.intervalMin),
        window: body.window,
        privatePosId: body.privatePosId || '',
        defaultAddrGroup: body.defaultAddrGroup || '',
      });
      toast('已保存额度、间隔与绑定');
      S.wxAccounts = await api.get('/api/wx-accounts');
      await render();
    } catch (err) { toast(err.message || '保存失败', 'warn'); }
    return;
  }
  const r = await postSafe('/api/external-import', body);
  if (!r.ok) { toast(r.error || '保存失败', 'warn'); return; }
  toast('已加入待发名单');
  S.extImport = await api.get('/api/external-import');
  await render();
});

document.addEventListener('click', async (e) => {
  // 头像菜单：菜单项自带 data-menu，点外面收起——这两件都要在「有没有 data-act」之前处理，
  // 否则点菜单项（<a href>）会先被下面的 return 吃掉，只剩浏览器默认跳转，tab 不会跟着切。
  const mi = e.target.closest('[data-menu]');
  if (mi) {
    if (mi.dataset.menu === 'display') { S.settingsTab = 'display'; S.userMenu = false; location.hash = '#/chat-settings'; return; }
  }
  if (S.userMenu && !e.target.closest('.user-menu')) { S.userMenu = false; await render(); return; }
  if (e.target.closest('.umenu')) { S.userMenu = false; }

  const t = e.target.closest('[data-task],[data-chip],[data-act],[data-cand],[data-pos],[data-pos-open],[data-pos-chat],[data-posstab],[data-teamtab],[data-grouptab],[data-eitab],[data-runtimefilter],[data-stab],[data-outcome],[data-correct],[data-hint],[data-day],[data-theme]');
  if (!t) return;
  if (t.dataset.eitab) {
    candState.eiTab = t.dataset.eitab;
    await render({ keepCand: true });
    return;
  }

  // 点在弹窗内部（含输入框）时，不要被外层的关闭动作吃掉
  const stop = e.target.closest('[data-stop]');
  if (stop && !stop.contains(t)) return;

  /* 任务选择：点行只切换选中态 + 刷新详情，不重建列表（差量更新，避免 536 行全量重渲染） */
  if (t.dataset.task) {
    const id = t.dataset.task;
    const task = S.boot.queue.find((x) => x.id === id);
    if (!task) return;
    await selectTaskInline(task);
    return;
  }

  /* 过滤 */
  if (t.dataset.chip) {
    if (t.classList.contains('disabled')) return;
    S.filter = t.dataset.chip;
    if (S.selTask) await loadDetail(S.selTask);
    patchToday(false);
    markNav('work');
    return;
  }

  /* 结果 */
  if (t.dataset.outcome) {
    const task = S.selTask;
    if (!task) return;
    const out = t.dataset.outcome;
    const r = await api.post(`/api/tasks/${task.id}/outcome`, { outcome: out });
    // 先记住处理前「当前可见列表里这条的下一条」，处理完按 id 找回。
    // 原来无条件取 queue[0]：滚到中间处理会被拽回顶部，有筛选时还会跳到筛选之外的人身上。
    const beforeList = visibleTasks();
    const bi = beforeList.findIndex((x) => x.id === task.id);
    const nextId = bi >= 0 && beforeList[bi + 1] ? beforeList[bi + 1].id : null;
    S.boot = await api.get('/api/bootstrap');
    S.detail = null;
    const afterList = visibleTasks();
    S.selTask = (nextId && afterList.find((x) => x.id === nextId)) || afterList[0] || null;
    if (S.selTask) await loadDetail(S.selTask);
    toast(out === 'invited' ? '已邀约——记得去「简历 / 跟进记录」里把面试时间填上' : `已记录：${OUTCOME_LABEL[out] || out}`);
    patchToday();
    markNav('work');
    return;
  }

  /* 纠正消息 */
  if (t.dataset.correct) {
    const id = t.dataset.correct;
    const msg = (S.detail.messages || []).find((m) => m.id === id);
    if (!msg) return;
    S.correcting = { msgId: id, original: msg.text }; // 记住纠正上下文：发出去时顺带落知识库
    const input = document.getElementById('reply-input');
    if (input) { input.value = msg.text; input.focus(); toast('改好后发出去：纠正消息 + 存一条问答知识'); }
    return;
  }

  const act = t.dataset.act;
  if (act === 'leads-fetch') {
    const id = t.dataset.id;
    if (!id) return;
    t.disabled = true;
    try {
      const r = await api.post('/api/leads/fetch', { positionId: id, n: 10 });
      S.leads = r.leads || (await api.get('/api/leads'));
      S.boot = await api.get('/api/bootstrap');
      await render({ keepCand: true });
      toast(r.why
        ? `拉回 ${r.produced} 条（加微信 ${r.wechat}、打电话 ${r.call}）· ${r.why}`
        : `拉回 ${r.produced} 条：加微信 ${r.wechat}、打电话 ${r.call}`);
    } catch (e) {
      toast(e.message || '没拉下来，再试一次', 'warn');
      t.disabled = false;
    }
    return;
  }

  if (act === 'leads-copy') {
    const text = t.dataset.text || '';
    if (!text) return;
    await copyText(text);
    toast('微信号已复制：' + text);
    return;
  }

  if (act === 'toggle-tomorrow') { S.tomorrowOpen = !S.tomorrowOpen; patchToday(); return; }
  if (act === 'task-undo-push') {
    const id = t.dataset.id;
    const r = await postSafe('/api/tasks/' + id + '/reopen');
    if (!r.ok) { toast(r.error || '没撤成，再试一次', 'warn'); return; }
    S.boot = await api.get('/api/bootstrap');
    // selTask 还指着重拉之前的旧对象，字段是旧的（还带着 pushedTo），得按 id 换成新对象
    const keep = S.selTask && S.selTask.id;
    S.selTask = (keep && S.boot.queue.find((x) => x.id === keep)) || S.selTask;
    const back = (r.data.rolledBack || []).join('、');
    toast(back ? `已撤回，这条还在今天的队列里（${back}）` : '已撤回，这条还在今天的队列里');
    patchToday();
    return;
  }
  if (act === 'task-reopen') {
    const id = t.dataset.reopen;
    const r = await postSafe('/api/tasks/' + id + '/reopen');
    if (!r.ok) { toast(r.error); return; }
    S.boot = await api.get('/api/bootstrap');
    S.doneOpen = true;
    S.selTask = null;
    S.detail = null;
    await render({ keepCand: true });
    const back = (r.data.rolledBack || []).join('、');
    toast(back ? `已撤回，重新排回队列（${back}）` : '已撤回，重新排回队列');
    return;
  }
  if (act === 'pos-edit-open') {
    const id = t.dataset.id;
    const p = (candState.posDetail && candState.posDetail.id === id)
      ? candState.posDetail
      : (S.boot.positions || []).find((x) => x.id === id);
    if (!p) return;
    // 分组绑定要在同一份数据上算，没打开过知识库就先拉一次
    if (!kn.data) kn.data = await api.get('/api/knowledge');
    host.posEdit = {
      open: true, id, error: '', saving: false,
      form: {
        title: p.title, customer: p.customer, city: p.city, salary: p.salary,
        pay: p.pay, headcount: p.headcount, owner: p.owner, status: p.status,
      },
      // 这个岗位已经绑在哪些招聘地址分组上（分组侧 posIds 里含这个岗位 id）
      groupIds: knGroups().filter((g) => (g.posIds || []).includes(id)).map((g) => g.id),
    };
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-edit-close') {
    host.posEdit = null;
    await render({ keepCand: true });
    return;
  }
  if (act === 'pe-gpos-toggle') {
    const st = host.posEdit;
    if (!st) return;
    st.groupIds = st.groupIds || [];
    const gid = t.dataset.gid;
    const i = st.groupIds.indexOf(gid);
    if (i >= 0) st.groupIds.splice(i, 1); else st.groupIds.push(gid);
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-save') {
    const id = t.dataset.id;
    const st = host.posEdit;
    if (!st) return;
    const val = (k) => {
      const el = document.getElementById('pe-' + k);
      return el ? el.value : undefined;
    };
    const body = {
      title: val('title'), customer: val('customer'), city: val('city'), salary: val('salary'),
      pay: val('pay'), headcount: val('headcount'), owner: val('owner'), status: val('status'),
    };
    Object.keys(body).forEach((k) => { if (body[k] !== undefined) st.form[k] = body[k]; });
    const asstPick = val('asst');   // 岗位侧选的微信聊天助手（空串 = 不指定）
    st.saving = true;
    const r = await postSafe('/api/positions/' + id + '/update', body);
    st.saving = false;
    if (!r.ok) {
      st.error = r.error || '保存失败';
      await render({ keepCand: true });
      return;
    }
    // 岗位 ↔ 助手双向绑定：助手侧 bindPositions 存岗位 id
    if (asstPick !== undefined) {
      const arr = JSON.parse(JSON.stringify(S.boot.settings.assistants || []));
      let changed = false;
      arr.forEach((a) => {
        const has = (a.bindPositions || []).includes(id);
        const should = a.id === asstPick;
        if (should && !has) { (a.bindPositions = a.bindPositions || []).push(id); changed = true; }
        if (!should && has) { a.bindPositions = a.bindPositions.filter((x) => x !== id); changed = true; }
      });
      if (changed) {
        await api.put('/api/settings', { assistants: arr });
        S.boot.settings = await api.get('/api/settings');
      }
    }
    // 岗位 ↔ 招聘地址分组：分组侧 posIds 里增删这个岗位 id，组下地点就跟着能推
    {
      const fresh = await api.get('/api/knowledge');
      const groups = fresh.groups || [];
      let gChanged = false;
      for (const g of groups) {
        const has = (g.posIds || []).includes(id);
        const should = (st.groupIds || []).includes(g.id);
        if (has === should) continue;
        const posIds = should ? [...(g.posIds || []), id] : (g.posIds || []).filter((x) => x !== id);
        await postSafe('/api/knowledge/group/save', { id: g.id, name: g.name, customer: g.customer || '', note: g.note || '', posIds });
        gChanged = true;
      }
      if (gChanged) kn.data = await api.get('/api/knowledge');
    }
    host.posEdit = null;
    await reloadPositions();
    await render({ keepCand: true });
    const ch = (r.data.changes || []).join('、');
    toast(r.data.hostingClosed
      ? `已保存：${ch}。这个岗位的自动招人跟着关了。`
      : `已保存：${ch || '没有改动'}`);
    return;
  }
  if (act === 'pos-status') {
    const id = t.dataset.id;
    const to = t.dataset.to;
    const r = await postSafe('/api/positions/' + id + '/update', { status: to });
    if (!r.ok) { toast((r.data && r.data.error) || '改状态失败', 'warn'); return; }
    await reloadPositions();
    await render({ keepCand: true });
    const p = (S.boot.positions || []).find((x) => x.id === id);
    if (to === '暂停') toast(`「${p ? p.title : id}」已暂停招聘${r.data.hostingClosed ? '，自动招人也一起关了' : ''}`);
    else toast(`「${p ? p.title : id}」恢复招聘了` + (r.data.position && r.data.position.resumeOffer ? '——停招前的托管还在，卡片上点「按原样接回」' : '——要自动招人记得再打开托管'));
    return;
  }
  if (act === 'pos-sync-one') {
    const id = t.dataset.id;
    const r = await postSafe('/api/positions/' + id + '/sync', {});
    if (!r.ok) { toast(r.error || '同步失败', 'warn'); return; }
    await reloadPositions();
    candState.posDetail = await api.get('/api/positions/' + id);
    await render({ keepCand: true });
    toast('已同步：' + ((r.data && r.data.platformStatus) || '完成'));
    return;
  }
  if (act === 'pos-delete-one') {
    const id = t.dataset.id;
    const cur = (candState.posDetail && candState.posDetail.id === id) ? candState.posDetail : null;
    // 二次确认：6 秒内再点一次才真删，跟批量删除一个手感
    if (!S.posDelArm || S.posDelArm.id !== id || Date.now() - S.posDelArm.at > 6000) {
      S.posDelArm = { id, at: Date.now() };
      await render({ keepCand: true });
      toast(`再点一次就真的删掉「${cur ? cur.title : id}」`, 'warn');
      return;
    }
    S.posDelArm = null;
    const r = await postSafe('/api/positions/' + id + '/delete', { force: true });
    if (!r.ok) { toast(r.error || '没删掉', 'warn'); await render({ keepCand: true }); return; }
    const moved = (r.data && r.data.movedToPool) || 0;
    toast(`已删除岗位${moved ? `，${moved} 人转进人才库` : ''}`);
    candState.posDetail = null;
    S.boot = await api.get('/api/bootstrap');
    location.hash = '#/positions';
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-wait') {
    // §68 岗位卡上的「优先处理消息」：这批人的共同点是「最后一句是对方说的、还没人接」，
    // 点一下直接打开等得最久的那个人的微信会话——比跳到一个列表里再自己找人快一步。
    const cid = t.dataset.cand || '';
    if (cid) {
      candState.wechat.sel = cid;
      try { candState.wechat.thread = await api.get('/api/wechat/thread?candidateId=' + encodeURIComponent(cid)); } catch (e) { candState.wechat.thread = null; }
    }
    location.hash = '#/wechat';
    await render({ keepCand: true });
    toast('先打开等得最久的那个人的会话；这个岗位还有别的在等的话，微信页能一个个看');
    return;
  }
  if (act === 'pos-plat') {
    // §69 「平台要你动手」那一半：这不是谁在等回话，是平台那边卡住了（登录态 / 停招 / 窗口最小化 / 没同步 / 风控）。
    // 点一下去团队运行看风险条目，那里能给每条标「已处理 / 稍后再说」，岗位卡不重复做一套处理入口。
    location.hash = '#/team-runtime';
    await render({ keepCand: true });
    toast('平台侧的事都记在团队运行的风险提示里：登录态、停招、窗口最小化都在那儿处理');
    return;
  }
  if (act === 'cand-by-pos') {
    // 岗位页里「去人才库看这批人」：把筛选条件带过去
    candState.positionId = t.dataset.pos || '';
    candState.stage = '全部';
    candState.q = '';
    candState.list = null;
    await loadCandidates();
    location.hash = '#/candidates';
    return;
  }
  if (act === 'qa-open') {
    // 聊天里的「引自…」：点到那条问答上去改
    await openQaEdit({ kind: t.dataset.kind || '', id: t.dataset.id || '', pid: t.dataset.pos || '', q: t.dataset.q || '' });
    return;
  }
  if (act === 'qa-flag') {
    // 引用记录里说「这句答得不好」：先记一笔，再直接跳到编辑
    const kind = t.dataset.kind === 'position' ? 'position' : 'knowledge';
    const q = t.dataset.q || '';
    const r = await postSafe('/api/knowledge/qa/flag', { kind, id: t.dataset.id || '', pid: t.dataset.pid || '', q, candidateId: t.dataset.cand || '' });
    if (!r.ok) { toast(r.error || '标记失败'); return; }
    kn.modal = null;
    kn.data = null;                     // 标记写进去了，别拿缓存渲染（徽标要跟着变）
    await render({ keepCand: true });   // 先把引用记录弹窗收起来，再跳去编辑
    toast('已标记「答得不好」，改完保存就自动清掉');
    await openQaEdit({ kind, id: t.dataset.id || '', pid: t.dataset.pid || '', q });
    return;
  }
  if (act === 'go-knowledge') { location.hash = '#/knowledge'; return; }
  // 平台信息（§25）：岗位描述收起 / 展开
  if (act === 'plat-desc') {
    candState.platDescOpen = candState.platDescOpen === false;
    await render({ keepCand: true });
    return;
  }
  // 岗位知识（§25）：常问那一行展开 / 写答案。写完落进知识库并挂到这个岗位，
  // 所以「这个岗位的 AI 知道」会当场 +1，常问表也会立刻从「待补充」变「已匹配」。
  if (act === 'kq-detail') {
    const k = t.dataset.key || '';
    candState.kqOpen = candState.kqOpen === k ? '' : k;
    await render({ keepCand: true });
    return;
  }
  if (act === 'kq-save') {
    const p = candState.posDetail;
    if (!p) return;
    const k = t.dataset.key || '';
    const row = (((p.knowledge || {}).common) || []).find((r) => r.key === k);
    const el = document.getElementById('kq-a-' + k);
    const a = ((el && el.value) || '').replace(/\s+/g, ' ').trim();
    if (!a) { toast('先写一句能直接回候选人的话', 'warn'); return; }
    const r = await postSafe('/api/knowledge/qa', { q: (row && row.q) || k, a, positionId: p.id, layer: 'team' });
    if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
    candState.posDetail = await api.get('/api/positions/' + p.id);
    candState.kqOpen = '';
    await render({ keepCand: true });
    toast('补好了，这条已经挂到这个岗位上', 'ok');
    return;
  }
  // 缺口一本账（§27）：候选人在聊天里真问过、知识库里没答案的问题，
  // 直接在这个岗位里补，补完挂到岗位，缺口当场关闭。
  if (act === 'kq-gap-open') {
    const k = 'gap:' + (t.dataset.key || '');
    candState.kqOpen = candState.kqOpen === k ? '' : k;
    await render({ keepCand: true });
    return;
  }
  if (act === 'kq-gap-dismiss') {
    const key = t.dataset.key || '';
    const res = await postSafe('/api/knowledge/gaps', { key, action: 'dismiss' });
    if (!res.ok) { toast(res.error || '没忽略成，再试一次', 'warn'); return; }
    const p = candState.posDetail;
    if (p) candState.posDetail = await api.get('/api/positions/' + p.id);
    candState.kqOpen = '';
    await render({ keepCand: true });
    toast('已忽略，这条不再占缺口', 'ok');
    return;
  }
  if (act === 'kq-gap-save') {
    const p = candState.posDetail;
    if (!p) return;
    const key = t.dataset.key || '';
    const el = document.getElementById('kqg-a-' + key);
    const a = ((el && el.value) || '').replace(/\s+/g, ' ').trim();
    if (!a) { toast('先写一句能直接回候选人的话', 'warn'); return; }
    const res = await postSafe('/api/knowledge/gaps/answer', { key, a, layer: 'team' });
    if (!res.ok) { toast(res.error || '没存上，再试一次', 'warn'); return; }
    candState.posDetail = await api.get('/api/positions/' + p.id);
    candState.kqOpen = '';
    await render({ keepCand: true });
    toast('补好了：问题答上了，缺口也关了', 'ok');
    return;
  }
  if (act === 'pos-qa') {
    const id = t.dataset.id;
    const p = (candState.posDetail && candState.posDetail.id === id)
      ? candState.posDetail
      : (S.boot.positions || []).find((x) => x.id === id);
    if (!p) return;
    const list = (p.questions || []).map((it) => ({ q: it.q || '', a: it.a || '', hits: it.hits || 0, lastHitAt: it.lastHitAt || null, flags: it.flags || [] }));
    host.posQa = {
      open: true, id, title: p.title, error: '', saving: false,
      list: list.length ? list : [{ q: '', a: '' }],
    };
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-qa-close') {
    host.posQa = null;
    await render({ keepCand: true });
    return;
  }
  if (act === 'qa-add' || act === 'qa-del') {
    const st = host.posQa;
    if (!st) return;
    const cur = (st.list || []).map((it, i) => ({
      q: (document.getElementById('qa-q-' + i) || {}).value || '',
      a: (document.getElementById('qa-a-' + i) || {}).value || '',
    }));
    if (act === 'qa-add') cur.push({ q: '', a: '' });
    else cur.splice(Number(t.dataset.i), 1);
    st.list = cur.length ? cur : [{ q: '', a: '' }];
    st.error = '';
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-qa-save') {
    const st = host.posQa;
    if (!st) return;
    const list = (st.list || []).map((it, i) => ({
      q: (document.getElementById('qa-q-' + i) || {}).value || '',
      a: (document.getElementById('qa-a-' + i) || {}).value || '',
    }));
    st.list = list;
    st.saving = true;
    const r = await postSafe('/api/positions/' + st.id + '/questions', { list });
    st.saving = false;
    if (!r.ok) {
      st.error = r.error || '保存失败';
      await render({ keepCand: true });
      return;
    }
    const n = (r.data.questions || []).length;
    host.posQa = null;
    await reloadPositions();
    await render({ keepCand: true });
    toast(r.data.changed ? `岗位问答已存 ${n} 条` : `没有改动（还是 ${n} 条）`);
    return;
  }
  if (act === 'pos-new') {
    host.posNew = {
      open: true, error: '', saving: false,
      form: { title: '', customer: '', city: '深圳·龙华', salary: '', pay: '', headcount: 30, owner: 'yibaijia001' },
    };
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-new-close') {
    host.posNew = null;
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-new-save') {
    const st = host.posNew;
    if (!st) return;
    const val = (k) => {
      const el = document.getElementById('pn-' + k);
      return el ? el.value : undefined;
    };
    const body = {};
    ['title', 'customer', 'city', 'salary', 'pay', 'headcount', 'owner'].forEach((k) => {
      const v = val(k);
      if (v !== undefined) body[k] = v;
      if (v !== undefined) st.form[k] = v;
    });
    st.saving = true;
    const r = await postSafe('/api/positions/create', body);
    st.saving = false;
    if (!r.ok) {
      st.error = r.error || '创建失败';
      await render({ keepCand: true });
      return;
    }
    host.posNew = null;
    await reloadPositions();
    location.hash = '#/positions/' + r.data.position.id;
    await render();
    toast(`岗位建好了：「${r.data.position.title}」，去补说明、配计划再开托管`);
    return;
  }
  if (act === 'pos-dup') {
    const id = t.dataset.id;
    const src = (S.boot.positions || []).find((x) => x.id === id);
    if (!src) return;
    const r = await postSafe('/api/positions/' + id + '/duplicate', {});
    if (!r.ok) { toast((r.data && r.data.error) || '复制失败', 'warn'); return; }
    await reloadPositions();
    location.hash = '#/positions/' + r.data.position.id;
    await render();
    toast(`已复制成「${r.data.position.title}」，现在是暂停状态，确认没问题再恢复招聘`);
    return;
  }
  if (act === 'toggle-done') { S.doneOpen = !S.doneOpen; const m = document.getElementById('main'); if (m) { m.outerHTML = renderToday(); bottomChat(); } return; }
  if (act === 'toggle-ai') {
    if (!S.selTask) return;
    const on = !(S.detail && S.detail.aiHosting !== false);
    await api.post(`/api/tasks/${S.selTask.id}/ai`, { on });
    S.detail.aiHosting = on;
    const m = document.getElementById('main'); if (m) { m.outerHTML = renderToday(); bottomChat(); }
    toast(on ? 'AI 托管已开' : 'AI 托管已关');
    return;
  }
  if (act === 'send') {
    const input = document.getElementById('reply-input');
    if (!input || !S.selTask) return;
    const text = input.value.trim();
    if (!text) return;
    const r = await api.post(`/api/tasks/${S.selTask.id}/reply`, { text });
    S.detail.messages = r.messages;
    // 纠正流程收口：点过「纠正」改完发出去的这句，同时落成一条问答知识（对齐原版 correction）
    if (S.correcting && text !== S.correcting.original) {
      try {
        const cr = await postSafe('/api/messages/' + S.correcting.msgId + '/correct', { text, saveQa: true });
        toast(cr.ok && cr.data.savedQa ? '已发送，纠正答法已存进知识库' : '已发送，AI 接着聊');
      } catch { toast('已发送，AI 接着聊'); }
      S.correcting = null;
    } else {
      if (S.correcting) S.correcting = null;
      toast('已发送，AI 接着聊');
    }
    const m = document.getElementById('main'); if (m) { m.outerHTML = renderToday(); bottomChat(); }
    return;
  }
  if (act === 'record') {
    if (!S.selTask) return;
    const c = await api.get('/api/candidates/' + S.selTask.candidateId);
    S.candDetail = c;
    await render({ keepCand: true });
    return;
  }
  if (act === 'ocr-open') { candState.syncMenu = false; S.ocrBox = { step: 'input' }; await render({ keepCand: true }); return; }
  if (act === 'ocr-close') { S.ocrBox = null; await render({ keepCand: true }); return; }
  if (act === 'ocr-run') {
    const file = document.getElementById('ocr-file');
    const typed = (document.getElementById('ocr-text')?.value || '').trim();
    const payload = {};
    if (typed) payload.text = typed;
    else if (file && file.files && file.files[0]) {
      const f = file.files[0];
      if (f.size > 8 * 1024 * 1024) { S.ocrBox = { step: 'input', error: '图片太大了（超过 8MB），截小一点' }; await render({ keepCand: true }); return; }
      payload.image = await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsDataURL(f);
      });
    } else { S.ocrBox = { step: 'input', error: '先选一张图，或者把文字粘进去' }; await render({ keepCand: true }); return; }
    const prev = S.ocrBox || {};
    S.ocrBox = { step: 'input', busy: true, typed };
    await render({ keepCand: true });
    const r = await postSafe('/api/ocr/recognize', payload);
    if (!r.ok) { S.ocrBox = { step: 'input', error: r.error || '识别失败' }; await render({ keepCand: true }); return; }
    if (r.data.ok === false) { S.ocrBox = { step: 'input', error: r.data.reason || '没认出字' }; await render({ keepCand: true }); return; }
    S.ocrBox = { step: 'result', fields: r.data.fields, missing: r.data.missing, raw: r.data.raw };
    await render({ keepCand: true });
    return;
  }
  if (act === 'ocr-save') {
    const val = (id) => (document.getElementById(id)?.value || '').trim();
    const body = {
      name: val('ocr-name'), phone: val('ocr-phone'), age: val('ocr-age') || null,
      gender: val('ocr-gender'), positionId: val('ocr-pos'), note: val('ocr-note'),
      source: val('ocr-source') || '简历识别',
    };
    if (!body.name) return toast('姓名不能为空', 'warn');
    const r = await postSafe('/api/candidates', body);
    if (!r.ok) return;
    S.ocrBox = null;
    candState.list = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast(`已建档：${body.name}`);
    return;
  }
  if (act === 'cand-share') {
    const id = t.dataset.cand;
    const r = await postSafe('/api/candidates/' + id + '/share', {});
    if (!r.ok) return;
    S.shareBox = { url: r.data.url, expiresAt: r.data.expiresAt, views: r.data.views || 0 };
    await render({ keepCand: true });
    const box = document.getElementById('share-url');
    if (box) { box.select(); }
    return;
  }
  // 发起加微信：走后端加友队列（排队 → 申请发出 → 结果自动回填）
  if (act === 'contact-add') {
    const id = t.dataset.cand;
    const r = await postSafe('/api/candidates/' + id + '/contact', { action: 'request' });
    if (!r.ok) return;
    const ask = r.data.ask;
    if (r.data.note) toast(r.data.note);
    else if (ask && !ask.due) toast('已手动要微信（按「' + ask.timing + '」本来还不用开口），结果出来自动回填');
    else if (r.data.contact && r.data.contact.passive) toast('已请他主动加我，引导话术也发过去了');
    else toast('已加入加友队列，结果出来自动回填');
    S.candDetail = await api.get('/api/candidates/' + id);
    await render({ keepCand: true });
    return;
  }
  // 发起 AI 电话外呼：30 秒内出结果（模拟），意向写进跟进流水
  if (act === 'callout') {
    const id = t.dataset.cand;
    const r = await postSafe('/api/candidates/' + id + '/callout', {});
    if (!r.ok) return;
    toast(r.data.note || 'AI 外呼已发起，30 秒内出结果');
    S.candDetail = await api.get('/api/candidates/' + id);
    await render({ keepCand: true });
    return;
  }
  if (act === 'copy-share') {
    const box = document.getElementById('share-url');
    if (box) copyText(box.value.startsWith('http') ? box.value : location.origin + box.value);
    return;
  }
  if (act === 'close-share') { S.shareBox = null; await render({ keepCand: true }); return; }
  if (act === 'close-cand') {
    S.candDetail = null; S.shareBox = null; S.candTab = 'resume'; S.candFix = null;
    // §84 A：详情有独立 hash 时，关闭要一并把 hash 退回列表，否则刷新又弹回来
    if (/^#\/candidates\/.+/.test(location.hash)) { location.hash = '#/candidates'; return; }
    await render({ keepCand: true });
    return;
  }
  if (act === 'cand-tab') {
    S.candTab = t.dataset.v === 'messages' ? 'messages' : 'resume';
    S.candFix = null;
    await render({ keepCand: true });
    return;
  }
  if (act === 'msg-fix') {
    const c = S.candDetail;
    const i = Number(t.dataset.i);
    const m = c && (c.messages || [])[i];
    if (!m) return;
    S.candFix = { candId: c.id, said: String(m.text || ''), note: '' };
    S.candTab = 'messages';
    await render({ keepCand: true });
    return;
  }
  if (act === 'msg-fix-cancel') { S.candFix = null; await render({ keepCand: true }); return; }
  if (act === 'msg-fix-save') {
    const c = S.candDetail;
    if (!c || !S.candFix) return;
    const el = document.getElementById('fix-note');
    const note = el ? el.value.trim() : '';
    const r = await postSafe('/api/knowledge/review', { candidateId: c.id, said: S.candFix.said, note });
    if (!r.ok) { toast(r.error || '没记上', 'warn'); return; }
    S.candFix = null;
    await render({ keepCand: true });
    toast(`记进待补缺口了（现在 ${(r.data && r.data.open) || 0} 条）`);
    return;
  }
  if (act === 'brief-follow') {
    const mid = t.dataset.mid;
    const fromMsg = (mid !== undefined && S.assistant[+mid]) ? S.assistant[+mid].following : null;
    const b = (candState.team && candState.team.brief) || (S.boot && S.boot.brief) || null;
    const fo = fromMsg || (b && b.following);
    if (!fo) { toast('名单还没读完，刷新一下'); return; }
    S.followCard = fo;
    S.memberCard = null;
    await render({ keepCand: true });
    return;
  }
  if (act === 'follow-close') { S.followCard = null; await render({ keepCand: true }); return; }
  if (act === 'brief-member') {
    const m = memberByName(t.dataset.name);
    if (!m) { toast('这个成员的名单还没读完，刷新一下'); return; }
    S.memberCard = m;
    await render({ keepCand: true });
    return;
  }
  if (act === 'member-close') { S.memberCard = null; await render({ keepCand: true }); return; }
  if (act === 'brief-copy') {
    // 把卡片上的那句日报变成一段能直接贴进群里的文字：
    // 一条一行、开头写清「谁 · 哪段时间」，最后补一句「需要接着做」
    const b = LAST_CARD_BRIEF;
    if (!b) return;
    const md = (d) => {
      const x = new Date(String(d) + 'T00:00:00+08:00');
      if (isNaN(x)) return String(d || '');
      return String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    };
    const who = b.scope === 'team' ? '组里' : '我';
    const when = b.from && b.to ? (b.from === b.to ? `（${md(b.from)}）` : `（${md(b.from)} ~ ${md(b.to)}）`) : '';
    const head = `【${who} · ${b.rangeLabel || '今天'}${when}】`;
    const todo = (b.todo || []).map((x) => x.name).filter(Boolean);
    const tail = todo.length ? `\n\n需要接着做：${todo.join('、')}` : '';
    let body;
    if (t.dataset.mode === 'groups') {
      // 按岗位（≈ 客户）分段：每个厂一行，只写这段真发生过的数，最后给合计
      const num = (n, w) => (n ? `${n} ${w}` : '');
      const groups = (b.groups || []).filter((g) => g.flow + g.lost + g.hires + g.missed > 0);
      const rows = groups.map((g) => {
        const seg = [num(g.flow, '条跟进'), num(g.lost, '人流失'), num(g.hires, '人入职'), num(g.missed, '个面试没到')].filter(Boolean);
        return `· ${g.label || g.title}：${seg.join('、')}`;
      });
      const sum = (k) => groups.reduce((a, g) => a + (g[k] || 0), 0);
      const total = [num(sum('flow'), '条跟进'), num(sum('lost'), '人流失'), num(sum('hires'), '人入职'), num(sum('missed'), '个面试没到')].filter(Boolean);
      body = rows.join('\n') + (rows.length > 1 ? `\n合计：${total.join('、')}` : '');
    } else {
      body = (b.lines || []).map((x) => `· ${x}`).join('\n');
    }
    // 答应客户的事跟着周报一起发出去：不做完就一直出现，拖一周的会标出来
    const prs = (b.promises || []);
    const prText = prs.length
      ? `\n\n答应过的（还没做完）：\n${prs.map((x) => `· ${x.customer || '未标客户'}：${x.text}（${x.days === 0 ? '今天记的' : x.days + ' 天前'}）`).join('\n')}`
      : '';
    const text = `${head}\n${body}${prText}${tail}`;
    const done = await copyText(text);
    toast(done ? '已复制，可以直接粘贴到群里' : '复制失败，手动选一下这段文字吧', done ? 'ok' : 'warn');
    return;
  }

  if (act === 'promise-open' || act === 'promise-new') {
    S.memberCard = null; S.followCard = null; S.lostReasonCard = null;
    S.promiseCard = { mode: act === 'promise-new' ? 'new' : 'list' };
    await render({ keepCand: true });
    return;
  }
  if (act === 'agenda-adopt') {
    // 把「先做这几件」里那几条的顺序记下来：队列就照它排
    const keys = ((S.boot.agenda || {}).items || []).slice(0, 3).map((x) => x.key).filter(Boolean);
    if (!keys.length) { toast('现在没有要排的事'); return; }
    await api.post('/api/agenda/adopt', { keys });
    S.boot = await api.get('/api/bootstrap');
    S.selTask = null; // 排完把第一件真的选中，右边跟着换，不然左第一条和右边详情对不上
    await render({ keepCand: true });
    toast('已按这个顺序排，之后打开也照它');
    return;
  }
  if (act === 'agenda-reset') {
    await api.post('/api/agenda/reset', {});
    S.boot = await api.get('/api/bootstrap');
    S.selTask = null;
    await render({ keepCand: true });
    toast('已恢复默认顺序');
    return;
  }
  if (act === 'promise-close') { S.promiseCard = null; await render({ keepCand: true }); return; }
  if (act === 'promise-add') {
    const ta = document.getElementById('promise-text');
    const se = document.getElementById('promise-cust');
    const text = (ta && ta.value || '').trim();
    if (!text) { toast('先写一句答应过的事'); return; }
    const r = await api.post('/api/promises', { text, customer: (se && se.value) || '' });
    if (r && r.error) { toast(r.error); return; }
    candState.personal = null; candState.team = null;
    S.boot = await api.get('/api/bootstrap');
    const here = parseHash().name;
    if (here === 'team' || here === 'personal') await loadStats(here);
    await render({ keepCand: true });
    toast('记下了，做完之前每周都会带出来', 'ok');
    return;
  }
  if (act === 'promise-done') {
    const id = t.dataset.id;
    if (!id) return;
    const r = await api.post('/api/promises/' + encodeURIComponent(id) + '/done', {});
    if (r && r.error) { toast(r.error); return; }
    candState.personal = null; candState.team = null;
    S.boot = await api.get('/api/bootstrap');   // 「今天」这一页的承诺也在 bootstrap 里，不重取就会继续显示已划掉的那条
    const here2 = parseHash().name;
    if (here2 === 'team' || here2 === 'personal') await loadStats(here2);
    await render({ keepCand: true });
    toast('划掉了', 'ok');
    return;
  }

  if (act === 'brief-lost-reason') {
    const reason = t.dataset.reason || '';
    const mid = t.dataset.mid;
    // 从助手回答里点的用那条消息自己的名单；从日报卡里点的用最近一次渲染的日报
    const src = (mid !== undefined && S.assistant[+mid]) ? S.assistant[+mid] : LAST_BRIEF;
    const g = ((src && src.lostReasons) || []).find((x) => x.reason === reason);
    if (!g) return;
    S.memberCard = null; S.followCard = null;
    S.lostReasonCard = g;
    await render({ keepCand: true });
    return;
  }
  if (act === 'lost-reason-close') { S.lostReasonCard = null; await render({ keepCand: true }); return; }
  if (act === 'lost-reason-pos') {
    // 从「流失原因」名单里点原岗位：关掉弹窗，直接去那个岗位看它的历史流失
    const pid = t.dataset.id;
    if (!pid) return;
    S.lostReasonCard = null;
    S.memberCard = null; S.followCard = null;
    if (candState.posDetail && candState.posDetail.id !== pid) candState.posDetail = null;
    location.hash = '#/positions/' + pid;
    return;
  }
  if (act === 'pos-lost-range') {
    // 岗位页「历史流失」在「全部 / 近 7 天」之间切：卡片小标说的是近 7 天，
    // 这块默认说全部，两个数不一样时得能自己切一下看对齐的是哪一段
    S.posLostRange = t.dataset.v === '7' ? '7' : 'all';
    S.posLostFor = t.dataset.id || null;
    // 重渲染会把页面滚回顶部，切个区间不该把人弹回去
    S.pendScroll = '#pos-lost';
    await render({ keepCand: true });
    return;
  }
  if (act === 'brief-pos') {
    // 日报里「其中 2 人在「某岗位」」那半句：点岗位名直接去那个岗位，
    // 并且落到「这个岗位的历史流失」那一块——不然还得自己往下滚
    const pid = t.dataset.id;
    if (!pid) return;
    S.lostReasonCard = null;
    S.memberCard = null; S.followCard = null;
    S.pendScroll = '#pos-lost';
    if (candState.posDetail && candState.posDetail.id !== pid) candState.posDetail = null;
    if (location.hash === '#/positions/' + pid) { await render({ keepCand: true }); return; }
    location.hash = '#/positions/' + pid;
    return;
  }
  if (act === 'iv-save') {
    const i = document.getElementById('iv-text');
    const text = (i && i.value || '').trim();
    if (!text) { toast('先写哪天几点，比如「11-20 14:30」'); if (i) i.focus(); return; }
    const r = await postSafe('/api/candidates/' + t.dataset.cand + '/interview', { text });
    if (!r.ok) { toast(r.error); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast(`面试时间已记下：${dayLabel(r.data.candidate.interviewAt)}`);
    return;
  }
  if (act === 'iv-clear') {
    const r = await postSafe('/api/candidates/' + t.dataset.cand + '/interview', { text: '' });
    if (!r.ok) { toast(r.error); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast('已清空面试时间');
    return;
  }
  if (act === 'cand-pos-save') {
    const sel = document.getElementById('cand-pos-next');
    if (!sel) return;
    const cur = S.candDetail && S.candDetail.position ? S.candDetail.position.id : '';
    if (sel.value === cur) { toast('岗位没变'); return; }
    const r = await postSafe('/api/candidates/' + t.dataset.cand + '/position', { positionId: sel.value });
    if (!r.ok) { toast(r.error); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    if (candState.posDetail) candState.posDetail = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast(`已换到「${r.data.candidate.position ? r.data.candidate.position.title : ''}」${r.data.movedTasks ? `，${r.data.movedTasks} 条待办跟着改了` : ''}`);
    return;
  }
  if (act === 'mt-switch') {
    const r = await postSafe('/api/candidates/' + t.dataset.cand + '/position', { positionId: t.dataset.pos });
    if (!r.ok) { toast(r.error || '换不了，再试一次'); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    if (candState.posDetail) candState.posDetail = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast(`已换到「${r.data.candidate.position ? r.data.candidate.position.title : ''}」`);
    return;
  }
  if (act === 'fu-chip') {
    const i = document.getElementById('fu-text');
    if (i) { i.value = t.dataset.text || ''; i.focus(); }
    return;
  }
  if (act === 'fu-quick') {
    const text = (t.dataset.text || '').trim();
    if (!text) return;
    const r = await postSafe('/api/candidates/' + t.dataset.cand + '/note', { text });
    if (!r.ok) { toast(r.error); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    candState.team = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast('已记一条：' + text);
    return;
  }
  if (act === 'fu-add') {
    const i = document.getElementById('fu-text');
    const text = (i && i.value || '').trim();
    if (!text) { toast('先写点什么，比如「打过电话没接通」'); if (i) i.focus(); return; }
    const r = await postSafe('/api/candidates/' + t.dataset.cand + '/note', { text });
    if (!r.ok) { toast(r.error); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    await loadCandidates();
    await render({ keepCand: true });
    toast('已记一条跟进');
    return;
  }
  // D4 详情头部快捷结果：落到阶段，口径同工作台动作条
  if (act === 'cand-quick') {
    const id = t.dataset.cand;
    // §84 B：微信加不上 / 已发申请走标记接口——不推进阶段，只打时间戳 + 记一条跟进
    if (t.dataset.kind === 'mark') {
      const r = await postSafe('/api/candidates/' + id + '/mark', { kind: t.dataset.quick });
      if (!r.ok) { toast(r.error); return; }
      S.candDetail = r.data.candidate;
      toast(t.dataset.quick === 'wxfail' ? '已记下「微信加不上」，2 小时后再试' : '已记下「已发申请」，等对方通过，明天再看');
      await render({ keepCand: true });
      return;
    }
    const q = QUICK_RESULT[t.dataset.quick];
    if (!q) return;
    const r = await postSafe('/api/candidates/' + id + '/stage', { stage: q.stage, reason: q.reason || '' });
    if (!r.ok) { toast(r.error); return; }
    if (q.note) await postSafe('/api/candidates/' + id + '/note', { text: q.note });
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    await loadCandidates();
    S.boot = await api.get('/api/bootstrap');
    toast(q.stage === '不合适' ? `已标记为${stageLabel({stage: q.stage})}${q.reason ? '（' + q.reason + '）' : ''}` : `已推进到「${stageLabel({stage: q.stage})}」`);
    await render({ keepCand: true });
    return;
  }
  if (act === 'mx-cell') {
    candState.positionId = t.dataset.pos || '';
    candState.stage = t.dataset.stage || '全部';
    candState.q = '';
    candState.list = null;
    await loadCandidates();
    location.hash = '#/candidates';
    return;
  }
  if (act === 'risk-ack') {
    // 先问一句为什么（可留空），再落静默；这样「已静默」那一行事后能查是谁、为什么
    candState.riskAckFor = { kind: t.dataset.k || '', action: t.dataset.v === 'done' ? 'done' : 'later', note: '', title: t.dataset.t || '' };
    await render();
    const el = document.getElementById('risk-note');
    if (el) el.focus();
    return;
  }
  if (act === 'risk-unmute') { candState.riskUnmuteFor = t.dataset.k || ''; await render(); return; }
  if (act === 'risk-unmute-cancel') { candState.riskUnmuteFor = ''; await render(); return; }
  if (act === 'risk-unmute-ok') {
    const r = await postSafe('/api/runtime/risk/unmute', { kind: t.dataset.k || '' });
    if (!r.ok) return toast(r.error || '没解除', 'warn');
    candState.riskAckFor = null;
    candState.riskUnmuteFor = '';
    candState.runtime = await api.get(runtimeURL());
    await render();
    toast('已解除静默（反悔了可以在「静默记录」里撤销解除）');
    return;
  }
  if (act === 'risk-undo') {
    const r = await postSafe('/api/runtime/risk/undo', { id: t.dataset.id || '', kind: t.dataset.k || '', at: t.dataset.at || '' });
    if (!r.ok) return toast(r.error || '没撤销', 'warn');
    candState.runtime = await api.get(runtimeURL());
    await render();
    toast('已撤销解除，这条重新静默到 ' + String(r.until || '').slice(11, 16));
    return;
  }
  if (act === 'recon-range') {
    candState.reconRange = t.dataset.v || 'week';
    await postSafe('/api/prefs', { reconRange: candState.reconRange });
    candState.runtime = await api.get(runtimeURL());
    await render();
    toast('对账窗口：' + (candState.reconRange === 'week' ? '近 7 天' : candState.reconRange === 'month' ? '近 30 天' : '今天'));
    return;
  }
  if (act === 'risk-hist') {
    const k = t.dataset.k || '';
    candState.riskHistKey = candState.riskHistKey === k ? '' : k;
    await render();
    return;
  }
  if (act === 'risk-log') { candState.riskLogOpen = !candState.riskLogOpen; await render(); return; }
  if (act === 'risk-ack-cancel') { candState.riskAckFor = null; await render(); return; }
  if (act === 'risk-ack-ok') {
    const f = candState.riskAckFor || {};
    if (!f.kind) { toast('该异常已不在当前列表中', 'warn'); return; }
    const el = document.getElementById('risk-note');
    const note = ((el && el.value) || '').trim();
    const r = await postSafe('/api/runtime/risk/ack', { kind: f.kind, action: f.action, note, title: f.title || '', dev: devKey() });
    if (!r.ok) {
      toast(/不在|gone|missing|404/i.test(String(r.error || '')) ? '该异常已不在当前列表中' : (r.error || '该问题已不在当前待处理列表中'), 'warn');
      candState.riskAckFor = null;
      return;
    }
    candState.riskAckFor = null;
    toast((f.action === 'done' ? '标成已处理，3 天后再看' : '先放一放，4 小时后再提醒') + (note ? '（备注已存）' : ''));
    candState.runtime = await api.get(runtimeURL());
    await render();
    return;
  }
  if (act === 'go-recon') {
    S.statsRange = t.dataset.r === 'month' || t.dataset.r === 'day' || t.dataset.r === 'yesterday' ? t.dataset.r : 'week';
    candState.team = null;
    if (parseHash().name === 'team') { await loadStats('team'); await render({ keepCand: true }); toast('已切到「' + (S.statsRange === 'week' ? '近 7 天' : S.statsRange) + '」的对账'); return; }
    location.hash = '#/team';
    return;
  }
  if (act === 'recheck') {
    candState.runtimeRefreshing = true;
    await render({ keepCand: true });
    try {
      candState.runtime = await api.get(runtimeURL());
      candState.runtimeRefreshedAt = Date.now();
      toast('已重新检查');
    } catch (e) { toast('刷新失败，当前数据未更新：' + (e.message || '网络异常'), 'warn'); }
    candState.runtimeRefreshing = false;
    await render();
    return;
  }
  if (act === 'runtime-dept-clear') {
    candState.runtimeDept = '';
    candState.runtime = await api.get(runtimeURL());
    await render();
    return;
  }
  if (act === 'runtime-dev-expand') {
    candState.runtimeDevExpand = !candState.runtimeDevExpand;
    await render({ keepCand: true });
    return;
  }
  if (act === 'runtime-wk-toggle') {
    candState.runtimeWkOpen = candState.runtimeWkOpen || {};
    const n = t.dataset.name;
    candState.runtimeWkOpen[n] = !candState.runtimeWkOpen[n];
    await render({ keepCand: true });
    return;
  }
  if (act === 'oc-hist-toggle') { candState.ocHistOpen = !candState.ocHistOpen; await render(); return; }
  if (act === 'groups-hist-expand') {
    const next = !(candState.groupsHistFilter && candState.groupsHistFilter.expand);
    if (next) toast('正在加载更多记录…');
    candState.groupsHistFilter = Object.assign({}, candState.groupsHistFilter || {}, { expand: next });
    await render({ keepCand: true });
    return;
  }
  if (act === 'group-gen') {
    const gid = t.dataset.id;
    const sel = document.querySelector(`[data-gsel="${gid}"]`);
    const r = await postSafe('/api/groups/push', { groupId: gid, positionId: sel && sel.value, dryRun: true });
    if (!r.ok) return toast(r.error || '生成失败', 'warn');
    S.groupBox = { groupId: gid, text: r.data.text };
    await render();
    return;
  }
  if (act === 'group-push') {
    const gid = t.dataset.id;
    const sel = document.querySelector(`[data-gsel="${gid}"]`);
    const typed = t.dataset.text === '1' ? (document.querySelector('#group-text') || {}).value : '';
    const r = await postSafe('/api/groups/push', { groupId: gid, positionId: sel && sel.value, text: typed });
    if (!r.ok) return toast(r.error || '记不下来', 'warn');
    S.groups = r.data.groups; S.groupBox = null;
    await render(); toast('记下了：今天这个群发过 1 次');
    return;
  }
  if (act === 'group-copy') {
    const el = document.querySelector('#group-text');
    if (!el) return;
    try { await copyText(el.value); toast('文案复制好了'); } catch (e) { toast('复制失败，手动选一下吧', 'warn'); }
    return;
  }
  if (act === 'onboard-close') {
    const r = await postSafe('/api/onboarding/done', {});
    if (!r.ok) { toast(r.error || '没关掉，再试一次', 'warn'); return; }
    S.boot.onboard = r.data.onboard;
    toast('开始了。今天的活做完，明天它会自己接上');
    return render();
  }
  if (act === 'go-positions') {
    S.setOpen = false; // 兜底关掉设置弹窗，避免从弹层跳走后返回还叠着一层
    location.hash = '#/positions';
    return;
  }
  if (act === 'app-pair') {
    const r = await postSafe('/api/app/pair', {});
    if (!r.ok) return toast(r.error);
    candState.pair = r.data;
    return render();
  }
  if (act === 'app-autostart') {
    const on = t.dataset.on === '1';
    const r = await postSafe('/api/app/autostart', { on });
    if (!r.ok) return toast(r.error || '设置失败', 'warn');
    candState.app = await api.get('/api/app/info').catch(() => null);
    await render();
    toast(on ? '已开启：以后开机自动在后台跑' : '已关掉开机自启');
    return;
  }
  if (act === 'app-update') {
    candState.update = await api.get('/api/app/update').catch(() => null);
    await render();
    const u = candState.update;
    toast(!u ? '检查失败' : u.hasUpdate ? `发现新版本 ${u.latest}` : u.source === 'none' ? '本地版没有云端更新源' : '已是最新版本');
    return;
  }
  if (act === 'app-backup') {
    location.href = '/api/app/backup';
    toast('正在下载数据备份');
    return;
  }
  if (act === 'back') { location.hash = '#/positions'; return; }
  // A 项：详情底部导航（对齐原版〔返回来源〕〔下一个岗位〕）
  if (act === 'pos-back-src') {
    const src = S.posSrc || '#/positions';
    location.hash = (src === location.hash) ? '#/positions' : src;
    return;
  }
  if (act === 'pos-next') {
    const nid = t.dataset.id || '';
    if (nid) location.hash = '#/positions/' + nid;
    else toast('已经是最后一个岗位了');
    return;
  }
  if (act === 'pos-more') {
    S.posMore = !S.posMore;
    await render({ keepCand: true });
    return;
  }
  if (act === 'pace') { toast('今天按 2.5 分钟一条估的'); return; }

  if (act === 'save-settings') { await saveSettings(); return; }
  if (act === 'toggle-day') {
    const d = Number(t.dataset.day);
    const w = S.boot.settings.work.weekdays;
    const i = w.indexOf(d);
    if (i >= 0) w.splice(i, 1); else w.push(d);
    await api.put('/api/settings', { work: { weekdays: w } });
    S.boot.settings = await api.get('/api/settings');
    await render();
    return;
  }
  if (act === 'toggle-auto') {
    const k = t.dataset.key;
    const next = !S.boot.settings.auto[k];
    await api.put('/api/settings', { auto: { [k]: next } });
    S.boot.settings = await api.get('/api/settings');
    await render();
    const label = { hosting: '自动托管岗位', reply: '自动回复', wechatAdd: '自动加微信', fallbackOn: '未识别来源时自动兜底' }[k] || k;
    toast((next ? '已开启 ' : '已关闭 ') + label);
    return;
  }
  if (act === 'set-theme') {
    const th = t.dataset.theme;
    document.documentElement.dataset.theme = th === 'default' ? '' : th;
    await api.put('/api/settings', { display: { theme: th } });
    S.boot.settings = await api.get('/api/settings');
    await render();
    const label = ({ default: '默认', workwear: '工装蓝', warm: '暖白', national: '国庆' })[th] || th;
    toast(`主题已切到「${label}」，下次打开还是这套`);
    return;
  }
  if (act === 'asst-send') { await sendAssistant(); return; }
  if (t.dataset.hint) {
    const i = document.getElementById('asst-input');
    if (i) { i.value = t.dataset.hint; await sendAssistant(); }
    return;
  }

  /* 微信聊天助手 */
  if (act === 'new-assistant') {
    const arr = JSON.parse(JSON.stringify(S.boot.settings.assistants || []));
    const n = newAssistant('助手 ' + (arr.length + 1));
    arr.push(n);
    S.asstSel = n.id;
    await putAssistants(arr);
    await render();
    toast('已新建助手，填完点「保存并启用」');
    return;
  }
  if (act === 'new-from-template') {
    const tpl = (S.boot.settings.asstTemplates || [])[Number(t.dataset.i)];
    if (!tpl) return;
    const arr = JSON.parse(JSON.stringify(S.boot.settings.assistants || []));
    const n = newAssistant(tpl.name.replace(/ · 模板$/, '') + ' 副本');
    n.identity = JSON.parse(JSON.stringify(tpl.identity));
    n.speak = JSON.parse(JSON.stringify(tpl.speak));
    n.flow = JSON.parse(JSON.stringify(tpl.flow));
    arr.push(n);
    S.asstSel = n.id;
    await putAssistants(arr);
    await render();
    toast('已按模板新建助手');
    return;
  }
  if (act === 'select-assistant') { S.asstSel = t.dataset.id; S.trial = null; await render(); return; }
  if (act === 'del-assistant') {
    const arr = JSON.parse(JSON.stringify(S.boot.settings.assistants || []));
    const idx = arr.findIndex((x) => x.id === t.dataset.id);
    if (idx < 0) return;
    const name = arr[idx].name;
    arr.splice(idx, 1);
    S.asstSel = arr.length ? arr[0].id : null;
    S.trial = null;
    await putAssistants(arr);
    await render();
    toast(`已删除助手「${name}」`);
    return;
  }
  if (act === 'set-asst-who' || act === 'toggle-asst-step' || act === 'toggle-asst-pos') {
    const arr = JSON.parse(JSON.stringify(S.boot.settings.assistants || []));
    const a = arr.find((x) => x.id === S.asstSel);
    if (!a) return;
    if (act === 'set-asst-who') a.identity.who = t.dataset.v;
    if (act === 'toggle-asst-step') { const st = a.flow.steps[Number(t.dataset.i)]; st.on = st.on === false; }
    if (act === 'toggle-asst-pos') {
      const pos = t.dataset.pos;
      const i = (a.bindPositions || []).indexOf(pos);
      if (i >= 0) a.bindPositions.splice(i, 1); else (a.bindPositions = a.bindPositions || []).push(pos);
    }
    await putAssistants(arr);
    await render();
    return;
  }
  if (act === 'save-assistant') { await saveAssistant(false); return; }
  if (act === 'enable-assistant') { await saveAssistant(true); return; }
  if (act === 'save-asst-template') {
    const a = (S.boot.settings.assistants || []).find((x) => x.id === S.asstSel);
    if (!a) return;
    const tpls = JSON.parse(JSON.stringify(S.boot.settings.asstTemplates || []));
    tpls.push({ name: a.name + ' · 模板', identity: JSON.parse(JSON.stringify(a.identity)), speak: JSON.parse(JSON.stringify(a.speak)), flow: JSON.parse(JSON.stringify(a.flow)) });
    await api.put('/api/settings', { asstTemplates: tpls });
    S.boot.settings = await api.get('/api/settings');
    toast(`已存为模板「${a.name} · 模板」`);
    await render();
    return;
  }
  /* AI 推地点：去招聘地点维护 / 一键把「有地址的岗位」都绑上 */
  if (act === 'asst-goto-sites') {
    kn.tab = 'sites'; kn.group = ''; kn.q = ''; kn.hl = '';
    if (location.hash !== '#/knowledge') { location.hash = '#/knowledge'; return; }
    await render();
    return;
  }
  if (act === 'asst-bind-places') {
    const a = (S.boot.settings.assistants || []).find((x) => x.id === S.asstSel);
    if (!a) return;
    const cur = new Set((a.bindPositions || []).map(String));
    let add = 0;
    knPlaceablePosIds().forEach((id) => { if (!cur.has(id)) { cur.add(id); add += 1; } });
    if (!add) { toast('已经绑全了，没有可加的岗位'); return; }
    a.bindPositions = Array.from(cur);
    await putAssistants(S.boot.settings.assistants || []);
    S.boot.settings = await api.get('/api/settings');
    toast(`已绑上 ${add} 个有招聘地址的岗位，AI 现在能推这些地点了`);
    await render();
    return;
  }
  if (act === 'trial-send') {
    const who = document.getElementById('trial-who');
    if (who) {
      const a0 = (S.boot.settings.assistants || []).find((x) => x.id === S.asstSel);
      if (!S.trial || (a0 && S.trial.id !== a0.id)) S.trial = { id: a0 ? a0.id : '', msgs: [], step: 0, siteIdx: 0 };
      S.trial.who = who.value.trim();
    }
    const el = document.getElementById('trial-input');
    await trialPush(el ? el.value : '');
    return;
  }
  if (act === 'trial-quick') { await trialPush(t.dataset.q); return; }
  if (act === 'trial-reset') {
    const a = (S.boot.settings.assistants || []).find((x) => x.id === S.asstSel);
    if (!a) return;
    S.trial = t.dataset.mode === 'fresh' ? { id: a.id, msgs: [], step: 0, siteIdx: 0 } : { id: a.id, msgs: [], step: 0, siteIdx: 0 };
    await render();
    return;
  }

  /* 微信号（号线）：加 / 删 / 启停 */
  if (act === 'line-new') {
    const cur = (S.boot.settings.lines || []);
    const r = await postSafe('/api/lines/new', {
      name: `号线 ${cur.length + 1}`,
      // 新号默认按最保守的值起步：一天 1 个、间隔 60 分钟——没绑银行卡的号按这个跑最稳
      perDay: 1,
      intervalMinute: 60,
    });
    if (r.ok) {
      S.boot.settings = await api.get('/api/settings');
      toast('已加一条号线：先填微信号，每日上限建议先按 1 个跑');
    } else {
      toast(r.error || '加号线失败');
    }
    await render();
    return;
  }
  if (act === 'line-del') {
    const r = await postSafe(`/api/lines/${encodeURIComponent(t.dataset.line)}/delete`, {});
    if (r.ok) { S.boot.settings = await api.get('/api/settings'); toast('号线已删除'); }
    else toast(r.error || '删除失败');
    await render();
    return;
  }
  if (act === 'toggle-line') {
    const id = t.dataset.line;
    const ln = (S.boot.settings.lines || []).find((x) => x.id === id);
    if (!ln) return;
    const next = ln.enabled === false;
    const r = await postSafe(`/api/lines/${encodeURIComponent(id)}/update`, { enabled: next });
    if (r.ok) S.boot.settings = await api.get('/api/settings');
    toast(next ? `号线「${ln.name}」已启用` : `号线「${ln.name}」已停用`);
    await render();
    return;
  }

  /* 设置 tab */
  if (act === 'user-menu') { S.userMenu = !S.userMenu; await render(); return; }
  // §80 X2：顶栏只留「消息」和账号两个入口，消息落到微信页
  if (act === 'top-msg') { S.userMenu = false; location.hash = '#/wechat'; await render({ keepCand: true }); return; }

  if (act === 'open-pc') {
    S.userMenu = false;
    S.setOpen = false; // 层级互斥：个人中心与设置弹窗不同时叠
    const p = await api.get('/api/profile');
    S.pc = { user: p.user, persona: p.persona, note: p.note };
    await render();
    return;
  }
  if (act === 'pc-close') { S.pc = null; await render(); return; }
  if (act === 'pc-copy-id') {
    const id = String((S.pc && S.pc.user && S.pc.user.id) || '');
    if (!id) return;
    const ok = await copyText(id);
    toast(ok ? '用户 ID 复制了' : '复制不了，你手选一下吧');
    return;
  }
  if (act === 'pc-save') {
    const val = (id) => (document.getElementById(id) || {}).value || '';
    const r = await api.put('/api/profile', {
      displayName: val('pc-displayName'),
      email: val('pc-email'),
      phone: val('pc-phone'),
    }).then((x) => ({ ok: true, data: x })).catch((e) => ({ ok: false, error: (e && e.message) || '保存失败' }));
    if (!r.ok) { toast(r.error); return; }
    S.pc = Object.assign({}, S.pc, { user: r.data.user });
    S.boot.user = r.data.user;
    toast('资料保存了');
    await render();
    return;
  }
  // §88 W4：登录页提交（团队版发手机号/邮箱 + 密码，本地版只发密码）
  if (act === 'auth-login') {
    const team = !!(S.auth && S.auth.teamMode);
    const account = team ? String((document.getElementById('login-account') || {}).value || '').trim() : '';
    const pwd = (document.getElementById('login-pwd') || {}).value || '';
    if (team && !account) { toast('先输手机号或邮箱'); return; }
    if (!pwd) { toast('先输密码'); return; }
    const body = team ? { account, password: pwd } : { password: pwd };
    const r = await postSafe('/api/auth/login', body);
    if (!r.ok) { toast(r.error || (team ? '账号或密码不对' : '密码不对')); return; }
    S.auth.loggedIn = true;
    S.auth.message = '';
    location.reload(); // 会话 Cookie 已写，重载走正常 boot
    return;
  }
  // §88 W4：在个人中心一键启用 / 关闭本地登录
  if (act === 'auth-enable') {
    const pwd = (document.getElementById('pc-init-pwd') || {}).value || '';
    const r = await postSafe('/api/auth/enable', { password: pwd });
    if (!r.ok) { toast(r.error); return; }
    S.auth = { enabled: true, loggedIn: true, hasPassword: true, message: '' };
    toast('已启用本地登录，当前窗口已登录');
    await render();
    return;
  }
  if (act === 'auth-disable') {
    const pwd = (document.getElementById('pc-pwd-current') || {}).value || '';
    const r = await postSafe('/api/auth/disable', { password: pwd });
    if (!r.ok) { toast(r.error); return; }
    S.auth = { enabled: false, loggedIn: false, hasPassword: false, message: '' };
    toast('已关闭本地登录，回到免登录演示');
    await render();
    return;
  }
  if (act === 'pc-pwd') {
    if (!(S.auth && S.auth.enabled)) { toast('先在上面启用本地登录，才能真改密码'); return; }
    const val = (id) => (document.getElementById(id) || {}).value || '';
    const cur = val('pc-pwd-current'), next = val('pc-pwd-next'), cfm = val('pc-pwd-confirm');
    if (next !== cfm) { toast('两次输入的新密码不一样'); return; }
    const r = await postSafe('/api/auth/password', { current: cur, next });
    if (!r.ok) { toast(r.error); return; }
    ['pc-pwd-current', 'pc-pwd-next', 'pc-pwd-confirm'].forEach((id) => { const e = document.getElementById(id); if (e) e.value = ''; });
    toast('密码改好了，其它已登录窗口会被踢出');
    await render();
    return;
  }
  // §87 #52：眼睛按钮直接在 DOM 上切换明文/密文（不走 render，避免清掉已输入的内容）
  if (act === 'pc-eye') {
    const box = t.closest('.pc-in');
    const input = box && box.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    t.innerHTML = show ? ICON.eyeOff : ICON.eye;
    t.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
    t.setAttribute('title', show ? '隐藏密码' : '显示密码');
    return;
  }
  if (act === 'pc-bind') {
    await api.post('/api/app/pair', {}).then(() => toast('绑定码要在「团队运行 → 手机查看」里生成，扫一下就成')).catch(() => toast('生成不了，去「团队运行」里试'));
    return;
  }
  if (act === 'logout') {
    S.userMenu = false;
    if (S.auth && S.auth.enabled) {
      const r = await postSafe('/api/auth/logout', {});
      if (!r.ok) { toast(r.error); return; }
      S.auth.loggedIn = false;
      S.boot = null;
      const box = document.getElementById('app');
      if (box) box.innerHTML = renderLogin();
      toast('已退出登录');
      return;
    }
    toast('本地版没有登录体系——打开就能用，也就没有可退的');
    await render();
    return;
  }

  if (act === 'open-set') {
    S.userMenu = false;
    S.pc = null; // 层级互斥：设置弹窗不叠在个人中心上层
    S.setOpen = true;
    S.setData = await api.get('/api/maintenance');
    S.appInfo = await api.get('/api/app/info');
    S.rt = await api.get('/api/runtime'); // §79 V3：设置→招聘 的浏览器两行要读登录态
    try { const rd = await api.get('/api/platform-risk/demo'); S.riskDemo = !!rd.demo; } catch (e) { S.riskDemo = false; }
    // §88 W2：同时取真进程状态与登录态（browser.status 里带 login），打开抽屉就刷新
    try { S.browser = await api.get('/api/browser/status'); } catch (e) { S.browser = null; }
    await render();
    return;
  }
  if (act === 'set-close') { S.setOpen = false; await render(); return; }
  if (act === 'set-tab') { S.setTab = t.dataset.tab || 'recruit'; await render(); return; }
  if (act === 'set-lang') {
    const lang = t.dataset.lang === 'en-US' ? 'en-US' : 'zh-CN';
    // §84 C 修 bug：这里原来用的是 postSafe('/api/settings')，但后端设置接口只认 PUT，
    // POST 会返回 no such api，被 postSafe 吞成「保存失败也不报错」——于是界面语言点了记不住。
    // 与聊天设置页那个下拉统一成 PUT。
    await api.put('/api/settings', { display: { language: lang } });
    S.boot.settings.display = Object.assign({}, S.boot.settings.display, { language: lang });
    toast(lang === 'en-US' ? '界面已切成英文：导航、页面标题、设置分栏名都变了；正文还在逐句翻' : '界面语言：简体中文');
    await render();
    return;
  }
  if (act === 'maint-clear') {
    const what = t.dataset.what;
    const r = await postSafe('/api/maintenance/clear', { what });
    if (r && r.ok) {
      S.setData = r.data.state;
      toast(r.data.cleared ? `清了 ${r.data.cleared} 处` : '本来就没有要清的');
      await render();
    }
    return;
  }
  if (act === 'maint-sel') {
    const k = t.dataset.k;
    S.maintSel = S.maintSel || {};
    S.maintSel[k] = !S.maintSel[k];
    await render();
    return;
  }
  if (act === 'maint-selall') {
    const keys = ['skip', 'unfit', 'faulted', 'muted'];
    const all = keys.every((k) => (S.maintSel || {})[k]);
    S.maintSel = {};
    if (!all) keys.forEach((k) => { S.maintSel[k] = true; });
    await render();
    return;
  }
  if (act === 'maint-clear-sel') {
    const keys = ['skip', 'unfit', 'faulted', 'muted'].filter((k) => (S.maintSel || {})[k]);
    if (!keys.length) { toast('先勾上要清的那几类'); return; }
    const r = await postSafe('/api/maintenance/clear', { what: keys });
    if (r && r.ok) {
      S.setData = r.data.state;
      S.maintSel = {};
      toast('清了：' + (r.data.done || []).join('、') + (r.data.cleared ? '（' + r.data.cleared + ' 项）' : ''));
      await render();
    }
    return;
  }

  // §90 #3：横幅上的〔重新启动浏览器〕——真调启动接口，成功后立刻刷新横幅状态
  if (act === 'brow-alert-retry') {
    t.disabled = true;
    const headless = localStorage.getItem('yzt_browser_headless') === '1';
    const r = await postSafe('/api/browser/open', { platform: 'boss', headless });
    t.disabled = false;
    if (!r.ok) toast(r.error || '还是没起来');
    else toast('受控浏览器已重新启动（PID ' + ((r.state && r.state.pid) || 0) + '）');
    await refreshBrowserAlert();
    return;
  }
  // §88 W2：〔打开浏览器〕〔扫码登录〕真接后端受控浏览器进程，不再只是跳页 + 提示
  if (act === 'brow-open' || act === 'brow-scan') {
    const pf = t.dataset.p || 'boss';
    const nm = pf === '58' ? '58招聘' : (pf === 'zhaopin' ? '智联招聘' : 'BOSS直聘');
    const isScan = act === 'brow-scan';
    t.disabled = true;
    // 默认弹真窗口（对齐原版「打开浏览器」）；回归脚本可置 localStorage 标志走无头，避免打扰桌面
    const headless = localStorage.getItem('yzt_browser_headless') === '1';
    const r = await postSafe(isScan ? '/api/browser/scan' : '/api/browser/open', { platform: pf, headless });
    t.disabled = false;
    if (!r.ok) { toast(r.error || '浏览器没起来'); return; }
    S.browser = r.state || null;
    toast(isScan
      ? nm + ' 的受控浏览器已打开登录引导页（PID ' + ((r.state && r.state.pid) || 0) + '）；本人扫码后回来点〔我已完成登录〕'
      : nm + ' 的受控浏览器已启动（PID ' + ((r.state && r.state.pid) || 0) + ' · CDP ' + ((r.state && r.state.cdpPort) || 9333) + '）');
    await render();
    return;
  }
  if (act === 'brow-close') {
    const r = await postSafe('/api/browser/close', {});
    if (!r.ok) { toast(r.error); return; }
    S.browser = r.state || null;
    toast('受控浏览器已关闭');
    await render();
    return;
  }
  if (act === 'brow-done') {
    const pf = t.dataset.p || 'boss';
    const r = await postSafe('/api/platform-login/report', { platform: pf, ok: true });
    if (!r.ok) { toast(r.error); return; }
    try { S.rt = await api.get('/api/runtime'); S.browser = await api.get('/api/browser/status'); } catch (e) { /* 忽略 */ }
    toast((pf === '58' ? '58招聘' : 'BOSS直聘') + ' 已记为「已登录」，组件状态已刷新');
    await render();
    return;
  }
  if (act === 'set-pos-bulk') {
    S.setOpen = false;
    candState.posArm = true;
    location.hash = '#/positions';
    toast(t.dataset.what === 'delete' ? '在列表里勾要删的岗位，勾完用上方的「批量删除」' : '在列表里勾要停招的岗位，勾完用上方的「批量停招」', 'warn');
    await render({ keepCand: true });
    return;
  }
  if (act === 'plat-cap-read') {
    // §81 Y1：这里做的不是「凭空读平台」，而是把采集器最近一次报上来的额度重新取一遍
    const key = t.dataset.p || 'boss';
    const label = key === '58' ? '58' : 'BOSS';
    S.boot.settings = await api.get('/api/settings');
    const pc = ((S.boot.settings || {}).platCaps || {})[key] || {};
    toast(pc.known && pc.greet != null
      ? '读到 ' + label + ' 额度 ' + pc.greet + ' 个' + (pc.ageText ? '（采集器 ' + pc.ageText + '前报的）' : '')
      : '还是没有：平台额度要采集器去后台读一次再报上来；本机没有平台登录态，自己读不到');
    await render({ keepCand: true });
    return;
  }
  if (act === 'set-goto-wx') { S.setOpen = false; location.hash = '#/chat-settings'; return; }
  if (act === 'set-goto-work') {
    // §81 Y2：直接落到「聊天设置 → 微信设置」里跟进计划那一行并展开，不用再点一次
    S.setOpen = false;
    setExpand.follow = true;
    location.hash = '#/chat-settings';
    await render({ keepCand: true });
    toast('工作时段在「跟进计划」这一行里，已经替你展开了');
    return;
  }
  if (act === 'save-set') {
    const num = (id, dft) => { const v = parseInt(((document.getElementById(id) || {}).value || ''), 10); return Number.isFinite(v) ? v : dft; };
    // 注意：设置是 PUT（postSafe 走的是 POST，之前这里静默 404 了）
    await api.put('/api/settings', { caps: {
      bossGreetPerDay: num('set-boss', 100),
      // #46：58 的每日招呼额度和 BOSS 分开存（与原版两行一致），原来这里只存 BOSS 会把 58 的值冲掉
      wgGreetPerDay: num('set-wg', 100),
      callPerDay: num('set-call', 30),
      // 微信额度这一栏不再混在「每天最多用多少」里（原版把它单开成微信设置页），存回原值免得被覆盖成默认
      wechatPerDay: Number((S.boot.settings.caps || {}).wechatPerDay || 20),
    } });
    S.boot.settings = await api.get('/api/settings');
    toast('额度存下来了，下一轮就按新的来');
    await render();
    return;
  }

  if (act === 'save-profile') {
    const g = (id) => (document.getElementById(id) || {}).value || '';
    let r;
    try {
      const body = await api.put('/api/profile', {
        displayName: g('pf-displayName'),
        company: g('pf-company'),
        wechatSlot: g('pf-wechatSlot'),
        persona: { name: g('pf-name'), tone: g('pf-tone'), address: g('pf-address'), intro: g('pf-intro') },
      });
      r = { ok: true, data: body };
    } catch (e) {
      toast(String(e && e.message || e), 'warn');
      return;
    }
    S.profile = r.data;
    S.boot.user = r.data.user;
    S.boot.settings.persona = r.data.persona;
    toast('保存了');
    await render();
    return;
  }
  if (t.dataset.menu === 'display') { S.settingsTab = 'display'; S.userMenu = false; return; }
  if (act === 'set-expand') {
    const k = String(t.dataset.k || '');
    setExpand[k] = !setExpand[k];
    if (k === 'add' && setExpand[k] && !candState.wechat.chan) { try { candState.wechat.chan = await api.get('/api/wechat/channel'); } catch (e) {} }
    await render({ keepCand: true });
    return;
  }
  if (act === 'wx-cur-pin') {
    const id = String(candState.wxCur || '');
    if (!id) { toast('先在下拉里挑一条号', 'warn'); return; }
    await savePref({ wxCur: id });
    await applyPrefs();
    await render({ keepCand: true });
    toast('记住了：下次打开「当前微信」落这条号');
    return;
  }
  if (act === 'kn-goto') {
    kn.tab = String(t.dataset.v || 'home');
    kn.q = ''; kn.libId = ''; kn.posId = ''; kn.posTitle = '';
    location.hash = '#/knowledge';
    return;
  }
  if (t.dataset.stab) {
    const leg = String(t.dataset.stab || '');
    if (leg === 'persona' || leg === 'script') setExpand.ai = true;
    else if (leg === 'display') setExpand.look = true;
    else if (leg === 'prefs') setExpand.prefs = true;
    else if (leg === 'wxchan' || leg === 'caps') setExpand.add = true;
    else if (leg === 'work' || leg === 'auto') setExpand.follow = true;
    await render();
    return;
  }

  /* 推进阶段 / 标流失 */
  if (act === 'stage-save') {
    const id = t.dataset.cand || (S.candDetail && S.candDetail.id);
    const next = (document.getElementById('stage-next') || {}).value || '';
    const reason = (document.getElementById('stage-reason') || {}).value || '';
    if (!next) return;
    const r = await postSafe('/api/candidates/' + id + '/stage', { stage: next, reason });
    if (!r.ok) { toast(r.error); return; }
    S.candDetail = r.data.candidate;
    candState.candidates = null;
    candState.timeline = null;
    await loadCandidates();
    S.boot = await api.get('/api/bootstrap');
    toast(reason ? `已标记为「${next}」，原因：${reason}` : `已推进到「${next}」`);
    await render({ keepCand: true });
    return;
  }

  /* 简历预览 */
  if (act === 'open-resume') {
    const id = t.dataset.cand || (S.candDetail && S.candDetail.id);
    const cand = S.candDetail && S.candDetail.id === id ? S.candDetail : await api.get('/api/candidates/' + id);
    if (!cand.resume) { toast('这个人还没上传附件简历'); return; }
    kn.resume = { candidateId: id, resume: cand.resume, z: 1.25, page: 1 };
    await render({ keepCand: true });
    return;
  }
  if (act === 'close-resume') { kn.resume = null; await render({ keepCand: true }); return; }
  if (act === 'pdf-in') { pdfZoom(1); return; }
  if (act === 'pdf-out') { pdfZoom(-1); return; }

  /* 知识库 */
  if (t.dataset.knTab) { kn.tab = t.dataset.knTab; kn.q = ''; kn.district = ''; await render(); return; }
  if (act === 'kn-new') {
    kn.modal = t.dataset.kind === 'qa'
      ? { kind: 'qa', draft: { q: '', a: '', source: '手工添加 · ' + (S.boot.user.name || ''), enabled: true } }
      : { kind: 'site', draft: { name: '', group: kn.group || '', district: '', city: '深圳', address: '', interviewAddr: '', owner: '', phone: '', headcount: 0, salary: '', shift: '', age: '', dorm: '', note: '', hiring: true, posIds: [] } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-group') {
    kn.group = t.dataset.g || '';
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-new-group') {
    // 用弹窗建组，不用浏览器 prompt（无头/WebView 里 prompt 会卡住交互）
    kn.modal = { kind: 'group', draft: { name: '', customer: '', note: '', posIds: [] } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-group-edit') {
    const g = knGroupOf(t.dataset.g);
    if (!g) return;
    kn.modal = { kind: 'group', draft: { id: g.id, name: g.name, customer: g.customer || '', note: g.note || '', posIds: [...(g.posIds || [])] } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-gpos-toggle') {
    const d = kn.modal && kn.modal.draft;
    if (!d) return;
    d.posIds = d.posIds || [];
    const pid = t.dataset.pid;
    const i = d.posIds.indexOf(pid);
    if (i >= 0) d.posIds.splice(i, 1); else d.posIds.push(pid);
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-group-save') { await knSaveGroup(); return; }
  if (act === 'kn-group-del') { await knDeleteGroup(t.dataset.id); return; }
  if (act === 'kn-fix-unbound') {
    const s = knSitesAll().find(knSiteUnbound);
    if (!s) { toast('所有地点都绑好岗位了'); return; }
    kn.modal = { kind: 'site', draft: { ...s } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-confirm-all') {
    const r = await postSafe('/api/knowledge/sites/confirm-all', {});
    if (!r.ok) { toast(r.error || '确认失败'); return; }
    kn.data = await api.get('/api/knowledge');
    await render({ keepCand: true });
    toast(`今日已确认 ${(r.data && r.data.count) || knSitesAll().length} 个地点`);
    return;
  }
  if (act === 'kn-pos-toggle') {
    const d = knCollectSite();
    if (!d) return;
    d.posIds = d.posIds || [];
    const pid = t.dataset.pid;
    const i = d.posIds.indexOf(pid);
    if (i >= 0) d.posIds.splice(i, 1); else d.posIds.push(pid);
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-edit') {
    const kind = t.dataset.kind;
    const id = t.dataset.id;
    const src = kind === 'site'
      ? ((kn.data && kn.data.sites) || []).find((x) => x.id === id)
      : ((kn.data && kn.data.qa) || []).find((x) => x.id === id);
    if (!src) return;
    kn.modal = { kind, draft: { ...src } };
    await render({ keepCand: true });
    return;
  }
  // 缺口 → 补成问答：把问题预填进编辑器，人只需要写答案
  if (act === 'kn-gap-answer') {
    const key = t.dataset.key;
    const g = knGaps().find((x) => x.key === key);
    if (!g) return;
    kn.modal = { kind: 'qa', draft: { q: g.question, a: '', source: '补自知识缺口 · ' + (S.boot.user.name || ''), enabled: true, layer: 'mine', positionId: t.dataset.pid || g.pid || '' } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-gap-dismiss') {
    const key = t.dataset.key;
    const r = await api.post('/api/knowledge/gaps', { key, action: 'dismiss' });
    if (!r || r.ok === false) { toast('这条没关掉，再试一次', 'warn'); return; }
    kn.data = await api.get('/api/knowledge');
    toast('这条先忽略，不再列出来');
    await render({ keepCand: true });
    return;
  }
  // 缺口 → 去试聊：把这个问题丢给助手真的问一遍，看它现在怎么答。
  // 原版这三选一的意义在这：试完才知道该补答案，还是该改岗位资料。
  if (act === 'kn-gap-try') {
    const q = String(t.dataset.q || '');
    kn.modal = null;
    if (location.hash !== '#/assistant') { location.hash = '#/assistant'; }
    await new Promise((r) => setTimeout(r, 420));
    const i = document.getElementById('asst-input');
    if (!i) { toast('助手页没打开，再点一次', 'warn'); return; }
    i.value = q;
    i.focus();
    await sendAssistant();
    return;
  }
  // 岗位沉淀 → 看这个岗位的问答：把岗位名当搜索词，切回问答知识
  if (act === 'kn-sed-qa') {
    kn.tab = 'pos';
    kn.q = '';
    kn.libId = '';
    kn.posId = String(t.dataset.id || '');
    kn.posTitle = String(t.dataset.title || '');
    await render({ keepCand: true });
    return;
  }
  /* 知识库按「库」组织（§57）：左栏导航、库、岗位沉淀、新建/改名库 */
  if (act === 'kn-view') {
    kn.tab = String(t.dataset.v || 'home');
    kn.q = '';
    kn.libId = '';
    kn.posId = '';
    kn.posTitle = '';
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-lib') {
    kn.tab = 'lib';
    kn.libId = String(t.dataset.id || '');
    kn.q = '';
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-pos') {
    kn.tab = 'pos';
    kn.posId = String(t.dataset.id || '');
    kn.posTitle = String(t.dataset.title || '');
    kn.q = '';
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-sed-toggle') { kn.sedOpen = !kn.sedOpen; await render({ keepCand: true }); return; }
  if (act === 'kn-lib-new') {
    kn.modal = { kind: 'lib', draft: { name: '', layer: String(t.dataset.layer || 'mine') } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-lib-rename') {
    kn.modal = { kind: 'lib', draft: { id: String(t.dataset.id || ''), name: String(t.dataset.name || ''), layer: '' } };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-lib-save') {
    const d = (kn.modal && kn.modal.draft) || {};
    const el = document.getElementById('kn-lib-name');
    const name = (el ? el.value : d.name || '').trim();
    if (!name) { toast('库名不能是空的'); return; }
    const r = await postSafe('/api/knowledge/lib/save', { id: d.id || '', name, layer: d.layer || 'mine' });
    if (!r.ok) { toast((r.data && r.data.error) || '没存上'); return; }
    kn.data = await api.get('/api/knowledge');
    kn.modal = null;
    kn.tab = 'lib';
    kn.libId = (r.data && r.data.lib && r.data.lib.id) || '';
    kn.q = '';
    await render({ keepCand: true });
    toast(d.id ? '库名改好了' : '库建好了');
    return;
  }
  if (act === 'kn-pos-clear') { kn.posId = ''; kn.posTitle = ''; await render({ keepCand: true }); return; }
  if (act === 'kn-close') { kn.modal = null; await render({ keepCand: true }); return; }
  if (act === 'kn-hiring') { const d = knCollectSite(); if (d) { d.hiring = d.hiring === false; await render({ keepCand: true }); } return; }
  if (act === 'kn-enabled') { const d = knCollectQa(); if (d) { d.enabled = d.enabled === false; await render({ keepCand: true }); } return; }
  if (act === 'kn-save-site') { await knSaveSite(); return; }
  if (act === 'kn-save-qa') { await knSaveQa(); return; }
  if (act === 'kn-del') { await knDelete(t.dataset.kind, t.dataset.id); return; }
  if (act === 'kn-toggle') {
    const r = await api.post('/api/knowledge/qa/toggle', { id: t.dataset.id });
    if (kn.data && kn.data.qa) {
      const it = kn.data.qa.find((x) => x.id === t.dataset.id);
      if (it) it.enabled = r.item.enabled;
      kn.data.stats = await (await api.get('/api/knowledge')).stats;
    }
    await render({ keepCand: true });
    toast(r.item.enabled ? 'AI 会引用这条' : 'AI 跳过这条');
    return;
  }
  if (act === 'kn-skip-unused') {
    const n = knUnusedCount();
    if (!n) { toast('没有可跳过的条目'); return; }
    if (!kn.skipConfirm) {
      kn.skipConfirm = true;
      await render({ keepCand: true });
      toast(`再点一次确认：把这 ${n} 条转成「AI 跳过」（不删除，可单条恢复）`);
      return;
    }
    kn.skipConfirm = false;
    const r = await api.post('/api/knowledge/qa/skip-unused', {});
    if (!r.ok) { toast(r.error || '操作失败'); return; }
    kn.data = null;
    kn.hl = '';
    await render({ keepCand: true });
    toast(`已跳过 ${r.data.count} 条没用过的，需要时点条目上的「恢复引用」`);
    return;
  }
  if (act === 'kn-skip-cancel') {
    kn.skipConfirm = false;
    await render({ keepCand: true });
    return;
  }
  if (act === 'qa-hits') {
    const st = host.posQa;
    const i = Number(t.dataset.i || 0);
    const it = st && Array.isArray(st.list) ? st.list[i] : null;
    if (!st || !it || !it.hits) return;
    kn.modal = { kind: 'hits', q: it.q, hitKind: 'position', hitId: '', hitPid: st.id, loading: true, items: [], keep: 0, archived: 0 };
    await render({ keepCand: true });
    const r = await api.get(`/api/knowledge/hits?kind=position&pid=${encodeURIComponent(st.id)}&q=${encodeURIComponent(it.q)}`);
    const items = r && Array.isArray(r.items) ? r.items : ((r && r.data && r.data.items) || []);
    kn.modal = { kind: 'hits', q: it.q, hitKind: 'position', hitId: '', hitPid: st.id, loading: false, items, keep: (r && r.keep) || 0, archived: (r && r.archived) || 0 };
    await render({ keepCand: true });
    return;
  }
  if (act === 'arch-open') {
    const cand = t.dataset.cand || '';
    const forKind = t.dataset.kind === 'followups' ? 'followups' : 'messages';
    const who = (S.detail && S.detail.name) || (S.boot && ((S.boot.queue || []).find((x) => x.candidateId === cand) || {}).name) || '';
    kn.modal = { kind: 'archive', loading: true, items: [], forKind, candidateId: cand, name: who, total: 0, months: [] };
    await render({ keepCand: true });
    try {
      const r = await api.get(`/api/archive?candidateId=${encodeURIComponent(cand)}&kind=${forKind}&limit=80`);
      kn.modal = { ...kn.modal, loading: false, items: (r && r.items) || [], total: (r && r.total) || 0, months: (r && r.months) || [] };
    } catch {
      kn.modal = { ...kn.modal, loading: false, items: [], total: 0 };
    }
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-hits') {
    const kind = t.dataset.kind || 'knowledge';
    const id = t.dataset.id || '';
    const q = t.dataset.q || '';
    kn.modal = { kind: 'hits', q, hitKind: kind, hitId: id, hitPid: '', loading: true, items: [], keep: 0, archived: 0 };
    await render({ keepCand: true });
    const r = await api.get(`/api/knowledge/hits?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}&q=${encodeURIComponent(q)}`);
    const items = r && Array.isArray(r.items) ? r.items : ((r && r.data && r.data.items) || []);
    kn.modal = { kind: 'hits', q, hitKind: kind, hitId: id, hitPid: '', loading: false, items, keep: (r && r.keep) || 0, archived: (r && r.archived) || 0 };
    await render({ keepCand: true });
    return;
  }
  if (act === 'brief-cand') {
    const id = t.dataset.id;
    if (!id) return;
    S.memberCard = null; // 从「没动手」名单点进去时，先收起名单再开详情
    S.followCard = null; // 「在跟」名单同理：同层弹窗，后画的会盖住详情
    S.lostReasonCard = null; // 「流失原因」名单同理
    try {
      S.candDetail = await api.get('/api/candidates/' + id);
    } catch (e) {
      // 名单是从历史流水里读的，那个人可能已经被删了——说清楚，不要点了没反应
      toast('这个候选人已经不在了（可能已被删）');
      return;
    }
    await render({ keepCand: true });
    return;
  }
  if (act === 'hit-cand') {
    const id = t.dataset.id;
    kn.modal = null;
    if (!id) { await render({ keepCand: true }); return; }
    S.candDetail = await api.get('/api/candidates/' + id);
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-import') {
    kn.modal = { kind: 'import', tab: kn.tab === 'sites' ? 'sites' : 'qa', text: '', rows: [], parsed: [] };
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-import-tab') {
    knCollectParsed();
    kn.modal.tab = t.dataset.tab;
    kn.modal.rows = [];
    kn.modal.parsed = [];
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-parse') {
    const el = document.getElementById('kn-text');
    const text = el ? el.value : '';
    if (!text.trim()) { toast('先把资料粘进来'); return; }
    kn.modal.text = text;
    if (kn.modal.tab === 'qa') {
      const r = await api.post('/api/knowledge/parse', { text });
      kn.modal.parsed = r.items || [];
      if (!kn.modal.parsed.length) toast(r.empty || '原文中暂无可提取的知识条目');
    } else {
      const r = await api.post('/api/knowledge/import-sites', { text, confirm: false });
      kn.modal.rows = r.rows || [];
      if (!kn.modal.rows.length) toast('没解析出站点，检查一下是不是复制成了表格');
    }
    await render({ keepCand: true });
    return;
  }
  if (act === 'kn-commit') {
    knCollectParsed();
    const items = (kn.modal.parsed || []).filter((_, i) => {
      const cb = document.querySelector(`[data-pick="${i}"]`);
      return !cb || cb.checked;
    });
    if (!items.length) { toast('没有勾选任何条目'); return; }
    for (const it of items) await api.post('/api/knowledge/qa', { item: { ...it, enabled: true } });
    kn.data = await api.get('/api/knowledge');
    kn.tab = 'qa';
    kn.modal = null;
    await render({ keepCand: true });
    toast(`已入库 ${items.length} 条`);
    return;
  }
  if (act === 'kn-commit-sites') {
    const el = document.getElementById('kn-text');
    const text = el ? el.value : (kn.modal.text || '');
    const r = await api.post('/api/knowledge/import-sites', { text, confirm: true });
    kn.data = await api.get('/api/knowledge');
    kn.tab = 'sites';
    kn.modal = null;
    await render({ keepCand: true });
    toast(`已导入 ${r.rows.length} 个站点${r.skipped ? `，跳过 ${r.skipped} 行` : ''}`);
    return;
  }

  /* 托管 / 一键开启 / 模板 */
  if (act === 'groups-demo-on' || (act === 'group-register' && !t.closest('form'))) {
    const r = await postSafe('/api/bluetalk-groups/demo', { on: true });
    if (!r.ok) { toast(r.error || '开启失败', 'warn'); return; }
    S.bluetalk = r.data || r;
    toast(act === 'group-register' ? '已开启演示，可选择或新建报备群' : '已开启群运营本机演示台账');
    await render();
    return;
  }
  if (act === 'groups-demo-off') {
    const r = await postSafe('/api/bluetalk-groups/demo', { on: false });
    if (!r.ok) { toast(r.error || '关闭失败', 'warn'); return; }
    S.bluetalk = r.data;
    toast('已关闭演示台账');
    await render();
    return;
  }
  if (act === 'groups-refresh') {
    candState.groupsLoading = true;
    await render();
    try {
      S.bluetalk = await api.get('/api/bluetalk-groups/');
      toast('群列表已刷新 · 正在刷新任务和记录完成');
    } catch (err) { toast(err.message || '刷新失败', 'warn'); }
    finally { candState.groupsLoading = false; await render(); }
    return;
  }
  if (act === 'group-open') {
    const id = t.dataset.id;
    const g = ((S.bluetalk && S.bluetalk.groups) || []).find((x) => x.id === id) || { id };
    let detail = { list: [], tasks: [], config: null };
    try { detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/history'); }
    catch (e) { /* empty */ }
    try { if (!S.wxAccounts) S.wxAccounts = await api.get('/api/wx-accounts'); } catch (_) {}
    candState.groupSel = {
      open: true, group: g,
      history: detail.list || [],
      tasks: detail.tasks || [],
      config: detail.config || null,
    };
    await render();
    return;
  }
  if (act === 'group-close') { candState.groupSel = null; candState.groupReportBusy = false; await render(); return; }
  if (act === 'group-toggle-post') { candState.groupPostOpen = !(candState.groupPostOpen !== false); await render(); return; }
  if (act === 'group-toggle-addr') { candState.groupAddrOpen = !(candState.groupAddrOpen !== false); await render(); return; }
  if (act === 'group-view-msg') {
    toast('查看消息：本机仅示意排版，实际内容以生成的岗位卡片为准（不真发）');
    return;
  }
  if (act === 'group-view-help') {
    toast('查看说明：同一岗几天内不重播；目录暂不可用时用本页接话规则。想了解细节的直接私聊我。');
    return;
  }
  if (act === 'group-clear-stale-link') {
    if (candState.groupSel && candState.groupSel.config) {
      candState.groupSel.config.postTitle = '';
      candState.groupSel.config.siteAddr = '';
    }
    toast('已移除失效关联');
    await render();
    return;
  }
  if (act === 'group-delete') {
    const id = t.dataset.id;
    const g = ((S.bluetalk && S.bluetalk.groups) || []).find((x) => x.id === id);
    const hosted = g && g.kind === 'hosted';
    if (!confirm(hosted
      ? '移出托管「' + (g.name || '') + '」？移出后机器人不再看这个群，也不再群播；群播配置一并删除（本机）。'
      : '移除该演示群？历史与报备配置一并清掉（本机）。')) return;
    try {
      const data = await api.req('DELETE', '/api/bluetalk-groups/demo/' + encodeURIComponent(id));
      toast(hosted ? '已移出托管，机器人不再看这个群' : '已移除演示群');
      if (candState.groupSel && candState.groupSel.group && candState.groupSel.group.id === id) candState.groupSel = null;
      S.bluetalk = data.groups ? data : await api.get('/api/bluetalk-groups/');
      await render();
    } catch (err) { toast(err.message || '移除失败', 'warn'); }
    return;
  }
  if (act === 'group-broadcast') {
    const id = t.dataset.id;
    const r = await postSafe('/api/bluetalk-groups/demo/' + encodeURIComponent(id) + '/broadcast', {
      text: '【演示群播】本机记账，不接真实微信。避免同一批人收到一模一样的消息被平台判成群发。',
    });
    if (!r.ok) { toast(r.error || '播发失败', 'warn'); return; }
    toast(`已发一张岗位卡 · 演示播发已记账 · ${r.data.job_number || ''}`);
    S.bluetalk = await api.get('/api/bluetalk-groups/');
    await render();
    return;
  }
  if (act === 'group-schedule') {
    const id = t.dataset.id;
    const g = ((S.bluetalk && S.bluetalk.groups) || []).find((x) => x.id === id) || { id };
    candState.groupSched = { open: true, group: g, cron: '每天 10:00', intervalMin: 60, text: '【定时群播】本机记账，避免同一批人收到一模一样的消息被平台判成群发。' };
    await render();
    return;
  }
  if (act === 'group-sched-close') { candState.groupSched = null; await render(); return; }
  if (act === 'group-method-del') {
    const gid = t.dataset.gid;
    const mid = t.dataset.mid;
    if (!confirm('删除此方式并取消其剩余任务？\n删除此配置并取消全部剩余任务？（本机演示只删报备方式台账）')) return;
    try {
      const r = await api.patch('/api/b/wx-report/groups/' + encodeURIComponent(gid) + '/configs', {
        saveKind: 'delete-method', methodId: mid,
      });
      if (!r || !r.config) { toast('后端尚未支持群报备配置，请更新后重试', 'warn'); return; }
      toast('已删除报备方式');
      if (candState.groupSel) {
        candState.groupSel.config = r.config || candState.groupSel.config;
        const detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(gid) + '/history');
        candState.groupSel.history = detail.list || candState.groupSel.history;
        candState.groupSel.tasks = detail.tasks || candState.groupSel.tasks;
      }
      await render();
    } catch (err) { toast((err.message ? ('删除失败：' + err.message) : '删除失败：操作失败，请重试'), 'warn'); }
    return;
  }
  if (act === 'group-task-pause') {
    const id = t.dataset.id;
    const paused = t.dataset.paused === '1';
    try {
      const data = await api.patch('/api/b/wx-report/tasks/' + encodeURIComponent(id), { paused });
      toast(paused ? '定时群播已关' : '已恢复定时群播');
      if (candState.groupSel) {
        candState.groupSel.tasks = data.tasks || [];
        candState.groupSel.history = data.history || candState.groupSel.history;
      }
      await render();
    } catch (err) { toast(err.message || '操作失败', 'warn'); }
    return;
  }
  if (act === 'group-task-cancel') {
    const id = t.dataset.id;
    if (!confirm('取消此任务的全部剩余轮次？本机演示只删台账。')) return;
    try {
      const data = await api.req('DELETE', '/api/b/wx-report/tasks/' + encodeURIComponent(id));
      toast('已取消此任务的全部剩余轮次');
      if (candState.groupSel) {
        candState.groupSel.tasks = data.tasks || [];
        candState.groupSel.history = data.history || candState.groupSel.history;
      }
      S.bluetalk = await api.get('/api/bluetalk-groups/');
      await render();
    } catch (err) { toast(err.message || '取消失败', 'warn'); }
    return;
  }
  if (act === 'group-report-task') {
    const id = t.dataset.id;
    location.hash = '#/groups';
    const g = ((S.bluetalk && S.bluetalk.groups) || []).find((x) => x.id === id) || { id };
    const detail = await api.get('/api/b/wx-report/groups/' + encodeURIComponent(id) + '/history').catch(() => ({ list: [], tasks: [], config: null }));
    candState.groupSel = { open: true, group: g, history: detail.list || [], tasks: detail.tasks || [], config: detail.config || null };
    await render();
    return;
  }
  if (act === 'one-click-go') {
    if (!host.data) host.data = await api.get('/api/hosting');
    const openable = ((host.data && host.data.positions) || []).filter((p) => !p.paused && !p.hosted).map((p) => p.id);
    const leftN = Math.max(0, (host.data.cap || 5) - (host.data.used || 0));
    const fromPos = (typeof posSel !== 'undefined' && posSel && posSel.size)
      ? openable.filter((id) => posSel.has(id)).slice(0, leftN) : [];
    host.oc = {
      open: true,
      picked: fromPos.length ? fromPos : openable.slice(0, leftN),
      mode: 'smart',
      greetPerDay: 30,
      checks: [],
      pre: null,
      checking: true,
    };
    await render();
    await ocPreflight();
    if (host.oc) host.oc.checking = false;
    await render();
    return;
  }
  if (act === 'oc-close') { host.oc = null; await render(); return; }
  if (act === 'oc-all') {
    if (!host.oc || !host.data) return;
    const leftN = Math.max(0, (host.data.cap || 5) - (host.data.used || 0));
    const openable = ((host.data.positions || [])).filter((p) => !p.paused && !p.hosted).map((p) => p.id);
    const mode = t.dataset.mode;
    if (mode === 'none') host.oc.picked = [];
    else if (mode === 'pos' && typeof posSel !== 'undefined' && posSel) {
      host.oc.picked = openable.filter((id) => posSel.has(id)).slice(0, leftN);
    } else {
      host.oc.picked = openable.slice(0, leftN);
    }
    await ocPreflight();
    await render();
    return;
  }
  if (act === 'oc-go') {
    const o = host.oc;
    if (!o || !o.picked.length) { toast('先选要开的岗位'); return; }
    const el = document.getElementById('oc-greet');
    const greet = el ? Number(el.value) || 30 : o.greetPerDay;
    const r = await postSafe('/api/one-click/enable', { ids: o.picked, mode: o.mode, greetPerDay: greet });
    if (!r.ok) { toast(r.error || '开启失败', 'warn'); return; }
    host.oc = null;
    host.data = r.data.hosting;
    host.result = await api.get('/api/one-click');
    const rec = r.data.record || {};
    toast(`开了 ${(rec.opened || []).length} 个${(rec.skipped || []).length ? `，跳过 ${rec.skipped.length} 个` : ''}`);
    location.hash = '#/one-click';
    await render();
    return;
  }
  if (act === 'host-panel') {
    if (!host.data) host.data = await api.get('/api/hosting');
    try {
      if (!candState.runtime) candState.runtime = await api.get('/api/runtime');
      S.nightGate = candState.runtime.nightGate || null;
    } catch (e) { S.nightGate = null; }
    host.panel = { open: true, search: '', filter: 'all', sel: new Set() };
    await render();
    return;
  }
  if (act === 'host-panel-close') { host.panel = null; await render(); return; }
  // ---- 批量操作 ----
  if (act === 'cand-all') {
    const on = e.target.checked;
    candSel = new Set(on ? (candState.list || []).map((c) => c.id) : []);
    S.bulkArm = 0;
    await render();
    return;
  }
  if (act === 'bulk-clear') { candSel = new Set(); S.bulkArm = 0; await render(); return; }
  if (act === 'bulk-stage-apply') {
    const stage = (document.getElementById('bulk-stage') || {}).value;
    const reason = (document.getElementById('bulk-reason') || {}).value;
    if (!candSel.size) return;
    const res = await postSafe('/api/candidates/bulk', { ids: [...candSel], op: 'stage', stage, lostReason: reason });
    if (!res.ok) { toast(res.error || '没改成', 'warn'); return; }
    const r = res.data;
    toast(`已把 ${r.affected} 人改成「${stage}」${r.skipped ? `，${r.skipped} 人已不在库里` : ''}`, 'ok');
    candSel = new Set();
    S.boot = await api.get('/api/bootstrap');
    // keepCand 会跳过 loadCandidates（保留弹窗用），所以列表要自己重取一次，
    // 否则 rows 还是旧的那批，改完阶段看着像没生效
    await loadCandidates();
    await render({ keepCand: true });
    return;
  }
  if (act === 'bulk-delete') {
    if (!candSel.size) return;
    if (!S.bulkArm || Date.now() - S.bulkArm > 5000) {
      S.bulkArm = Date.now();
      await render();
      toast('再点一次就真的删掉（连聊天和跟进记录一起）', 'warn');
      return;
    }
    const res = await postSafe('/api/candidates/bulk', { ids: [...candSel], op: 'delete' });
    S.bulkArm = 0;
    if (!res.ok) { toast(res.error || '没删掉', 'warn'); return; }
    const r = res.data;
    toast(`已删除 ${r.affected} 人`, 'ok');
    candSel = new Set();
    S.boot = await api.get('/api/bootstrap');
    // keepCand 会跳过 loadCandidates（保留弹窗用），所以列表要自己重取一次，
    // 否则 rows 还是旧的那批，改完阶段看着像没生效
    await loadCandidates();
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-bulk-clear') { posSel = new Set(); S.posArm = 0; await render(); return; }
  if (act === 'pos-bulk-pause' || act === 'pos-bulk-resume') {
    if (!posSel.size) return;
    const op = act === 'pos-bulk-pause' ? 'pause' : 'resume';
    const res = await postSafe('/api/positions/bulk', { ids: [...posSel], op });
    if (!res.ok) { toast(res.error || '没改成', 'warn'); return; }
    const r = res.data;
    toast(`已${op === 'pause' ? '暂停' : '恢复'} ${r.affected} 个岗位`, 'ok');
    posSel = new Set();
    S.boot = await api.get('/api/bootstrap');
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-bulk-delete') {
    if (!posSel.size) return;
    if (!S.posArm || Date.now() - S.posArm > 5000) {
      S.posArm = Date.now();
      await render();
      toast('再点一次就真的删掉这些岗位', 'warn');
      return;
    }
    const res = await postSafe('/api/positions/bulk', { ids: [...posSel], op: 'delete' });
    S.posArm = 0;
    if (!res.ok) { toast(res.error || '没删掉', 'warn'); posSel = new Set(); await render(); return; }
    const r = res.data;
    toast(`已删除 ${r.affected} 个岗位`, 'ok');
    posSel = new Set();
    S.boot = await api.get('/api/bootstrap');
    await render({ keepCand: true });
    return;
  }

  if (act === 'toggle-workday') {
    const d = Number(t.dataset.day);
    const cur = workdaysOf(S.boot.settings).slice();
    const i = cur.indexOf(d);
    if (i >= 0) {
      if (cur.length === 1) { toast('七天全关掉，托管就永远不跑了', 'warn'); return; }
      cur.splice(i, 1);
    } else cur.push(d);
    cur.sort((a, b) => a - b);
    await api.put('/api/settings', { work: { weekdays: cur } });
    S.boot.settings = await api.get('/api/settings');
    await render();
    return;
  }

  if (act === 'pt-add' || act === 'pt-del' || act === 'sc-save') {
    const pid = t.dataset.id || (candState.posDetail && candState.posDetail.id);
    const cur = (candState.posDetail && candState.posDetail.points) || [];
    let points = cur.slice();
    if (act === 'pt-add') {
      const inp = $('#pt-new');
      const text = (inp && inp.value || '').trim();
      if (!text) { toast('先写一句再点加一条', 'warn'); return; }
      if (points.some((x) => x.text === text)) { toast('这条已经有了', 'warn'); return; }
      points.push({ text, asked: false, used: 0 });
      if (inp) inp.value = '';
    } else if (act === 'pt-del') {
      points.splice(Number(t.dataset.i) || 0, 1);
    }
    const screen = {
      ageMin: Number(($('#sc-min') || {}).value) || 18,
      ageMax: Number(($('#sc-max') || {}).value) || 45,
      gender: ($('#sc-gender') || {}).value || '不限',
    };
    const r = await postSafe(`/api/positions/${encodeURIComponent(pid)}/hunt`, { screen, points });
    if (!r.ok) { toast(r.error || '保存失败', 'warn'); return; }
    candState.posDetail = await api.get('/api/positions/' + pid);
    await render({ keepCand: true });
    toast(act === 'pt-add' ? '加好了，招呼里会挑没讲过的先说' : act === 'pt-del' ? '删掉了' : '保存好了', 'ok');
    return;
  }

  // 岗位级招人计划（§21）：模式 / 开项 / 额度 / 保存。所有入口都走同一个接口，
  // 存完把托管那份和详情一起拉回来，界面上的「今日额度」「一键开关」立刻跟着变。
  if (act === 'hunt-mode' || act === 'hunt-kv' || act === 'hunt-quota' || act === 'hunt-save') {
    const p = candState.posDetail;
    if (!p) return;
    const cfg = posHuntCfg(p);
    const patch = {};
    let screen = null;
    if (act === 'hunt-mode') patch.mode = t.dataset.v === 'custom' ? 'custom' : 'smart';
    else if (act === 'hunt-kv') patch[t.dataset.k] = !cfg[t.dataset.k];
    else if (act === 'hunt-quota') patch.quota = Math.min(60, Math.max(1, cfg.quota + Number(t.dataset.d || 0)));
    else {
      patch.greeting = (($('#hunt-greeting') || {}).value || '').trim();
      patch.wechatGuide = (($('#hunt-guide') || {}).value || '').trim();
      const ageVal = (id) => { const v = ($(id) || {}).value; return v === undefined || v === '不限' || v === '' ? null : Number(v); };
      screen = {
        ageMin: ageVal('#sc-age-min'),
        ageMax: ageVal('#sc-age-max'),
        gender: ($('#sc-gender') || {}).value || (candState.posDetail.screen || {}).gender || '不限',
      };
      ['eduMin', 'eduMax', 'colleague', 'active'].forEach((k) => {
        const el = $('#hm-' + (k === 'eduMin' ? 'edu-min' : k === 'eduMax' ? 'edu-max' : k));
        if (el) patch[k] = el.value;
      });
    }
    const body = { hunt: patch };
    if (screen) body.screen = screen;
    const r = await postSafe('/api/positions/' + encodeURIComponent(p.id) + '/hunt', body);
    if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
    host.data = await api.get('/api/hosting');
    candState.posDetail = await api.get('/api/positions/' + p.id);
    await render({ keepCand: true });
    if (act === 'hunt-save') toast('计划已保存', 'ok');
    else if (act === 'hunt-quota') toast('每天 ' + patch.quota + ' 个', 'ok');
    return;
  }

  // 更多设置（§22）：折叠 / 其他要求编辑 / 分段一键存 / 下拉存
  if (act === 'hunt-more') { candState.huntMore = !candState.huntMore; savePref({ posHuntMore: !!candState.huntMore }); await render({ keepCand: true }); return; }
  if (act === 'hm-edit') { candState.huntOtherEdit = !candState.huntOtherEdit; await render({ keepCand: true }); return; }
  if (act === 'hm-save') {
    const p = candState.posDetail;
    if (!p) return;
    const text = (($('#hm-other') || {}).value || '').trim();
    const r = await postSafe('/api/positions/' + encodeURIComponent(p.id) + '/hunt', { hunt: { otherReq: text } });
    if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
    candState.huntOtherEdit = false;
    candState.posDetail = await api.get('/api/positions/' + p.id);
    await render({ keepCand: true });
    toast(text ? '其他要求已保存' : '其他要求清空了', 'ok');
    return;
  }
  if (act === 'hunt-set') {
    const p = candState.posDetail;
    if (!p) return;
    const k = t.dataset.k;
    const r = await postSafe('/api/positions/' + encodeURIComponent(p.id) + '/hunt', { hunt: { [k]: t.dataset.v } });
    if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
    candState.posDetail = await api.get('/api/positions/' + p.id);
    await render({ keepCand: true });
    return;
  }

  // 性别（§23）：它属于 screen 不是 hunt，所以单独走一条
  if (act === 'screen-set') {
    const p = candState.posDetail;
    if (!p) return;
    const r = await postSafe('/api/positions/' + encodeURIComponent(p.id) + '/hunt', { screen: { [t.dataset.k]: t.dataset.v } });
    if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
    candState.posDetail = await api.get('/api/positions/' + p.id);
    await render({ keepCand: true });
    return;
  }

  if (act === 'cand-seg') { candState.seg = t.dataset.v || 'all'; savePref({ candSeg: candState.seg }); loadCandidates().then(() => render({ keepCand: true })); return; }
  if (act === 'cand-filter') { candState.filterOpen = !candState.filterOpen; await render({ keepCand: true }); return; }
  if (act === 'cand-has') {
    const k = t.dataset.v;
    const set = new Set(candState.has || []);
    if (t.checked) set.add(k); else set.delete(k);
    candState.has = Array.from(set);
    savePref({ candHas: candState.has });
    loadCandidates().then(() => render({ keepCand: true }));
    return;
  }
  if (act === 'cand-export') { window.open('/api/candidates/export?' + candQueryString(), '_blank'); return; }
  // ===== §83 F：同步简历两步向导（#/resume-sharing）=====
  if (act === 'rs-open') { S.rs = null; location.hash = '#/resume-sharing'; return; }
  if (act === 'rs-back') { S.rs = null; location.hash = '#/candidates'; return; }
  if (act === 'rs-sel-cand') {
    const st = rsState(); const id = t.dataset.id;
    const set = new Set(st.sel);
    if (t.checked) set.add(id); else set.delete(id);
    st.sel = [...set];
    await render();
    return;
  }
  if (act === 'rs-sel-page') {
    const st = rsState(); const rows = rsFiltered();
    const pageRows = rows.slice((st.page - 1) * RS_PAGE_SIZE, st.page * RS_PAGE_SIZE);
    const set = new Set(st.sel);
    if (t.checked) pageRows.forEach((r) => set.add(r.candidateId));
    else pageRows.forEach((r) => set.delete(r.candidateId));
    st.sel = [...set];
    await render();
    return;
  }
  if (act === 'rs-quick') {
    const st = rsState(); const k = t.dataset.k;
    if (k === 'clear') { st.sel = []; await render(); return; }
    const day = localDayStr(new Date(k === 'yesterday' ? Date.now() - 86400000 : Date.now()));
    const set = new Set(st.sel);
    rsFiltered().forEach((r) => { if (r.gotAt && localDayStr(new Date(r.gotAt)) === day) set.add(r.candidateId); });
    st.sel = [...set];
    toast(day === localDayStr(new Date()) ? '已把今天的 ' + (set.size ? '' : '0 ') + '份简历勾上' : '已把昨天那批勾上');
    await render();
    return;
  }
  if (act === 'rs-page') {
    const st = rsState(); const p = Number(t.dataset.p) || 1;
    st.page = Math.max(1, p);
    await render();
    return;
  }
  if (act === 'rs-next') {
    const st = rsState();
    if (!st.sel.length) { toast('先勾至少一份简历', 'warn'); return; }
    st.step = 2; st.empQ = ''; st.f.dept = '';
    await render();
    return;
  }
  if (act === 'rs-prev') { rsState().step = 1; await render(); return; }
  if (act === 'rs-sel-recv') {
    const st = rsState(); const id = t.dataset.id;
    const set = new Set(st.recv);
    if (t.checked) set.add(id); else set.delete(id);
    st.recv = [...set];
    await render();
    return;
  }
  if (act === 'rs-confirm') {
    const st = rsState();
    if (!st.sel.length) { toast('先勾至少一份简历', 'warn'); return; }
    if (!st.recv.length) { toast('先选接收人', 'warn'); return; }
    const r = await api.post('/api/resume-share', { candidateIds: st.sel, receivers: st.recv });
    if (r && r.ok) {
      toast('已生成 ' + r.created + ' 条分享链接，接收人 ' + r.receivers + ' 名（7 天有效）');
      S.rs = null;
      S.rsData = null;
      location.hash = '#/candidates';
    } else {
      toast((r && r.error) || '发送失败，稍后再试', 'warn');
    }
    return;
  }
  if (act === 'copy-phone') { try { await copyText(t.dataset.phone || ''); toast('号码已复制'); } catch { toast('复制失败，手动选一下吧', 'warn'); } return; }
  if (act === 'call-phone') {
    const ph = t.dataset.phone || '';
    if (!ph) { toast('这个候选人还没有号码', 'warn'); return; }
    try { await copyText(ph); toast('号码已复制，可在手机拨号盘中粘贴拨打'); } catch { toast('复制失败，号码：' + ph, 'warn'); }
    return;
  }
  if (act === 'work-close') { setWorkClosed(true); await render(); return; }
  if (act === 'work-reopen') { setWorkClosed(false); await render(); return; }
  if (act === 'pos-pin') {
    const id = t.dataset.id;
    const ids = posPinned();
    const i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    setPosPinned(ids);
    toast(i >= 0 ? '已取消置顶' : '已置顶，排在最前');
    await render();
    return;
  }
  if (act === 'cand-view') {
    candState.view = t.dataset.v === 'timeline' ? 'timeline' : 'list';
    savePref({ candView: candState.view });
    if (candState.view === 'timeline') await loadTimeline();
    await render({ keepCand: true });
    return;
  }
  if (act === 'tl-range') {
    candState.tlRange = t.dataset.r || 'day';
    await loadTimeline();
    await render({ keepCand: true });
    return;
  }
  if (act === 'team-range') {
    const tab = t.getAttribute('data-t') || 'overview';
    const r = t.getAttribute('data-r') || 'day';
    if (tab === 'efficiency') {
      if ((candState.teamEffRange || 'day') !== r) { candState.teamEffRange = r; candState.teamPage = 1; await loadStats('team'); await render({ keepCand: true }); }
    } else if ((candState.teamOvRange || 'day') !== r) {
      candState.teamOvRange = r;
      await loadStats('team');
      await render({ keepCand: true });
    }
    return;
  }

  if (act === 'team-custom') {
    candState.teamCustomOpen = !candState.teamCustomOpen;
    if (candState.teamCustomOpen && !(candState.teamCustom && candState.teamCustom.from)) {
      const to = new Date().toISOString().slice(0, 10);
      const from = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
      candState.teamCustom = { from, to };
    }
    await render({ keepCand: true });
    return;
  }

  if (act === 'team-apply-custom') {
    const f = (document.getElementById('tcf') || {}).value || '';
    const to = (document.getElementById('tct') || {}).value || '';
    if (!f || !to) { toast('起止两天都要选'); return; }
    if (f > to) { toast('起始日期不能晚于结束日期'); return; }
    candState.teamCustom = { from: f, to };
    candState.teamEffRange = 'custom';
    candState.teamCustomOpen = false;
    candState.teamPage = 1;
    await loadStats('team');
    await render({ keepCand: true });
    return;
  }

  if (act === 'team-cancel-custom') { candState.teamCustomOpen = false; await render({ keepCand: true }); return; }

  if (act === 'team-page') {
    candState.teamPage = Math.max(1, (candState.teamPage || 1) + Number(t.getAttribute('data-p') || 0));
    await render({ keepCand: true });
    return;
  }

  if (act === 'team-posts') { candState.teamPosts = !candState.teamPosts; await render({ keepCand: true }); return; }
  if (act === 'team-more') { candState.teamMore = !candState.teamMore; await render({ keepCand: true }); return; }
  if (act === 'team-refresh') { candState.team = null; await loadStats('team'); await render({ keepCand: true }); toast('已刷新'); return; }
  if (act === 'dept-open') { candState.deptOpen = !candState.deptOpen; await render({ keepCand: true }); return; }
  if (act === 'dept-new') {
    const el = document.getElementById('dept-name');
    const pe = document.getElementById('dept-parent');
    const r = await postSafe('/api/departments/save', { name: el ? el.value : '', parentId: pe ? pe.value : '' });
    if (r && r.ok === false) { toast(r.error || '没建成'); return; }
    candState.team = null; await loadStats('team'); await render({ keepCand: true }); toast('部门建好了'); return;
  }
  if (act === 'dept-move') {
    const r = await postSafe('/api/departments/move', { id: t.dataset.id || '', dir: t.dataset.dir || '' });
    if (r && r.ok === false) { toast(r.error || '挪不动'); return; }
    candState.team = null; await loadStats('team'); await render({ keepCand: true }); return;
  }
  if (act === 'dept-del') {
    const r = await postSafe('/api/departments/delete', { id: t.dataset.id || '' });
    if (r && r.ok === false) { toast(r.error || '没删成'); return; }
    candState.team = null; await loadStats('team'); await render({ keepCand: true }); toast('部门删了，成员回到按角色显示'); return;
  }

  if (act === 'team-export') {
    const tab = candState.teamTab || 'overview';
    const eff = tab === 'efficiency';
    const range = eff ? (candState.teamEffRange || 'day') : (candState.teamOvRange || 'day');
    let url = '/api/stats/team/export?range=' + encodeURIComponent(range);
    if (range === 'custom') {
      const c = candState.teamCustom || {};
      url += '&from=' + encodeURIComponent(c.from || '') + '&to=' + encodeURIComponent(c.to || '');
    }
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('服务返回 ' + r.status);
      const blob = await r.blob();
      const cd = r.headers.get('Content-Disposition') || '';
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : '团队数据.csv';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('团队数据已导出：' + name);
    } catch (err) {
      toast('导出失败：' + ((err && err.message) || err));
    }
    return;
  }
  if (act === 'stats-range') {
    const r = t.getAttribute('data-r') || 'day';
    // #31 自选区间：先展开起止输入，选完「应用」才真正查
    if (r === 'custom') {
      if (!(S.statsCustom && S.statsCustom.from)) {
        const to = localDayStr(new Date());
        const from = localDayStr(new Date(Date.now() - 6 * 86400000));
        S.statsCustom = { from, to };
      }
      S.statsRange = 'custom';
      S.statsCustomOpen = true;
      await render({ keepCand: true });
      return;
    }
    if (S.statsRange !== r) {
      S.statsRange = r;
      S.statsCustomOpen = false;
      savePref({ statsRange: S.statsRange });
      candState.personal = null;
      candState.team = null;
      const here = parseHash().name;
      await loadStats(here === 'team' ? 'team' : 'personal');
      await render();
    }
    return;
  }

  if (act === 'stats-apply-custom') {
    const f = (document.getElementById('scf') || {}).value || '';
    const to = (document.getElementById('sct') || {}).value || '';
    if (!f || !to) { toast('起止两天都要选'); return; }
    if (f > to) { toast('起始日期不能晚于结束日期'); return; }
    S.statsCustom = { from: f, to };
    S.statsRange = 'custom';
    S.statsCustomOpen = false;
    candState.personal = null;
    await loadStats('personal');
    await render({ keepCand: true });
    toast('按 ' + f + ' ~ ' + to + ' 算');
    return;
  }

  if (act === 'stats-cancel-custom') {
    S.statsCustomOpen = false;
    S.statsRange = 'day';
    candState.personal = null;
    await loadStats('personal');
    await render({ keepCand: true });
    return;
  }

  if (act === 'stats-tab') {
    const k = t.getAttribute('data-t') || 'output';
    if ((candState.statsTab || 'output') !== k) {
      candState.statsTab = k;
      await savePref({ statsTab: k });
      const pb = document.querySelector('.page-body');
      if (pb) pb.scrollTop = 0;
      await render({ keepCand: true });
    }
    return;
  }

  if (act === 'stats-export') {
    const who = t.getAttribute('data-who') === 'team' ? 'team' : 'personal';
    const url = `/api/stats/${who}/export?range=${encodeURIComponent(S.statsRange || 'day')}`;
    const label = who === 'team' ? '团队' : '个人';
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`服务返回 ${r.status}`);
      const blob = await r.blob();
      // 文件名用服务端 Content-Disposition 里给的中文名
      const cd = r.headers.get('Content-Disposition') || '';
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : `${label}数据.csv`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(`${label}数据已导出：${name}`);
    } catch (err) {
      toast(`导出失败：${(err && err.message) || err}`);
    }
    return;
  }

  if (act === 'hp-filter') { host.panel.filter = t.dataset.f; await render(); return; }
  if (act === 'pos-resume') {
    const id = t.dataset.id;
    const r = await postSafe('/api/positions/' + encodeURIComponent(id) + '/resume-hosting', {});
    if (!r.ok) { toast(r.error || '没接回来，再试一次', 'warn'); return; }
    await reloadPositions();
    await render({ keepCand: true });
    toast('按停招前的配置接回了：额度、回复开关都照旧');
    return;
  }
  if (act === 'pos-resume-no') {
    const id = t.dataset.id;
    const r = await postSafe('/api/positions/' + encodeURIComponent(id) + '/resume-dismiss', {});
    if (!r.ok) { toast(r.error || '没存上', 'warn'); return; }
    await reloadPositions();
    await render({ keepCand: true });
    toast('先不接：留底清掉了，要开就手动开');
    return;
  }
  if (act === 'host-toggle') {
    const id = t.dataset.id;
    const cur = hostPos(id);
    const r = await postSafe('/api/hosting/toggle', { id, on: !(cur && cur.hosted) });
    if (!r.ok) { toast(r.error); return; }
    host.data = r.data.hosting;
    await render();
    toast((cur && cur.hosted) ? '已停下这个岗位的自动招人' : '已打开，到点自动开跑');
    return;
  }
  // §85 #13：一键同步对齐原版交互——点〔一键同步〕先弹确认层（「当前没有进行中的同步任务 / 返回 / 开始同步」），
  // 点「开始同步」才真正执行。岗位管理页与岗位同步页（#/sync）两侧按钮行为一致。
  if (act === 'pos-sync') {
    try {
      const sj = await api.get('/api/positions/sync-jobs');
      S.syncJobs = sj.list || [];
      if (sj.running && sj.running.id) {
        const full = await api.get('/api/positions/sync/' + encodeURIComponent(sj.running.id));
        S.syncJob = full.job || full;
        if (S.syncJob.status === 'running') {
          if (S._syncPoll) clearInterval(S._syncPoll);
          S._syncPoll = setInterval(async () => {
            try {
              const j = await api.get('/api/positions/sync/' + encodeURIComponent(S.syncJob.id));
              S.syncJob = j.job || j;
              await render({ keepCand: true });
              if (S.syncJob.status === 'done' || S.syncJob.status === 'error') {
                clearInterval(S._syncPoll); S._syncPoll = null;
              }
            } catch (e) { /* ignore */ }
          }, 700);
        }
      } else {
        S.syncJob = null;
      }
    } catch (e) { S.syncJobs = []; S.syncJob = null; }
    S.syncModal = true;
    await render();
    return;
  }
  if (act === 'sync-back') {
    if (S._syncPoll) { clearInterval(S._syncPoll); S._syncPoll = null; }
    S.syncModal = false; S.syncJob = null; await render(); return;
  }
  if (act === 'sync-finish') {
    if (S._syncPoll) { clearInterval(S._syncPoll); S._syncPoll = null; }
    const job = S.syncJob;
    S.syncModal = false; S.syncJob = null;
    await reloadPositions();
    S.boot = await api.get('/api/bootstrap');
    const added = (job && job.result && job.result.added) || [];
    const rep = (job && job.result && job.result.republish) || [];
    let msg = added.length ? `同步拉回 ${added.length} 个平台岗位` : '平台上暂无新岗位';
    if (rep.length) msg += `；${rep.length} 个已停招岗位平台上还在招`;
    toast(msg);
    if (rep.length && confirm(`${rep.length} 个岗位在这边停招了，但平台上还在招：\n${rep.slice(0, 8).map((x) => '· ' + x.title).join('\n')}\n\n要不要把它们恢复为「招聘中」？`)) {
      for (const x of rep) await postSafe('/api/positions/' + x.id + '/update', { status: '招聘中' });
      await reloadPositions();
      toast('已恢复 ' + rep.length + ' 个岗位为「招聘中」');
    }
    await render();
    return;
  }
  if (act === 'sync-start') {
    const r = await postSafe('/api/positions/sync', {});
    if (!r.ok) { toast(r.error || '同步失败', 'warn'); return; }
    S.syncJob = r.data.job || { id: r.data.jobId, status: 'running', message: '正在读取…', steps: [] };
    S.syncModal = true;
    await render();
    if (S._syncPoll) clearInterval(S._syncPoll);
    S._syncPoll = setInterval(async () => {
      try {
        if (!S.syncJob || !S.syncJob.id) return;
        const j = await api.get('/api/positions/sync/' + encodeURIComponent(S.syncJob.id));
        S.syncJob = j.job || j;
        await render({ keepCand: true });
        if (S.syncJob.status === 'done' || S.syncJob.status === 'error') {
          clearInterval(S._syncPoll); S._syncPoll = null;
        }
      } catch (e) { /* ignore poll errors */ }
    }, 700);
    return;
  }
  if (act === 'ei-task-tick') {
    const r = await postSafe('/api/external-import/tasks/' + encodeURIComponent(t.dataset.id) + '/tick', {});
    if (!r.ok) { toast(r.error || '操作未确认', 'warn'); return; }
    S.extImport = await api.get('/api/external-import');
    const item = (r.item || (r.data && r.data.item)) || {};
    toast(`演示进度 ${item.done || 0}/${item.total || 0} · 操作未确认，请刷新后核对。`);
    if (candState.eiTask && candState.eiTask.item && candState.eiTask.item.id === t.dataset.id) {
      try { candState.eiTask = await api.get('/api/external-import/tasks/' + encodeURIComponent(t.dataset.id)); } catch (_) {}
    }
    await render();
    return;
  }
  if (act === 'host-all') {
    const on = t.dataset.on === '1';
    const r = await postSafe('/api/hosting/all', { on });
    if (!r.ok) { toast(r.error); return; }
    host.data = r.data.hosting;
    await render();
    toast(on ? `${r.data.ok} 个已打开${r.data.fail ? `，${r.data.fail} 个没打开` : ''}` : `${r.data.ok} 个已关闭`);
    return;
  }
  if (act === 'go-today') { location.hash = '#/today'; return; }
  if (act === 'tpl-open') {
    if (!host.data) host.data = await api.get('/api/hosting');
    const tplData = await api.get('/api/b/hosting-templates').catch(() => api.get('/api/templates'));
    host.tpl = {
      open: true, data: tplData, tab: 'hot',
      pick: null, applyTo: [], positionId: t.dataset.id || null, saveName: '', saveScope: 'personal',
    };
    await render();
    return;
  }
  if (act === 'tpl-close') { host.tpl = null; await render(); return; }
  if (act === 'tpl-tab') { host.tpl.tab = t.dataset.f; await render(); return; }
  if (act === 'tpl-apply') {
    host.tpl.pick = t.dataset.id;
    host.tpl.applyTo = ((host.data && host.data.positions) || []).filter((p) => p.id === (host.tpl.positionId || '')).map((p) => p.id);
    await render();
    return;
  }
  if (act === 'tpl-back') { host.tpl.pick = null; host.tpl.applyTo = []; await render(); return; }
  if (act === 'tpl-all') {
    const all = ((host.data && host.data.positions) || []).map((p) => p.id);
    host.tpl.applyTo = host.tpl.applyTo.length === all.length ? [] : all;
    await render();
    return;
  }
  if (act === 'tpl-commit') {
    const r = await postSafe('/api/templates/apply', { id: host.tpl.pick, ids: host.tpl.applyTo });
    if (!r.ok) { toast(r.error); return; }
    host.data = r.data.hosting;
    host.tpl.pick = null;
    host.tpl.applyTo = [];
    host.tpl.data = await api.get('/api/templates');
    await render();
    toast(`模板已应用到 ${r.data.applied} 个岗位`);
    return;
  }
  if (act === 'tpl-save') {
    const nameEl = document.getElementById('tpl-name');
    const scopeEl = document.getElementById('tpl-scope');
    const name = nameEl ? nameEl.value.trim() : '';
    if (!name) { toast('先起个模板名称'); return; }
    const scope = scopeEl ? scopeEl.value : 'personal';
    const pid = host.tpl.positionId;
    const pos = ((host.data && host.data.positions) || []).find((p) => p.id === pid) || {};
    const asst = ((S.boot && S.boot.settings && S.boot.settings.assistants) || []).find((a) => (a.bindPositions || []).includes(pid));
    const payload = {
      mode: pos.mode || 'smart',
      greetPerDay: pos.greetPerDay || 30,
      replyOn: pos.replyOn !== false,
      greeting: (pos.greeting || '').slice(0, 200),
      assistantId: asst ? asst.id : '',
      platforms: pos.platforms || [],
    };
    const r = await postSafe('/api/b/hosting-templates', {
      name, visibility: scope === 'company' ? 'company' : 'personal', scope, positionId: pid, payload, sourceTitle: pos.title || '',
    });
    if (!r.ok) {
      host.tpl.saveError = r.error || '保存失败';
      toast(host.tpl.saveError, 'warn');
      await render();
      return;
    }
    host.tpl.data = await api.get('/api/b/hosting-templates').catch(() => api.get('/api/templates'));
    host.tpl.saveName = '';
    host.tpl.saveError = '';
    await render();
    toast('模板已保存');
    return;
  }
  if (act === 'pp-edit') {
    const id = t.dataset.id;
    const row = ((S.privatePos && S.privatePos.list) || []).find((x) => x.id === id);
    if (!row) return;
    candState.ppEdit = Object.assign({}, row);
    await render();
    return;
  }
  if (act === 'pp-edit-cancel') { candState.ppEdit = null; await render(); return; }
  if (act === 'go-wechat-cand') {
    location.hash = '#/wechat';
    return;
  }
  if (act === 'pc-open') {
    const id = t.dataset.id;
    if (!S.privateChat) S.privateChat = { list: [] };
    S.privateChat.sel = id;
    try { S.privateChat.thread = await api.get('/api/wechat/thread?candidateId=' + encodeURIComponent(id)); }
    catch (e) { S.privateChat.thread = null; }
    await render();
    return;
  }
  if (act === 'pc-send') {
    const id = t.dataset.id;
    const inp = document.getElementById('pc-input');
    const text = inp ? String(inp.value || '').trim() : '';
    if (!text) return;
    const r = await postSafe('/api/wechat/' + encodeURIComponent(id) + '/reply', { text });
    if (!r.ok) { toast(r.error || '发送失败', 'warn'); return; }
    if (inp) inp.value = '';
    try {
      S.privateChat.thread = await api.get('/api/wechat/thread?candidateId=' + encodeURIComponent(id));
      const conv = await api.get('/api/wechat/conversations');
      S.privateChat.list = Array.isArray(conv) ? conv : (conv.list || []);
    } catch (e) { /* ignore */ }
    await render();
    return;
  }
  if (act === 'ei-step') {
    candState.eiStep = Number(t.dataset.step) || 1;
    await render();
    return;
  }
  if (act === 'ei-demo-on') {
    const r = await postSafe('/api/external-import/demo', { on: true });
    if (!r.ok) { toast(r.error || '开启失败', 'warn'); return; }
    S.extImport = r.data || await api.get('/api/external-import');
    candState.eiStep = 1;
    toast('已开启外部导入演示台账');
    await render();
    return;
  }
  if (act === 'ei-search') {
    const inp = document.getElementById('ei-q');
    candState.eiQ = inp ? String(inp.value || '').trim() : '';
    try {
      const q = candState.eiQ ? ('?q=' + encodeURIComponent(candState.eiQ)) : '';
      S.extImport = await api.get('/api/external-import' + q);
    } catch (e) { S.extImport = await api.get('/api/external-import'); }
    await render();
    const link = document.getElementById('ei-export-link');
    if (link) link.href = '/api/external-import/export' + (candState.eiQ ? ('?q=' + encodeURIComponent(candState.eiQ)) : '');
    return;
  }
  if (act === 'ei-clear-q') {
    candState.eiQ = '';
    candState.eiBatch = '';
    S.extImport = await api.get('/api/external-import');
    await render();
    return;
  }
  if (act === 'ei-batch') {
    const sel = t.tagName === 'SELECT' ? t : (t.closest('select') || document.getElementById('ei-batch'));
    candState.eiBatch = sel ? String(sel.value || '') : '';
    await render();
    return;
  }
  if (act === 'ei-confirm-create') {
    toast('请先在「执行设置」确认创建任务');
    candState.eiStep = 2;
    await render();
    return;
  }
  if (act === 'ei-handoff') {
    candState.eiLoading = true;
    await render();
    try {
      const n = (S.extImport && S.extImport.pending) || 0;
      toast(`正在转交… 确认转交已记入演示台账（不真转）· 转交条数 ${n} · 转交未确认，请刷新后核对名单。当前后端版本不支持转交预览，请更新后端后重试。`);
      candState.eiStep = 4;
    } finally { candState.eiLoading = false; await render(); }
    return;
  }
  if (act === 'ei-tag-batch') {
    toast('正在保存标签… 追加标签已记入演示（整批加标签）');
    return;
  }
  if (act === 'ei-task-pause') {
    toast('正在暂停添加… 已暂停添加（演示）');
    return;
  }
  if (act === 'ei-task-resume') {
    toast('正在恢复添加… 已恢复添加（演示）');
    return;
  }
  if (act === 'ei-check-result') {
    const n = (S.extImport && S.extImport.list && S.extImport.list.length) || 0;
    const p = (S.extImport && S.extImport.pending) || 0;
    toast(`核对结果：名单 ${n} · 待发 ${p} · 操作未确认，请刷新后核对。`);
    return;
  }
  if (act === 'ei-task-start') {
    const id = t.dataset.id;
    const r = await postSafe('/api/external-import/tasks/' + encodeURIComponent(id) + '/tick', {});
    if (!r.ok) { toast(r.error || '操作未确认，请刷新后核对。', 'warn'); return; }
    toast('开始任务 · 演示推进中 · 请刷新后核对');
    S.extImport = await api.get('/api/external-import');
    await render();
    return;
  }
  if (act === 'ei-task-open') {
    try {
      candState.eiTask = await api.get('/api/external-import/tasks/' + encodeURIComponent(t.dataset.id));
      candState.eiStep = 4;
      await render();
    } catch (err) { toast(err.message || '加载失败', 'warn'); }
    return;
  }
  if (act === 'ei-task-close') { candState.eiTask = null; await render(); return; }
  if (act === 'risk-demo-toggle') {
    const on = !S.riskDemo;
    const r = await postSafe('/api/platform-risk/demo', { on });
    if (!r.ok) { toast(r.error || '切换失败', 'warn'); return; }
    S.riskDemo = !!(r.data && r.data.demo);
    if (typeof r.demo === 'boolean') S.riskDemo = r.demo;
    toast(S.riskDemo ? '演示风控已打开' : '演示风控已关闭');
    await render();
    return;
  }
  if (act === 'pc-unread') {
    if (!S.privateChat) S.privateChat = { list: [] };
    S.privateChat.onlyUnread = !S.privateChat.onlyUnread;
    await render();
    return;
  }
  if (act === 'host-bulk') {
    const ids = host.panel && host.panel.sel ? [...host.panel.sel] : [];
    if (!ids.length) { toast('先勾选岗位'); return; }
    const on = t.dataset.on === '1';
    const r = await postSafe('/api/hosting/bulk', { ids, on });
    if (!r.ok) { toast(r.error || '批量失败', 'warn'); return; }
    host.data = r.data.hosting || r.hosting || await api.get('/api/hosting');
    toast((on ? '已开启 ' : '已关闭 ') + (r.opened || r.data.opened || ids.length) + ' 个');
    await render();
    return;
  }
  if (act === 'ei-demo-off') {
    const r = await postSafe('/api/external-import/demo', { on: false });
    if (!r.ok) { toast(r.error || '关闭失败', 'warn'); return; }
    S.extImport = r.data || await api.get('/api/external-import');
    toast('已关闭演示');
    await render();
    return;
  }

  /* 候选人行 */
  if (t.dataset.cand) {
    const cid = t.dataset.cand;
    const c = await api.get('/api/candidates/' + cid);
    S.candDetail = c;
    // §84 A：在人才库列表页点开时，把 hash 也跟到 #/candidates/<id>（原版就是这个形态）；
    // 从微信页/工作台点开就只开浮层，不把用户从原来那一屏拽走。
    if (/^#\/candidates\/?(\?.*)?$/.test(location.hash) && location.hash !== '#/candidates/' + cid) {
      location.hash = '#/candidates/' + cid;
      return;
    }
    await render({ keepCand: true });
    return;
  }

  /* 偏好面板：改一层 / 导出 / 导入 / 按层恢复默认（两步确认） */
  if (act === 'pref-scope') { candState.prefScope = t.dataset.v === 'device' ? 'device' : 'account'; await render({ keepCand: true }); return; }
  if (act === 'pref-export') {
    const sc = candState.prefScope === 'device' ? 'device' : 'account';
    window.open('/api/prefs/export?dev=' + encodeURIComponent(devKey()) + '&scope=' + sc);
    return;
  }
  if (act === 'pref-export-both') {
    window.open('/api/prefs/export?dev=' + encodeURIComponent(devKey()) + '&scope=both');
    return;
  }
  if (act === 'pref-drop') { candState.prefDropFor = t.dataset.a || ''; await render({ keepCand: true }); return; }
  if (act === 'pref-drop-cancel') { candState.prefDropFor = ''; await render({ keepCand: true }); return; }
  if (act === 'pref-drop-ok') {
    const who = t.dataset.a || '';
    const r = await postSafe('/api/prefs/account/drop', { account: who });
    candState.prefDropFor = '';
    if (!r.ok) { await render({ keepCand: true }); return toast(r.error || '没清掉', 'warn'); }
    candState.prefAccounts = r.accounts || [];
    candState.prefDropped = r.dropped || [];
    await render({ keepCand: true });
    toast('清掉了账号 ' + who + ' 的 ' + (r.droppedCount || 0) + ' 项偏好（下面能撤销）');
    return;
  }
  if (act === 'pref-restore') {
    const who = t.dataset.a || '';
    if (candState.prefRestoreFor === who) { candState.prefRestoreFor = ''; await render({ keepCand: true }); return; }
    candState.prefRestoreFor = who;
    candState.prefRestoreChecked = {};
    await render({ keepCand: true });
    return;
  }
  if (act === 'pref-restore-cancel') { candState.prefRestoreFor = ''; candState.prefRestoreChecked = {}; await render({ keepCand: true }); return; }
  if (act === 'pref-restore-ok') {
    const who = t.dataset.a || '';
    const picks = Array.prototype.slice.call(document.querySelectorAll('.pr-ck')).filter((x) => x.checked).map((x) => x.dataset.k);
    if (!picks.length) return toast('一项都没勾，那就先不恢复', 'warn');
    const r = await postSafe('/api/prefs/account/restore', { account: who, picks: picks });
    if (!r.ok) return toast(r.error || '没撤销成', 'warn');
    candState.prefAccounts = r.accounts || [];
    candState.prefDropped = r.dropped || [];
    candState.prefRestoreFor = '';
    candState.prefRestoreChecked = {};
    await applyPrefs();
    await render({ keepCand: true });
    toast('撤销了：账号 ' + who + ' 的 ' + (r.restoredCount || 0) + ' 项回来了' + (r.leftCount ? '（还剩 ' + r.leftCount + ' 项没恢复）' : ''));
    return;
  }
  if (act === 'pref-log') { candState.prefLogOpen = !candState.prefLogOpen; await render({ keepCand: true }); return; }
  if (act === 'pref-undo-reset') {
    candState.prefUndoFor = { scope: t.dataset.scope === 'device' ? 'device' : 'account' };
    await render({ keepCand: true });
    return;
  }
  if (act === 'pref-undo-reset-cancel') { candState.prefUndoFor = null; await render({ keepCand: true }); return; }
  if (act === 'pref-log-export') {
    const rg = candState.prefLogRange || 'all';
    const fk = candState.prefLogKey || '';
    const wh = candState.prefLogWho || '';
    window.open('/api/prefs/log/export?range=' + encodeURIComponent(rg) + (fk ? '&key=' + encodeURIComponent(fk) : '') + (wh ? '&who=' + encodeURIComponent(wh) : ''));
    toast('导出了这段时间的改动记录（CSV）', 'ok');
    return;
  }
  if (act === 'pref-log-clear') { candState.prefLogClearAsk = true; candState.prefLogOpen = true; await render({ keepCand: true }); return; }
  if (act === 'pref-log-clear-cancel') { candState.prefLogClearAsk = false; await render({ keepCand: true }); return; }
  if (act === 'pref-log-clear-ok') {
    const r = await postSafe('/api/prefs/log/clear', {});
    if (!r.ok) return toast(r.error || '没清成', 'warn');
    candState.prefLogClearAsk = false;
    candState.prefLog = [];
    candState.prefChanged = {};
    await render({ keepCand: true });
    toast('改动记录清掉了 ' + (r.cleared || 0) + ' 条（偏好本身没动）');
    return;
  }
  if (act === 'pref-undo-reset-ok') {
    const sc = t.dataset.scope === 'device' ? 'device' : 'account';
    const r = await postSafe('/api/prefs/reset/undo', { dev: devKey(), scope: sc });
    if (!r.ok) return toast(r.error || '没撤销成', 'warn');
    candState.prefResets = r.resets || [];
    candState.prefUndoFor = null;
    await applyPrefs();
    await render({ keepCand: true });
    toast('撤销了：' + (sc === 'device' ? '这台机器' : '账号') + ' 那层写回去 ' + (r.undone || 0) + ' 项');
    return;
  }
  if (act === 'pref-import') { const f = document.getElementById('pref-file'); if (f) f.click(); return; }
  if (act === 'pref-import-cancel') { candState.prefPending = null; candState.prefChecked = {}; await render({ keepCand: true }); return; }
  if (act === 'pref-diff-all') {
    const on = t.dataset.v === '1';
    candState.prefChecked = {};
    Array.prototype.forEach.call(document.querySelectorAll('.pd-ck'), (x) => { x.checked = on; candState.prefChecked[(x.dataset.sc || 'account') + ':' + x.dataset.pk] = on; });
    prefDiffCount();
    return;
  }
  if (act === 'pref-import-ok') {
    const pd = candState.prefPending;
    if (!pd) return;
    const cks = Array.prototype.slice.call(document.querySelectorAll('.pd-ck')).filter((x) => x.checked);
    if (!cks.length) return toast('一项都没勾，那就先不导', 'warn');
    let payload;
    if (pd.layers) {
      const subA = {};
      const subD = {};
      cks.forEach((x) => {
        const k = x.dataset.pk;
        const sc = x.dataset.sc || 'account';
        const src = sc === 'device' ? (pd.layers.device || {}) : (pd.layers.account || {});
        if (Object.prototype.hasOwnProperty.call(src, k)) (sc === 'device' ? subD : subA)[k] = src[k];
      });
      payload = { dev: devKey(), layers: { account: subA, device: subD } };
    } else {
      const sub = {};
      cks.forEach((x) => { const k = x.dataset.pk; if (Object.prototype.hasOwnProperty.call(pd.prefs || {}, k)) sub[k] = pd.prefs[k]; });
      payload = { dev: devKey(), scope: pd.scope, prefs: sub };
    }
    const r = await postSafe('/api/prefs/import', payload);
    if (!r.ok) return toast(r.error || '没导入', 'warn');
    candState.prefPending = null;
    candState.prefChecked = {};
    await applyPrefs();
    candState.personal = null;
    await render();
    toast(pd.layers
      ? '导入完成：账号 ' + (r.importedAccount || 0) + ' 项、这台机器 ' + (r.importedDevice || 0) + ' 项'
      : '导入完成：写进' + (pd.scope === 'device' ? '「这台机器」' : '「账号」') + ' ' + (r.imported || 0) + ' 项');
    return;
  }
  if (act === 'pref-take') {
    const who = t.dataset.a || '';
    const hit = (candState.prefAccounts || []).filter((x) => x.account === who)[0];
    if (!hit) return toast('没找到这个账号的偏好', 'warn');
    if (!hit.count) return toast(who + ' 还没记过东西，没得拿', 'warn');
    const r = await postSafe('/api/prefs/preview', { dev: devKey(), scope: 'account', prefs: hit.prefs });
    if (!r.ok) return toast(r.error || '读不懂这份偏好', 'warn');
    candState.prefPending = { scope: 'account', prefs: hit.prefs, label: '账号 ' + who + ' 的那 ' + hit.count + ' 项', add: r.add, overwrite: r.overwrite, clear: r.clear };
    candState.prefScope = 'account';
    candState.prefReset = false;
    await render({ keepCand: true });
    toast('先看差异：会写进你现在的账号', 'ok');
    return;
  }
  if (act === 'pref-reset') { candState.prefReset = true; await render({ keepCand: true }); return; }
  if (act === 'pref-reset-cancel') { candState.prefReset = false; await render({ keepCand: true }); return; }
  if (act === 'pref-reset-ok') {
    const sc = candState.prefScope === 'device' ? 'device' : 'account';
    const r = await postSafe('/api/prefs/reset', { dev: devKey(), scope: sc });
    if (!r.ok) return toast(r.error || '没清掉', 'warn');
    candState.prefReset = false;
    await applyPrefs();
    candState.personal = null;
    await render();
    toast('已恢复默认（' + (sc === 'device' ? '这台机器' : '账号') + ' 清了 ' + (r.cleared || 0) + ' 项）');
    return;
  }
  /* 岗位详情三 tab */
  if (t.dataset.posstab) { candState.posTab = t.dataset.posstab; savePref({ posTab: candState.posTab }); await render({ keepCand: true }); return; }

  /* 团队数据双 tab */
  if (t.dataset.teamtab) {
    const k = t.dataset.teamtab;
    if ((candState.teamTab || 'overview') !== k) {
      candState.teamTab = k;
      candState.teamPage = 1;
      await loadStats('team');
    }
    await render({ keepCand: true });
    return;
  }
    if (t.dataset.grouptab) { candState.groupsTab = t.dataset.grouptab; S.groups = await api.get('/api/groups'); await render({ keepCand: true }); return; }

  /* 团队运行 · 成员筛选 */
  // runtimeFilter 已废弃：设备筛选用 runtime-devfilter；部门范围用 runtime-dept

  /* 个人数据 · 平台原值（平台 / 区间 / 采集） */
  if (act === 'plat-channel') {
    candState.platChannelOpen = !candState.platChannelOpen;
    await render({ keepCand: true });
    return;
  }
  if (act === 'pcch-mode') {
    candState.platChannelMode = t.dataset.v === 'pull' ? 'pull' : 'push';
    await render({ keepCand: true });
    return;
  }
  if (act === 'pcch-save') {
    const stt = candState.platStats || {};
    const cur = stt.channel || {};
    const urlEl = document.getElementById('pc-url');
    const tokEl = document.getElementById('pc-token');
    const payload = {
      mode: candState.platChannelMode || cur.mode || 'push',
      url: ((urlEl && urlEl.value) || '').trim(),
    };
    const tok = ((tokEl && tokEl.value) || '').trim();
    if (tok) payload.token = tok;
    const everyEl = document.getElementById('pc-every');
    const every = Number(((everyEl && everyEl.value) || '').trim()) || 30;
    payload.auto = { on: candState.platAutoOn == null ? true : !!candState.platAutoOn, everyMin: every };
    const r2 = await postSafe('/api/platform-stats/channel', payload);
    if (!r2.ok) { toast(r2.error || '没存上，再试一次', 'warn'); return; }
    candState.platChannelMode = '';
    await reloadPlat();
    await render({ keepCand: true });
    toast(payload.mode === 'pull' ? '通道已存：点「采一次」就会去这个地址取数' : '通道已存：等外部采集器把每天的原始数报上来', 'ok');
    return;
  }
  if (act === 'pcch-auto') {
    candState.platAutoOn = t.dataset.v !== 'off';
    await render({ keepCand: true });
    toast(candState.platAutoOn ? '自动采集已打开（保存通道后生效）' : '自动采集已关（保存通道后生效）');
    return;
  }
  if (act === 'plat-backfill') {
    try {
      const r2 = await api.post('/api/platform-stats/backfill', {});
      toast(r2.message || (r2.ok ? '补采完成' : '没补上'), r2.ok ? 'ok' : 'warn');
    } catch (e) { toast('补采失败：' + e.message, 'warn'); }
    // 团队页的对账表也吃这份快照，补完就地重拉，别让人以为补了没生效
    if (parseHash().name === 'team') { candState.team = null; await loadStats('team'); }
    await reloadPlat();
    await render({ keepCand: true });
    return;
  }
  if (act === 'recon-export') {
    const k = t.dataset.k || 'greet';
    const rg = t.dataset.range || 'week';
    window.open('/api/stats/team/recon/export?range=' + encodeURIComponent(rg) + '&key=' + encodeURIComponent(k), '_blank');
    return;
  }
  if (act === 'recon-evidence') {
    const k = t.dataset.k;
    candState.reconEv[k] = !candState.reconEv[k];
    await render({ keepCand: true });
    return;
  }
  if (act === 'recon-split') {
    candState.reconOpen[t.dataset.k] = !candState.reconOpen[t.dataset.k];
    await render({ keepCand: true });
    return;
  }
  if (act === 'recon-byPf') { candState.reconByPf = !candState.reconByPf; await savePref({ reconByPf: !!candState.reconByPf }); await render({ keepCand: true }); return; }
  if (act === 'recon-pf-sort') { candState.reconPfSort = t.dataset.v || 'fixed'; await savePref({ reconPfSort: candState.reconPfSort }); await render({ keepCand: true }); return; }
  if (act === 'plat-platform') { S.platPlatform = t.dataset.v; savePref({ platPlatform: S.platPlatform }); await reloadPlat(); await render({ keepCand: true }); return; }
  if (act === 'plat-days') { S.platDays = Number(t.dataset.v) || 14; savePref({ platDays: S.platDays }); await reloadPlat(); await render({ keepCand: true }); return; }
  if (act === 'plat-export') {
    const pf = S.platPlatform || 'boss';
    const dn = S.platDays || 14;
    const rg = dn >= 30 ? 'month' : dn >= 7 ? 'week' : 'day';
    window.open('/api/platform-stats/export?platform=' + encodeURIComponent(pf) + '&range=' + rg, '_blank');
    return;
  }
  if (act === 'plat-export-all') {
    const dn = S.platDays || 14;
    const rg = dn >= 30 ? 'month' : dn >= 7 ? 'week' : 'day';
    window.open('/api/platform-stats/export?platform=all&range=' + rg + '&order=' + encodeURIComponent(reconPfSorted(candState.team && candState.team.recon ? candState.team.recon.byPf : []).map((x) => x.id).join(',')), '_blank');
    return;
  }
  if (act === 'plat-export-all-full') {
    const dn2 = S.platDays || 14;
    const rg2 = dn2 >= 30 ? 'month' : dn2 >= 7 ? 'week' : 'day';
    window.open('/api/platform-stats/export?platform=all&group=full&range=' + rg2 + '&order=' + encodeURIComponent(reconPfSorted(candState.team && candState.team.recon ? candState.team.recon.byPf : []).map((x) => x.id).join(',')), '_blank');
    return;
  }
  if (act === 'plat-collect') {
    try { const r2 = await api.post('/api/platform-stats/collect', {}); toast(r2.ok ? '采集完成：今天这一天的原值已更新' : (r2.message || '采集没跑')); } catch (e) { toast('采集失败'); }
    await reloadPlat();
    await render({ keepCand: true });
    return;
  }
  if (act === 'plat-pause') {
    const next = !(candState.platStats && candState.platStats.paused);
    try { await api.post('/api/platform-stats/pause', { paused: next }); toast(next ? '采集已暂停' : '采集已恢复'); } catch (e) { toast('操作失败'); }
    await reloadPlat();
    await render({ keepCand: true });
    return;
  }

  /* 岗位管理 · 左栏状态筛选 */
  if (act === 'pos-bulk-arm') {
    candState.posArm = !candState.posArm;
    if (!candState.posArm) { posSel = new Set(); S.posArm = 0; }
    await render({ keepCand: true });
    return;
  }
  if (act === 'pos-templates') {
    if (!host.data) host.data = await api.get('/api/hosting');
    const tplData = await api.get('/api/b/hosting-templates').catch(() => api.get('/api/templates'));
    host.tpl = { open: true, data: tplData, tab: 'hot', pick: null, applyTo: [], positionId: null, saveName: '', saveScope: 'personal' };
    await render();
    return;
  }
  if (act === 'pos-today') { candState.posTodayOpen = !candState.posTodayOpen; await render({ keepCand: true }); return; }
  if (act === 'pos-feed') { candState.posFeedOpen = !feedOpenNow(); await render({ keepCand: true }); return; }
  if (act === 'pos-host-all') { candState.posHostAll = !candState.posHostAll; await render({ keepCand: true }); return; }
  if (act === 'pos-fstatus') { candState.posFilter = Object.assign({}, candState.posFilter, { status: t.dataset.v || '全部' }); await render({ keepCand: true }); return; }

  /* 团队运行 · 待人工处理折叠 / 设备筛选（按原版四块口径） */
  if (act === 'runtime-queue') { candState.runtimeQueueOpen = !candState.runtimeQueueOpen; await render({ keepCand: true }); return; }
  if (act === 'runtime-devfilter') { candState.runtimeDevFilter = t.dataset.v || 'all'; await render({ keepCand: true }); return; }
  // §71 P3：详情页进度脚注上的「去平台信息同步」——切到平台信息 tab，把同步按钮滚到眼前
  if (act === 'pos-goto-sync') {
    candState.posTab = 'platform';
    savePref({ posTab: 'platform' });
    await render({ keepCand: true });
    const btn = document.querySelector('[data-act="pos-sync-one"]');
    if (btn) {
      btn.scrollIntoView({ block: 'center', behavior: 'smooth' });
      btn.classList.add('rk-flash');
      setTimeout(() => btn.classList.remove('rk-flash'), 1600);
    }
    toast('已切到「平台信息」：右上角那个「⟲ 同步」点一下，就会重新读平台那份岗位原值');
    return;
  }
  // §71 P1：账号级平台事件的两个动作——去处理（跳到风险提示里同 kind 那条） / 记静默（复用到点的静默机制）
  if (act === 'acct-fix') {
    const kind = t.dataset.kind || '';
    // §72 Q1：登录态类的事件不再只滚到风险卡——本机没有平台扫码入口，这类状态的真入口是采集通道
    // （采集器那边扫码后报上来）；窗口最小化是本机动作，给一句话就够了，不值得跳页。
    if (kind === 'acct-boss-min') {
      toast('把招乎的 BOSS 窗口恢复显示就行：下一轮值守会自动重跑，不用做别的');
      return;
    }
    // §73 R1：报过 ok 但过期（stale-*）也归到登录态这一类——去采集通道确认一眼就能收口
    if (kind === 'acct-boss-login' || kind === 'login-plat-58' || kind === 'login-plat-zhaopin' || kind.indexOf('stale-') === 0) {
      const plat = kind === 'acct-boss-login' ? 'boss' : kind.replace('login-plat-', '').replace('stale-', '');
      // §74 S4：过期（stale）真正该确认的是「采集器自己还活着吗」——把定时采集那块滚到眼前（最近一次跑成功没有都在那儿）
      const stale = kind.indexOf('stale-') === 0;
      candState.statsTab = 'platform';
      await savePref({ statsTab: 'platform' });
      candState.platChannelOpen = true;
      location.hash = '#/stats';
      await render({ keepCand: true });
      await flashSel(stale ? '[data-anchor="pc-auto"]' : '[data-anchor="pc-login"]');
      toast(stale
        ? '先看这句就够了：定时采集那块写着「最近一次：… · 什么时候」——采集器最后一次跑成功是几小时前？如果它自己停了，这里看到的登录态就是过期的旧值；拉取模式下重新保存通道或点「现在补一次」会立刻再跑一轮'
        : '本机没有平台扫码入口：登录态由采集器报上来（login.' + plat + '），这里能看/改采集通道；修好后那条会自己消失');
      return;
    }
    location.hash = '#/team-runtime';
    await render({ keepCand: true });
    if (await flashSel('.rk[data-kind="' + kind + '"]')) {
      toast('就是右边风险提示里这一条：完整的说法和建议都在那里，处理完记得回来点「已处理」');
    } else {
      toast('这条现在不在风险提示里（可能刚被静默了）');
    }
    return;
  }
  if (act === 'acct-mute') {
    const kind = t.dataset.kind || '';
    // §73 R4：时长不再写死在前端——服务端按类型取偏好里的三档（登录 / 窗口 / 平台），并回给前端做提示
    const r = await postSafe('/api/runtime/risk/ack', { kind, action: 'later', note: '设备卡的账号级行上记的静默', title: t.dataset.t || '', dev: devKey() });
    if (r && r.ok) {
      candState.runtime = await api.get(runtimeURL());
      await render({ keepCand: true });
      toast('先记着：' + (r.hours || 4) + ' 小时内这个账号不再报这条，到点自动回来（风险提示里那条也一起收了）');
    } else toast((r && r.error) || '没记上，再试一次');
    return;
  }
  // §73 R3：手动报一次登录态（没接采集器时用）。报完刷新采集通道那块，页面上的状态跟着变
  if (act === 'plat-login-set') {
    const id = t.dataset.id || '';
    const ok = String(t.dataset.ok) === '1';
    const r = await postSafe('/api/platform-login/report', { platform: id, ok });
    if (r && r.ok) {
      // 重新拉一次平台数据（channel 就挂在它上面），页面上的登录态跟着变
      candState.platStats = await api.get('/api/platform-stats?platform=' + encodeURIComponent(S.platPlatform || 'boss') + '&days=' + (S.platDays || 14));
      candState.runtime = await api.get(runtimeURL());
      await render({ keepCand: true });
      toast(ok ? '记下了：这个平台算已登录（手动报的，和采集器共用同一个状态位）' : '记下了：这个平台算掉线，账号卡和风险提示里会马上出现');
    } else toast((r && r.error) || '没报上，再试一次');
    return;
  }
  // §73 R4：静默时长编辑
  if (act === 'ack-goto') {
    // §75 T3：偏好面板里那六个数只给入口，改还是在团队运行的编辑器里（一处改，一处看来源）
    setExpand.prefs = false;
    candState.ackEditOpen = true;
    location.hash = '#/team-runtime';
    await render({ keepCand: true });
    return;
  }
  if (act === 'ack-edit') {
    candState.ackEditOpen = !candState.ackEditOpen;
    await render({ keepCand: true });
    return;
  }
  if (act === 'ack-save') {
    const val = (k) => { const el = document.getElementById('ak-' + k); return el ? Number(el.value) : undefined; };
    const stVal = (k) => { const el = document.getElementById('st-' + k); return el ? Number(el.value) : undefined; };
    const r = await postSafe('/api/settings/ack-hours', {
      dev: devKey(),
      ackHours: { login: val('login'), min: val('min'), plat: val('plat') },
      loginStale: { boss: stVal('boss'), '58': stVal('58'), zhaopin: stVal('zhaopin') },
    });
    if (r && r.ok) {
      candState.runtime = await api.get(runtimeURL());
      await render({ keepCand: true });
      const st = r.loginStale || {};
      toast('静默时长：登录 ' + r.ackHours.login + ' 小时 / 窗口 ' + r.ackHours.min + ' 小时 / 平台 ' + r.ackHours.plat + ' 小时；过期阈值：BOSS ' + st.boss + ' / 58 ' + st['58'] + ' / 智联 ' + st.zhaopin + ' 小时');
    } else toast((r && r.error) || '没存上：静默 1–24、过期阈值 1–72 小时');
    return;
  }

  if (act === 'acct-unmute') {
    const kind = t.dataset.kind || '';
    const r = await postSafe('/api/runtime/risk/unmute', { kind });
    if (r && r.ok) {
      candState.runtime = await api.get(runtimeURL());
      await render({ keepCand: true });
      toast('解除静默了：这条回到账号卡和风险提示里');
    } else toast((r && r.error) || '没解除成功，再试一次');
    return;
  }

  /* 微信 · 主从：点会话在右窗格看聊天（原版 #/contacts 就是这个骨架） */
  if (act === 'wx-open') {
    candState.wechat.sel = t.dataset.id;
    candState.wechat.thread = await api.get('/api/wechat/thread?candidateId=' + encodeURIComponent(t.dataset.id));
    await render({ keepCand: true });
    return;
  }
  if (act === 'wx-ai') {
    const on = t.dataset.v === '1';   // data-v 是「点完以后要变成的状态」：1 = 打开，0 = 关掉
    try {
      const r2 = await api.post('/api/wechat/' + encodeURIComponent(t.dataset.id) + '/ai', { on });
      candState.wechat.thread = r2.thread;
      candState.wechat.list = await api.get('/api/wechat/conversations');
      await render({ keepCand: true });
      toast(on ? 'AI 托管打开了' : 'AI 托管关掉了（这个人现在由你接手，机器人不插话）');
    } catch (e) { toast('没改成：' + e.message); }
    return;
  }
  if (act === 'wx-role') {
    try {
      const r2 = await api.post('/api/wechat/' + encodeURIComponent(t.dataset.id) + '/role', { role: t.dataset.v });
      candState.wechat.thread = r2.thread;
      await render({ keepCand: true });
      toast(t.dataset.v === 'seeker' ? '标成求职者了' : '标成不是求职者了');
    } catch (e) { toast('没标上：' + e.message); }
    return;
  }
  if (act === 'wx-bind') {
    toast('这条会话本来就挂在候选人上；换绑/新建候选人还没做（§54 已记）');
    return;
  }
  if (act === 'wx-send') {
    const inp = document.getElementById('wx-input');
    const text = ((inp && inp.value) || '').trim();
    if (!text) { toast('先写一句要回的话'); return; }
    try {
      const r2 = await api.post('/api/wechat/' + encodeURIComponent(t.dataset.id) + '/reply', { text });
      candState.wechat.thread = r2.thread;
      candState.wechat.list = await api.get('/api/wechat/conversations');
      await render({ keepCand: true });
      toast('已回复');
    } catch (e) { toast('没发出去：' + e.message); }
    return;
  }

  /* 微信会话接入（§31） */
  if (act === 'wx-chan-goto') { setExpand.add = true; candState.wechat.chanOpen = true; location.hash = '#/chat-settings'; await render({ keepCand: true }); return; }
  if (act === 'wxch-open') { candState.wechat.chanOpen = !candState.wechat.chanOpen; await render({ keepCand: true }); return; }
  if (act === 'wxch-mode') {
    try {
      const r3 = await api.post('/api/wechat/channel', { mode: t.dataset.v });
      candState.wechat.chan = r3.channel || r3;
      candState.wechat.list = await api.get('/api/wechat/conversations');
      await render({ keepCand: true });
      toast(t.dataset.v === 'push' ? '已切到外部接入：等工具把消息推上来' : '已切回演示生成');
    } catch (e) { toast('没切成：' + e.message); }
    return;
  }
  if (act === 'wxch-save') {
    const tok = document.getElementById('wxch-token');
    try {
      const r3 = await api.post('/api/wechat/channel', { token: tok ? tok.value : '' });
      candState.wechat.chan = r3.channel || r3;
      await render({ keepCand: true });
      toast('接入口令已保存');
    } catch (e) { toast('没存上：' + e.message); }
    return;
  }

  /* 微信会话 · 只看未读 */
  if (act === 'wx-unread') { candState.wechat.onlyUnread = !candState.wechat.onlyUnread; await render({ keepCand: true }); return; }

  /* 岗位卡片 */
  if (t.dataset.posOpen) { location.hash = '#/positions/' + t.dataset.posOpen; return; }
  if (t.dataset.posChat) { location.hash = '#/chat-settings'; S.settingsTab = 'script'; await render(); return; }
  if (e.target.closest('.pos-ck')) return;
  if (t.dataset.pos) {
    if (candState.posArm) {
      if (posSel.has(t.dataset.pos)) posSel.delete(t.dataset.pos); else posSel.add(t.dataset.pos);
      S.posArm = 0;
      await render({ keepCand: true });
      return;
    }
    location.hash = '#/positions/' + t.dataset.pos; return;
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'kn-q') { kn.q = e.target.value; refreshKnList(); return; }
  if (e.target.id === 'hp-q') {
    host.panel.search = e.target.value;
    const pos = e.target.selectionStart;
    render({ keepFocus: 'hp-q', caret: pos });
    return;
  }
  if (e.target.id === 'oc-greet') { if (host.oc) host.oc.greetPerDay = Number(e.target.value) || 30; return; }
  if (e.target.id === 'tpl-name') { host.tpl.saveName = e.target.value; return; }
  if (e.target.id === 'cand-q') {
    candState.q = e.target.value;
    clearTimeout(api._debounce);
    api._debounce = setTimeout(async () => { await loadCandidates(); await render({ keepCand: true }); }, 220);
  }
  if (e.target.id === 'pos-q') {
    candState.posFilter = Object.assign({}, candState.posFilter, { q: e.target.value });
    render({ keepFocus: 'pos-q' });
    return;
  }
  if (e.target.id === 'wx-q') {
    candState.wechat.q = e.target.value;
    render({ keepFocus: 'wx-q' });
  }
  if (e.target.id === 'pc-q') {
    if (!S.privateChat) S.privateChat = { list: [] };
    S.privateChat.q = e.target.value || '';
    render({ keepFocus: 'pc-q' });
  }
  if (e.target.id === 'groups-hist-q') {
    candState.groupsHistFilter = Object.assign({}, candState.groupsHistFilter || {}, { q: e.target.value || '' });
    render({ keepFocus: 'groups-hist-q' });
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.classList && e.target.classList.contains('pr-ck')) { candState.prefRestoreChecked = candState.prefRestoreChecked || {}; candState.prefRestoreChecked[e.target.dataset.k] = !!e.target.checked; return; }
  if (e.target.classList && e.target.classList.contains('pd-ck')) { candState.prefChecked = candState.prefChecked || {}; candState.prefChecked[(e.target.dataset.sc || 'account') + ':' + e.target.dataset.pk] = !!e.target.checked; prefDiffCount(); return; }
  // 号线字段：改完哪个字段就整条保存（空值 = 沿用默认额度）
  if (e.target.dataset && e.target.dataset.lf) { saveLine(e.target.dataset.line); return; }
  // 阶段选到「不合适 / 流失」时才让人选原因
  if (e.target.id === 'stage-next') {
    const sel = document.getElementById('stage-reason');
    if (sel) sel.disabled = !LOST_STAGES.includes(e.target.value);
    return;
  }
  if (e.target.id === 'kn-district') { kn.district = e.target.value; refreshKnList(); return; }
  if (e.target.id === 'kn-sort') { kn.sort = e.target.value; refreshKnList(); return; }
  // 卡片上的归属层下拉：直接改，改了立刻重排
  if (e.target.dataset && e.target.dataset.act === 'kn-layer') { knSetLayer(e.target.value, e.target.dataset.id); return; }
  if (e.target.dataset && e.target.dataset.act === 'kn-qpos') { knSetPos(e.target.value, e.target.dataset.id); return; }
  if (e.target.id === 'tpl-scope') { host.tpl.saveScope = e.target.value; return; }
  if (e.target.id === 'runtime-dept' || (e.target.dataset && e.target.dataset.act === 'runtime-dept')) {
    candState.runtimeDept = e.target.value || '';
    try { candState.runtime = await api.get(runtimeURL()); candState.runtimeRefreshedAt = Date.now(); }
    catch (err) { toast('刷新失败，当前数据未更新', 'warn'); }
    await render({ keepCand: true });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'groups-hist-range') {
    candState.groupsHistFilter = Object.assign({}, candState.groupsHistFilter || {}, { range: e.target.value || 'all' });
    await render({ keepCand: true });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'groups-hist-type') {
    candState.groupsHistFilter = Object.assign({}, candState.groupsHistFilter || {}, { type: e.target.value || '' });
    await render({ keepCand: true });
    return;
  }
  if (e.target.dataset && e.target.dataset.hpPick) {
    if (!host.panel) return;
    if (!host.panel.sel) host.panel.sel = new Set();
    const id = e.target.dataset.hpPick;
    if (e.target.checked) host.panel.sel.add(id); else host.panel.sel.delete(id);
    await render();
    return;
  }
  if (e.target.dataset.ocPick) {
    if (!host.oc) return;
    const id = e.target.dataset.ocPick;
    const set = new Set(host.oc.picked);
    if (e.target.checked) set.add(id); else set.delete(id);
    host.oc.picked = Array.from(set);
    await render();
    ocPreflight();
    return;
  }
  if (e.target.dataset.ocMode) {
    if (!host.oc) return;
    host.oc.mode = e.target.dataset.ocMode;
    await render();
    return;
  }
  if (e.target.dataset.tplPick) {
    const id = e.target.dataset.tplPick;
    const set = new Set(host.tpl.applyTo);
    if (e.target.checked) set.add(id); else set.delete(id);
    host.tpl.applyTo = Array.from(set);
    render();
    return;
  }
  if (e.target.id === 'pos-platform') { candState.posFilter = Object.assign({}, candState.posFilter, { platform: e.target.value }); render({ keepCand: true }); return; }
  if (e.target.id === 'pos-city') { candState.posFilter = Object.assign({}, candState.posFilter, { city: e.target.value }); render({ keepCand: true }); return; }
  if (e.target.id === 'wx-cur') { candState.wxCur = e.target.value; candState.wxCurTouched = true; render({ keepCand: true }); return; }
  // 设置 → 招聘：两个「在哪些网站上招人」下拉，选完就落库（settings.recruit.sites），「还能开通的网站」据此重算
  if (e.target.id === 'set-site-1' || e.target.id === 'set-site-2') {
    const one = (document.getElementById('set-site-1') || {}).value || '';
    const two = (document.getElementById('set-site-2') || {}).value || '';
    const arr = [one, two].filter(Boolean);
    api.put('/api/settings', { recruit: { sites: arr } }).then(async () => {
      S.boot.settings = await api.get('/api/settings');
      toast(arr.length ? '招人网站记下了：' + arr.map((k) => (k === '58' ? '58招聘' : PLATFORM[k])).join('、') : '两个都空着？那等于没选招人网站');
      await render({ keepCand: true });
    }).catch(() => toast('没存上，再选一次', 'warn'));
    return;
  }
  if (e.target.id === 'cand-stage') { candState.stage = e.target.value; loadCandidates().then(() => render({ keepCand: true })); }
  if (e.target.id === 'cand-pos') { candState.positionId = e.target.value; loadCandidates().then(() => render({ keepCand: true })); }
  if (e.target.id === 'cand-sort') { candState.sort = e.target.value; savePref({ candSort: candState.sort }); loadCandidates().then(() => render({ keepCand: true })); }
  if (e.target.id === 'rs-f-dept') { rsState().f.dept = e.target.value; rsState().page = 1; await render(); return; }
  if (e.target.id === 'rs-f-emp') { rsState().f.emp = e.target.value; rsState().page = 1; await render(); return; }
  if (e.target.id === 'rs-f-plat') { rsState().f.plat = e.target.value; rsState().page = 1; await render(); return; }
  if (e.target.id === 'rs-f-contact') { rsState().f.contact = e.target.value; rsState().page = 1; await render(); return; }
  if (e.target.id === 'rs-f-time') { rsState().f.time = e.target.value; rsState().page = 1; await render(); return; }
  if (e.target.id === 'rs-f-q') { rsState().f.q = e.target.value; rsState().page = 1; await render(); return; }
  if (e.target.id === 'rs-emp-q') { rsState().empQ = e.target.value; await render(); return; }
  if (e.target.id === 'cand-plat') { candState.platform = e.target.value; savePref({ candPlatform: candState.platform || '' }); loadCandidates().then(() => render({ keepCand: true })); }
  // 岗位知识（§25）：岗位类型 / 招聘地点两个下拉直接落库
  if (e.target.dataset && e.target.dataset.act === 'kq-kind') {
    const p = candState.posDetail;
    if (!p) return;
    postSafe('/api/positions/' + encodeURIComponent(p.id) + '/kind', { kind: e.target.value }).then(async (r) => {
      if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
      candState.posDetail = await api.get('/api/positions/' + p.id);
      await render({ keepCand: true });
      toast('岗位类型已存', 'ok');
    });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'kq-place') {
    const p = candState.posDetail;
    if (!p) return;
    postSafe('/api/positions/' + encodeURIComponent(p.id) + '/place', { siteId: e.target.value }).then(async (r) => {
      if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
      candState.posDetail = await api.get('/api/positions/' + p.id);
      await render({ keepCand: true });
      toast(e.target.value ? '招聘地点挂上了' : '招聘地点已取消', 'ok');
    });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'pref-log-key') { candState.prefLogKey = e.target.value || ''; candState.prefLogOpen = true; render({ keepCand: true }); return; }
  if (e.target.dataset && e.target.dataset.act === 'pref-log-range') { candState.prefLogRange = e.target.value || 'all'; candState.prefLogOpen = true; render({ keepCand: true }); return; }
  if (e.target.dataset && e.target.dataset.act === 'pref-log-who') { candState.prefLogWho = e.target.value || ''; candState.prefLogOpen = true; render({ keepCand: true }); return; }
  if (e.target.dataset && e.target.dataset.act === 'pref-log-dev') { candState.prefLogDevOnly = !!e.target.checked; render({ keepCand: true }); return; }
  if (e.target.dataset && e.target.dataset.act === 'dept-assign') {
    const who = e.target.dataset.m;
    const pick = e.target.value;
    postSafe('/api/departments/assign', { member: who, deptId: pick }).then((r) => {
      if (r && r.ok === false) { toast(r.error || '没归成', 'warn'); return; }
      candState.team = null;
      loadStats('team').then(() => render({ keepCand: true })).then(() => toast('归好了'));
    });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'dept-leader') {
    const deptId = e.target.dataset.id || '';
    const memberId = e.target.value || '';
    postSafe('/api/departments/leader', { deptId: deptId, memberId: memberId }).then((r) => {
      if (r && r.ok === false) { toast(r.error || '没设成', 'warn'); return; }
      candState.team = null;
      loadStats('team').then(() => render({ keepCand: true })).then(() => toast(memberId ? '主管设好了' : '已取消主管'));
    });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'dept-parent') {
    // 改上级（两级）：把这一条连同名字一起存回去，服务端会挡住「自己挂自己 / 三级 / 有子部门还挂别人」。
    const id = e.target.dataset.id || '';
    const nm = e.target.dataset.name || '';
    const pick = e.target.value || '';
    postSafe('/api/departments/save', { id: id, name: nm, parentId: pick }).then((r) => {
      if (r && r.ok === false) { toast(r.error || '没改成', 'warn'); render({ keepCand: true }); return; }
      candState.team = null;
      loadStats('team').then(() => render({ keepCand: true })).then(() => toast(pick ? '挂到上级下面了' : '改成顶级了'));
    });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'team-dept') {
    candState.teamDept = e.target.value || '';
    candState.teamPage = 1;
    render({ keepCand: true });
    return;
  }
  if (e.target.dataset && e.target.dataset.act === 'screen-sel') {
    const p = candState.posDetail;
    if (!p) return;
    const raw = e.target.value;
    const v = raw === '不限' || raw === '' ? null : Number(raw);
    postSafe('/api/positions/' + encodeURIComponent(p.id) + '/hunt', { screen: { [e.target.dataset.k]: v } }).then(async (r) => {
      if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
      candState.posDetail = await api.get('/api/positions/' + p.id);
      await render({ keepCand: true });
    });
    return;
  }
  if (e.target.classList && e.target.classList.contains('hm-sel')) {
    const p = candState.posDetail;
    if (!p) return;
    const k = e.target.dataset.k;
    postSafe('/api/positions/' + encodeURIComponent(p.id) + '/hunt', { hunt: { [k]: e.target.value } }).then(async (r) => {
      if (!r.ok) { toast(r.error || '没存上，再试一次', 'warn'); return; }
      candState.posDetail = await api.get('/api/positions/' + p.id);
      await render({ keepCand: true });
    });
    return;
  }
});

// 工作备注：失焦自动保存（PUT 直存候选人备注，不写跟进流水）
document.addEventListener('blur', async (e) => {
  if (e.target.id !== 'cand-note' || !S.candDetail) return;
  const text = (e.target.value || '').trim().replace(/\s+/g, ' ');
  if (text === (S.candDetail.note || '')) return;
  try {
    const data = await api.put('/api/candidates/' + S.candDetail.id + '/note', { text });
    S.candDetail = data.candidate;
    candState.candidates = null;
    loadCandidates();
    toast('备注已保存');
  } catch (err) { toast('备注保存失败：' + ((err && err.message) || err)); }
}, true);

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'asst-input') { e.preventDefault(); sendAssistant(); }
  if (e.target.id === 'trial-input') { e.preventDefault(); trialPush(e.target.value); }
  if (e.target.id === 'wx-input') { e.preventDefault(); const b = $('[data-act="wx-send"]'); if (b) b.click(); }
  if (e.target.id === 'reply-input' && !e.shiftKey) { e.preventDefault(); const b = $('[data-act="send"]'); if (b) b.click(); }
});

/* 设置保存：从 DOM 收集所有 data-set */
function getByPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}
function setByPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (o[k] == null || typeof o[k] !== 'object') o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
}

async function saveSettings() {
  const cur = JSON.parse(JSON.stringify(S.boot.settings));
  $$('[data-set]').forEach((el) => {
    const path = el.dataset.set;
    let v = el.value;
    if (el.type === 'number') v = Number(v);
    if (path === 'work.start' || path === 'work.end') {
      const [h, m] = v.split(':').map(Number);
      setByPath(cur, path === 'work.start' ? 'work.startMinute' : 'work.endMinute', h * 60 + m);
      return;
    }
    if (/\.\d+$/.test(path)) {
      // 数组下标
      const parent = path.replace(/\.\d+$/, '');
      const idx = Number(path.split('.').pop());
      const arr = getByPath(cur, parent) || [];
      arr[idx] = v;
      setByPath(cur, parent, arr);
      return;
    }
    setByPath(cur, path, v);
  });
  // #20：PUT 失败不再静默——提示原因，本地设置保持原样
  try {
    await api.put('/api/settings', cur);
    S.boot.settings = await api.get('/api/settings');
  } catch (err) {
    toast('设置保存失败：' + ((err && err.message) || err), 'warn');
    return;
  }
  toast('设置已保存');
  await render();
}

async function sendAssistant() {
  const i = document.getElementById('asst-input');
  const text = (i && i.value || '').trim();
  if (!text) return;
  S.assistant.push({ role: 'me', text, at: new Date().toISOString() });
  if (i) i.value = '';
  await render();
  // #20：请求失败时不让用户消息悬空——补一条失败说明并提示重试
  let r;
  try { r = await api.post('/api/assistant', { text }); }
  catch (err) {
    S.assistant.push({ role: 'ai', text: '这条没送出去：' + ((err && err.message) || err) + '。请稍后把问题再发一遍。', at: new Date().toISOString() });
    toast('助手请求失败，请重试', 'warn');
    await render({ focusAsst: true });
    return;
  }
  S.assistant.push({ role: 'ai', text: r.reply, at: new Date().toISOString(), todo: r.todo || [], idle: r.idle || [], lost: r.lost || [], late: r.late || [], stale: r.stale || [], following: r.following || null, lostPositions: r.lostPositions || [], lostReasons: r.lostReasons || [], hires: r.hires || [], iv: r.iv || null, yesterday: r.yesterday || {}, stuck: r.stuck || [] });
  await render({ focusAsst: true });
}

// 保存一条号线：收集该号卡片里的 data-lf 字段（空值 = 沿用默认额度，存成 null）
async function saveLine(id) {
  const els = $$(`[data-line="${id}"][data-lf]`);
  if (!els.length) return;
  const body = {};
  let w0 = null;
  let w1 = null;
  els.forEach((el) => {
    const f = el.dataset.lf;
    const v = el.value;
    if (f === 'window0' || f === 'window1') {
      const n = v === '' ? null : Number(v);
      if (f === 'window0') w0 = n; else w1 = n;
      return;
    }
    if (f === 'perDay' || f === 'intervalMinute') { body[f] = v === '' ? null : Number(v); return; }
    body[f] = v;
  });
  body.window = (w0 == null && w1 == null) ? null : [w0 == null ? 9 : w0, w1 == null ? 20 : w1];
  const r = await postSafe(`/api/lines/${encodeURIComponent(id)}/update`, body);
  if (r.ok) {
    S.boot.settings = await api.get('/api/settings');
    toast('号线已保存');
  } else {
    toast(r.error || '号线保存失败');
  }
  await render();
}

/* 微信聊天助手：整体替换 assistants 数组（服务端 deepMerge 对数组按整值覆盖） */
async function putAssistants(arr) {
  await api.put('/api/settings', { assistants: arr });
  S.boot.settings = await api.get('/api/settings');
}

// 从 DOM 收集 data-aset 字段写回当前选中助手
async function saveAssistant(enable) {
  const arr = JSON.parse(JSON.stringify(S.boot.settings.assistants || []));
  const a = arr.find((x) => x.id === S.asstSel);
  if (!a) return;
  $$('[data-aset]').forEach((el) => {
    const path = el.dataset.aset;
    let v = el.value;
    if (path === 'speak.good' || path === 'speak.bad') v = v.split('\n').map((x) => x.trim()).filter(Boolean);
    setByPath(a, path, v);
  });
  a.flow = a.flow || {};
  const matOn = document.getElementById('asst-materials-on');
  if (matOn) a.flow.materialsOn = matOn.checked;
  const nn = document.getElementById('asst-node-new');
  if (nn && nn.value.trim()) {
    a.flow.nodes = a.flow.nodes || [];
    a.flow.nodes.push(nn.value.trim());
  }
  a.flow.nodes = (a.flow.nodes || []).map((n) => (typeof n === 'string' ? n.trim() : n));
  if ((a.flow.nodes || []).some((n) => !String(typeof n === 'string' ? n : (n && n.name) || '').trim())) {
    toast('请填写固定材料节点名称', 'warn');
    return;
  }
  if ((a.flow.nodes || []).length > 12) { toast('固定材料节点最多 12 个', 'warn'); return; }
  if ((a.flow.nodes || []).some((n) => String(n || '').split(/[、,，]/).map((x) => x.trim()).filter(Boolean).length > 30)) {
    toast('每个节点最多 30 项材料', 'warn');
    return;
  }
  if (enable) a.enabled = true;
  await putAssistants(arr);
  toast(enable ? '助手已保存并启用：候选人都加微信后由此助手接待' : '助手已保存');
  await render();
}

// 试聊：推一条候选人消息 + 本地规则回复
async function trialPush(text) {
  const a = (S.boot.settings.assistants || []).find((x) => x.id === S.asstSel);
  if (!a) return;
  const q = (text || '').trim();
  if (!q) return;
  if (!S.trial || S.trial.id !== a.id) S.trial = { id: a.id, msgs: [], step: 0, siteIdx: 0 };
  const tr = S.trial;
  tr.msgs.push({ role: 'me', text: q });
  tr.msgs.push({ role: 'ai', text: trialReplyFor(a, q, tr) });
  await render({ focusTrial: true });
}

/* ------------------------------ 启动 ------------------------------ */
// 勾选框：只改集合，然后重画（勾选态存在 Set 里，重画不丢）
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (!t || !t.classList || !t.classList.contains('ck')) return;
  if (t.classList.contains('cand-ck')) {
    if (t.checked) candSel.add(t.dataset.id); else candSel.delete(t.dataset.id);
    S.bulkArm = 0;
    await render();
    return;
  }
  if (t.classList.contains('pos-ck')) {
    if (t.checked) posSel.add(t.dataset.id); else posSel.delete(t.dataset.id);
    S.posArm = 0;
    await render();
    return;
  }
});

// 偏好面板：直接改一项 / 勾筛选项 / 导入 JSON
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.id === 'pref-file') {
    const f = t.files && t.files[0];
    t.value = '';
    if (!f) return;
    let body = null;
    try { body = JSON.parse(await f.text()); } catch (err) { return toast('这个文件不是 JSON，没导入', 'warn'); }
    const sc = candState.prefScope === 'device' ? 'device' : 'account';
    // 两层一起导出的文件（带 layers）自动拆回两层，不用人再选一次导进哪层
    if (body && body.layers && typeof body.layers === 'object' && !Array.isArray(body.layers)) {
      const r2 = await postSafe('/api/prefs/preview', { dev: devKey(), layers: body.layers });
      if (!r2.ok) return toast(r2.error || '这份 JSON 读不懂', 'warn');
      candState.prefChecked = {};
      candState.prefPending = { scope: 'both', layers: { account: body.layers.account || {}, device: body.layers.device || {} }, label: '导入的 ' + f.name + '（两层）', parts: r2.parts };
      await render({ keepCand: true });
      toast('这份文件带两层，已经拆好了：账号 ' + ((r2.parts.account || {}).total || 0) + ' 项 / 这台机器 ' + ((r2.parts.device || {}).total || 0) + ' 项');
      return;
    }
    const prefs = (body && body.prefs) || body;
    const r = await postSafe('/api/prefs/preview', { dev: devKey(), scope: sc, prefs: prefs });
    if (!r.ok) return toast(r.error || '这份 JSON 读不懂', 'warn');
    candState.prefChecked = {};
    candState.prefPending = { scope: sc, prefs: prefs, label: '导入的 ' + f.name, add: r.add, overwrite: r.overwrite, clear: r.clear };
    candState.prefReset = false;
    await render({ keepCand: true });
    toast(r.total ? '先看差异，再点「确认导入」' : '这份和现在记的一样，导了也不会变', r.total ? 'ok' : 'warn');
    return;
  }
  const act = t.dataset.act;
  if (act === 'pref-set') {
    const k = t.dataset.k;
    let v = t.value;
    if (k === 'platDays') v = Number(v) || '';
    if (k === 'posHuntMore') v = v === '' ? '' : v === 'true';
    await savePref({ [k]: v });
    await applyPrefs();
    await render({ keepCand: true });
    toast(v === '' ? '这一项改回默认了' : '记住了：' + PREF_LABELS[k] + ' · ' + prefShow(k, v));
    return;
  }
  if (act === 'pref-has') {
    const has = Array.from(document.querySelectorAll('[data-act="pref-has"]')).filter((b) => b.checked).map((b) => b.dataset.v);
    await savePref({ candHas: has });
    await applyPrefs();
    await render({ keepCand: true });
    toast(has.length ? '记住了筛选：' + has.map((x) => PREF_HAS_TEXT[x] || x).join('、') : '筛选改回默认了');
    return;
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target && e.target.closest ? e.target.closest('[data-lang]') : null;
  if (!el) return;
  const lang = el.value === 'en-US' ? 'en-US' : 'zh-CN';
  await api.put('/api/settings', { display: { language: lang } });
  S.boot.settings = await api.get('/api/settings');
  await render();
  toast(lang === 'en-US' ? '界面已切成英文：导航、页面标题、设置分栏名都变了；正文还在逐句翻' : '界面语言：简体中文');
});
document.addEventListener('scroll', (e) => {
  if (e.target && e.target.id === 'pdf-scroll') pdfSyncPage();
}, true);

// 界面偏好：一个账号一份（服务端 db.prefs[账号名]）。启动时读回来，动手时写回去
// 这台机器的编号：偏好里「只记这台机器」的那一层用它分开存（localStorage 一把，不清就一直用）。
function devKey() {
  let v = '';
  try { v = localStorage.getItem('yzDev') || ''; } catch { v = ''; }
  if (!v || !/^[A-Za-z0-9_-]{4,40}$/.test(v)) {
    v = 'dev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try { localStorage.setItem('yzDev', v); } catch { /* 隐私模式下退化成账号一层，不报错 */ }
  }
  return v;
}
// 两级偏好：这台机器记得的打底，账号记得的盖上去。
function mergePrefsLocal() {
  const L = candState.prefLayers || (candState.prefLayers = { account: {}, device: {} });
  candState.prefs = Object.assign({}, L.device || {}, L.account || {});
}

async function applyPrefs() {
  const r = await api.get('/api/prefs?dev=' + encodeURIComponent(devKey())).catch(() => null);
  const p = (r && r.prefs) || {};
  if (p.reconRange) candState.reconRange = p.reconRange;
  if (p.statsRange) S.statsRange = p.statsRange;
  if (p.platPlatform) S.platPlatform = p.platPlatform;
  if (p.platDays) S.platDays = Number(p.platDays) || 14;
  if (p.candSeg) candState.seg = p.candSeg;
  if (p.candSort) candState.sort = p.candSort;
  if (p.candPlatform) candState.platform = p.candPlatform;
  if (Array.isArray(p.candHas)) candState.has = p.candHas.slice(0, 4);
  if (p.posTab) candState.posTab = p.posTab;
  if (p.candView) candState.view = p.candView;
  if (typeof p.posHuntMore === 'boolean') candState.huntMore = p.posHuntMore;
  if (p.reconPfSort) candState.reconPfSort = p.reconPfSort;
  if (typeof p.reconByPf === 'boolean') candState.reconByPf = p.reconByPf;
  if (p.statsTab) candState.statsTab = p.statsTab;
  if (p.wxCur && !candState.wxCurTouched) candState.wxCur = p.wxCur;
  candState.prefs = p;
  candState.prefAccount = (r && r.account) || '';
  candState.prefDev = (r && r.device) || '';
  candState.prefLayers = (r && r.layers) || { account: {}, device: {} };
  candState.prefScope = candState.prefScope || 'account';
  candState.prefAccounts = (r && r.accounts) || [];
  candState.prefDropped = (r && r.dropped) || [];
  candState.prefResets = (r && r.resets) || [];
  candState.prefDev = (r && r.device) || candState.prefDev || '';
  candState.prefLog = (r && r.log) || [];
  candState.prefWhos = (r && r.whos) || [];
  candState.prefChanged = (r && r.changed) || {};
  mergePrefsLocal();
}
// scope: 'account'（默认，跟账号走）| 'device'（只记这台机器）
async function savePref(patch, scope) {
  const sc = scope || candState.prefScope || 'account';
  const L = candState.prefLayers || (candState.prefLayers = { account: {}, device: {} });
  const layer = Object.assign({}, L[sc] || {});
  Object.keys(patch || {}).forEach((k) => {
    const v = patch[k];
    if (v === '' || v == null || (Array.isArray(v) && !v.length)) delete layer[k];
    else layer[k] = v;
  });
  L[sc] = layer;
  mergePrefsLocal();
  // 服务端 prefsSave 回的就是一份完整状态，顺手把改动记录/每项最近一次刷新掉，
  // 不然改完还得刷页面才看得到「改动记录」多一条（§47.2 踩过）。
  // 等 POST 回来再往上走（它是 async 的，调用方 await 一下，改动记录当次就刷新 + 重画，
  // 不用刷页面才看得到新记的一条，§47.2 踩过）。
  const r = await postSafe('/api/prefs', Object.assign({ dev: devKey(), scope: sc }, patch || {})).catch(() => null);
  if (r && r.ok) {
    if (Array.isArray(r.log)) candState.prefLog = r.log;
    if (Array.isArray(r.whos)) candState.prefWhos = r.whos;
    if (r.changed) candState.prefChanged = r.changed;
    if (Array.isArray(r.resets)) candState.prefResets = r.resets;
  }
}

async function boot() {
  try {
    // §88：先查登录门状态。启用且未登录时直接出登录页，不去取 bootstrap（那条会被 401 挡下）
    // #30：会话接口失败不再 fail-open 假装已登录——提示重试并停留在登录态。
    // 单机 auth 关闭时该接口正常返回 {enabled:false, loggedIn:true}，走上面的成功分支，不受影响。
    try { S.auth = await api.get('/api/auth/session'); }
    catch (e) {
      S.auth = { enabled: true, loggedIn: false, hasPassword: true, teamMode: false, message: '会话状态获取失败，请重试' };
      document.getElementById('app').innerHTML = renderLogin();
      toast('会话状态获取失败，请重试', 'warn');
      return;
    }
    if (S.auth.enabled && !S.auth.loggedIn) {
      document.getElementById('app').innerHTML = renderLogin();
      return;
    }
    S.boot = await api.get('/api/bootstrap');
    S.browserAlert = S.boot.browserAlert || { show: false, title: '', detail: '' };
    await applyPrefs();
    if (S.boot.settings && S.boot.settings.display && S.boot.settings.display.theme !== 'default') {
      document.documentElement.dataset.theme = S.boot.settings.display.theme;
    }
    if (!location.hash) location.hash = '#/today';
    await render();
    // §90 #3：受控浏览器异常态每 15 秒核对一次；进程崩溃后不必刷新页面就能挂出横幅，恢复后也能自动收起。
    setInterval(refreshBrowserAlert, 15000);
  } catch (e) {
    document.getElementById('app').innerHTML = `<div class="empty-state" style="height:100vh">
      <div>连不上本地服务：${esc(e.message)}</div>
      <div class="muted">先在项目目录里运行 node server.js</div>
    </div>`;
  }
}

// #20：未捕获的 Promise 异常兜底（节流 5 秒，避免连续失败刷屏）
let lastUnhandledAt = 0;
window.addEventListener('unhandledrejection', (e) => {
  console.error('[unhandledrejection]', e.reason);
  const now = Date.now();
  if (now - lastUnhandledAt > 5000) {
    lastUnhandledAt = now;
    toast('页面加载失败，刷新重试', 'warn');
  }
});

boot();
