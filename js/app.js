/* =============================================================
   安静成长岛 · 原型交互
   —— 每个儿童端页面只有一个明显主按钮；
   —— 流程奖励「过程行为」，不记录分数与连续；
   —— 休息 / 计时等待已加速，便于演示。
   ============================================================= */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- 屏幕注册 ---------- */
  var SCREENS = [
    { id: 'welcome',   en: 'LAUNCH' },
    { id: 'home',      en: 'TODAY' },
    { id: 'body',      en: 'BODY CHECK-IN' },
    { id: 'calm',      en: 'CALM 5-4-3-2-1' },
    { id: 'breath',    en: 'SHELL BREATH 3' },
    { id: 'move',      en: 'MOVE 30S' },
    { id: 'step',      en: 'FIRST STEP 2MIN' },
    { id: 'rest',      en: 'REST' },
    { id: 'fish',      en: 'SLOW FISH COLORING' },
    { id: 'find',      en: 'FIND 5 CIRCLES' },
    { id: 'restclose', en: 'LANDING' },
    { id: 'growth',    en: 'GROWTH TREE' },
    { id: 'clues',     en: 'HOMEWORK SOS' },
    { id: 'parent',    en: 'PARENT GATE' },
    { id: 'observe',   en: 'OBSERVE & CLINIC' },
    { id: 'privacy',   en: 'ABOUT & PRIVACY' }
  ];

  var RING_C = 163.36;
  var ACCEL = new URLSearchParams(location.search).get('fast') === '1' ? 6 : 1; /* 正式版 1:1 真实时间；?fast=1 用于快速演示 */

  var S = {
    records: {},
    collected: {},
    history: {},
    day: '',
    daysVisited: 0,
    stats: { calm: 0, breath: 0, move: 0, step: 0, rest: 0, clues: 0 },
    /* 家长观察（只有家长端可见；孩子端任何页面都不显示这份数据） */
    obs: {},
    customTask: '',
    name: '',
    ageTier: 'mid',
    ageTierChosen: false,
    /* 家长设置：全部会持久化，刷新/重开不丢 */
    settings: { suggest: 0, rest: 5, noAnswer: true, sound: true, autoRead: false, quiet: false },
    praise: '',
    sessionDone: 0,
    bodyPick: null,
    pendingBody: null,
    resumeScreen: null,
    lastCompletedAction: null,
    calm: { i: 0, done: false },
    breath: { running: false, done: false, t: 0 },
    move: { running: false, sec: 0, done: false },
    step: { running: false, sec: 0, done: false, task: 0, chips: [] },
    rest: { running: false, pct: 0, title: '听一段慢慢海浪' },
    restclose: { checks: [] },
    fish: {},
    find: { found: [] },
    ownMoments: [],
    declinedOnce: false,
    lastBody: null,
    curSug: null,
    homeAction: null,
    moveActionIdx: 0
  };

  /* ---------- 存档版本 + 每日翻篇 ----------
     成长记录是"今天"的事：跨天打开时把昨天的归档进 history，今天从零开始。
     不清零的话，孩子用完第一天，所有勾和收藏就永远亮着，第二天毫无变化。 */
  var STORE_VERSION = 5;
  function todayKey(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function pruneHistory() {
    var keys = Object.keys(S.history).sort();
    while (keys.length > 14) { delete S.history[keys.shift()]; }
  }
  function rolloverIfNeeded() {
    var today = todayKey();
    if (S.day === today) return false;
    if (S.day) {
      var keys = Object.keys(S.records || {});
      if (keys.length > 0) S.history[S.day] = { n: keys.length, k: keys };
      pruneHistory();
    }
    S.records = {};
    S.sessionDone = 0;
    S.lastCompletedAction = null;
    S.day = today;
    S.daysVisited = (S.daysVisited || 0) + 1; /* 累计天数：只会增加，不会因为断档而清零 */
    return true;
  }

  var timers = {};
  var fxEls = []; // 临时特效元素（流星 / 飘叶），导航时统一清理
  function every(name, ms, fn) { stop(name); timers[name] = setInterval(fn, ms); }
  function stop(name) { if (timers[name]) { clearInterval(timers[name]); delete timers[name]; } }
  function stopAll() { 
    Object.keys(timers).forEach(stop);
    // 清理临时特效元素，避免切换页面后残留
    fxEls.forEach(function (el) { try { el.remove(); } catch (e) {} });
    fxEls = [];
  }

  /* 时间戳制计时：手机锁屏或切到后台时，浏览器会节流 setInterval；
     用真实流逝的时间计算进度，回到前台就能立刻追平，不会“偷走”孩子的休息和呼吸。 */
  function syncAllTimers() {
    if (typeof breathSync === 'function' && breath.running) breathSync();
    if (S.move && S.move.running) moveSync();
    if (S.step && S.step.running) stepSync();
    if (S.rest && S.rest.running) restSync();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    var id = document.body.getAttribute('data-screen');
    if (id === 'breath' && breath.running) breathTick();
    else if (id === 'move' && S.move.running) moveTick();
    else if (id === 'step' && S.step.running) stepTick();
    else if (id === 'rest' && S.rest.running) restTick();
  });

  /* ---------- 成长记录（过程行为） ---------- */
  var RECS = {
    started:  { text: '我开始了',        dot: 'var(--gold-pale)',  color: 'var(--gold-deep)',  icon: 'i-sun' },
    said:     { text: '我说出来了',      dot: 'var(--mist-pale)',  color: 'var(--mist-deep)',  icon: 'i-cloud' },
    paused:   { text: '我停了一下',      dot: 'var(--sage-pale)',  color: 'var(--green)',      icon: 'i-check' },
    tried:    { text: '我试了一步',      dot: '#E4EDDF',           color: 'var(--green)',      icon: 'i-feet' },
    returned: { text: '我休息后回来了',  dot: 'rgba(39,96,97,.14)',color: 'var(--teal)',       icon: 'i-waves' },
    checked:  { text: '我自己检查了一遍',dot: '#EFE7D2',           color: '#8A7A52',           icon: 'i-searchcheck' }
  };
  var REC_ORDER = ['checked', 'returned', 'tried', 'paused', 'said', 'started'];

  function loadRecords() {
    try {
      var raw = JSON.parse(localStorage.getItem('qgi-records') || '{}') || {};
      S.records = raw.r || {};
      S.collected = raw.c || {};
      S.history = (raw.history && typeof raw.history === 'object') ? raw.history : {};
      S.obs = (raw.obs && typeof raw.obs === 'object') ? raw.obs : {};
      S.day = typeof raw.day === 'string' ? raw.day : '';
      if (raw.stats && typeof raw.stats === 'object') {
        ['calm', 'breath', 'move', 'step', 'rest', 'clues'].forEach(function (k) {
          if (typeof raw.stats[k] === 'number' && raw.stats[k] > 0) S.stats[k] = raw.stats[k];
        });
      }
      if (typeof raw.customTask === 'string') S.customTask = raw.customTask.trim().slice(0, 16);
      if (typeof raw.taskIdx === 'number' && raw.taskIdx >= -1 && raw.taskIdx <= 4) S.step.task = raw.taskIdx;
      var progress = raw.progress && typeof raw.progress === 'object' ? raw.progress : {};
      if (progress.calm && typeof progress.calm.i === 'number') S.calm.i = Math.max(0, Math.min(4, Math.floor(progress.calm.i)));
      if (progress.breath && typeof progress.breath.t === 'number') S.breath.t = Math.max(0, Math.min(24, progress.breath.t));
      if (progress.move && typeof progress.move.sec === 'number') S.move.sec = Math.max(0, Math.min(60, progress.move.sec));
      if (progress.move && typeof progress.move.action === 'number') S.moveActionIdx = Math.max(0, Math.min(3, Math.floor(progress.move.action)));
      if (progress.step && typeof progress.step.sec === 'number') S.step.sec = Math.max(0, Math.min(120, progress.step.sec));
      if (progress.step && Array.isArray(progress.step.chips)) S.step.chips = progress.step.chips.slice(0, 3).map(Boolean);
      if (progress.rest && typeof progress.rest.pct === 'number') S.rest.pct = Math.max(0, Math.min(99, progress.rest.pct));
      if (progress.rest && typeof progress.rest.title === 'string') S.rest.title = progress.rest.title.slice(0, 32);
      if (progress.restclose && Array.isArray(progress.restclose.checks)) S.restclose.checks = progress.restclose.checks.slice(0, 3).map(Boolean);
      if (progress.fish && typeof progress.fish === 'object') {
        var fp = {};
        ['body', 'tail', 'finTop', 'finBottom', 'spot1', 'spot2'].forEach(function (k) {
          if (typeof progress.fish[k] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(progress.fish[k])) fp[k] = progress.fish[k];
        });
        S.fish = fp;
      }
      if (progress.find && Array.isArray(progress.find.found)) {
        S.find.found = progress.find.found.filter(function (i) { return typeof i === 'number' && i >= 0 && i <= 4; }).slice(0, 5);
      }
      if (Array.isArray(raw.ownMoments)) {
        S.ownMoments = raw.ownMoments.filter(function (m) {
          return m && typeof m.t === 'string' && m.t.trim() && /^\d{4}-\d{2}-\d{2}$/.test(m.d || '');
        }).slice(-30).map(function (m) { return { t: m.t.trim().slice(0, 16), d: m.d }; });
      }
      if (raw.body) S.lastBody = raw.body;
      if (['cloud', 'spring', 'fire', 'battery', 'green'].indexOf(raw.pendingBody) >= 0) S.pendingBody = raw.pendingBody;
      if (['calm', 'breath', 'move', 'step', 'rest', 'restclose'].indexOf(raw.resumeScreen) >= 0) S.resumeScreen = raw.resumeScreen;
      if (['calm', 'breath', 'move', 'step', 'rest', 'clues'].indexOf(raw.lastCompletedAction) >= 0) S.lastCompletedAction = raw.lastCompletedAction;
      if (typeof raw.sessionDone === 'number' && raw.sessionDone >= 0) S.sessionDone = Math.min(3, raw.sessionDone);
      if (raw.name) S.name = raw.name;
      if (raw.tier && ['young', 'mid', 'teen'].indexOf(raw.tier) >= 0) { S.ageTier = raw.tier; S.ageTierChosen = true; }
      /* 家长设置：老版本存档没有这些字段时保持默认，不报错 */
      if (raw.settings && typeof raw.settings === 'object') {
        if ([0, 1, 2, 3, 4].indexOf(raw.settings.suggest) >= 0) S.settings.suggest = raw.settings.suggest;
        if ([3, 5, 10].indexOf(raw.settings.rest) >= 0) S.settings.rest = raw.settings.rest;
        if (typeof raw.settings.noAnswer === 'boolean') S.settings.noAnswer = raw.settings.noAnswer;
        if (typeof raw.settings.sound === 'boolean') S.settings.sound = raw.settings.sound;
        if (typeof raw.settings.autoRead === 'boolean') S.settings.autoRead = raw.settings.autoRead;
        if (typeof raw.settings.quiet === 'boolean') S.settings.quiet = raw.settings.quiet;
      }
      if (typeof raw.praise === 'string' && raw.praise.trim()) S.praise = raw.praise.trim();
      if (typeof raw.days === 'number' && raw.days > 0) S.daysVisited = raw.days;
      /* 老存档（没有 day 字段）：把现有记录当作今天，避免一进来就全部清空 */
      if (!S.day) {
        S.day = todayKey();
        S.daysVisited = Math.max(1, S.daysVisited || 0);
        saveRecords();
      } else if (rolloverIfNeeded()) {
        saveRecords(); /* 翻篇后立刻落盘，避免同一天反复归档 */
      }
    } catch (e) { S.records = {}; S.day = todayKey(); S.daysVisited = Math.max(1, S.daysVisited || 0); }
  }
  function saveRecords() {
    try {
      localStorage.setItem('qgi-records', JSON.stringify({
        v: STORE_VERSION,
        r: S.records, c: S.collected, stats: S.stats, history: S.history, obs: S.obs, day: S.day, days: S.daysVisited,
        customTask: S.customTask, taskIdx: S.step.task,
        body: S.lastBody, name: S.name, tier: S.ageTier,
        pendingBody: S.pendingBody, resumeScreen: S.resumeScreen,
        lastCompletedAction: S.lastCompletedAction, sessionDone: S.sessionDone,
        settings: S.settings, praise: S.praise, ownMoments: S.ownMoments,
        progress: {
          calm: { i: S.calm.i },
          breath: { t: S.breath.t },
          move: { sec: S.move.sec, action: S.moveActionIdx },
          step: { sec: S.step.sec, chips: S.step.chips },
          rest: { pct: S.rest.pct, title: S.rest.title },
          restclose: { checks: S.restclose.checks },
          fish: S.fish || {},
          find: { found: (S.find && S.find.found) || [] }
        }
      }));
    } catch (e) {}
  }
  var lastProgressWrite = 0;
  function saveProgressMaybe() {
    var now = Date.now();
    if (now - lastProgressWrite >= 1000) {
      lastProgressWrite = now;
      saveRecords();
    }
  }
  function bumpStat(kind, colKey) {
    if (S.stats[kind] != null) S.stats[kind]++;
    if (colKey) S.collected[colKey] = true;
    saveRecords();
    renderGrowth();
    applyParentUI();
  }
  var MUTE = false;
  function record(key, silent) {
    if (!RECS[key]) return;
    rolloverIfNeeded();
    var isNew = !S.records[key];
    S.records[key] = true;
    saveRecords();
    renderGrowth();
    renderMem();
    if (isNew) renderHome();
    if (!silent && !MUTE) toast('小岛记下了：' + RECS[key].text);
  }
  function toggleRecord(key) {
    if (!RECS[key]) return;
    rolloverIfNeeded();
    if (S.records[key]) { delete S.records[key]; toast('先放回小口袋里'); }
    else { S.records[key] = true; toast('小岛记下了：' + RECS[key].text); }
    saveRecords();
    renderGrowth();
    renderMem();
  }

  function renderGrowth() {
    var doneCount = 0;
    $$('#scr-growth .check-row').forEach(function (row) {
      var on = !!S.records[row.getAttribute('data-rec')];
      row.classList.toggle('done', on);
      if (on) doneCount++;
    });
    /* 收藏卡：真正根据孩子是否完成过点亮，不再死板 */
    var colCount = 0;
    $$('#collectStrip .ccard[data-col]').forEach(function (card) {
      var k = card.getAttribute('data-col');
      var on = !!S.collected[k] ||
               (k === 'calm' && (S.stats.calm > 0 || S.stats.breath > 0)) ||
               (k === 'move' && S.stats.move > 0) ||
               (k === 'step' && (S.stats.step > 0 || !!S.records.started)) ||
               (k === 'rest' && (S.stats.rest > 0 || !!S.records.returned));
      card.classList.toggle('on', on);
      if (on) colCount++;
    });
    /* 成长树年轮：按已点亮的过程行为数量从内向外浮现，嫩芽随进度长大 */
    var activeRings = Math.min(5, Math.max(1, doneCount + (colCount > 0 ? 1 : 0)));
    $$('#treeArt .tree-ring').forEach(function (ring) {
      var rIdx = parseInt(ring.getAttribute('data-ring'), 10);
      ring.classList.toggle('on', rIdx <= activeRings);
    });
    var sprout = $('#treeSprout');
    if (sprout) {
      sprout.setAttribute('data-stage', String(Math.min(4, doneCount)));
    }
    var tt = $('#treeTitle');
    if (tt) {
      tt.textContent = doneCount === 0
        ? '小树正在等你来'
        : '树记住了这 ' + doneCount + ' 份努力';
    }
    renderDayStrip();
    renderInsights(); /* 只用孩子自己看得到的记录，家长观察一律不进孩子端 */
    renderOwnMoments();
    applyPraise(); /* 家长写的鼓励语，始终显示在「今天的鼓励」卡上 */
  }

  /* ---------- 自己记一件小事：孩子自己写下的，也算数 ---------- */
  function ownMomentDay(d) {
    var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d || '');
    return m ? (parseInt(m[1], 10)) + ' 月 ' + (parseInt(m[2], 10)) + ' 日' : '';
  }
  function renderOwnMoments() {
    var list = $('#momentList');
    if (!list) return;
    var arr = Array.isArray(S.ownMoments) ? S.ownMoments : [];
    if (!arr.length) {
      list.innerHTML = '<p class="tiny-note" style="margin-top:4px">想到了就写一句。不想写也没关系。</p>';
      return;
    }
    list.innerHTML = arr.slice(-6).reverse().map(function (m) {
      var when = m.d === S.day ? '' : ownMomentDay(m.d);
      return '<div class="moment-item"><span class="moment-dot"></span><span>' +
        (when ? '<i>' + escapeHTML(when) + '</i>' : '') + escapeHTML(m.t) + '</span></div>';
    }).join('');
  }
  function addOwnMoment() {
    var input = $('#momentInput');
    if (!input) return;
    var t = input.value.replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!t) { toast('写一件你做到的小事吧'); input.focus(); return; }
    if (!Array.isArray(S.ownMoments)) S.ownMoments = [];
    S.ownMoments.push({ t: t, d: todayKey() });
    if (S.ownMoments.length > 30) S.ownMoments = S.ownMoments.slice(-30);
    input.value = '';
    saveRecords();
    renderOwnMoments();
    toast('小岛记下了：' + t);
    if (S.settings.sound) { try { softTone(620, 0.1, 0.05); } catch (err) {} }
  }
  var momentAdd = $('#momentAdd');
  if (momentAdd) momentAdd.addEventListener('click', addOwnMoment);
  var momentInput = $('#momentInput');
  if (momentInput) {
    momentInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addOwnMoment(); }
    });
  }

  /* 最近 7 天：只标"哪天有小岛陪着做过事"，不数连续、不打分 */
  function renderDayStrip() {
    var host = $('#dayStrip');
    if (!host) return;
    var names = ['日', '一', '二', '三', '四', '五', '六'];
    var html = '';
    var weekTotal = 0;
    for (var i = 6; i >= 0; i--) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      var key = todayKey(d);
      var n = (i === 0)
        ? Object.keys(S.records || {}).length
        : ((S.history[key] && S.history[key].n) || 0);
      if (n > 0) weekTotal += n;
      html += '<div class="day-cell' + (n > 0 ? ' on' : '') + (i === 0 ? ' today' : '') + '">' +
        '<span class="day-dot"></span>' +
        '<span class="day-name">' + (i === 0 ? '今天' : '周' + names[d.getDay()]) + '</span></div>';
    }
    host.innerHTML = html;
    var week = $('#weekNote');
    if (week) {
      week.textContent = weekTotal > 0
        ? '这 7 天，小岛陪你做了 ' + weekTotal + ' 件小事。'
        : '这 7 天还没有记录。哪一天开始都可以。';
    }
  }

  /* 小岛看到的：只从孩子自己可见的记录里找规律，不做判断、不做诊断，
     也不用家长端的观察数据（那是给大人和医生的，不该回流成对孩子的评价）。 */
  function renderInsights() {
    var host = $('#insightList');
    if (!host) return;
    var returned = (S.records.returned ? 1 : 0) + (S.stats.rest || 0);
    var started = (S.records.started ? 1 : 0) + (S.stats.step || 0);
    var calmed = (S.records.said ? 1 : 0) + (S.stats.calm || 0) + (S.stats.breath || 0);
    /* 只挑最有意义的一两件说，不做计数面板：次数是弱证据，语气比数字重要 */
    var pool = [
      { n: returned, ico: 'i-waves', bg: 'rgba(39,96,97,.14)', c: 'var(--teal)',
        one: '你今天休息后又回来了', many: '你休息后回来过', d: '回来本身就是一种本事。' },
      { n: started, ico: 'i-book', bg: 'var(--gold-pale)', c: 'var(--gold-deep)',
        one: '你今天开始了第一小步', many: '你开始过', d: '开始比做完更难，你已经会了。' },
      { n: calmed, ico: 'i-cloud', bg: 'var(--mist-pale)', c: 'var(--mist-deep)',
        one: '你今天让脑袋安静下来了', many: '你让脑袋安静过', d: '不是靠忍，是靠找到方法。' }
    ].filter(function (p) { return p.n > 0; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 2);

    var lines = pool.map(function (p) {
      return { ico: p.ico, bg: p.bg, c: p.c,
        t: p.n === 1 ? p.one : p.many + ' ' + p.n + ' 次', d: p.d };
    });
    var best = bestDayOfWeek();
    if (best) {
      lines.push({ ico: 'i-sun', bg: 'var(--gold-pale)', c: 'var(--gold-deep)',
        t: (best.name === '今天' ? '今天你做了 ' : '这周' + best.name + '你做了 ') + best.n + ' 件小事',
        d: best.name === '今天' ? '今天好像更顺一点，可以记住它。' : '那天好像更顺一点，可以记住它。' });
    }
    if (!lines.length) {
      host.innerHTML = '<p class="body-sm" style="color:var(--ink-3)">记录还很少。等再多做几件小事，小岛会试着说说它看到的样子。</p>';
      return;
    }
    host.innerHTML = lines.slice(0, 3).map(function (l) {
      return '<div class="mem-row">' +
        '<span class="mem-dot" style="background:' + l.bg + ';color:' + l.c + '">' +
        '<svg class="ic"><use href="#' + l.ico + '"/></svg></span>' +
        '<span><span class="body-sm" style="font-weight:700">' + l.t + '</span>' +
        '<span class="tiny-note" style="display:block;text-align:left;margin-top:1px">' + l.d + '</span></span></div>';
    }).join('');
  }
  function bestDayOfWeek() {
    var names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var best = null;
    for (var i = 0; i < 7; i++) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      var key = todayKey(d);
      var n = (i === 0) ? Object.keys(S.records || {}).length : ((S.history[key] && S.history[key].n) || 0);
      if (n >= 2 && (!best || n > best.n)) best = { n: n, name: i === 0 ? '今天' : names[d.getDay()] };
    }
    return best;
  }

  function renderMem() {
    var list = $('#memList');
    if (!list) return;
    var keys = REC_ORDER.filter(function (k) { return S.records[k]; }).slice(-2).reverse();
    if (!keys.length) {
      var curT = getCurTaskObj();
      list.innerHTML =
        '<div class="mem-row">' +
          '<span class="mem-dot" style="background:var(--sage-pale);color:var(--green)"><svg class="ic"><use href="#i-leaf"/></svg></span>' +
          '<span class="body-sm" style="font-weight:600">今天还没有记录，从一件小事开始就好</span></div>' +
        '<div class="mem-row">' +
          '<span class="mem-dot" style="background:var(--gold-pale);color:var(--gold-deep)"><svg class="ic"><use href="#i-sun"/></svg></span>' +
          '<span class="body-sm" style="font-weight:600">第一小步：' + curT.t + '</span></div>';
      return;
    }
    var html = keys.map(function (k) {
      var r = RECS[k];
      return '<div class="mem-row">' +
        '<span class="mem-dot" style="background:' + r.dot + ';color:' + r.color + '">' +
        '<svg class="ic"><use href="#' + r.icon + '"/></svg></span>' +
        '<span class="body-sm" style="font-weight:600">' + r.text + '</span></div>';
    }).join('');
    list.innerHTML = html;
  }

  /* ---------- Toast ---------- */
  var toastTimer = null;
  function toast(text) {
    var el = $('#toast');
    $('#toastText').textContent = text;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  /* ---------- 导航 ---------- */
  var NO_GATE = false;   /* ?nogate=1：评审/自动化测试时跳过家长门禁 */
  var gateUnlocked = false;
  var gateTimer = null;
  var gateTarget = 'parent';
  var RESUMABLE_SCREENS = { calm: true, breath: true, move: true, step: true, rest: true, restclose: true };
  function goto(id) {
    if (!SCREENS.some(function (s) { return s.id === id; })) id = 'welcome';
    var from = document.body.getAttribute('data-screen') || '';
    var resumeExisting = id === S.resumeScreen;
    if (id !== 'parent') gateUnlocked = false;
    if (id === 'parent' && !gateUnlocked && !NO_GATE) { openGate('parent'); return; }
    syncAllTimers();
    stopAll();
    if (from && from !== id && RESUMABLE_SCREENS[from]) {
      if (from === 'breath') breath.running = false;
      if (from === 'move') S.move.running = false;
      if (from === 'step') S.step.running = false;
      if (from === 'rest') { S.rest.running = false; stopNature(); }
      saveRecords();
    }
    if (RESUMABLE_SCREENS[id]) {
      S.resumeScreen = id;
      saveRecords();
    }
    stopAllSpeech();
    stopNature();
    document.body.setAttribute('data-screen', id);
    $$('.screen').forEach(function (sec) {
      sec.classList.toggle('active', sec.id === 'scr-' + id);
    });
    $$('.tab').forEach(function (tab) {
      tab.classList.toggle('active', tab.getAttribute('data-goto') === id);
    });
    $$('.rail-item').forEach(function (item) {
      item.classList.toggle('active', item.getAttribute('data-goto') === id);
    });
    var vp = $('#viewport');
    if (vp) vp.scrollTop = 0;

    if (id === 'calm') resetCalm(resumeExisting);
    if (id === 'breath') resetBreath(resumeExisting);
    if (id === 'welcome') applyWelcome();
    if (id === 'move') resetMove(resumeExisting);
    if (id === 'step') resetStep(resumeExisting);
    if (id === 'rest') resetRest(resumeExisting);
    if (id === 'fish') resetFish();
    if (id === 'find') resetFind();
    if (id === 'restclose') { resetRestClose(); startWaves(); }
    if (id === 'clues') resetClues();   /* 每次进来都是干净的四步法 */
    if (id === 'observe') renderObserve();
    /* 每次回到首页都重新决定建议：孩子选了身体状态、家长改了设置、
       时间变了，首页都必须是当下这一条，而不是启动时那条旧的 */
    if (id === 'home') renderHome();
    staggerContent();
    updateTabInd();
    if (S.settings.autoRead) setTimeout(function () { autoSpeak(id); }, 380);
  }

  /* 内容 stagger 入场：屏幕切换时每个子块错峰浮现（高级感的关键） */
  function staggerContent() {
    if (!motionOK()) return;
    var scr = document.querySelector('.screen.active .content');
    if (!scr) return;
    Array.prototype.forEach.call(scr.children, function (el, i) {
      el.classList.remove('stag');
      if (el.style) el.style.animationDelay = (i * 45) + 'ms';
      void el.offsetWidth;
      el.classList.add('stag');
      /* 兜底：即使 animationend 被系统/后台标签页吞掉，也一定会恢复可见 */
      if (el._stagTimer) clearTimeout(el._stagTimer);
      el._stagTimer = setTimeout(function () {
        el.classList.remove('stag');
        if (el.style) el.style.animationDelay = '';
      }, 1400);
      el.addEventListener('animationend', function h(ev) {
        if (ev.animationName !== 'stagIn') return;
        el.classList.remove('stag');
        if (el.style) el.style.animationDelay = '';
        if (el._stagTimer) { clearTimeout(el._stagTimer); el._stagTimer = null; }
        el.removeEventListener('animationend', h);
      });
    });
  }

  /* 底部标签滑动指示器 */
  function updateTabInd() {
    var ind = $('#tabInd');
    if (!ind) return;
    var t = document.querySelector('.tab.active');
    if (!t) { ind.style.opacity = '0'; return; }
    ind.style.opacity = '1';
    ind.style.width = Math.max(56, t.offsetWidth - 12) + 'px';
    ind.style.transform = 'translateX(' + (t.offsetLeft + 6) + 'px)';
  }

  /* 原型侧栏 */
  function buildRail() {
    var list = $('#railList');
    list.innerHTML = SCREENS.map(function (s, i) {
      var name = $('#scr-' + s.id).getAttribute('data-name');
      return '<button class="rail-item" data-goto="' + s.id + '">' +
        '<span class="rail-num">' + String(i + 1).padStart(2, '0') + '</span>' + name + '</button>';
    }).join('');
  }

  /* 全局点击代理 */
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-goto]');
    if (g) { goto(g.getAttribute('data-goto')); return; }
    var row = e.target.closest('.check-row[data-rec]');
    if (row) {
      var turningOn = !S.records[row.getAttribute('data-rec')];
      toggleRecord(row.getAttribute('data-rec'));
      if (turningOn) { burstAt(row, 12); floatHeart(row); }
      return;
    }
  });

  /* ---------- 首页：8 种建议池 + 本地决策引擎（纯规则，零模型零后台） ----------
     决策优先级：会话收尾兜底 > 孩子刚选的身体状态 > 时段安全线 > 家长预设 > 按时间 */
  var SUGGESTIONS = {
    observe:   { label: '先安静一下',   title: '先让脑袋安静一下', desc: '不用想作业。跟着提示找 5 个看到的东西，做完就算回来了。',       time: '约 2 分钟', goto: 'calm',  btn: '我准备好了' },
    breath:    { label: '贝壳呼吸',     title: '跟贝壳呼吸 3 次', desc: '心里发紧、发热的时候，用这个。3 次呼吸，大约 1 分钟。',         time: '约 1 分钟', goto: 'breath', btn: '我准备好了' },
    move:      { label: '先动一动',     title: '先来 30 秒动一动', desc: '身体想动的话，先帮它放放电，再慢慢回来。',                     time: '约 1 分钟', goto: 'move',  btn: '我准备好了' },
    step:      { label: '先做一小步',   title: '先做 2 分钟小步', desc: '只开始一件事。打开就可以停一下，中断不算失败。',               time: '约 2 分钟', goto: 'step',  btn: '我准备好了' },
    waves:     { label: '听海浪',       title: '可以休息 5 分钟', desc: '听一段慢慢海浪。声音会慢慢变小，结束回下一小步。',             time: '约 5 分钟', goto: 'rest',  btn: '我想休息' },
    forest:    { label: '听森林风',     title: '听一阵森林风',   desc: '树叶沙沙，风一阵一阵地吹。',                                   time: '约 5 分钟', goto: 'rest',  btn: '我想听' },
    idle:      { label: '待一会儿',     title: '那就待一会儿',   desc: '什么都不用做。跟着泡泡呼吸，想动了再说。',                       time: '不着急',   goto: '_breatheCard', btn: '陪我待一会儿' },
    doneToday: { label: '今天已经够啦', title: '今天已经够啦',   desc: '小岛也要休息啦。明天它还在这儿等你。',                           time: '今天到此',  goto: '_bye',  btn: '明天见' }
  };
  var RESUME_SUGGESTIONS = {
    calm:   { id: 'observe', label: '安顿一下', title: '回到刚才的观察', desc: '从刚才停下的地方继续。找到下一个东西就好。', time: '不着急', btn: '继续刚才的观察' },
    breath: { id: 'breath', label: '贝壳呼吸', title: '回到贝壳这边', desc: '做一半也没关系。可以继续，也可以重新开始。', time: '不着急', btn: '继续呼吸' },
    move:   { id: 'move', label: '动一动', title: '接着动一小会儿', desc: '从舒服的动作开始，想停下时随时可以停。', time: '不着急', btn: '继续动一动' },
    step:   { id: 'step', label: '做一小步', title: '接着刚才那一小步', desc: '刚才选的任务还在这里。重新开始也可以，想停也可以。', time: '不着急', btn: '继续这一小步' },
    rest:   { id: 'waves', label: '休息一下', title: '接着休息一会儿', desc: '可以重新听一段，也可以直接回到小岛。', time: '按自己的节奏', btn: '继续休息' },
    restclose: { id: 'waves', label: '休息收尾', title: '把休息轻轻收好', desc: '喝一口水，伸一下手。然后回到你想做的那一步。', time: '慢慢来', btn: '继续收尾' }
  };
  var FOLLOWUP_SUGGESTION = { calm: 'step', breath: 'step', move: 'step', step: 'waves', rest: 'step', clues: 'waves' };
  var NEXT_PATH_LABEL = {
    observe: '做一小步', breath: '做一小步', move: '做一小步',
    step: '休息一下', waves: '把休息轻轻收好', forest: '把休息轻轻收好',
    idle: '等你想好了再说', doneToday: '明天再来'
  };
  function completePathAction(id) {
    S.sessionDone = Math.min(3, (S.sessionDone || 0) + 1);
    S.lastCompletedAction = id;
    S.pendingBody = null;
    S.resumeScreen = null;
    S.declinedOnce = false;
    saveRecords();
  }
  function decideSuggestion() {
    if (S.sessionDone >= 3) return { id: 'doneToday', why: '小岛陪你收尾' };
    if (S.declinedOnce)     return { id: 'idle',      why: '你说想歇一会儿' };
    var bodyMap = { cloud: 'observe', fire: 'breath', spring: 'move', battery: 'waves', green: 'step' };
    if (S.pendingBody && bodyMap[S.pendingBody]) return { id: bodyMap[S.pendingBody], why: '跟着你选的身体状态' };
    var h = S.qaHour != null ? S.qaHour : new Date().getHours();
    if (h >= 20 || h < 6) return { id: 'waves', why: '现在晚了，安排轻一点的' };   /* 睡前安全线：夜间只推轻内容 */
    if (S.lastCompletedAction && FOLLOWUP_SUGGESTION[S.lastCompletedAction]) {
      return { id: FOLLOWUP_SUGGESTION[S.lastCompletedAction], why: '沿着刚才这一步' };
    }
    if (h >= 18 && h < 20) return { id: 'step', why: '按现在的时间安排' };         /* 作业前 */
    var mode = PARENT_MODES[S.settings.suggest] || PARENT_MODES[0];
    if (mode.mode !== 'auto') return { id: mode.mode, why: '家长今天预设的' };
    if (h >= 15 && h < 18) return { id: 'observe', why: '按现在的时间安排' };      /* 放学后 */
    return { id: 'move', why: '按现在的时间安排' };
  }
  function currentDayLabel() {
    var days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    var d = new Date();
    var h = S.qaHour != null ? S.qaHour : d.getHours();
    var slot = h >= 5 && h < 11 ? '清晨'
             : h >= 11 && h < 14 ? '午间'
             : h >= 14 && h < 18 ? '放学后'
             : h >= 18 && h < 21 ? '傍晚' : '夜晚';
    return days[d.getDay()] + ' · ' + slot;
  }
  function renderHome() {
    var tl = $('#homeTimeLabel');
    if (tl) tl.textContent = currentDayLabel();
    var d = decideSuggestion();
    var resuming = !!(S.resumeScreen && S.sessionDone < 3 && RESUME_SUGGESTIONS[S.resumeScreen]);
    var m = resuming ? Object.assign({}, SUGGESTIONS[RESUME_SUGGESTIONS[S.resumeScreen].id], RESUME_SUGGESTIONS[S.resumeScreen]) : SUGGESTIONS[d.id];
    if (resuming) d = { id: RESUME_SUGGESTIONS[S.resumeScreen].id, why: '刚才走到这里了' };
    S.curSug = d.id;
    S.homeAction = resuming ? S.resumeScreen : m.goto;
    $('#homePathNow').textContent = m.label;
    $('#homeWhy').textContent = resuming ? '这一步还在这里等你' : d.why;
    $('#homeTitle').textContent = d.id === 'waves' && !resuming
      ? '可以休息 ' + S.settings.rest + ' 分钟'   /* 分钟数跟着家长设置走，别和设置打架 */
      : m.title;
    $('#homeDesc').textContent = m.desc;
    $('#homeTime').textContent = d.id === 'waves' && !resuming
      ? '约 ' + S.settings.rest + ' 分钟'
      : m.time;
    $('#homeBtn').textContent = m.btn;
    $('#homeNextTitle').textContent = resuming && S.resumeScreen === 'restclose'
      ? '回到你想做的那一步'
      : (NEXT_PATH_LABEL[d.id] || '按自己的节奏');
    $('#restLink').hidden = (d.id === 'idle' || d.id === 'doneToday');
    $('#breatheCard').hidden = true;
    /* 休息收尾页的提示也同步当前选中的小步任务 */
    var closeSub = document.querySelector('#scr-restclose .card .center .body-sm');
    if (closeSub) {
      var curT = getCurTaskObj();
      closeSub.textContent = '然后喝一口水，伸一下手，回到「' + curT.short + '」。';
    }
  }
  $('#homeBtn').addEventListener('click', function () {
    burstAt(this, 10);
    var g = S.homeAction;
    if (g === '_breatheCard') {
      $('#breatheCard').hidden = false;
      $('#restLink').hidden = true;
      toast('好，就待一会儿');
      return;
    }
    if (g === '_bye') { toast('明天见 🌿'); return; }
    S.pendingBody = null;
    S.lastCompletedAction = null;
    saveRecords();
    goto(g);
    if (S.curSug === 'forest') { /* 森林风预设：进入休息页后切换内容 */
      $('#restTitle').textContent = '听一阵森林风';
      $('#restDesc').textContent = '树叶沙沙，风一阵一阵地吹。想停就停。';
      $('#restStart').textContent = '开始听';
    }
  });
  $('#restLink').addEventListener('click', function () {
    $('#breatheCard').hidden = false;
    this.hidden = true;
  });
  $('#breatheBack').addEventListener('click', function () {
    $('#breatheCard').hidden = true;
    $('#restLink').hidden = false;
  });

  /* ---------- 身体充电站（内感受提示，点一次给一个很短的行动） ---------- */
  var CHARGE = {
    '渴了': '喝一小口水，慢慢咽。',
    '饿了': '找一点点心，坐下来吃。',
    '累了': '靠一会儿，慢慢数 10 次呼吸。',
    '想上厕所': '先去一下，回来更有力气。'
  };
  $('#chargeChips').addEventListener('click', function (e) {
    var chip = e.target.closest('.achip');
    if (!chip) return;
    var wasOn = chip.classList.contains('on');
    $$('#chargeChips .achip').forEach(function (c) { c.classList.remove('on'); });
    var hint = $('#chargeHint');
    if (wasOn) { hint.hidden = true; return; }
    chip.classList.add('on');
    var k = chip.getAttribute('data-charge');
    hint.textContent = k + ' → ' + CHARGE[k];
    hint.hidden = false;
  });

  /* ---------- 小步图书馆 + 自定义小步 ---------- */
  var TASKS = [
    { t: '把数学本打开到今天那页', d: '打开就可以停一下。中断不是失败，小岛会帮你回到这一页。', short: '打开本子',   hint: '3 个小小动作',       chips: ['拿出来', '翻到页', '做一题'] },
    { t: '写下第一行',             d: '只写一行就好。写完就可以停下来。',                                     short: '写下第一行', hint: '一行就好，写完就停', chips: ['翻开本子', '拿起笔', '写一行'] },
    { t: '整理桌面一个角落',       d: '只整理一个角落，不用全部收拾。',                                       short: '整理一角',   hint: '只整理一小块',       chips: ['清出一块', '东西归位', '擦一擦'] }
  ];
  function getCurTaskObj() {
    if (S.step.task === -1 && S.customTask) {
      return {
        t: S.customTask,
        d: '只做这一小步就好。打开或开始就可以停一下，中断不是失败。',
        short: S.customTask,
        hint: '我自己定的小步',
        chips: ['准备好', '开始做', '做一点']
      };
    }
    return TASKS[S.step.task] || TASKS[0];
  }
  function buildLib() {
    var html = TASKS.map(function (t, i) {
      return '<button class="lcard' + (i === S.step.task ? ' sel' : '') + '" data-task="' + i + '">' +
        (i === 0 ? '<span class="ltag">今天的小步</span>' : '') +
        '<b>' + t.t + '</b><span>' + t.hint + '</span></button>';
    }).join('');
    if (S.customTask) {
      html = '<button class="lcard' + (S.step.task === -1 ? ' sel' : '') + '" data-task="-1">' +
        '<span class="ltag">我自己定的</span>' +
        '<b>' + escapeHTML(S.customTask) + '</b><span>只做这一小步就好</span></button>' + html;
    }
    $('#libStrip').innerHTML = html;
    var inp = $('#customTaskInput');
    if (inp && document.activeElement !== inp) inp.value = S.customTask || '';
  }
  function applyStepTask(fromUser) {
    var t = getCurTaskObj();
    $('#stepTaskTitle').textContent = t.t;
    $('#stepTaskDesc').textContent = t.d;
    $('#stepChips').innerHTML = t.chips.map(function (c) {
      return '<button class="schip"><span class="sdot"></span>' + c + '</button>';
    }).join('');
    $$('#stepChips .schip').forEach(function (chip, i) { chip.classList.toggle('done', !!S.step.chips[i]); });
    $$('#libStrip .lcard').forEach(function (c) {
      c.classList.toggle('sel', parseInt(c.getAttribute('data-task'), 10) === S.step.task);
    });
    if (!S.step.running && !S.step.done) {
      var btn = $('#stepBtn');
      if (btn) btn.textContent = S.step.sec > 0
        ? '继续这一小步'
        : (S.step.task === -1 && S.customTask ? '我先开始：' + S.customTask : '我先' + t.short);
    }
    renderMem();
    if (fromUser) toast('换好了：' + t.short);
  }
  $('#libStrip').addEventListener('click', function (e) {
    var card = e.target.closest('.lcard');
    if (!card) return;
    var i = parseInt(card.getAttribute('data-task'), 10);
    if (i === S.step.task) return;
    stop('step');
    S.step.running = false;
    S.step._t0 = 0;
    S.step.sec = 0;
    S.step.chips = [];
    S.step.task = i;
    saveRecords();
    applyStepTask(true);
  });
  var customTaskBtn = $('#customTaskBtn');
  if (customTaskBtn) {
    customTaskBtn.addEventListener('click', function () {
      var inp = $('#customTaskInput');
      var v = (inp ? inp.value : '').trim().slice(0, 16);
      if (!v) { toast('先写下你想做的一小步吧'); return; }
      stop('step');
      S.step.running = false;
      S.step.sec = 0;
      S.step.chips = [];
      S.customTask = v;
      S.step.task = -1;
      saveRecords();
      buildLib();
      applyStepTask(true);
      burstAt(customTaskBtn, 8);
    });
  }

  /* ---------- 任务拆解器：大任务 → 3–4 个两分钟小步（纯模板，不做智能猜测） ---------- */
  var SPLITS = {
    essay:  { label: '写作文',   steps: ['先写 3 个想写的词', '写一句开头', '写两句中间的', '读一遍，改一个词'] },
    review: { label: '复习一章', steps: ['翻到这一章', '读第一段', '圈出 2 个关键词', '合上书说一句'] },
    bag:    { label: '整理书包', steps: ['把书包里的东西倒出来', '把书按大小叠好', '装回明天要用的那一格'] },
    desk:   { label: '收拾桌面', steps: ['只清出一小块空的地方', '把不相干的推到一边', '把要用的放在手边'] }
  };
  var splitSteps = [];
  function renderSplit(steps, fromWhat) {
    var out = $('#splitOut');
    var list = $('#splitList');
    if (!out || !list) return;
    if (!steps || !steps.length) { out.hidden = true; return; }
    splitSteps = steps.slice(0, 5);
    list.innerHTML = splitSteps.map(function (s, i) {
      return '<div class="split-step">' +
        '<span class="split-num">' + (i + 1) + '</span>' +
        '<span class="st-t">' + escapeHTML(s) + '</span>' +
        '<button class="split-go" data-split-i="' + i + '">就用这步</button></div>';
    }).join('');
    out.hidden = false;
    if (fromWhat) toast('拆成了 ' + splitSteps.length + ' 小步');
  }
  function splitFromCustom(text) {
    var parts = text.split(/[、，,。；;\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length >= 2) return parts.slice(0, 4);
    return ['先拿出要用的东西', '只做第一小步', '停一下，看看做到哪了'];
  }
  var splitChips = $('#splitChips');
  if (splitChips) {
    splitChips.addEventListener('click', function (e) {
      var chip = e.target.closest('.hchip');
      if (!chip) return;
      $$('#splitChips .hchip').forEach(function (c) { c.classList.remove('on'); });
      chip.classList.add('on');
      var tpl = SPLITS[chip.getAttribute('data-split')];
      if (tpl) renderSplit(tpl.steps, tpl.label);
    });
  }
  var splitBtn = $('#splitBtn');
  if (splitBtn) {
    splitBtn.addEventListener('click', function () {
      var inp = $('#splitInput');
      var v = (inp ? inp.value : '').trim();
      if (!v) { toast('先写下一个大任务吧'); return; }
      $$('#splitChips .hchip').forEach(function (c) { c.classList.remove('on'); });
      renderSplit(splitFromCustom(v.slice(0, 30)), '这个任务');
      burstAt(splitBtn, 8);
    });
  }
  var splitListEl = $('#splitList');
  if (splitListEl) {
    splitListEl.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-split-i]');
      if (!btn) return;
      var i = parseInt(btn.getAttribute('data-split-i'), 10);
      var step = splitSteps[i];
      if (!step) return;
      S.customTask = step.slice(0, 16);
      stop('step');
      S.step.running = false;
      S.step.sec = 0;
      S.step.chips = [];
      S.step.task = -1;
      saveRecords();
      buildLib();
      applyStepTask(false);
      var vp = $('#viewport');
      if (vp) vp.scrollTop = 0;
      toast('现在只做这一步：' + S.customTask);
      burstAt(btn, 10);
    });
  }

  /* ---------- 朗读：网页用 speechSynthesis；原生壳用 Android 原生 TTS 插件 ---------- */
  function nativeCall(plugin, method, opts) {
    try {
      var C = window.Capacitor;
      if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return null;
      if (typeof C.nativePromise === 'function') return C.nativePromise(plugin, method, opts || {});
      if (C.Plugins && C.Plugins[plugin] && C.Plugins[plugin][method]) return C.Plugins[plugin][method](opts || {});
    } catch (e) {}
    return null;
  }
  var speechOffTimer = null;
  function stopAllSpeech() {
    if (speechOffTimer) { clearTimeout(speechOffTimer); speechOffTimer = null; }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    try { nativeCall('NativeTts', 'stop', {}); } catch (e) {}
  }
  function webSpeak(text, onEnd) {
    if (!('speechSynthesis' in window)) return false;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = 0.95;
      u.pitch = 1.05;
      if (onEnd) {
        u.onend = function () { onEnd(false); };
        u.onerror = function () { onEnd(true); };
      }
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }
  function speakText(text, onEnd) {
    var p = nativeCall('NativeTts', 'speak', { text: text, rate: 0.95, pitch: 1.05 });
    if (p && typeof p.then === 'function') {
      if (onEnd) {
        if (speechOffTimer) clearTimeout(speechOffTimer);
        speechOffTimer = setTimeout(function () {
          speechOffTimer = null;
          onEnd(false);
        }, Math.max(1800, text.length * 240));
      }
      p.then(function () { /* 交给系统朗读 */ }).catch(function () {
        if (onEnd) { if (speechOffTimer) { clearTimeout(speechOffTimer); speechOffTimer = null; } }
        if (!webSpeak(text, onEnd) && onEnd) onEnd(true);
      });
      return true;
    }
    return webSpeak(text, onEnd);
  }
  /* ---------- 点读（只由孩子主动触发，语速温和） ---------- */
  var speechWarned = false;
  function bindSpeak(btnId, getText) {
    var btn = $(btnId);
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (btn.classList.contains('on')) {
        stopAllSpeech();
        btn.classList.remove('on');
        return;
      }
      $$('.speak-btn').forEach(function (b) { b.classList.remove('on'); });
      btn.classList.add('on');
      var text = getText();
      var ok = speakText(text, function (failed) {
        btn.classList.remove('on');
        if (failed && !speechWarned) {
          speechWarned = true;
          toast('这台设备的朗读没声音，可以请身边的大人念给你听');
        }
      });
      if (!ok) {
        btn.classList.remove('on');
        toast('这台设备不支持朗读，可以请身边的大人念给你听');
      }
    });
  }
  bindSpeak('#speakHome', function () { return $('#homeTitle').textContent + '。' + $('#homeDesc').textContent; });
  bindSpeak('#speakCalm', function () { return $('#calmTitle').textContent + '。' + $('#calmDesc').textContent; });
  bindSpeak('#speakMove', function () { return $('#moveTitle').textContent + '。' + $('#moveDesc').textContent; });
  bindSpeak('#speakStep', function () { return $('#stepTaskTitle').textContent + '。' + $('#stepTaskDesc').textContent; });
  bindSpeak('#speakRest', function () { return $('#restTitle').textContent + '。' + $('#restDesc').textContent; });

  /* ---------- 身体状态选择 ---------- */
  var BODY_MAP = {
    cloud:   { label: '就它了，去吹吹云',   goto: 'calm' },
    spring:  { label: '就它了，去放电',     goto: 'move' },
    fire:    { label: '就它了，去凉凉火',   goto: 'breath' },
    battery: { label: '就它了，去充电',     goto: 'rest' },
    green:   { label: '就它了，去迈一小步', goto: 'step' },
    unknown: { label: '说不清也没关系，先待一会儿', goto: '_stay' }
  };
  $$('.bcard').forEach(function (card) {
    card.addEventListener('click', function () {
      var pick = card.getAttribute('data-pick');
      $$('.bcard').forEach(function (c) { c.classList.remove('sel'); });
      card.classList.add('sel');
      S.bodyPick = pick;
      var btn = $('#bodyBtn');
      btn.textContent = BODY_MAP[pick].label;
      /* 6 张卡之后确认按钮会落到折叠线以下：选完卡就把它滚进视野，
         不然孩子选完了却不知道下一步在哪。
         用 offsetTop 算（getBoundingClientRect 会被切屏动画的 transform 干扰），
         并留出 tab 栏的高度，别让按钮被它盖住。 */
      var vp = $('#viewport');
      if (vp && btn) {
        var content = btn.closest ? btn.closest('.content') : null;
        var bottom = (content ? content.offsetTop : 0) + btn.offsetTop + btn.offsetHeight;
        var want = bottom - (vp.clientHeight - 112);
        if (want > vp.scrollTop) vp.scrollTop = want;
      }
    });
  });
  $('#bodyBtn').addEventListener('click', function () {
    var pick = S.bodyPick || 'cloud';
    var m = BODY_MAP[pick];
    S.lastBody = pick;           /* 留下最近一次身体感受，供孩子主动点读与成长文案使用 */
    S.pendingBody = pick === 'unknown' ? null : pick; /* 这次选择只影响下一步，不会整天重复推同一建议 */
    saveRecords();
    record('said', true);        /* 孩子表达了现在的身体感受 → 点亮「我说出来了」 */
    if (m.goto === '_stay') {
      /* 说不清：不追问、不给建议，先陪着 */
      goto('home');
      $('#breatheCard').hidden = false;
      $('#restLink').hidden = true;
      toast('说不清也没关系，小岛先陪你待一会儿');
      return;
    }
    goto(m.goto);
  });

  /* ---------- 贝壳呼吸（3 次，吸 4 秒呼 4 秒，随时可停） ---------- */
  var breath = S.breath;
  function renderBreathProgress() {
    var t = Math.max(0, Math.min(24, breath.t));
    var L = breathCycleLen();
    var cycle = Math.floor(t / L);
    var ph = t % L;
    var inSeg = 4;
    var outSeg = L - inSeg;
    var b = $('#breathBubble');
    b.classList.toggle('in', ph < inSeg && t > 0);
    b.classList.toggle('out', ph >= inSeg || t === 0);
    $('#breathPhase').textContent = t === 0 ? '准备好了吗' : (ph < inSeg ? '吸气 ' + inSeg + ' 秒…' : '呼气 ' + outSeg + ' 秒…');
    $$('#breathDots .wdot').forEach(function (d, i) { d.classList.toggle('on', i < cycle); });
    $('#breathBtn').textContent = t > 0 ? '继续呼吸' : '开始呼吸';
  }
  function resetBreath(resume) {
    stop('breath');
    if (!resume) { breath.running = false; breath.done = false; breath.t = 0; }
    breath.running = false;
    breath._base = breath.t; breath._t0 = 0;
    $('#breathPlay').hidden = false;
    $('#breathDone').hidden = true;
    $('#breathDone .h2').textContent = '呼吸完了';
    $('#breathDone .body-sm').textContent = '3 次呼吸做完。心跳会慢一点，火气也会退一点。';
    $('#breathDone .next-up b').textContent = '接下来可以';
    $('#breathDone .next-up').lastChild.textContent = '回到第一小步，或者去休息，都可以。';
    var b = $('#breathBubble');
    b.classList.remove('in');
    b.classList.add('out');
    $('#breathPhase').textContent = '准备好了吗';
    $$('#breathDots .wdot').forEach(function (d) { d.classList.remove('on'); });
    renderBreathProgress();
  }
  function breathCycleLen() { 
    if (S.ageTier === 'teen') return 10; /* 少年档：吸 4 呼 6 */
    if (S.ageTier === 'young') return 8; /* 低龄档：吸 4 呼 4，节奏更简单 */
    return 8; 
  }
  function breathSync() {
    if (!breath.running || !breath._t0) return;
    breath.t = Math.min(24, breath._base + (Date.now() - breath._t0) / 1000 * ACCEL);
  }
  function breathTick() {
    if (!breath.running) return;
    var prevSecond = Math.floor(breath.t);
    breathSync();
    var L = breathCycleLen();
    var cycle = Math.floor(breath.t / L);
    var ph = breath.t % L;
    var inSeg = S.ageTier === 'teen' ? 4 : 4;
    var outSeg = L - inSeg;
    var b = $('#breathBubble');
    if (ph < inSeg) {
      if (!b.classList.contains('in')) {
        b.classList.remove('out'); b.classList.add('in');
        $('#breathPhase').textContent = '吸气 ' + inSeg + ' 秒…';
      }
    } else {
      if (!b.classList.contains('out')) {
        b.classList.remove('in'); b.classList.add('out');
        $('#breathPhase').textContent = '呼气 ' + outSeg + ' 秒…';
      }
    }
    $$('#breathDots .wdot').forEach(function (d, i) {
      d.classList.toggle('on', i < cycle);
    });
    if (Math.floor(breath.t) !== prevSecond) saveProgressMaybe();
    if (cycle >= 3) breathFinish(true);
  }
  function breathFinish(completed) {
    breathSync();
    stop('breath');
    breath.running = false;
    breath._t0 = 0;
    breath.done = true;
    $('#breathPlay').hidden = true;
    $('#breathDone').hidden = false;
    if (!completed) {
      $('#breathDone .h2').textContent = '停在这里也好';
      $('#breathDone .body-sm').textContent = '已经慢慢吸过几口气了。想继续时可以再开始，停在这里也算完成。';
      $('#breathDone .next-up b').textContent = '接下来你可以';
      $('#breathDone .next-up').lastChild.textContent = '回到小岛，做一小步，或者先休息。';
    }
    $('#breathBtn').textContent = '回到小岛';
    magicDone($('#breathBtn'), doneWord('breath'));
    completePathAction('breath');
    bumpStat('breath', 'calm');
    record('paused');
  }
  $('#breathBtn').addEventListener('click', function () {
    if (breath.done) { goto('home'); return; }
    if (breath.running) { breathFinish(false); return; }
    breath.running = true;
    breath._base = breath.t; breath._t0 = Date.now();
    $('#breathBtn').textContent = '我停一下，也好';
    every('breath', 100, breathTick);
  });
  bindSpeak('#speakBreath', function () { return '跟贝壳呼吸 3 次。慢慢吸，慢慢呼。想停就停。'; });

  /* ---------- 安顿 5-4-3-2-1 ---------- */
  var SENSES = [
    { n: 5, t: '找 5 个你看见的东西', d: '可以是铅笔、窗帘、贝壳贴纸。找到一个，就点亮一颗小石头。' },
    { n: 4, t: '摸 4 个你碰得到的东西', d: '桌子、外套、水杯……轻轻碰一下就好。' },
    { n: 3, t: '听 3 个小声音', d: '钟表、窗外、你自己的呼吸，都可以算。' },
    { n: 2, t: '闻 2 个味道', d: '闻不到也没关系，想一想也算数。' },
    { n: 1, t: '喝 1 口慢慢的气', d: '慢慢吸，慢慢呼，像给小船装上帆。' }
  ];
  function resetCalm(resume) {
    if (!resume) S.calm = { i: 0, done: false };
    $('#calmPlay').hidden = false;
    $('#calmDone').hidden = true;
    $$('#calmStones .stone').forEach(function (s, i) { s.classList.toggle('on', i < S.calm.i); });
    applySense(Math.min(4, S.calm.i));
    var btn = $('#calmBtn');
    btn.textContent = '我找到一个了';
    btn.removeAttribute('data-goto');
    $('#calmSkip').hidden = false;
    if (S.calm.done) {
      $('#calmPlay').hidden = true;
      $('#calmDone').hidden = false;
      $('#calmSkip').hidden = true;
      btn.textContent = '回到小岛';
    }
  }
  function applySense(i) {
    var s = SENSES[i];
    var num = $('#calmNum');
    num.textContent = s.n;
    num.classList.remove('pulse');
    void num.offsetWidth;
    num.classList.add('pulse');
    $('#calmTitle').textContent = s.t;
    $('#calmDesc').textContent = s.d;
    /* 五感路线图：读得懂的孩子应始终看到整张地图（当前步高亮，已完成划掉） */
    $$('#senseMap .srow').forEach(function (row, k) {
      row.classList.toggle('done', k < i);
      row.classList.toggle('now', k === i);
    });
  }
  function calmAdvance() {
    if (S.calm.done) { goto('home'); return; }
    var stones = $$('#calmStones .stone');
    stones[S.calm.i].classList.add('on');
    burstAt(stones[S.calm.i], 4);
    softTone([392, 440, 493.88, 523.25, 587.33][S.calm.i] || 523.25, 0.25, 0.024);
    S.calm.i++;
    saveRecords();
    if (S.calm.i >= 5) {
      S.calm.done = true;
      $('#calmPlay').hidden = true;
      $('#calmDone').hidden = false;
      $('#calmSkip').hidden = true;
      $$('#senseMap .srow').forEach(function (row) {
        row.classList.add('done');
        row.classList.remove('now');
      });
      var btn = $('#calmBtn');
      btn.textContent = '回到小岛';
      magicDone(btn, doneWord('calm'));
      completePathAction('calm');
      bumpStat('calm', 'calm');
      record('paused');
      return;
    }
    applySense(S.calm.i);
  }
  $('#calmBtn').addEventListener('click', calmAdvance);
  $('#calmSkip').addEventListener('click', calmAdvance);

  /* ---------- 动一动 ---------- */
  var ACTIONS = [
    { t: '脚跟轻轻点地', d: '坐着站着都行，脚跟轻轻点。动作很小，没人会注意。停下也算完成。' },
    { t: '甩甩手', d: '手腕放松，甩 30 秒。像把烦躁甩掉。' },
    { t: '踩踩地', d: '感受地板在托着你，左脚右脚换一换。' },
    { t: '伸个懒腰', d: '慢慢伸展，到最舒服的位置停 3 秒。' }
  ];
  function setMoveAction(i) {
    S.moveActionIdx = i;
    $$('#moveChips .achip').forEach(function (c, k) { c.classList.toggle('on', k === i); });
    $('#moveTitle').textContent = ACTIONS[i].t;
    $('#moveDesc').textContent = ACTIONS[i].d;
    saveRecords();
  }
  $$('#moveChips .achip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      setMoveAction(parseInt(chip.getAttribute('data-action'), 10));
    });
  });
  function resetMove(resume) {
    if (!resume) S.move = { running: false, sec: 0, done: false };
    S.move.running = false;
    S.move._base = S.move.sec; S.move._t0 = 0;
    stop('move');
    $('#moveCard').hidden = false;
    $('#moveDone').hidden = true;
    $('#moveHero').classList.remove('pulse');
    var T = moveTargetSec();
    S.move.sec = Math.min(S.move.sec, T);
    $('#moveRing').style.strokeDashoffset = RING_C * (1 - S.move.sec / T);
    $('#moveSec').textContent = Math.floor(S.move.sec) + ' 秒';
    var btn = $('#moveBtn');
    btn.textContent = S.move.sec > 0 ? '继续动一动' : '开始动一动';
    $('#moveHome').hidden = true;
    setMoveAction(S.moveActionIdx || 0);
  }
  function moveTargetSec() { return S.ageTier === 'teen' ? 60 : 30; } /* 少年档 1 分钟，其余 30 秒 */
  function moveSync() {
    if (!S.move.running || !S.move._t0) return;
    var T = moveTargetSec();
    S.move.sec = Math.min(T, S.move._base + (Date.now() - S.move._t0) / 1000 * ACCEL);
  }
  function moveTick() {
    if (!S.move.running) return;
    var T = moveTargetSec();
    var prevSecond = Math.floor(S.move.sec);
    moveSync();
    if (S.move.sec >= T) { S.move.sec = T; moveFinish(); return; }
    $('#moveSec').textContent = Math.floor(S.move.sec) + ' 秒';
    $('#moveRing').style.strokeDashoffset = RING_C * (1 - S.move.sec / T);
    if (Math.floor(S.move.sec) !== prevSecond) saveProgressMaybe();
  }
  function moveFinish() {
    moveSync();
    stop('move');
    S.move.done = true;
    S.move.running = false;
    S.move._t0 = 0;
    var T = moveTargetSec();
    $('#moveHero').classList.remove('pulse');
    $('#moveSec').textContent = T + ' 秒';
    $('#moveRing').style.strokeDashoffset = 0;
    $('#moveCard').hidden = true;
    $('#moveDone').hidden = false;
    var btn = $('#moveBtn');
    btn.textContent = '回到小岛';
    magicDone(btn, doneWord('move'));
    completePathAction('move');
    bumpStat('move', 'move');
    record('paused');
  }
  $('#moveBtn').addEventListener('click', function () {
    if (S.move.done) { goto('home'); return; }
    if (!S.move.running) {
      S.move.running = true;
      S.move._base = S.move.sec; S.move._t0 = Date.now();
      $('#moveHero').classList.add('pulse');
      $('#moveBtn').textContent = '我动够了，慢慢停';
      every('move', 250, moveTick);
    } else {
      moveFinish();
    }
  });

  /* ---------- 小步启动 ---------- */
  function resetStep(resume) {
    if (!resume) S.step = { running: false, sec: 0, done: false, task: typeof S.step.task === 'number' ? S.step.task : 0, chips: [] };
    S.step.running = false;
    S.step._base = S.step.sec; S.step._t0 = 0;
    if (!Array.isArray(S.step.chips)) S.step.chips = [];
    stop('step');
    $('#stepPlay').hidden = false;
    $('#stepDone').hidden = true;
    $('#distractCard').hidden = true;
    $('#stepDistract').hidden = false;
    $('#stepRing').style.strokeDashoffset = RING_C * (1 - S.step.sec / 120);
    $('#stepSec').textContent = S.step.sec > 0 ? Math.floor(S.step.sec / 60) + ':' + String(Math.floor(S.step.sec % 60)).padStart(2, '0') : '慢慢来';
    applyStepTask(false);
    $('#stepHome').hidden = true;
  }
  /* 小步 chips 用事件委托：任务切换后重建的 chips 依然可用 */
  $('#stepChips').addEventListener('click', function (e) {
    var chip = e.target.closest('.schip');
    if (!chip) return;
    chip.classList.add('done');
    var chipIndex = $$('#stepChips .schip').indexOf(chip);
    S.step.chips[chipIndex] = true;
    saveRecords();
    if ($$('#stepChips .schip.done').length === 3 && !S.records.tried) record('tried');
  });
  function stepSync() {
    if (!S.step.running || !S.step._t0) return;
    S.step.sec = Math.min(120, S.step._base + (Date.now() - S.step._t0) / 1000 * ACCEL);
  }
  function stepTick() {
    if (!S.step.running) return;
    var prevSecond = Math.floor(S.step.sec);
    stepSync();
    var m = Math.floor(S.step.sec / 60), s = Math.floor(S.step.sec % 60);
    $('#stepSec').textContent = m + ':' + String(s).padStart(2, '0');
    $('#stepRing').style.strokeDashoffset = RING_C * (1 - S.step.sec / 120);
    if (Math.floor(S.step.sec) !== prevSecond) saveProgressMaybe();
    if (S.step.sec >= 120) stepFinish();
  }
  function stepFinish() {
    stepSync();
    stop('step');
    S.step.done = true;
    S.step.running = false;
    S.step._t0 = 0;
    $('#stepPlay').hidden = true;
    $('#stepDone').hidden = false;
    $('#stepDistract').hidden = true;
    $('#distractCard').hidden = true;
    var btn = $('#stepBtn');
    btn.textContent = '回到小岛';
    $('#stepHome').hidden = true;
    var curT = getCurTaskObj();
    $('#stepDoneLine').textContent = curT.short + '，就是今天的第一小步。';
    var art = document.querySelector('#stepCard .lh-art');
    if (art) {
      art.classList.remove('sweep');
      void art.offsetWidth;
      art.classList.add('sweep');
      setTimeout(function () { art.classList.remove('sweep'); }, 2600);
    }
    magicDone(btn, doneWord('step'));
    completePathAction('step');
    bumpStat('step', 'step');
    record('started');
  }
  $('#stepBtn').addEventListener('click', function () {
    if (S.step.done) { goto('home'); return; }
    if (!S.step.running) {
      S.step.running = true;
      S.step._base = S.step.sec; S.step._t0 = Date.now();
      $('#stepBtn').textContent = '我做完了这一小步';
      every('step', 400, stepTick);
    } else {
      stepFinish();
    }
  });
  $('#stepDistract').addEventListener('click', function () {
    $('#distractCard').hidden = false;
    $('#stepDistract').hidden = true;
  });
  $('#distractReset').addEventListener('click', function () {
    stop('step');
    S.step.running = false;
    S.step.sec = 0;
    S.step.chips = [];
    $$('#stepChips .schip').forEach(function (c) { c.classList.remove('done'); });
    $('#stepRing').style.strokeDashoffset = RING_C;
    $('#stepSec').textContent = '慢慢来';
    saveRecords();
    $('#distractCard').hidden = true;
    $('#stepDistract').hidden = false;
    var curT = getCurTaskObj();
    $('#stepBtn').textContent = S.step.task === -1 && S.customTask ? '我先开始：' + S.customTask : '我先' + curT.short;
    toast('好，回到第一小步');
  });

  /* ---------- 本地声音引擎 v2：分层实时合成 + 首次手势自动解锁 ----------
     海浪=棕噪音+双重浪涌；雨=白噪双层；森林=沙沙+阵风+随机鸟鸣；
     无音频文件、零网络；音量限幅，淡入淡出，随休息进度渐弱 */
  var audio = { ctx: null, nodes: null, bufs: {}, birdTimer: null, unlocked: false };
  function audioCtx() {
    if (!audio.ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { audio.ctx = new AC(); } catch (e) { return null; }
    }
    return audio.ctx;
  }
  function unlockAudio() {
    if (audio.unlocked) return;
    var ctx = audioCtx();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      var b = ctx.createBuffer(1, 1, 22050);
      var s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start(0);
      audio.unlocked = true;
    } catch (e) {}
  }
  document.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
  /* 轻柔木鱼/水滴反馈音：只用于小石头点亮、呼吸节拍切换、完成时刻（克制，不吵） */
  function softTone(freq, dur, vol) {
    if (MUTE || S.settings.sound === false || !motionOK()) return;
    var ctx = audioCtx();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      var t0 = ctx.currentTime;
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq || 528, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.028, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + (dur || 0.22));
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + (dur || 0.24));
    } catch (e) {}
  }
  function noiseBuffer(ctx, kind) {
    var key = kind || 'white';
    if (audio.bufs[key]) return audio.bufs[key];
    var len = Math.floor(ctx.sampleRate * 2.5);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    var last = 0;
    for (var i = 0; i < len; i++) {
      var w = Math.random() * 2 - 1;
      if (key === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.4; }
      else d[i] = w;
    }
    audio.bufs[key] = buf;
    return buf;
  }
  function noiseSrc(ctx, kind) {
    var s = ctx.createBufferSource();
    s.buffer = noiseBuffer(ctx, kind);
    s.loop = true;
    return s;
  }
  function biquad(ctx, type, freq) {
    var f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    return f;
  }
  function lfo(ctx, dest, freq, depth) {
    var o = ctx.createOscillator();
    o.frequency.value = freq;
    var g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g); g.connect(dest); o.start();
    return { g: g, depth: depth, stop: function () { try { o.stop(); g.disconnect(); } catch (e) {} } };
  }
  function stopNature() {
    var n = audio.nodes;
    audio.nodes = null;
    if (audio.birdTimer) { clearTimeout(audio.birdTimer); audio.birdTimer = null; }
    stopAllSpeech();
    if (!n) return;
    try {
      n.master.gain.cancelScheduledValues(n.ctx.currentTime);
      n.master.gain.setTargetAtTime(0.0001, n.ctx.currentTime, 0.3);
    } catch (e) {}
    setTimeout(function () {
      (n.stops || []).forEach(function (fn) { try { fn(); } catch (e) {} });
    }, 1000);
  }
  function playNature(kind) {
    if (S.settings.sound === false) { stopNature(); return; } /* 家长关掉了声音：只留画面 */
    var ctx = audioCtx();
    if (!ctx) { console.log('[audio] WebAudio 不可用，保持静音画面'); return; }
    if (ctx.state === 'suspended') { ctx.resume(); }
    stopNature();
    var master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    var stops = [], lfos = [];
    var base = 0.14, modDepth = 0.03;
    function mod(freq, depth) {
      lfos.push(lfo(ctx, master.gain, freq, depth));
    }
    if (kind === 'waves') {
      /* 棕噪音海浪：双重浪涌（主浪 11s + 慢涌 43s），最接近真实浪声 */
      var src = noiseSrc(ctx, 'brown');
      var lp = biquad(ctx, 'lowpass', 420);
      src.connect(lp); lp.connect(master);
      base = 0.22; modDepth = 0.045;
      mod(0.09, 0.11); mod(0.023, 0.07);
      stops.push(function () { try { src.stop(); } catch (e) {} });
    } else if (kind === 'rain') {
      /* 双层雨：高频细密层 + 中频雨幕层，轻微强度起伏 */
      var src = noiseSrc(ctx, 'white');
      var hp = biquad(ctx, 'highpass', 900);
      var lp = biquad(ctx, 'lowpass', 5200);
      src.connect(hp); hp.connect(lp); lp.connect(master);
      base = 0.11; modDepth = 0.02;
      mod(0.4, 0.02);
      stops.push(function () { try { src.stop(); } catch (e) {} });
    } else if (kind === 'forest') {
      /* 森林风：带通沙沙 + 阵风起伏 + 随机鸟鸣 */
      var src = noiseSrc(ctx, 'white');
      var bp1 = biquad(ctx, 'highpass', 380);
      var bp2 = biquad(ctx, 'lowpass', 1300);
      src.connect(bp1); bp1.connect(bp2); bp2.connect(master);
      base = 0.12; modDepth = 0.055;
      mod(0.3, 0.05); mod(0.07, 0.02);
      stops.push(function () { try { src.stop(); } catch (e) {} });
      scheduleBirds();
    } else if (kind === 'pad') {
      /* 暖和音床：三支正弦 */
      base = 0.05; modDepth = 0.015;
      mod(0.15, 0.015);
      [[110, 0.03], [164.8, 0.02], [220, 0.012]].forEach(function (cfg) {
        var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = cfg[0];
        var g = ctx.createGain(); g.gain.value = cfg[1];
        o.connect(g); g.connect(master); o.start();
        stops.push(function () { try { o.stop(); } catch (e) {} });
      });
    } else { /* calm：轻底噪 */
      var src = noiseSrc(ctx, 'brown');
      var lp = biquad(ctx, 'lowpass', 500);
      src.connect(lp); lp.connect(master);
      base = 0.08; modDepth = 0.02;
      mod(0.15, 0.02);
      stops.push(function () { try { src.stop(); } catch (e) {} });
    }
    master.gain.setTargetAtTime(base, ctx.currentTime, 0.7); /* 约 2 秒淡入 */
    audio.nodes = { ctx: ctx, master: master, base: base, modDepth: modDepth, stops: stops, lfos: lfos, kind: kind };
    console.log('[audio] playing kind=' + kind + ' ctxState=' + ctx.state);
  }
  function audioFade(f) { /* 声音随休息进度慢慢变小（最少保留 45%） */
    var n = audio.nodes;
    if (!n) return;
    try {
      n.master.gain.setTargetAtTime(n.base * Math.max(f, 0.45), n.ctx.currentTime, 0.25);
      n.lfos.forEach(function (l) { l.g.gain.value = l.depth * Math.max(f, 0.45); });
    } catch (e) {}
  }
  function chirp(dest) {
    var ctx = audio.ctx; if (!ctx) return;
    var t0 = ctx.currentTime;
    var f1 = 2300 + Math.random() * 1400;
    var o1 = ctx.createOscillator(), g1 = ctx.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(f1, t0);
    o1.frequency.exponentialRampToValueAtTime(f1 * 1.5, t0 + 0.05);
    o1.frequency.exponentialRampToValueAtTime(f1 * 0.8, t0 + 0.11);
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.exponentialRampToValueAtTime(0.02 + Math.random() * 0.012, t0 + 0.02);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
    o1.connect(g1); g1.connect(dest);
    o1.start(t0); o1.stop(t0 + 0.15);
    var o2 = ctx.createOscillator(), g2 = ctx.createGain();
    var t1 = t0 + 0.16;
    o2.type = 'sine';
    o2.frequency.setValueAtTime(f1 * 1.2, t1);
    o2.frequency.exponentialRampToValueAtTime(f1 * 0.9, t1 + 0.08);
    g2.gain.setValueAtTime(0.0001, t1);
    g2.gain.exponentialRampToValueAtTime(0.018, t1 + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.1);
    o2.connect(g2); g2.connect(dest);
    o2.start(t1); o2.stop(t1 + 0.12);
  }
  function scheduleBirds() {
    audio.birdTimer = setTimeout(function () {
      var n = audio.nodes;
      if (!n || n.kind !== 'forest') return;
      chirp(n.master);
      scheduleBirds();
    }, 2500 + Math.random() * 6000);
  }
  function kindFor(title) {
    var t = title || '';
    if (t.indexOf('海浪') >= 0) return 'waves';
    if (t.indexOf('雨') >= 0) return 'rain';
    if (t.indexOf('森林') >= 0 || t.indexOf('树叶') >= 0) return 'forest';
    if (t.indexOf('云') >= 0) return 'pad';
    if (t.indexOf('形状') >= 0 || t.indexOf('圆形') >= 0) return 'pad';
    if (t.indexOf('抱') >= 0) return 'pad';
    if (t.indexOf('涂') >= 0 || t.indexOf('鱼') >= 0) return 'pad';
    return null;
  }

  /* ---------- 健康休息 ---------- */
  function resetRest(resume) {
    if (!resume) {
      S.rest = { running: false, pct: 0, title: '听一段慢慢海浪' };
      S.restclose.checks = [];
    }
    S.rest.running = false;
    S.rest._base = S.rest.pct; S.rest._t0 = 0;
    stop('rest');
    stopNature();
    $('#restH1').textContent = '休息 ' + S.settings.rest + ' 分钟';
    $('#restHero').classList.remove('rest-running');
    $('#tideFill').style.width = S.rest.pct + '%';
    $('#restTitle').textContent = S.rest.title || '听一段慢慢海浪';
    $('#restDesc').textContent = S.rest.pct > 0 ? '上次休息到这里。准备好时，可以接着听。' : '只有这一项推荐。声音会慢慢变小，结束后回到下一小步。';
    $('#restStart').textContent = S.rest.pct > 0 ? '继续休息' : '开始休息';
    $('#restNow').textContent = S.rest.pct > 0 ? '上次停在 · ' + S.rest.title : '准备好时开始';
    $$('#restAlts .tile').forEach(function (tile) {
      var on = tile.getAttribute('data-title') === (S.rest.title || '听一段慢慢海浪');
      tile.classList.toggle('sel', on);
      tile.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  $$('#restAlts .tile').forEach(function (tile) {
    tile.addEventListener('click', function () {
      var tTitle = tile.getAttribute('data-title');
      if (tile.id === 'tileFish' || tTitle === '涂一只慢慢鱼' || tTitle === '涂色解压') {
        S.rest.title = tTitle;
        S.rest.running = false;
        stop('rest');
        stopNature();
        saveRecords();
        goto('fish');
        return;
      }
      if (tile.id === 'tileShapes' || tTitle === '找 5 个圆形') {
        S.rest.title = tTitle;
        S.rest.running = false;
        stop('rest');
        stopNature();
        saveRecords();
        goto('find');
        return;
      }
      $('#restTitle').textContent = tile.getAttribute('data-title');
      $('#restDesc').textContent = tile.getAttribute('data-desc');
      S.rest.title = tile.getAttribute('data-title');
      var k = kindFor(tile.getAttribute('data-title'));
      if (S.rest.running) { if (k) playNature(k); else stopNature(); }
      $('#restNow').textContent = '已换成 · ' + tile.getAttribute('data-title');
      $$('#restAlts .tile').forEach(function (t2) {
        var on = t2 === tile;
        t2.classList.toggle('sel', on);
        t2.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      saveRecords();
      toast('已换成低刺激小休息');
    });
  });
  function restSync() {
    if (!S.rest.running || !S.rest._t0) return;
    var dur = Math.max(1, S.settings.rest) * 60;
    S.rest.pct = Math.min(100, S.rest._base + (Date.now() - S.rest._t0) / 1000 / dur * 100 * ACCEL);
  }
  function restTick() {
    if (!S.rest.running) return;
    var prevPct = Math.floor(S.rest.pct);
    restSync();
    if (S.rest.pct >= 100) {
      stop('rest');
      S.rest._t0 = 0;
      stopNature();
      goto('restclose');
      return;
    }
    audioFade(1 - (S.rest.pct / 100) * 0.55); /* 声音慢慢变小 */
    $('#tideFill').style.width = S.rest.pct + '%';
    if (Math.floor(S.rest.pct) !== prevPct) saveProgressMaybe();
  }
  $('#restStart').addEventListener('click', function () {
    if (!S.rest.running) {
      S.rest.running = true;
      S.rest._base = S.rest.pct; S.rest._t0 = Date.now();
      $('#restHero').classList.add('rest-running');
      $('#restDesc').textContent = '慢慢听，想停就停。小岛会陪你到靠岸。';
      $('#restNow').textContent = '在播放 · ' + $('#restTitle').textContent;
      $('#restStart').textContent = '提前收尾';
      var k = kindFor($('#restTitle').textContent);
      if (k) playNature(k);
      every('rest', 100, restTick);
    } else {
      restSync();
      stop('rest');
      S.rest._t0 = 0;
      stopNature();
      goto('restclose');
    }
  });

  /* ---------- 08a 涂一只慢慢鱼 ---------- */
  var FISH_DEFAULT = '#F3EBD9';
  var fishColor = '#E0A585';
  function resetFish() {
    var parts = $$('#fishArt .fish-part');
    parts.forEach(function (p) {
      var c = S.fish && S.fish[p.getAttribute('data-part')];
      p.style.fill = c || FISH_DEFAULT;
      p.classList.toggle('painted', !!c);
    });
    $$('#fishColors .fcolor').forEach(function (b) {
      var on = b.getAttribute('data-color') === fishColor;
      b.classList.toggle('sel', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var painted = parts.filter(function (p) {
      return !!(S.fish && S.fish[p.getAttribute('data-part')]);
    }).length;
    var note = $('#fishNote');
    if (note) {
      note.textContent = painted >= 1
        ? '涂了 ' + painted + ' 块。还想涂就继续，不想涂也可以收尾。'
        : '点一个颜色，再点鱼身上的一块。';
    }
  }
  $('#fishColors').addEventListener('click', function (e) {
    var b = e.target.closest('.fcolor');
    if (!b) return;
    fishColor = b.getAttribute('data-color');
    $$('#fishColors .fcolor').forEach(function (x) {
      var on = x === b;
      x.classList.toggle('sel', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  });
  $('#fishArt').addEventListener('click', function (e) {
    var p = e.target.closest('.fish-part');
    if (!p) return;
    var part = p.getAttribute('data-part');
    if (!S.fish || typeof S.fish !== 'object') S.fish = {};
    S.fish[part] = fishColor;
    p.style.fill = fishColor;
    p.classList.remove('pop');
    void p.getBoundingClientRect();
    p.classList.add('pop');
    saveRecords();
    resetFish();
    if (S.settings.sound) { try { softTone(520, 0.08, 0.05); } catch (err) {} }
  });
  $('#fishDone').addEventListener('click', function () {
    magicDone(this, doneWord('close'));
    saveRecords();
    toast('涂几笔就算数，小岛陪你收个尾');
    goto('restclose');
  });

  /* ---------- 08b 找 5 个圆形 ---------- */
  function resetFind() {
    if (!S.find || typeof S.find !== 'object') S.find = { found: [] };
    if (!Array.isArray(S.find.found)) S.find.found = [];
    S.find.found = S.find.found.filter(function (i) { return typeof i === 'number' && i >= 0 && i <= 4; });
    var circles = $$('#findArt .fshape[data-circle="1"]');
    circles.forEach(function (c, i) {
      c.classList.toggle('found', S.find.found.indexOf(i) >= 0);
    });
    $$('#findDots .fdot').forEach(function (d, i) {
      d.classList.toggle('on', i < S.find.found.length);
    });
    var n = S.find.found.length;
    var btn = $('#findDone');
    if (btn) btn.textContent = n >= 5 ? '5 个都找到了，收个尾' : (n > 0 ? '找到 ' + n + ' 个，收个尾' : '找到这里，收个尾');
    var note = $('#findNote');
    if (note) {
      note.textContent = n >= 5
        ? '5 个都找到了，真仔细。'
        : '找到一个，就点亮一颗小石头。找到几个都可以收个尾。';
    }
  }
  $('#findArt').addEventListener('click', function (e) {
    var shape = e.target.closest('.fshape');
    if (!shape) return;
    if (shape.getAttribute('data-circle') !== '1') {
      shape.classList.remove('wrong');
      void shape.getBoundingClientRect();
      shape.classList.add('wrong');
      toast('再找找看，它不太像圆形');
      return;
    }
    var circles = $$('#findArt .fshape[data-circle="1"]');
    var idx = circles.indexOf(shape);
    if (!S.find || typeof S.find !== 'object') S.find = { found: [] };
    if (!Array.isArray(S.find.found)) S.find.found = [];
    if (S.find.found.indexOf(idx) >= 0) return;
    S.find.found.push(idx);
    saveRecords();
    resetFind();
    if (S.settings.sound) { try { softTone(660, 0.12, 0.05); } catch (err) {} }
    if (S.find.found.length >= 5) toast('5 个都找到了');
  });
  $('#findDone').addEventListener('click', function () {
    magicDone(this, doneWord('close'));
    saveRecords();
    toast('找到一个也好，小岛陪你收个尾');
    goto('restclose');
  });

  /* ---------- 休息收尾 ---------- */
  function startWaves() {
    if (NOANIM) return;
    var dots = $$('#waveSteps .wdot');
    dots.forEach(function (d) { d.classList.remove('on'); });
    var i = 0;
    every('waves', 850, function () {
      if (i >= dots.length) { stop('waves'); return; }
      dots[i].classList.add('on');
      i++;
    });
  }
  function resetRestClose() {
    $$('#scr-restclose .nrow').forEach(function (row, i) {
      row.classList.toggle('done', !!S.restclose.checks[i]);
    });
  }
  $$('#scr-restclose .nrow').forEach(function (row, i) {
    row.addEventListener('click', function () {
      row.classList.toggle('done');
      S.restclose.checks[i] = row.classList.contains('done');
      saveRecords();
    });
  });
  $('#closeBtn').addEventListener('click', function () {
    magicDone(this, doneWord('close'));
    completePathAction('rest');
    bumpStat('rest', 'rest');
    record('returned');
    S.restclose.checks = [];
    S.rest.pct = 0;
    saveRecords();
    toast('小岛帮你收好尾了');
    goto('home');
  });

  /* ---------- 作业急救 ----------
     原来这里是一个"算式解析器"（只能解析整数加减乘除）。
     它的问题不是不准，是**给人「它会做题」的错觉**：应用题、分数、几何全都退回四步法，
     而四步法才是真价值。所以现在不再碰算式，只给「能马上做的三件事」。
     不给答案、不替他写——「不给答案」由代码强制执行。 */
  var CLUE_SITUATIONS = {
    hate:     { t: '一看到就烦', steps: ['把作业本拿出来摊开，其他先不管', '写上今天的日期和名字——这就算开始了', '挑最小的那一题，做完就可以停一下'] },
    restless: { t: '坐不住',     steps: ['站起来喝一口水，伸个懒腰', '去「动一动」放 30 秒电再回来', '把桌面清出一块，只留这一样'] },
    stuck:    { t: '不会做',     steps: ['把题目读两遍，圈出不认识的词', '找一道更像的小题先做', '画个图：把题目里的东西画出来'] },
    much:     { t: '写不完',     steps: ['先挑最容易的一题做完', '做完一题就画个勾，剩下的先不管', '告诉大人「我今天做到这里」'] },
    forgot:   { t: '忘了老师说的', steps: ['翻到作业本最后一页，看看有没有记', '问一个同学或老师，不用不好意思', '实在不知道，就先做会的那部分'] }
  };
  /* 「再帮我一下」：只给提示，不出现任何一道题的最终答案 */
  var CLUE_HINTS = {
    draw:  { t: '画图提示', body: '先把题目里的东西画出来：画成小圆点或小方块。知道的画几个就画几个，问的那个再标出来。' },
    like:  { t: '类似小题', body: '把题目里的数字改小一点，自己编一道同样问法的小题，先做一遍，再回来看原题。' },
    next:  { t: '下一小步', body: '现在只做一件事：把题目再读一遍，用手指指着字读，读到问号停一下。' },
    wrong: { t: '错因提醒', body: '再检查三个常见的小坑：数字看错了、问的是「一共」还是「还剩」看错了、忘了写单位。' }
  };
  function setClueActive(n) {
    $$('#clueStepsCard .clue-step').forEach(function (row) {
      var k = parseInt(row.getAttribute('data-step'), 10);
      row.classList.toggle('active', k === n && !row.classList.contains('done'));
    });
  }
  function resetClues() {
    $$('#clueStepsCard .clue-step').forEach(function (row) {
      row.classList.remove('done');
      row.classList.remove('active');
    });
    $$('#clueSituations .hchip').forEach(function (c) { c.classList.remove('on'); });
    var plan = $('#cluePlan');
    if (plan) plan.hidden = true;
    $$('#clueMoreChips .hchip').forEach(function (c) { c.classList.remove('on'); });
    var more = $('#clueMoreText');
    if (more) { more.hidden = true; more.innerHTML = ''; }
    setClueActive(1);
  }
  $$('#clueStepsCard .clue-step').forEach(function (row) {
    row.addEventListener('click', function () {
      if (row.classList.contains('done')) return;
      row.classList.add('done');
      row.classList.remove('active');
      burstAt(row, 10);
      softTone(523.25, 0.2, 0.022);
      var next = parseInt(row.getAttribute('data-step'), 10) + 1;
      if (next <= 4) { setClueActive(next); toast('这一步做好了'); }
      else { completePathAction('clues'); bumpStat('clues', null); record('checked'); }
    });
  });
  var clueSit = $('#clueSituations');
  if (clueSit) {
    clueSit.addEventListener('click', function (e) {
      var chip = e.target.closest('.hchip');
      if (!chip) return;
      var key = chip.getAttribute('data-sit');
      var on = chip.classList.contains('on');
      $$('#clueSituations .hchip').forEach(function (c) { c.classList.remove('on'); });
      var plan = $('#cluePlan');
      if (on) { plan.hidden = true; return; }
      chip.classList.add('on');
      var s = CLUE_SITUATIONS[key];
      if (!s) return;
      /* 家长关掉「不给答案」时，才补一条"可以先看例题/答案再回来" */
      var extra = S.settings.noAnswer === false
        ? '<li>需要的话，可以先看例题或答案，再回来自己做一遍</li>'
        : '';
      plan.innerHTML =
        '<b><svg class="ic"><use href="#i-searchcheck"/></svg>' + s.t + ' · 三件能马上做的事</b>' +
        '<ol>' + s.steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + extra + '</ol>';
      plan.hidden = false;
      softTone(440, 0.18, 0.018);
    });
  }
  var clueMore = $('#clueMoreChips');
  if (clueMore) {
    clueMore.addEventListener('click', function (e) {
      var chip = e.target.closest('.hchip');
      if (!chip) return;
      var key = chip.getAttribute('data-more');
      var on = chip.classList.contains('on');
      $$('#clueMoreChips .hchip').forEach(function (c) { c.classList.remove('on'); });
      var box = $('#clueMoreText');
      if (!box) return;
      if (on) { box.hidden = true; return; }
      var h = CLUE_HINTS[key];
      if (!h) return;
      chip.classList.add('on');
      box.innerHTML = '<b><svg class="ic"><use href="#i-searchcheck"/></svg>' + h.t + ' · 不给答案</b><p>' + h.body + '</p>';
      box.hidden = false;
      softTone(440, 0.18, 0.018);
    });
  }

  /* ---------- 家长小门 ---------- */
  var PARENT_MODES = [
    { mode: 'auto',    label: '小岛自动' },
    { mode: 'observe', label: '先安静一下' },
    { mode: 'move',    label: '先动一动' },
    { mode: 'step',    label: '先做一小步' },
    { mode: 'waves',   label: '可以休息' }
  ];
  var SUGGEST_CHILD = {
    auto:    '儿童端看到：小岛自己安排（按时间和状态）',
    observe: '儿童端看到：先让脑袋安静一下',
    move:    '儿童端看到：先来 30 秒动一动',
    step:    '儿童端看到：先做 2 分钟小步',
    waves:   '儿童端看到：可以休息 5 分钟'
  };
  /* 鼓励语：家长写的那句话，出现在孩子成长页的「今天的鼓励」卡上 */
  var PRAISE_DEFAULT = '你能回来，就已经很好。';
  function applyPraise() {
    var v = (S.praise || '').trim() || PRAISE_DEFAULT;
    var p = $('#scr-growth .encourage p');
    if (p) p.textContent = '“' + v + '”';
    var input = $('#pPraise');
    if (input && document.activeElement !== input) input.value = S.praise || PRAISE_DEFAULT;
  }
  function applyParentUI() {
    var mode = PARENT_MODES[S.settings.suggest] || PARENT_MODES[0];
    $('#pSuggest').textContent = mode.label;
    $('#pChildView').textContent = mode.mode === 'waves'
      ? '儿童端看到：可以休息 ' + S.settings.rest + ' 分钟'
      : SUGGEST_CHILD[mode.mode];
    $$('#pRestSeg .seg').forEach(function (s) {
      s.classList.toggle('on', parseInt(s.getAttribute('data-min'), 10) === S.settings.rest);
    });
    $$('#pAgeSeg .seg').forEach(function (s) {
      s.classList.toggle('on', s.getAttribute('data-age') === S.ageTier);
    });
    var na = $('#pNoAnswer');
    if (na) {
      na.classList.toggle('on', S.settings.noAnswer !== false);
      na.setAttribute('aria-checked', S.settings.noAnswer !== false ? 'true' : 'false');
    }
    var sd = $('#pSound');
    if (sd) {
      sd.classList.toggle('on', S.settings.sound !== false);
      sd.setAttribute('aria-checked', S.settings.sound !== false ? 'true' : 'false');
    }
    var ar = $('#pAutoRead');
    if (ar) {
      ar.classList.toggle('on', S.settings.autoRead === true);
      ar.setAttribute('aria-checked', S.settings.autoRead === true ? 'true' : 'false');
    }
    var pq = $('#pQuiet');
    if (pq) {
      pq.classList.toggle('on', S.settings.quiet === true);
      pq.setAttribute('aria-checked', S.settings.quiet === true ? 'true' : 'false');
    }
    renderWeekSummary();
    applyPraise();
    var obs = $('#pObserveText');
    if (obs) {
      var calmN = (S.stats.calm || 0) + (S.stats.breath || 0);
      var moveN = S.stats.move || 0;
      var stepN = S.stats.step || 0;
      var restN = S.stats.rest || 0;
      var parts = [];
      if (calmN > 0) parts.push('安顿与呼吸 ' + calmN + ' 次');
      if (moveN > 0) parts.push('身体放电 ' + moveN + ' 次');
      if (stepN > 0) parts.push('迈出第一小步 ' + stepN + ' 次');
      if (restN > 0) parts.push('休息后回来 ' + restN + ' 次');
      obs.textContent = parts.length
        ? '小岛记下：' + parts.join('，') + '。没有分数，也不排名。'
        : '小岛还在等待孩子的第一份记录。无论从安静、放电还是迈一小步开始，都没有分数、不排名。';
    }
    var ac = $('#autonomyCard');
    if (ac) ac.hidden = S.ageTier !== 'teen';
  }
  $('#pSuggest').addEventListener('click', function () {
    S.settings.suggest = (S.settings.suggest + 1) % PARENT_MODES.length;
    applyParentUI();
    renderHome();
    saveRecords();
    toast('孩子端的建议已更新');
  });
  $$('#pRestSeg .seg').forEach(function (seg) {
    seg.addEventListener('click', function () {
      S.settings.rest = parseInt(seg.getAttribute('data-min'), 10);
      applyParentUI();
      renderHome();
      saveRecords();
      if (document.body.getAttribute('data-screen') === 'rest') {
        $('#restH1').textContent = '休息 ' + S.settings.rest + ' 分钟';
      }
    });
  });
  $('#pNoAnswer').addEventListener('click', function () {
    var on = this.classList.toggle('on');
    S.settings.noAnswer = on;
    this.setAttribute('aria-checked', on ? 'true' : 'false');
    saveRecords();
    toast(on ? '作业急救只给步骤，不给答案' : '作业急救会补一条「可以先看例题再回来」');
  });
  var pSound = $('#pSound');
  if (pSound) {
    pSound.addEventListener('click', function () {
      var on = this.classList.toggle('on');
      S.settings.sound = on;
      this.setAttribute('aria-checked', on ? 'true' : 'false');
      saveRecords();
      if (!on) stopNature();
      toast(on ? '声音已打开' : '已静音，画面照常陪伴');
    });
  }
  $('#pPraise').addEventListener('input', function () {
    S.praise = this.value.trim();
    applyPraise();
    saveRecords();
  });

  /* ---------- 名字与小岛宠物 ---------- */
  function applyName() {
    var n = (S.name || '').trim();
    var hn = $('#homeName');
    if (hn) hn.textContent = n ? n + '的今日岛' : '我的今日岛';
    $$('.island-pet .pet-name').forEach(function (ml) {
      ml.textContent = n ? n + '的小岛' : '我的小岛';
    });
    var g = $('#welcomeGreet');
    if (g) {
      g.textContent = n ? '欢迎回来，' + n : '';
      g.hidden = !n;
    }
    var card = $('#nameCard');
    if (card) card.hidden = !!n;
    var p = $('#pName');
    if (p && document.activeElement !== p) p.value = n;
  }
  function setName(v, silent) {
    S.name = (v || '').trim().slice(0, 8);
    saveRecords();
    applyName();
    if (!silent) toast(S.name ? S.name + '的小岛，是你的了' : '好，先不告诉它');
  }
  $('#nameBtn').addEventListener('click', function () {
    var v = ($('#nameInput').value || '').trim();
    if (!v) { toast('写一个名字吧，一个字也可以'); return; }
    setName(v);
    burstAt(this, 12);
    goto('home');
  });
  $('#nameSkip').addEventListener('click', function () {
    setName('');
    goto('home');
  });
  $('#pName').addEventListener('input', function () { setName(this.value, true); });
  $$('#pAgeSeg .seg').forEach(function (seg) {
    seg.addEventListener('click', function () {
      setAgeTier(seg.getAttribute('data-age'), true);
    });
  });
  var MASCOT_SAY = ['小岛在呢', '慢慢来', '我陪着你', '今天也慢慢来'];
  function getMascotWord() {
    var screen = document.body.getAttribute('data-screen') || 'home';
    var n = (S.name || '').trim();
    var prefix = n ? (n + '，') : '';
    if (screen === 'calm') return prefix + '找到一个就算赢';
    if (screen === 'breath') return prefix + '吸一口，慢慢呼';
    if (screen === 'move') return prefix + '甩一甩，身体就轻松啦';
    if (screen === 'step') return prefix + '只打开第一页就好';
    if (screen === 'rest') return prefix + '听海浪，什么都不用想';
    if (screen === 'growth') return prefix + '每一份努力小树都记着';
    if (screen === 'clues') return prefix + '不急，先圈出数字';
    if (S.lastBody === 'cloud') return prefix + '先把云慢慢吹开';
    if (S.lastBody === 'fire') return prefix + '跟贝壳吸吸呼呼';
    if (S.lastBody === 'spring') return prefix + '先去放放电吧';
    if (S.lastBody === 'battery') return prefix + '没电了就歇一会儿';
    return prefix + MASCOT_SAY[Math.floor(Math.random() * MASCOT_SAY.length)];
  }
  function applyWelcome() {
    applyName();
    var age = $('#ageCard');
    if (age) age.hidden = !!S.ageTierChosen;
    var nc = $('#nameCard');
    if (nc) nc.hidden = !S.ageTierChosen || !!S.name;
  }
  $$('#ageCard .age-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      setAgeTier(btn.getAttribute('data-age'));
      applyWelcome();
    });
  });
  $('#ageSkip').addEventListener('click', function () {
    S.ageTierChosen = true;
    saveRecords();
    applyWelcome();
  });
  /* 每页空白处的小岛场景：沙岛 + 椰子树 + 蹲着的孩子 + 四周的海
     小岛会随「累计陪伴天数」慢慢长大：贝壳 → 第二棵椰树 → 小旗 → 小屋。
     用的是累计天数（只会增加，不会因为断档清零），所以不会变成压力。 */
  function petStage() {
    var d = S.daysVisited || 1;
    if (d >= 14) return 4;
    if (d >= 7) return 3;
    if (d >= 4) return 2;
    if (d >= 2) return 1;
    return 0;
  }
  function petSVG(tier) {
    var teen = tier === 'teen';
    var st = petStage();
    var kid = teen ? '' :
      '<g class="kid">' +
      '<circle cx="45.5" cy="56" r="4.2" fill="#3C5D50"/>' +
      '<path d="M40 67.5c.3-4.6 2.7-7.2 5.5-7.2 2.5 0 4.3 1.7 5.3 4l1 3.2h-11.8z" fill="#3C5D50"/>' +
      '</g>';
    /* 新增的装饰都避开沙滩上的名字（y 74–88，x 17–99） */
    var shells = '';
    if (st >= 1) shells += '<ellipse cx="110" cy="78" rx="3" ry="2" fill="#F4E9D2"/><ellipse cx="116" cy="75" rx="2.6" ry="1.8" fill="#EFD9C4"/>';
    if (st >= 3) shells += '<ellipse cx="104" cy="73" rx="2.4" ry="1.7" fill="#F4E9D2"/>';
    var palm2 = st >= 2
      ? '<g class="pet-palm2">' +
        '<path d="M30 72c.8-7 .6-15-1-22" stroke="#A9714B" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path d="M29 50c-5-3-10-3.4-14-.8 4.6 2 9.6 2 14 .8z" fill="#7FA97F"/>' +
        '<path d="M29 50c5-3 10-3.4 14-.8-4.6 2-9.6 2-14 .8z" fill="#6E9070"/>' +
        '<path d="M29 50c-2.4-4.6-6-7-10-7.4 2.6 3.6 6 6.2 10 7.4z" fill="#6E9070"/>' +
        '<circle cx="28" cy="52" r="1.7" fill="#8A5A3B"/></g>'
      : '';
    var flag = st >= 3
      ? '<g class="pet-flag"><path d="M112 72V60" stroke="#A9714B" stroke-width="1.6" stroke-linecap="round"/>' +
        '<path d="M112 60l6.4 2.4-6.4 2.4z" fill="#E0A585"/></g>'
      : '';
    var hut = st >= 4
      ? '<g class="pet-hut"><path d="M98 72v-8h10v8z" fill="#E8DCBE"/>' +
        '<path d="M96.5 64.5l6.5-5.5 6.5 5.5z" fill="#C98F6B"/>' +
        '<rect x="101.5" y="67" width="3" height="5" rx="1" fill="#8A5A3B"/></g>'
      : '';
    return '<svg viewBox="0 0 140 100" fill="none">' +
      '<defs>' +
      '<filter id="sandRough" x="-20%" y="-20%" width="140%" height="140%">' +
      '<feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="7" result="n"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="n" scale="2.4"/>' +
      '</filter>' +
      '</defs>' +
      '<ellipse cx="70" cy="82" rx="58" ry="12" fill="#C7DCDF"/>' +
      '<path class="sea" d="M8 84c6-3.6 11-3.6 17 0" stroke="#9EC3CD" stroke-width="2.5" stroke-linecap="round"/>' +
      '<path class="sea" d="M118 84c6-3.6 11-3.6 17 0" stroke="#9EC3CD" stroke-width="2.5" stroke-linecap="round"/>' +
      '<ellipse cx="70" cy="76" rx="50" ry="13" fill="#E8DCBE"/>' +
      palm2 +
      hut +
      flag +
      shells +
      '<path d="M94 74c1.5-10 1-18-1.5-26" stroke="#A9714B" stroke-width="3.4" stroke-linecap="round"/>' +
      '<path d="M92.5 48C84 43.5 75.5 43 69 47 75.5 50 86 50 92.5 48Z" fill="#6E9070"/>' +
      '<path d="M92.5 48C101 43.5 109.5 43 116 47 110 50 99 50 92.5 48Z" fill="#7FA97F"/>' +
      '<path d="M92.5 48C88 40 81.5 35.5 74 35 79 41.5 87 46 92.5 48Z" fill="#7FA97F"/>' +
      '<path d="M92.5 48C97 40 103.5 35.5 111 35 106 41.5 98 46 92.5 48Z" fill="#6E9070"/>' +
      '<circle cx="90" cy="51" r="2.4" fill="#8A5A3B"/>' +
      '<circle cx="95" cy="52" r="2.4" fill="#8A5A3B"/>' +
      kid +
      '<text class="pet-name" x="58" y="84" text-anchor="middle" transform="rotate(-3 58 84)" filter="url(#sandRough)">我的小岛</text>' +
      '</svg>';
  }
  var PET_SCREENS = ['home', 'body', 'calm', 'breath', 'move', 'step', 'rest', 'fish', 'find', 'restclose', 'growth', 'clues', 'parent'];
  function buildIslandPets() {
    var label = (S.name ? S.name : '我') + '的小岛';
    PET_SCREENS.forEach(function (id) {
      var content = document.querySelector('#scr-' + id + ' .content');
      if (!content || content.querySelector('.island-pet')) return;
      content.classList.add('has-pet');   /* 标题给右上角的小岛让出位置 */
      var corner = true; /* 所有页面统一：小岛安放在右上角空位 */
      var pet = document.createElement('div');
      pet.className = 'island-pet' + (corner ? ' pet-tr' : '');
      pet.setAttribute('role', 'button');
      pet.setAttribute('aria-label', label);
      pet.innerHTML = petSVG(S.ageTier);
      if (corner) {
        content.insertBefore(pet, content.firstChild);
      } else {
        /* 只插到 .content 的直接子元素（flex-sp / 主按钮）前；找不到就放末尾 */
        var spot = null;
        var cand = content.querySelectorAll('.flex-sp, .btn');
        for (var k = 0; k < cand.length; k++) {
          if (cand[k].parentElement === content) { spot = cand[k]; break; }
        }
        if (spot) content.insertBefore(pet, spot); else content.appendChild(pet);
      }
      pet.addEventListener('click', function () {
        pet.classList.remove('boing');
        void pet.offsetWidth;
        pet.classList.add('boing');
        softTone(587.33, 0.18, 0.02);
        floatHeart(pet);
        toast(getMascotWord());
      });
    });
    applyName();
  }

  /* ---------- 年龄档：8–10 / 11–12 / 13–15 ----------
     同一引擎，三层文案与自主度。mid 为基准库；teen/young 只覆写差异。
     覆写通过 Object.assign 打回原对象，所有既有引用自动生效。 */
  var MID_BASE = null;
  var YOUNG_LIB = {
    suggestions: {
      observe:   { title: '先吹吹云', desc: '脑袋里像有云。找 5 个看到的东西，云就散啦。', time: '约 2 分钟' },
      breath:    { title: '跟贝壳呼吸', desc: '心里热热的？跟贝壳吸吸呼呼，3 次就好。', time: '约 1 分钟' },
      move:      { title: '先动一动', desc: '身体想动？30 秒甩甩手、踩踩脚，舒服多啦。', time: '约 1 分钟' },
      step:      { title: '先做一小步', desc: '只开始一件事。打开本子就算赢啦，中间停下也不怕。', time: '约 2 分钟' },
      idle:      { title: '待一会儿', desc: '不想动就不做。跟着泡泡呼吸，想动了再说。', time: '不着急' },
      doneToday: { title: '今天已经够啦', desc: '小岛也要休息啦。明天还在这儿等你哦。', time: '今天到此' }
    },
    actions: [
      { d: '坐着站着都行，动作很小。停下也算完成哦。' },
      { d: '手腕放松，甩甩手，把不开心甩走。' },
      null,
      { d: '慢慢伸个懒腰，舒服就停。' }
    ],
    senses: [
      { t: '找 5 个看到的', d: '铅笔、杯子、贴纸……看到一个点亮一个石头。' },
      { t: '摸 4 个摸得到的', d: '桌子、衣服、椅子……轻轻碰一下就好。' },
      { t: '听 3 个小声音', d: '滴答声、风声、自己的呼吸声，都算数。' },
      { t: '闻 2 个味道', d: '闻不到也没关系，想一想也算数。' },
      { t: '做 1 口长呼气', d: '慢慢吸，慢慢呼，像给小船鼓风。' }
    ],
    dom: [
      ['.welcome-sub', 'text', '小岛每天只陪你做一件小事。做完了它就不打扰你啦。'],
      ['.bcard[data-pick="cloud"] .bcard-name', 'text', '云团脑袋'],
      ['.bcard[data-pick="cloud"] .bcard-desc', 'text', '想法挤在一起'],
      ['.bcard[data-pick="cloud"] .bcard-go', 'text', '去吹吹云 · 小观察'],
      ['.bcard[data-pick="spring"] .bcard-name', 'text', '弹簧腿'],
      ['.bcard[data-pick="spring"] .bcard-desc', 'text', '身体很想动'],
      ['.bcard[data-pick="spring"] .bcard-go', 'text', '去放电 · 30 秒动一动'],
      ['.bcard[data-pick="fire"] .bcard-name', 'text', '小火球'],
      ['.bcard[data-pick="fire"] .bcard-desc', 'text', '心里热热的'],
      ['.bcard[data-pick="fire"] .bcard-go', 'text', '去凉凉火 · 贝壳呼吸'],
      ['.bcard[data-pick="battery"] .bcard-go', 'text', '去充电 · 休息 5 分钟'],
      ['.bcard[data-pick="green"] .bcard-name', 'text', '小绿灯'],
      ['.bcard[data-pick="green"] .bcard-desc', 'text', '我还可以'],
      ['.bcard[data-pick="unknown"] .bcard-name', 'text', '说不清'],
      ['.bcard[data-pick="unknown"] .bcard-desc', 'text', '不知道，就是不舒服'],
      ['.bcard[data-pick="unknown"] .bcard-go', 'text', '先待一会儿 · 不用选 →'],
      ['.charge-card .eyebrow', 'text', '身体需要什么吗？'],
      ['#scr-calm .h1', 'text', '把云慢慢吹开'],
      ['#scr-calm .sub', 'text', '找到就点亮一颗小石头。不用写，也不用说。'],
      ['#senseMap .srow[data-i="0"] span', 'text', '5 个看见的东西'],
      ['#senseMap .srow[data-i="1"] span', 'text', '4 个摸得到的东西'],
      ['#senseMap .srow[data-i="2"] span', 'text', '3 个小声音'],
      ['#senseMap .srow[data-i="3"] span', 'text', '2 个味道'],
      ['#senseMap .srow[data-i="4"] span', 'text', '1 口慢慢的气'],
      ['#scr-breath .h1', 'text', '跟贝壳呼吸 3 次'],
      ['#scr-breath .sub', 'text', '慢慢吸，慢慢呼。想停就停，停一下也算完成。'],
      ['#breathPlay p', 'text', '跟着泡泡：吸气 4 秒，呼气 4 秒。'],
      ['#scr-move .h1', 'text', '30 秒动一动'],
      ['#scr-move .gentle-note', 'text', '不是比赛，只是帮身体放电'],
      ['#tileFish .tile-tx b', 'text', '涂慢慢鱼'],
      ['#tileFish .tile-tx .tdesc', 'text', '涂几片就算数'],
      ['#tileFish', 'attr:data-title', '涂一只慢慢鱼'],
      ['#tileFish', 'attr:data-desc', '不用涂完，涂几片就算数。']
    ]
  };
  var TEEN_LIB = {
    suggestions: {
      observe:   { title: '先让大脑着陆', desc: '过载的时候用这个：找 5 个看到的东西，把注意力拉回房间。' },
      breath:    { title: '呼吸降速 3 轮', desc: '烦躁或发紧时用。吸气 4 秒、呼气 6 秒，3 轮大约 1 分钟。' },
      move:      { title: '先动 1 分钟', desc: '坐不住很正常。用 1 分钟把多余的精力放掉，再回来。' },
      step:      { title: '只做 2 分钟', desc: '不求做完，只求开始。2 分钟后随时可以停。' },
      idle:      { title: '那就待一会儿', desc: '不想做就先不做。呼吸几轮，想动了再说。' },
      doneToday: { title: '今天到此为止', desc: '做得够多了。记住这个感觉：开始了，也停得下来。' }
    },
    actions: [
      { d: '坐着就能做，幅度小到没人发现。停下也算完成。' },
      { d: '手腕放松甩 30 秒，把烦躁甩出去。' },
      null,
      { d: '慢慢伸展，在最舒服的位置停 3 秒。' }
    ],
    senses: [
      { t: '找 5 个看见的物体', d: '铅笔、水杯、窗外任何东西。找到就点亮一颗石头。' },
      { t: '触 4 个碰到的质感', d: '桌面、衣服、椅背——注意它们的手感。' },
      { t: '听 3 种声音', d: '远处的、近处的、你自己的呼吸。' },
      { t: '闻 2 种气味', d: '闻不到就想象一个，也算数。' },
      { t: '做 1 次长呼气', d: '吸气 4 秒，呼气 6 秒，只做一次。' }
    ],
    dom: [
      ['.welcome-sub', 'text', '小岛每天只推荐一件事，做完就去忙你的。它不会催你，也不会替你安排生活。'],
      ['.bcard[data-pick="cloud"] .bcard-name', 'text', '大脑过载'],
      ['.bcard[data-pick="cloud"] .bcard-desc', 'text', '信息太多，转不动'],
      ['.bcard[data-pick="cloud"] .bcard-go', 'text', '去降噪 · 着陆练习'],
      ['.bcard[data-pick="spring"] .bcard-name', 'text', '坐立难安'],
      ['.bcard[data-pick="spring"] .bcard-desc', 'text', '身体想动'],
      ['.bcard[data-pick="spring"] .bcard-go', 'text', '去放电 · 动 1 分钟'],
      ['.bcard[data-pick="fire"] .bcard-name', 'text', '烦躁'],
      ['.bcard[data-pick="fire"] .bcard-desc', 'text', '一点就着'],
      ['.bcard[data-pick="fire"] .bcard-go', 'text', '去降温 · 呼吸降速'],
      ['.bcard[data-pick="battery"] .bcard-go', 'text', '去充电 · 休息 5 分钟'],
      ['.bcard[data-pick="green"] .bcard-name', 'text', '状态在线'],
      ['.bcard[data-pick="green"] .bcard-desc', 'text', '还能再推一步'],
      ['.bcard[data-pick="unknown"] .bcard-name', 'text', '说不清'],
      ['.bcard[data-pick="unknown"] .bcard-desc', 'text', '讲不上来，就是不对劲'],
      ['.bcard[data-pick="unknown"] .bcard-go', 'text', '先待一会儿 · 不用选 →'],
      ['.charge-card .eyebrow', 'text', '先检查一下身体状态'],
      ['#scr-calm .h1', 'text', '注意力着陆 5-4-3-2-1'],
      ['#scr-calm .sub', 'text', '循证度很高的走神急救法。照着下面的地图走一遍。'],
      ['#senseMap .srow[data-i="0"] span', 'text', '5 个看见的物体'],
      ['#senseMap .srow[data-i="1"] span', 'text', '4 个碰到的质感'],
      ['#senseMap .srow[data-i="2"] span', 'text', '3 种声音'],
      ['#senseMap .srow[data-i="3"] span', 'text', '2 种气味'],
      ['#senseMap .srow[data-i="4"] span', 'text', '1 次长呼气'],
      ['#scr-breath .h1', 'text', '呼吸降速 · 3 轮'],
      ['#scr-breath .sub', 'text', '呼气比吸气长，心率会自然降下来。想停就停。'],
      ['#breathPlay p', 'text', '跟着泡泡：吸气 4 秒，呼气 6 秒。'],
      ['#scr-move .h1', 'text', '动 1 分钟'],
      ['#scr-move .gentle-note', 'text', '把多余的精力放掉，不是消耗它'],
      ['#tileFish .tile-tx b', 'text', '涂色解压'],
      ['#tileFish .tile-tx .tdesc', 'text', '涂几笔就算数'],
      ['#tileFish', 'attr:data-title', '涂色解压'],
      ['#tileFish', 'attr:data-desc', '涂几笔就算数，不用涂完。']
    ]
  };
  var MID_DOM = [
    ['.welcome-sub', 'text', '小岛每天只推荐一件小事：安静一下、动一动，或迈出第一小步。其余时间，它不会打扰你。'],
    ['.bcard[data-pick="cloud"] .bcard-name', 'text', '云团脑袋'],
    ['.bcard[data-pick="cloud"] .bcard-desc', 'text', '想法挤在一起'],
    ['.bcard[data-pick="cloud"] .bcard-go', 'text', '去吹吹云 · 小观察'],
    ['.bcard[data-pick="spring"] .bcard-name', 'text', '弹簧腿'],
    ['.bcard[data-pick="spring"] .bcard-desc', 'text', '身体很想动'],
    ['.bcard[data-pick="spring"] .bcard-go', 'text', '去放电 · 30 秒动一动'],
    ['.bcard[data-pick="fire"] .bcard-name', 'text', '小火球'],
    ['.bcard[data-pick="fire"] .bcard-desc', 'text', '心里热热的'],
    ['.bcard[data-pick="fire"] .bcard-go', 'text', '去凉凉火 · 贝壳呼吸'],
    ['.bcard[data-pick="battery"] .bcard-go', 'text', '去充电 · 休息 5 分钟'],
    ['.bcard[data-pick="green"] .bcard-name', 'text', '小绿灯'],
    ['.bcard[data-pick="green"] .bcard-desc', 'text', '我还可以'],
    ['.bcard[data-pick="unknown"] .bcard-name', 'text', '说不清'],
    ['.bcard[data-pick="unknown"] .bcard-desc', 'text', '不知道，就是不太舒服'],
    ['.bcard[data-pick="unknown"] .bcard-go', 'text', '先待一会儿 · 不用选 →'],
    ['.charge-card .eyebrow', 'text', '身体需要什么吗？'],
    ['#scr-calm .h1', 'text', '把云慢慢吹开'],
    ['#scr-calm .sub', 'text', '找到就点亮一颗小石头。不用写，也不用说。'],
    ['#senseMap .srow[data-i="0"] span', 'text', '5 个看见的东西'],
    ['#senseMap .srow[data-i="1"] span', 'text', '4 个碰到的东西'],
    ['#senseMap .srow[data-i="2"] span', 'text', '3 个小声音'],
    ['#senseMap .srow[data-i="3"] span', 'text', '2 个味道'],
    ['#senseMap .srow[data-i="4"] span', 'text', '1 口慢慢的气'],
    ['#scr-breath .h1', 'text', '跟贝壳呼吸 3 次'],
    ['#scr-breath .sub', 'text', '慢慢吸，慢慢呼。想停就停，停一下也算完成。'],
    ['#breathPlay p', 'text', '跟着泡泡：吸气 4 秒，呼气 4 秒。'],
    ['#scr-move .h1', 'text', '30 秒动一动'],
    ['#scr-move .gentle-note', 'text', '不是比赛，只是帮身体放电'],
    ['#tileFish .tile-tx b', 'text', '涂慢慢鱼'],
    ['#tileFish .tile-tx .tdesc', 'text', '涂几片就算数'],
    ['#tileFish', 'attr:data-title', '涂一只慢慢鱼'],
    ['#tileFish', 'attr:data-desc', '不用涂完，涂几片就算数。']
  ];
  function applyDom(it) {
    var el = document.querySelector(it[0]);
    if (!el) return;
    if (it[1] === 'text') el.textContent = it[2];
    else if (it[1].indexOf('attr:') === 0) el.setAttribute(it[1].slice(5), it[2]);
  }
  function snap(o) { return JSON.parse(JSON.stringify(o)); }
  function mergeIdx(target, src) {
    (src || []).forEach(function (it, i) { if (it && target[i]) Object.assign(target[i], it); });
  }
  function applyTier(tier) {
    if (['young', 'mid', 'teen'].indexOf(tier) < 0) tier = 'mid';
    S.ageTier = tier;
    if (!MID_BASE) MID_BASE = { s: snap(SUGGESTIONS), a: snap(ACTIONS), e: snap(SENSES) };
    var isTeen = tier === 'teen';
    var isYoung = tier === 'young';
    var sBase = snap(MID_BASE.s), aBase = snap(MID_BASE.a), eBase = snap(MID_BASE.e);
    Object.keys(sBase).forEach(function (k) { Object.assign(SUGGESTIONS[k], sBase[k]); });
    mergeIdx(ACTIONS, aBase);
    mergeIdx(SENSES, eBase);
    if (isTeen) {
      Object.keys(TEEN_LIB.suggestions).forEach(function (k) {
        if (SUGGESTIONS[k]) Object.assign(SUGGESTIONS[k], TEEN_LIB.suggestions[k]);
      });
      mergeIdx(ACTIONS, TEEN_LIB.actions);
      mergeIdx(SENSES, TEEN_LIB.senses);
    }
    if (isYoung) {
      Object.keys(YOUNG_LIB.suggestions).forEach(function (k) {
        if (SUGGESTIONS[k]) Object.assign(SUGGESTIONS[k], YOUNG_LIB.suggestions[k]);
      });
      mergeIdx(ACTIONS, YOUNG_LIB.actions);
      mergeIdx(SENSES, YOUNG_LIB.senses);
    }
    MID_DOM.forEach(applyDom);
    if (isTeen) TEEN_LIB.dom.forEach(applyDom);
    if (isYoung) YOUNG_LIB.dom.forEach(applyDom);
    document.body.classList.toggle('tier-teen', isTeen);
    document.body.classList.toggle('tier-young', isYoung);
    /* 重渲染受影响的部分 */
    renderHome();
    buildLib();
    applyStepTask(false);
    applySense(Math.min(S.calm.i || 0, SENSES.length - 1));
    setMoveAction(S.moveActionIdx || 0);
    $$('.island-pet').forEach(function (p) { p.remove(); });
    buildIslandPets();
    applyParentUI();
  }
  function setAgeTier(t, silent) {
    S.ageTier = ['young', 'mid', 'teen'].indexOf(t) >= 0 ? t : 'mid';
    S.ageTierChosen = true;
    saveRecords();
    applyTier(S.ageTier);
    if (!silent) {
      var msg = S.ageTier === 'teen' ? '已切换到少年版' : (S.ageTier === 'young' ? '已切换到低龄版' : '已切换');
      toast(msg);
    }
  }
  function doneWord(key) {
    var teen = S.ageTier === 'teen';
    var young = S.ageTier === 'young';
    var W = {
      calm:   teen ? '着陆完成' : (young ? '云散啦！' : '云散开了'),
      move:   young ? '动完啦！' : '放电完成',
      step:   young ? '开始啦！' : '开始了',
      breath: teen ? '降速完成' : (young ? '呼吸真棒' : '呼吸真好'),
      close:  young ? '回来咯' : '回来啦'
    };
    return W[key];
  }

  /* ---------- PWA 注册 + 隐私数据操作 ---------- */
  /* 原生壳（Capacitor）里不要注册 Service Worker：资源已随 APK 打包，
     由 Capacitor 的本地服务器直接提供，SW 只会多余地拦截请求 */
  var inNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  if (inNative) document.body.classList.add('native'); /* 原生壳：全屏布局，不出原型导航栏/手机边框/假状态栏 */
  /* 原生安卓硬件返回键支持：子页面按返回键回到小岛首页，首页才退出应用 */
  (function () {
    if (!inNative || !window.Capacitor) return;
    var onBack = function () {
      var cur = document.body.getAttribute('data-screen') || 'welcome';
      if (cur !== 'home' && cur !== 'welcome') {
        goto(cur === 'privacy' ? 'parent' : (cur === 'restclose' ? 'rest' : 'home'));
      } else if (cur === 'welcome' && S.ageTierChosen && S.name) {
        goto('home');
      } else {
        try {
          var C = window.Capacitor;
          if (typeof C.nativePromise === 'function') C.nativePromise('App', 'exitApp', {});
          else if (C.Plugins && C.Plugins.App) C.Plugins.App.exitApp();
        } catch (e) {}
      }
    };
    try {
      if (typeof window.Capacitor.addListener === 'function') {
        window.Capacitor.addListener('App', 'backButton', onBack);
      } else if (window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        window.Capacitor.Plugins.App.addListener('backButton', onBack);
      }
    } catch (e) {}
  })();
  if ('serviceWorker' in navigator && !inNative && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function () {
        console.log('[pwa] service worker registered');
      }).catch(function (e) {
        console.log('[pwa] sw 注册失败（不影响使用）');
      });
    });
  }
  $('#privacyExport').addEventListener('click', function () {
    try {
      var raw = {};
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        raw[k] = localStorage.getItem(k);
      }
      var blob = new Blob([JSON.stringify({ app: 'quiet-growth-island', exportedAt: new Date().toISOString(), data: raw }, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '安静成长岛-数据.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      toast('数据已经导出');
    } catch (e) { toast('这次没导出成功，稍后再试'); }
  });
  $('#privacyClear').addEventListener('click', function () {
    if (window.confirm('真的要清除所有数据吗？名字、记录和设置都会消失。')) {
      try { localStorage.clear(); } catch (e) {}
      location.reload();
    }
  });

  /* ===================== 产品化 v1.2 =====================
     难受快速通道 / 安静模式 / 家长门禁 / 数据导入 / 本周小结 / 自动朗读 */

  /* ---------- 安静模式（低刺激）：一键把界面降到最简 ----------
     孩子情绪上来的时候，需要的是「更少」而不是「更多」：
     关掉所有动效与装饰、收起次要内容、只留一个更大的主按钮。 */
  function applyQuiet() {
    var on = !!S.settings.quiet;
    document.body.classList.toggle('quiet', on);
    var bar = $('#quietBar');
    if (bar) bar.hidden = !on;
    var chip = $('#quietChip');
    if (chip) {
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function setQuiet(on, silent) {
    S.settings.quiet = !!on;
    saveRecords();
    applyQuiet();
    if (!silent) toast(on ? '安静模式：画面变简单了' : '安静模式已关掉了');
  }
  var sosBtn = $('#sosBtn');
  if (sosBtn) {
    sosBtn.addEventListener('click', function () {
      setQuiet(true, true);
      goto('calm');           /* 直接落地练习：不用读 5 张卡、不用做选择 */
      toast('先把心放慢一点，慢慢来');
    });
  }
  var quietExit = $('#quietExit');
  if (quietExit) quietExit.addEventListener('click', function () { setQuiet(false); });
  var quietChip = $('#quietChip');
  if (quietChip) quietChip.addEventListener('click', function () { setQuiet(!S.settings.quiet); });

  /* ---------- 家长小门门禁：按住 2 秒 ----------
     不用算术题、不用密码（家长自己也会忘），但孩子随手点不进来。 */
  function openGate(target) {
    gateTarget = target || 'parent';
    var g = $('#parentGate');
    if (!g) { gateUnlocked = true; goto(gateTarget); return; }
    g.hidden = false;
    var hold = $('#gateHold');
    if (hold) {
      hold.classList.remove('holding');
      if (hold.parentElement) hold.parentElement.classList.remove('holding');
    }
  }
  function closeGate() {
    var g = $('#parentGate');
    if (g) g.hidden = true;
    if (gateTimer) { clearTimeout(gateTimer); gateTimer = null; }
    var hold = $('#gateHold');
    if (hold) {
      hold.classList.remove('holding');
      if (hold.parentElement) hold.parentElement.classList.remove('holding');
    }
  }
  function gatePass() {
    gateUnlocked = true;
    closeGate();
    goto(gateTarget);
  }
  var gateHold = $('#gateHold');
  if (gateHold) {
    var ring = gateHold.parentElement;
    var startHold = function (e) {
      if (e && e.cancelable) e.preventDefault();
      gateHold.classList.add('holding');
      if (ring) ring.classList.add('holding');
      if (gateTimer) clearTimeout(gateTimer);
      gateTimer = setTimeout(gatePass, 2000);
    };
    var cancelHold = function () {
      gateHold.classList.remove('holding');
      if (ring) ring.classList.remove('holding');
      if (gateTimer) { clearTimeout(gateTimer); gateTimer = null; }
    };
    gateHold.addEventListener('pointerdown', startHold);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
      gateHold.addEventListener(ev, cancelHold);
    });
    gateHold.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  var gateCancel = $('#gateCancel');
  if (gateCancel) gateCancel.addEventListener('click', closeGate);

  /* ---------- 自动朗读：家长打开后，进入孩子端页面自动读出主要文字 ---------- */
  function textOf(sel) {
    var el = $(sel);
    return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }
  function screenText(id) {
    switch (id) {
      case 'welcome':   return textOf('.welcome-h1') + '。' + textOf('.welcome-sub');
      case 'home':      return textOf('#homeTitle') + '。' + textOf('#homeDesc');
      case 'body':      return textOf('#scr-body .h1') + '。' + textOf('#scr-body .sub');
      case 'calm':      return textOf('#calmTitle') + '。' + textOf('#calmDesc');
      case 'breath':    return textOf('#scr-breath .h1') + '。' + textOf('#scr-breath .sub');
      case 'move':      return textOf('#moveTitle') + '。' + textOf('#moveDesc');
      case 'step':      return textOf('#stepTaskTitle') + '。' + textOf('#stepTaskDesc');
      case 'rest':      return textOf('#restTitle') + '。' + textOf('#restDesc');
      case 'fish':      return textOf('#scr-fish .h1') + '。' + textOf('#scr-fish .sub');
      case 'find':      return textOf('#scr-find .h1') + '。' + textOf('#scr-find .sub');
      case 'restclose': return textOf('#scr-restclose .h1') + '。';
      case 'growth':    return textOf('#scr-growth .h1') + '。' + textOf('#treeTitle');
      case 'clues':     return textOf('#scr-clues .h1') + '。' + textOf('#scr-clues .sub');
      default: return '';
    }
  }
  function autoSpeak(id) {
    if (!S.settings.autoRead) return;
    var t = screenText(id);
    if (!t) return;
    if (!('speechSynthesis' in window) && !nativeCall('NativeTts', 'status', {})) return;
    speakText(t, null);
  }

  /* ---------- 本周小结：给家长的一段人话，不做图表、不做排名 ---------- */
  function weekData() {
    var days = 0, total = 0, todayKeys = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      var key = todayKey(d);
      var entry = (i === 0)
        ? { n: Object.keys(S.records || {}).length, k: Object.keys(S.records || {}) }
        : (S.history[key] || null);
      if (entry && entry.n > 0) {
        days++;
        total += entry.n;
        if (i === 0) todayKeys = entry.k || [];
      }
    }
    return { days: days, total: total, todayKeys: todayKeys };
  }
  function buildWeekSummary() {
    var name = (S.name || '').trim();
    var w = weekData();
    if (w.days === 0) return '这 7 天小岛还没有记录。哪一天开始都可以，不用着急。';
    var todayTxt = '';
    if (w.todayKeys.length) {
      var names = w.todayKeys.slice(0, 3).map(function (k) { return RECS[k] ? RECS[k].text : ''; }).filter(Boolean);
      todayTxt = '今天' + (name ? '，' + name : '') + '做到了：' + names.join('、') + (w.todayKeys.length > 3 ? ' 等' : '') + '。';
    }
    return '这 7 天里，小岛陪' + (name || '孩子') + '走过 ' + w.days + ' 天，一共记下 ' + w.total + ' 件小事。' +
      todayTxt + '没有分数，也没有排名——这些只是让你们看见，他一直在回来。';
  }
  function renderWeekSummary() {
    var el = $('#weekSummary');
    if (el) el.textContent = buildWeekSummary();
    var dn = $('#daysNote');
    if (dn) dn.textContent = '小岛已经陪你走过 ' + Math.max(1, S.daysVisited || 1) + ' 天。';
  }
  var weekCopy = $('#weekCopy');
  if (weekCopy) {
    weekCopy.addEventListener('click', function () {
      var txt = buildWeekSummary();
      var ok = function () { toast('小结已复制，可以发给家人'); };
      var fallback = function () {
        var ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); ok(); } catch (e) { toast('复制没成功，长按文字手动复制吧'); }
        ta.remove();
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(ok, fallback);
      } else { fallback(); }
    });
  }

  /* ---------- 观察与就医（家长端专用；孩子端任何页面都不读取 S.obs） ----------
     设计依据：真实家长很难每天写日记，但能勾 5 个行为；医生真正需要的是
     「持续时间 × 场景 × 功能影响」的家常版。所以这里只做两件事：
     ① 一分钟记下今天；② 需要时把它们排成医生三分钟能读完的一页文字。 */
  var OBS_ITEMS = [
    { k: 'self',  t: '今天他自己打开了小岛',     n: '没有提醒、没有催' },
    { k: 'done',  t: '完成了一件小事',           n: '多小都算' },
    { k: 'melt',  t: '有过一阵情绪满了',         n: '比如超过 10 分钟' },
    { k: 'back',  t: '被打断后，回到了原来的事', n: '中间停过也算' },
    { k: 'stop',  t: '到点能停下来',             n: '休息结束没有争执' }
  ];
  var OBS_SCREEN = { s: '少于 15 分钟', m: '15–30 分钟', l: '超过 30 分钟' };
  function obsToday() {
    var key = todayKey();
    if (!S.obs[key] || typeof S.obs[key] !== 'object') S.obs[key] = {};
    return S.obs[key];
  }
  function obsPrune() {
    var keys = Object.keys(S.obs).sort();
    while (keys.length > 30) { delete S.obs[keys.shift()]; }
  }
  function obsAny(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.screen) return true;
    return OBS_ITEMS.some(function (it) { return !!entry[it.k]; });
  }
  function obsDateLabel(key) {
    var p = String(key).split('-');
    if (p.length !== 3) return key;
    return parseInt(p[1], 10) + ' 月 ' + parseInt(p[2], 10) + ' 日';
  }
  function renderObserve() {
    var rows = $('#obsRows');
    if (rows) {
      var cur = obsToday();
      rows.innerHTML = OBS_ITEMS.map(function (it) {
        return '<button class="check-row' + (cur[it.k] ? ' done' : '') + '" data-obs="' + it.k + '">' +
          '<span class="check-dot cd-green"><svg class="ic"><use href="#i-check"/></svg></span>' +
          '<span><span class="t">' + it.t + '</span>' +
          '<span class="note" style="display:block">' + it.n + '</span></span></button>';
      }).join('');
    }
    var dl = $('#obsDate');
    if (dl) {
      var d = new Date();
      dl.textContent = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
    }
    var seg = obsToday().screen;
    $$('#obsScreenSeg .seg').forEach(function (s) {
      s.classList.toggle('on', s.getAttribute('data-screen') === seg);
    });
    var strip = $('#obsStrip');
    if (strip) {
      var names = ['日', '一', '二', '三', '四', '五', '六'];
      var html = '';
      for (var i = 6; i >= 0; i--) {
        var dd = new Date();
        dd.setDate(dd.getDate() - i);
        var key = todayKey(dd);
        var on = obsAny(S.obs[key]);
        html += '<div class="day-cell' + (on ? ' on' : '') + (i === 0 ? ' today' : '') + '">' +
          '<span class="day-dot"></span>' +
          '<span class="day-name">' + (i === 0 ? '今天' : '周' + names[dd.getDay()]) + '</span></div>';
      }
      strip.innerHTML = html;
    }
    var note = $('#obsWeekNote');
    if (note) {
      var days = 0, meltDays = 0, backDays = 0;
      for (var j = 6; j >= 0; j--) {
        var dj = new Date();
        dj.setDate(dj.getDate() - j);
        var e = S.obs[todayKey(dj)];
        if (obsAny(e)) {
          days++;
          if (e.melt) meltDays++;
          if (e.back) backDays++;
        }
      }
      var parts = [];
      parts.push(days ? '这 7 天记了 ' + days + ' 天' : '这 7 天还没有记录');
      if (meltDays) parts.push('「情绪满了」记到 ' + meltDays + ' 天');
      if (backDays) parts.push('「打断后回到原来的事」' + backDays + ' 天');
      note.textContent = parts.join('。') + '。';
    }
    var out = $('#obsOut');
    if (out) out.hidden = true;
  }
  /* 给医生看的一页：只写事实与次数，不下结论、不打分 */
  function buildDoctorPage() {
    var now = new Date();
    var start = new Date();
    start.setDate(start.getDate() - 6);
    var lines = [];
    lines.push('安静成长岛 · 家庭观察记录');
    lines.push('记录范围：' + obsDateLabel(todayKey(start)) + ' – ' + obsDateLabel(todayKey(now)));
    var name = (S.name || '').trim();
    lines.push('孩子：' + (name || '（未填写）') + '　年龄档：' +
      ({ young: '8–10 岁', mid: '11–12 岁', teen: '13–15 岁' }[S.ageTier] || '未标注'));
    lines.push('');
    lines.push('一、App 里的使用（自动记录，不含题目、不含聊天内容）');
    var usage = [];
    var calmN = (S.stats.calm || 0) + (S.stats.breath || 0);
    if (calmN) usage.push('安静练习 ' + calmN + ' 次');
    if (S.stats.move) usage.push('身体放电 ' + S.stats.move + ' 次');
    if (S.stats.step) usage.push('第一小步 ' + S.stats.step + ' 次');
    if (S.stats.rest) usage.push('休息后回来 ' + S.stats.rest + ' 次');
    lines.push(usage.length ? '· ' + usage.join(' · ') : '· 这 7 天没有使用记录');
    lines.push('');
    lines.push('二、家长观察（每天最多勾 5 项，来自真实生活场景）');
    var dayRows = 0, meltDays = 0, backDays = 0;
    for (var i = 6; i >= 0; i--) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      var key = todayKey(d);
      var e = S.obs[key];
      if (!obsAny(e)) continue;
      dayRows++;
      var marks = OBS_ITEMS.filter(function (it) { return !!e[it.k]; })
        .map(function (it) { return it.t.replace(/^今天/, ''); });
      if (e.melt) meltDays++;
      if (e.back) backDays++;
      var line = obsDateLabel(key) + '：' + (marks.length ? marks.join('、') : '只记了使用时长');
      if (e.screen) line += '　｜　当天用了' + OBS_SCREEN[e.screen];
      lines.push('· ' + line);
    }
    if (!dayRows) lines.push('· 这 7 天没有家长观察记录');
    lines.push('');
    lines.push('三、这一周');
    lines.push('· 有观察记录 ' + dayRows + ' 天' +
      (meltDays ? '；「情绪满了」' + meltDays + ' 天' : '；没有记到「情绪满了」') +
      (backDays ? '；「被打断后回到原来的事」' + backDays + ' 天' : ''));
    lines.push('· 小岛已经陪孩子走过 ' + Math.max(1, S.daysVisited || 1) + ' 天');
    lines.push('');
    lines.push('四、关于这份记录');
    lines.push('这不是诊断，也没有分数。它只是把日常里看到的样子整理成一页，');
    lines.push('供就诊时参考；具体判断与建议请交给医生。');
    return lines.join('\n');
  }
  var obsBuild = $('#obsBuild');
  if (obsBuild) {
    obsBuild.addEventListener('click', function () {
      var out = $('#obsOut');
      var txt = $('#obsOutText');
      if (txt) txt.textContent = buildDoctorPage();
      if (out) out.hidden = false;
      toast('做好了，可以复制或下载');
      burstAt(obsBuild, 10);
    });
  }
  var obsCopy = $('#obsCopy');
  if (obsCopy) {
    obsCopy.addEventListener('click', function () {
      var txt = buildDoctorPage();
      var ok = function () { toast('已复制，可以直接贴给医生'); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(ok, function () { toast('复制没成功，可以长按文字手动复制'); });
      } else {
        var ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); ok(); } catch (e) { toast('复制没成功，可以长按文字手动复制'); }
        ta.remove();
      }
    });
  }
  var obsDownload = $('#obsDownload');
  if (obsDownload) {
    obsDownload.addEventListener('click', function () {
      try {
        var blob = new Blob([buildDoctorPage()], { type: 'text/plain;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = '安静成长岛-观察记录-' + todayKey() + '.txt';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        toast('文件已保存');
      } catch (e) { toast('这次没保存成功，稍后再试'); }
    });
  }
  document.addEventListener('click', function (e) {
    var row = e.target.closest('.check-row[data-obs]');
    if (!row) return;
    var k = row.getAttribute('data-obs');
    var cur = obsToday();
    if (cur[k]) delete cur[k];
    else cur[k] = true;
    obsPrune();
    saveRecords();
    renderObserve();
    if (cur[k]) burstAt(row, 10);
  });
  $$('#obsScreenSeg .seg').forEach(function (seg) {
    seg.addEventListener('click', function () {
      var cur = obsToday();
      var v = seg.getAttribute('data-screen');
      if (cur.screen === v) delete cur.screen;
      else cur.screen = v;
      obsPrune();
      saveRecords();
      renderObserve();
    });
  });

  /* ---------- 数据导入：换手机时把导出的 JSON 拿回来 ---------- */
  function sanitizeStore(o) {
    var out = {};
    if (!o || typeof o !== 'object') return out;
    if (o.r && typeof o.r === 'object') {
      out.r = {};
      Object.keys(RECS).forEach(function (k) { if (o.r[k]) out.r[k] = true; });
    }
    if (o.c && typeof o.c === 'object') {
      out.c = {};
      ['calm', 'move', 'step', 'rest'].forEach(function (k) { if (o.c[k]) out.c[k] = true; });
    }
    if (o.stats && typeof o.stats === 'object') {
      out.stats = {};
      ['calm', 'breath', 'move', 'step', 'rest', 'clues'].forEach(function (k) {
        var v = parseInt(o.stats[k], 10);
        if (v > 0) out.stats[k] = v;
      });
    }
    if (o.history && typeof o.history === 'object') {
      out.history = {};
      Object.keys(o.history).sort().slice(-14).forEach(function (d) {
        var e = o.history[d];
        if (e && typeof e === 'object' && typeof e.n === 'number') {
          out.history[d] = { n: e.n, k: Array.isArray(e.k) ? e.k.filter(function (x) { return !!RECS[x]; }) : [] };
        }
      });
    }
    if (typeof o.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.day)) out.day = o.day;
    if (typeof o.days === 'number' && o.days > 0) out.days = Math.floor(o.days);
    if (typeof o.customTask === 'string') out.customTask = o.customTask.slice(0, 16);
    if (o.obs && typeof o.obs === 'object') {
      out.obs = {};
      Object.keys(o.obs).sort().slice(-30).forEach(function (d) {
        var e = o.obs[d];
        if (!e || typeof e !== 'object' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
        var keep = {};
        OBS_ITEMS.forEach(function (it) { if (e[it.k]) keep[it.k] = true; });
        if (OBS_SCREEN[e.screen]) keep.screen = e.screen;
        if (Object.keys(keep).length) out.obs[d] = keep;
      });
    }
    if (typeof o.taskIdx === 'number' && o.taskIdx >= -1 && o.taskIdx <= 4) out.taskIdx = o.taskIdx;
    if (['cloud', 'spring', 'fire', 'battery', 'green', 'unknown'].indexOf(o.body) >= 0) out.body = o.body;
    if (['cloud', 'spring', 'fire', 'battery', 'green'].indexOf(o.pendingBody) >= 0) out.pendingBody = o.pendingBody;
    if (['calm', 'breath', 'move', 'step', 'rest', 'restclose'].indexOf(o.resumeScreen) >= 0) out.resumeScreen = o.resumeScreen;
    if (['calm', 'breath', 'move', 'step', 'rest', 'clues'].indexOf(o.lastCompletedAction) >= 0) out.lastCompletedAction = o.lastCompletedAction;
    if (typeof o.sessionDone === 'number' && o.sessionDone >= 0) out.sessionDone = Math.min(3, Math.floor(o.sessionDone));
    if (o.progress && typeof o.progress === 'object') {
      out.progress = {};
      if (o.progress.calm && typeof o.progress.calm.i === 'number') out.progress.calm = { i: Math.max(0, Math.min(4, Math.floor(o.progress.calm.i))) };
      if (o.progress.breath && typeof o.progress.breath.t === 'number') out.progress.breath = { t: Math.max(0, Math.min(24, o.progress.breath.t)) };
      if (o.progress.move && typeof o.progress.move.sec === 'number') {
        out.progress.move = { sec: Math.max(0, Math.min(60, o.progress.move.sec)) };
        if (typeof o.progress.move.action === 'number') out.progress.move.action = Math.max(0, Math.min(3, Math.floor(o.progress.move.action)));
      }
      if (o.progress.step && typeof o.progress.step.sec === 'number') {
        out.progress.step = { sec: Math.max(0, Math.min(120, o.progress.step.sec)) };
        if (Array.isArray(o.progress.step.chips)) out.progress.step.chips = o.progress.step.chips.slice(0, 3).map(Boolean);
      }
      if (o.progress.rest && typeof o.progress.rest.pct === 'number') {
        out.progress.rest = { pct: Math.max(0, Math.min(99, o.progress.rest.pct)) };
        if (typeof o.progress.rest.title === 'string') out.progress.rest.title = o.progress.rest.title.slice(0, 32);
      }
      if (o.progress.restclose && Array.isArray(o.progress.restclose.checks)) out.progress.restclose = { checks: o.progress.restclose.checks.slice(0, 3).map(Boolean) };
      if (o.progress.fish && typeof o.progress.fish === 'object') {
        out.progress.fish = {};
        ['body', 'tail', 'finTop', 'finBottom', 'spot1', 'spot2'].forEach(function (k) {
          if (typeof o.progress.fish[k] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(o.progress.fish[k])) out.progress.fish[k] = o.progress.fish[k];
        });
      }
      if (o.progress.find && Array.isArray(o.progress.find.found)) {
        out.progress.find = { found: o.progress.find.found.filter(function (i) { return typeof i === 'number' && i >= 0 && i <= 4; }).slice(0, 5) };
      }
    }
    if (typeof o.name === 'string') out.name = o.name.slice(0, 8);
    if (['young', 'mid', 'teen'].indexOf(o.tier) >= 0) out.tier = o.tier;
    if (typeof o.praise === 'string') out.praise = o.praise.slice(0, 24);
    if (Array.isArray(o.ownMoments)) {
      out.ownMoments = o.ownMoments.filter(function (m) {
        return m && typeof m.t === 'string' && m.t.trim() && /^\d{4}-\d{2}-\d{2}$/.test(m.d || '');
      }).slice(-30).map(function (m) { return { t: m.t.trim().slice(0, 16), d: m.d }; });
    }
    if (o.settings && typeof o.settings === 'object') {
      out.settings = {};
      if ([0, 1, 2, 3, 4].indexOf(o.settings.suggest) >= 0) out.settings.suggest = o.settings.suggest;
      if ([3, 5, 10].indexOf(o.settings.rest) >= 0) out.settings.rest = o.settings.rest;
      if (typeof o.settings.noAnswer === 'boolean') out.settings.noAnswer = o.settings.noAnswer;
      if (typeof o.settings.sound === 'boolean') out.settings.sound = o.settings.sound;
      if (typeof o.settings.autoRead === 'boolean') out.settings.autoRead = o.settings.autoRead;
      if (typeof o.settings.quiet === 'boolean') out.settings.quiet = o.settings.quiet;
    }
    return out;
  }
  var importBtn = $('#privacyImport');
  var importFile = $('#privacyFile');
  if (importBtn && importFile) {
    importBtn.addEventListener('click', function () { importFile.click(); });
    importFile.addEventListener('change', function () {
      var f = importFile.files && importFile.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var j = JSON.parse(String(rd.result || ''));
          var raw = (j && j.data && typeof j.data === 'object') ? j.data['qgi-records'] : null;
          if (!raw) { toast('这份文件不是小岛导出的数据'); return; }
          localStorage.setItem('qgi-records', JSON.stringify(sanitizeStore(JSON.parse(raw))));
          toast('数据已恢复，正在重新打开…');
          setTimeout(function () { location.reload(); }, 700);
        } catch (e) {
          toast('文件读不出来，换一份试试');
        }
        importFile.value = '';
      };
      rd.readAsText(f);
    });
  }

  /* ---------- 家长端：自动朗读 / 安静模式 开关 ---------- */
  var pAutoRead = $('#pAutoRead');
  if (pAutoRead) {
    pAutoRead.addEventListener('click', function () {
      var on = this.classList.toggle('on');
      S.settings.autoRead = on;
      this.setAttribute('aria-checked', on ? 'true' : 'false');
      saveRecords();
      toast(on ? '进入页面会自动读出来' : '自动朗读已关掉');
    });
  }
  var pQuiet = $('#pQuiet');
  if (pQuiet) {
    pQuiet.addEventListener('click', function () {
      setQuiet(this.classList.toggle('on'), true);
      this.setAttribute('aria-checked', S.settings.quiet ? 'true' : 'false');
      toast(S.settings.quiet ? '孩子端已切到安静模式' : '安静模式已关掉');
    });
  }

  /* ---------- 启动闸门：等安全区注入后再显示（见 css 里的 body.booting） ----------
     安全区（状态栏/手势条）是首帧之后才注入的。先显示会让内容在状态栏底下闪一下。
     注意：这只解决"闪一下"，不要用它去治合成层的重绘问题——那是模拟器软件 GPU 的假象。 */
  function insetsReady() {
    try {
      return getComputedStyle(document.documentElement)
        .getPropertyValue('--safe-area-inset-top').trim() !== '';
    } catch (e) { return true; }
  }
  function revealApp() {
    document.body.classList.remove('booting');
  }
  document.body.classList.add('booting');
  if (inNative) {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      if (insetsReady() || tries > 8) { clearInterval(iv); revealApp(); }
    }, 100);
  } else {
    revealApp();
  }

  /* ---------- 启动 ---------- */
  /* ---------- 弹性触感系统：按压 Q 弹 + 成功粒子 + 水波纹 ----------
     底线：prefers-reduced-motion 与截图模式（noanim）下全部自动关闭 */
  function reducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function motionOK() {
    return !document.body.classList.contains('noanim') &&
           !document.body.classList.contains('quiet') &&   /* 安静模式：一切动效停掉 */
           !reducedMotion();
  }
  function burstAt(el, n) {
    if (!el || !motionOK()) return;
    var r = el.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var colors = ['#7FA988', '#E9C87F', '#E6A16F', '#9EC3CD', '#E2A795'];
    var total = n || 12;
    for (var i = 0; i < total; i++) {
      var s = document.createElement('span');
      s.className = 'pt';
      var ang = (Math.PI * 2 * i) / total + Math.random() * 0.5;
      var dist = 44 + Math.random() * 48;
      var size = 6 + Math.random() * 7;
      s.style.left = cx + 'px';
      s.style.top = cy + 'px';
      s.style.width = size + 'px';
      s.style.height = size + 'px';
      s.style.background = colors[i % colors.length];
      if (i % 3 === 2) s.classList.add('star');
      s.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
      s.style.setProperty('--dy', (Math.sin(ang) * dist + 30) + 'px');
      s.style.setProperty('--rot', Math.round(Math.random() * 260 - 130) + 'deg');
      document.body.appendChild(s);
      (function (el2) { setTimeout(function () { el2.remove(); }, 850); })(s);
    }
  }
  function warmHalo(el) {
    if (!el || !motionOK()) return;
    var r = el.getBoundingClientRect();
    var h = document.createElement('span');
    h.className = 'warm-halo';
    h.style.left = (r.left + r.width / 2) + 'px';
    h.style.top = (r.top + r.height / 2) + 'px';
    h.style.width = '260px';
    h.style.height = '260px';
    document.body.appendChild(h);
    setTimeout(function () { h.remove(); }, 1100);
  }
  function floatHeart(el) {
    if (!el || !motionOK()) return;
    var r = el.getBoundingClientRect();
    var h = document.createElement('span');
    h.className = 'float-heart';
    h.textContent = '♥';
    h.style.left = (r.left + 16 + Math.random() * Math.max(20, r.width - 32)) + 'px';
    h.style.top = (r.top + 8) + 'px';
    document.body.appendChild(h);
    setTimeout(function () { h.remove(); }, 1450);
  }
  function floatWord(el, text) {
    if (!el || !motionOK()) return;
    var r = el.getBoundingClientRect();
    var w = document.createElement('span');
    w.className = 'float-word';
    w.textContent = text;
    w.style.left = (r.left + r.width / 2) + 'px';
    w.style.top = (r.top - 6) + 'px';
    document.body.appendChild(w);
    setTimeout(function () { w.remove(); }, 1600);
  }
  /* 完成时：叶子缓缓飘落 —— 比爆闪更安静，但孩子看得见"我做完了" */
  function fallingLeaves(el, n) {
    if (!el || !motionOK()) return;
    var r = el.getBoundingClientRect();
    var palette = ['#86AE8D', '#A6C5CE', '#E7C989', '#DDB1A4'];
    var total = n || 6;
    for (var i = 0; i < total; i++) {
      (function (k) {
        var leaf = document.createElement('span');
        leaf.className = 'leaf';
        leaf.style.left = (r.left + r.width * 0.15 + Math.random() * r.width * 0.7) + 'px';
        leaf.style.top = (r.top - 4) + 'px';
        leaf.style.setProperty('--leaf-c', palette[k % palette.length]);
        leaf.style.setProperty('--lx', (Math.random() * 110 - 55) + 'px');
        leaf.style.setProperty('--lr', Math.round(Math.random() * 300 + 120) + 'deg');
        leaf.style.setProperty('--lf', (1.9 + Math.random() * 1.1) + 's');
        leaf.style.animationDelay = (k * 95) + 'ms';
        document.body.appendChild(leaf);
        fxEls.push(leaf);
        setTimeout(function () {
          leaf.remove();
          var idx = fxEls.indexOf(leaf);
          if (idx >= 0) fxEls.splice(idx, 1);
        }, 3400);
      })(i);
    }
  }
  /* 完成时刻：只留三层，而且都慢
     —— 这个 App 自己写着「不做多巴胺式连击」，完成瞬间就不该是最强的一次刺激。
     1) 一圈暖光晕（"有好事发生了"）
     2) 一句浮起来的话（把这一刻命名）
     3) 几片缓缓飘落的叶子（"做完了，可以歇了"）
     原来这里叠了 9 层（粒子 20 颗 + 全屏暖光闪 + 流星 + 水纹 + 掠光…），
     对 ADHD 孩子来说，强刺激之后反而更难回到平静。 */
  function magicDone(el, word) {
    if (!el || !motionOK()) return;
    softTone(523.25, 0.22, 0.022);
    setTimeout(function () { softTone(659.25, 0.38, 0.024); }, 160);
    warmHalo(el);
    if (word) floatWord(el, word);
    fallingLeaves(el, 5);
  }
  /* 环境魔法：小岛上的萤火虫（暖金色，缓慢漂移） */
  function spawnFireflies() {
    if (!motionOK()) return;
    var host = document.querySelector('.device-screen');
    if (!host) return;
    var layer = document.createElement('div');
    layer.className = 'fireflies';
    for (var i = 0; i < 7; i++) {
      var f = document.createElement('span');
      f.className = 'ff';
      f.style.left = (5 + Math.random() * 88) + '%';
      f.style.top = (8 + Math.random() * 80) + '%';
      f.style.setProperty('--dx', (Math.random() * 70 - 35) + 'px');
      f.style.setProperty('--dy', (Math.random() * 60 - 30) + 'px');
      f.style.setProperty('--fd', (9 + Math.random() * 8) + 's');
      f.style.setProperty('--fg', (3 + Math.random() * 3) + 's');
      f.style.animationDelay = (-Math.random() * 9) + 's';
      layer.appendChild(f);
    }
    host.appendChild(layer);
  }
  var PRESSY = '.btn,.tile,.achip,.schip,.hchip,.bcard,.lcard,.tab,.speak-btn,.back-btn,.seg,.switch,.check-row,.nrow,.clue-step,.ccard,.island-pet';
  document.addEventListener('pointerdown', function (e) {
    var el = e.target.closest(PRESSY);
    if (!el || !motionOK()) return;
    el.classList.remove('boing');
    void el.offsetWidth;
    el.classList.add('boing');
  }, true);
  document.addEventListener('animationend', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('boing')) {
      e.target.classList.remove('boing');
    }
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('.btn');
    if (!b || !motionOK()) return;
    var r = b.getBoundingClientRect();
    var s = document.createElement('span');
    s.className = 'ripple';
    s.style.left = (e.clientX - r.left) + 'px';
    s.style.top = (e.clientY - r.top) + 'px';
    s.style.width = '24px';
    s.style.height = '24px';
    s.style.marginLeft = '-12px';
    s.style.marginTop = '-12px';
    b.appendChild(s);
    setTimeout(function () { s.remove(); }, 650);
  }, true);

  var params = new URLSearchParams(location.search);
  var NOANIM = params.get('noanim') === '1';
  if (NOANIM) document.body.classList.add('noanim');
  NO_GATE = params.get('nogate') === '1';
  loadRecords();
  var sug = parseInt(params.get('sug'), 10);
  if (!isNaN(sug) && sug >= 0 && sug <= 4) S.settings.suggest = sug;
  var rst = parseInt(params.get('rst'), 10);
  if ([3, 5, 10].indexOf(rst) >= 0) S.settings.rest = rst;
  var bodyP = params.get('body');
  if (bodyP && ['cloud', 'spring', 'fire', 'battery', 'green', 'unknown'].indexOf(bodyP) >= 0) {
    S.lastBody = bodyP;
    S.pendingBody = bodyP === 'unknown' ? null : bodyP;
  }
  var hh = parseInt(params.get('hour'), 10);
  if (!isNaN(hh) && hh >= 0 && hh <= 23) S.qaHour = hh;
  if (params.get('decline') === '1') S.declinedOnce = true;
  var sessN = parseInt(params.get('session'), 10);
  if (!isNaN(sessN)) S.sessionDone = sessN;
  var nm = params.get('name');
  if (nm) S.name = nm.slice(0, 8);
  var ageP = params.get('age');
  if (ageP && ['young', 'mid', 'teen'].indexOf(ageP) >= 0) { S.ageTier = ageP; S.ageTierChosen = true; }
  applyTier(S.ageTier);
  /* 一天中的光线：傍晚/夜里把纸色调暖、调暗一点（减少蓝光与刺激） */
  var hNow = S.qaHour != null ? S.qaHour : new Date().getHours();
  var daypart = hNow >= 5 && hNow < 11 ? 'morning'
    : hNow >= 11 && hNow < 17 ? 'afternoon'
    : hNow >= 17 && hNow < 21 ? 'evening' : 'night';
  document.body.setAttribute('data-daypart', daypart);
  buildRail();
  renderHome();
  buildLib();
  applyStepTask(false);
  applyParentUI();
  renderGrowth();
  renderMem();
  applyQuiet();
  spawnFireflies();
  buildIslandPets();
  applyName();

  if (params.get('debug') === '1') {
    var sb = document.querySelector('.statusbar span');
    if (sb) sb.textContent = 'w' + window.innerWidth + '×' + window.innerHeight + ' dpr' + window.devicePixelRatio;
  }
  if (params.get('bare') === '1') document.body.classList.add('bare');
  if (params.get('rail') === '1') document.body.classList.add('show-rail');

  /* 桌面/平板：按窗口高度缩放整台设备，避免出现「预览页」的滚动条 */
  function fitDevice() {
    var fit = 1;
    var b = document.body.classList;
    if (window.innerWidth > 520 && !b.contains('bare') && !b.contains('flat') && !b.contains('native')) {
      fit = Math.max(0.62, Math.min(1, (window.innerHeight - 112) / 864));
    }
    document.documentElement.style.setProperty('--fit', fit.toFixed(3));
  }
  fitDevice();
  window.addEventListener('resize', fitDevice);
  if (params.get('flat') === '1') {
    document.body.classList.add('flat');
    var vp = $('#viewport');
    Array.prototype.forEach.call(vp.querySelectorAll('.screen'), function (sec, i) {
      var label = document.createElement('div');
      label.className = 'divider-label';
      var s = SCREENS[i];
      label.innerHTML = String(i + 1).padStart(2, '0') + ' · ' + sec.getAttribute('data-name') +
        '<small>' + s.en + '</small>';
      vp.insertBefore(label, sec);
      sec.classList.add('flat-show');
    });
  } else {
      /* 引导完成（选过年龄）就直达首页：跳过名字的孩子不该每次启动都被再问一遍 */
      var defaultScreen = S.ageTierChosen ? 'home' : 'welcome';
      goto(params.get('screen') || defaultScreen);
  }

  /* ---------- 演示态（?demo=…，配合 noanim=1 用于截图评审） ---------- */
  if (params.get('demo')) {
    MUTE = true;
    var d = params.get('demo');
    if (d === 'calmdone') { goto('calm'); for (var k = 0; k < 5; k++) calmAdvance(); }
    if (d === 'movedone') { goto('move'); moveFinish(); }
    if (d === 'stepdone') { goto('step'); stepFinish(); }
    if (d === 'restrun') {
      goto('rest');
      S.rest.running = true;
      $('#restHero').classList.add('rest-running');
      $('#restDesc').textContent = '慢慢听，想停就停。小岛会陪你到靠岸。';
      $('#restNow').textContent = '在播放 · 慢慢海浪';
      $('#restStart').textContent = '提前收尾';
      $('#tideFill').style.width = '46%';
      playNature('waves');
      audioFade(0.75);
    }
    if (d === 'forestrun') {
      goto('rest');
      S.rest.running = true;
      $('#restHero').classList.add('rest-running');
      $('#restTitle').textContent = '听一阵森林风';
      $('#restNow').textContent = '在播放 · 听一阵森林风';
      playNature('forest');
    }
    if (d === 'cluesmid') {
      goto('clues');
      $('.clue-step[data-step="1"]').click();
      $('.clue-step[data-step="2"]').click();
      var sit = $('.hchip[data-sit="stuck"]');
      if (sit) sit.click();
    }
    if (d === 'cluesstuck') {
      goto('clues');
      var sit2 = $('.hchip[data-sit="stuck"]');
      if (sit2) sit2.click();
    }
    if (d === 'breathdone') {
      goto('breath');
      breath.t = 24;
      breath.running = true;
      breathTick();
      breathFinish(true);
    }
    if (d === 'docpage') {
      var mk = function (back, o) {
        var dd = new Date(); dd.setDate(dd.getDate() - back);
        S.obs[todayKey(dd)] = o;
      };
      mk(0, { self: true, done: true, back: true, screen: 'm' });
      mk(1, { done: true, melt: true, screen: 's' });
      mk(2, { self: true, done: true, stop: true, screen: 's' });
      mk(4, { done: true, back: true, screen: 'l' });
      S.daysVisited = 9;
      S.stats = { calm: 7, breath: 3, move: 5, step: 4, rest: 3, clues: 2 };
      S.name = S.name || '小杉';
      saveRecords();
      goto('observe');
      setTimeout(function () { var b = $('#obsBuild'); if (b) b.click(); }, 120);
    }
    if (d === 'split') {
      goto('step');
      var chip = $('#splitChips .hchip[data-split="essay"]');
      if (chip) chip.click();
    }
    if (d === 'records') {
      ['started', 'said', 'paused', 'returned'].forEach(function (k) { S.records[k] = true; });
      S.sessionDone = 3;
      saveRecords();
      renderGrowth();
      renderMem();
      renderHome();
    }
    MUTE = false;
  }
})();
