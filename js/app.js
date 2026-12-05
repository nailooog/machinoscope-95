/*
 * 读机术 · 应用层
 * ------------------------------------------------------------------
 * 负责：桌面/窗口/任务栏/开始菜单、扫描调度、结果渲染、
 * 指纹汇总、安全页、报告导出与对话框。
 *
 * 本文件不发起任何网络请求，也不申请任何设备权限。
 */
(function () {
  'use strict';

  var U = window.DJT && DJT.util;
  if (!U) {
    // 极端情况下（core.js 未加载）给出可读提示，而不是白屏。
    document.addEventListener('DOMContentLoaded', function () {
      var boot = document.getElementById('boot-overlay');
      if (boot) {
        var status = document.getElementById('splash-status');
        if (status) status.textContent = '初始化失败：js/core.js 未能加载。';
      }
    });
    return;
  }

  var EXPECTED_COLLECTORS = [
    'system', 'display', 'gpu', 'hardware', 'network',
    'fonts', 'fingerprint', 'capabilities', 'security'
  ];

  // 主指纹只使用跨浏览器模式稳定的信号。以下信号不参与散列：
  // - system.languages：无痕/隐私模式可能改变语言列表；
  // - hardware.media：媒体设备枚举受权限/模式影响；
  // - network.rtc / network.rtcCodecs：网络实时状态；
  // - gpu.webgpu：可选能力，可能因上下文/策略缺失；
  // - security.* 权限状态等上下文值。
  var FINGERPRINT_STABLE_KEYS = [
    'system.ua',
    'system.platform',
    'system.arch',
    'system.timezone',
    'system.intl',
    'display.screen',
    'display.media',
    'display.touch',
    'gpu.webgl',
    'hardware.cpu',
    'hardware.audio',
    'fingerprint.canvas',
    'fingerprint.webgl',
    'fingerprint.audio',
    'fingerprint.math',
    'fingerprint.rects',
    'fonts.list',
    'capabilities.features',
    'capabilities.wasm',
    'security.permissionSupport'
  ];
  var FINGERPRINT_STABLE_SET = {};
  FINGERPRINT_STABLE_KEYS.forEach(function (key) { FINGERPRINT_STABLE_SET[key] = true; });

  var SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  var SEVERITY_LABEL = {
    critical: '严重',
    high: '高',
    medium: '中',
    low: '低',
    info: '信息'
  };

  var state = {
    tab: 'overview',
    rendered: false,
    scanning: false,
    deep: false,
    booted: false,
    bootDismissed: false,
    bootHiding: false,
    bootShownAt: 0,
    scanStartedAt: 0,
    scanEndedAt: 0,
    scanDuration: 0,
    results: {},
    errors: [],
    facts: {},
    findings: [],
    hashSignals: {},
    hash: '',
    hashShort: '',
    score: null,
    deviceInfo: null,
    versionInfo: null,
    guard: null,
    lastBlocked: 0,
    counts: {},
    totalItems: 0,
    rawSizeText: '—',
    currentStage: '准备中',
    minimized: false,
    closed: false,
    maximized: false,
    dialogOpen: false
  };

  var dom = {};
  var toastTimer = null;
  var clockTimer = null;
  var resizeTimer = null;
  var dragState = null;

  // ================================================================
  // 小工具
  // ================================================================
  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $$(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function append(parent) {
    for (var i = 1; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) {
        append.apply(null, [parent].concat(child));
      } else if (typeof child === 'string' || typeof child === 'number') {
        parent.appendChild(document.createTextNode(String(child)));
      } else {
        parent.appendChild(child);
      }
    }
    return parent;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function icon(name, extraClass) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon ' + (extraClass || ''));
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#ico-' + name);
    use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#ico-' + name);
    svg.appendChild(use);
    return svg;
  }

  function useIcon(useEl, name) {
    if (!useEl) return;
    useEl.setAttribute('href', '#ico-' + name);
    useEl.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#ico-' + name);
  }

  function saveText(text, label) {
    var value = text === null || text === undefined ? '' : String(text);
    if (!value) {
      showToast('没有可复制的文本', '', true);
      return;
    }
    function ok() {
      showToast('已复制到剪贴板', label ? label + ' 已复制。' : '内容已复制。');
    }
    function fail() {
      showToast('复制失败', '浏览器拒绝了剪贴板写入，请手动选择文本复制。', true);
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(ok, function () {
          fallbackCopy(value, ok, fail);
        });
        return;
      }
    } catch (e) { /* fallthrough */ }
    fallbackCopy(value, ok, fail);
  }

  function fallbackCopy(value, ok, fail) {
    try {
      var ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, value.length);
      var done = document.execCommand('copy');
      document.body.removeChild(ta);
      if (done) ok(); else fail();
    } catch (e) {
      fail();
    }
  }

  function showToast(title, message, bad) {
    if (!dom.toast) return;
    clear(dom.toast);
    var titleEl = el('div', 'toast-title', title || '提示');
    dom.toast.appendChild(titleEl);
    if (message) dom.toast.appendChild(el('div', null, message));
    dom.toast.classList.toggle('bad', !!bad);
    dom.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      dom.toast.hidden = true;
    }, 3000);
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function stampForFile() {
    var d = new Date();
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' +
      pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
  }

  function downloadText(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        } catch (e) { /* ignore */ }
      }, 1200);
      showToast('文件已生成', filename + '（仅保存到本机下载目录）。');
      return true;
    } catch (e) {
      showToast('导出失败', '浏览器无法创建下载文件，请改用复制。', true);
      return false;
    }
  }

  function shortFact(value, fallback, maxLength) {
    var v = value;
    if (v === null || v === undefined || v === '') return fallback;
    if (Array.isArray(v)) v = v.join(' / ');
    else if (typeof v === 'object') {
      try { v = U.safeJSON(v, 0); } catch (e) { v = String(v); }
    }
    v = String(v);
    return v.length > (maxLength || 60) ? v.slice(0, (maxLength || 60) - 1) + '…' : v;
  }

  function factText(key, fallback) {
    return shortFact(state.facts[key], fallback, 100);
  }

  function factRaw(key) {
    var v = state.facts[key];
    return v === null || v === undefined || v === '' ? null : v;
  }

  function severityCounts(findings) {
    var counts = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
    (findings || []).forEach(function (f) {
      var key = SEVERITY_ORDER.hasOwnProperty(f.severity) ? f.severity : 'info';
      counts[key]++;
    });
    return counts;
  }

  function sortFindings(findings) {
    return (findings || []).slice().sort(function (a, b) {
      var sa = SEVERITY_ORDER.hasOwnProperty(a.severity) ? SEVERITY_ORDER[a.severity] : 9;
      var sb = SEVERITY_ORDER.hasOwnProperty(b.severity) ? SEVERITY_ORDER[b.severity] : 9;
      if (sa !== sb) return sa - sb;
      var va = /^browser\./.test(a.id || '') ? 0 : 1;
      var vb = /^browser\./.test(b.id || '') ? 0 : 1;
      if (va !== vb) return va - vb;
      return String(a.title).localeCompare(String(b.title));
    });
  }

  function formatCount(n) {
    return U.formatNumber(n);
  }

  // ================================================================
  // 初始化
  // ================================================================
  function init() {
    cacheDom();
    applyStaticMeta();
    buildNav();
    buildPages();
    bindMenuActions();
    bindGlobalEvents();
    bindWindowEvents();
    bindStartMenu();
    bindDesktopIcons();
    bindScanControls();
    startClock();
    positionMainWindow();
    addTaskButton();
    updateGuardUI();

    var overview = DJT.getTab('overview');
    if (overview) setPageHead(overview);
    state.bootShownAt = Date.now();

    runScan(false, { boot: true }).catch(function (error) {
      console.error('[读机术] 扫描流程异常', error);
      state.scanning = false;
      setScanningUI(false);
      hideBootOverlay(true);
      showDialog({
        title: '初始化遇到问题',
        icon: 'warn',
        content: textParagraphs([
          '扫描流程没有完成。页面仍然可用，你可以查看已有的本地数据或重新扫描。',
          '错误信息：' + (error && error.message ? error.message : String(error))
        ]),
        buttons: [{ label: '确定' }]
      });
    });
  }

  function cacheDom() {
    dom = {
      body: document.body,
      overlay: $('#boot-overlay'),
      splashBar: $('#splash-bar'),
      splashBarValue: $('#splash-bar-value'),
      splashStatus: $('#splash-status'),
      splashSkip: $('#splash-skip'),
      splashClose: $('#splash-close'),
      splashVersion: $('#splash-version'),
      win: $('#main-window'),
      titlebar: $('#main-titlebar'),
      mainTitle: $('#main-title'),
      taskButtons: $('#task-buttons'),
      startButton: $('#start-button'),
      startMenu: $('#start-menu'),
      trayClock: $('#tray-clock'),
      trayShield: $('#tray-shield'),
      trayNet: $('#tray-net'),
      nav: $('#nav-list'),
      pages: $('#pages'),
      pageLoading: $('#page-loading'),
      pageIcon: $('#page-icon'),
      pageIconUse: $('#page-icon use'),
      pageKicker: $('#page-kicker'),
      pageTitle: $('#page-title'),
      pageDesc: $('#page-desc'),
      pageMeta: $('#page-meta'),
      statusMain: $('#status-main'),
      statusEgress: $('#status-egress'),
      statusProgress: $('#status-progress'),
      statusHash: $('#status-hash'),
      scanPanelCount: $('#scan-panel-count'),
      scanBar: $('#scan-bar'),
      scanBarValue: $('#scan-bar-value'),
      scanStatusText: $('#scan-status-text'),
      sidebarEgress: $('#sidebar-egress'),
      toolbar: $('.app-toolbar'),
      toolbarStage: $('#toolbar-stage'),
      modalRoot: $('#modal-root'),
      toast: $('#toast'),
      main: document.querySelector('.app-content')
    };
  }

  function applyStaticMeta() {
    if (dom.splashVersion) dom.splashVersion.textContent = DJT.VERSION;
    document.title = '读机术 95 — 机器信息自查';
  }

  // ================================================================
  // 左侧导航
  // ================================================================
  var SECTION_LABELS = {
    machine: '机器探查',
    safety: '安全与声明',
    data: '数据'
  };

  function buildNav() {
    clear(dom.nav);
    var lastSection = '';
    DJT.TABS.forEach(function (tab) {
      if (tab.section !== lastSection) {
        dom.nav.appendChild(el('div', 'nav-section-label', SECTION_LABELS[tab.section] || tab.section));
        lastSection = tab.section;
      }
      var btn = el('button', 'nav-item');
      btn.type = 'button';
      btn.setAttribute('data-tab', tab.id);
      btn.setAttribute('title', tab.title + '：' + tab.desc);
      btn.appendChild(icon(tab.icon));
      btn.appendChild(el('span', 'nav-label', tab.title));
      btn.appendChild(el('span', 'nav-count', '—'));
      btn.appendChild(el('span', 'nav-dot'));
      btn.addEventListener('click', function () {
        selectTab(tab.id);
      });
      dom.nav.appendChild(btn);
    });
  }

  function buildPages() {
    DJT.TABS.forEach(function (tab) {
      var page = el('section', 'page');
      page.id = 'page-' + tab.id;
      page.setAttribute('aria-label', tab.title);
      page.hidden = true;
      dom.pages.appendChild(page);
    });
  }

  function selectTab(id) {
    var tab = DJT.getTab(id);
    if (!tab) return;
    state.tab = id;
    $$('.nav-item', dom.nav).forEach(function (item) {
      var active = item.getAttribute('data-tab') === id;
      item.classList.toggle('active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    $$('.page', dom.pages).forEach(function (page) {
      page.hidden = page.id !== 'page-' + id || !state.rendered;
    });
    if (dom.pageLoading) dom.pageLoading.hidden = state.rendered;
    if (dom.pages) dom.pages.scrollTop = 0;
    setPageHead(tab);
    updatePageMeta();
  }

  function setPageHead(tab) {
    if (!tab) return;
    useIcon(dom.pageIconUse, tab.icon);
    dom.pageKicker.textContent = tab.kicker || '';
    dom.pageTitle.textContent = tab.title;
    dom.pageDesc.textContent = tab.desc;
  }

  function updatePageMeta() {
    if (!dom.pageMeta) return;
    clear(dom.pageMeta);
    var tab = DJT.getTab(state.tab);
    if (!tab) return;
    if (state.scanning) {
      dom.pageMeta.appendChild(el('span', 'meta-chip warn', '读取中…'));
    } else if (state.scanEndedAt) {
      dom.pageMeta.appendChild(el('span', 'meta-chip good', '读取完成 ' + U.formatTime(state.scanEndedAt)));
    } else {
      dom.pageMeta.appendChild(el('span', 'meta-chip', '等待读取'));
    }
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    if (guard && guard.attempts && guard.attempts.length) {
      dom.pageMeta.appendChild(el('span', 'meta-chip bad', '拦截 ' + guard.attempts.length + ' 次请求'));
    } else {
      dom.pageMeta.appendChild(el('span', 'meta-chip good', '零外联'));
    }
    if (state.rendered && state.counts[tab.id]) {
      var countText = tab.id === 'security'
        ? formatCount(state.counts[tab.id]) + ' 项发现'
        : (tab.id === 'overview' ? formatCount(state.counts[tab.id]) + ' 项数据' : formatCount(state.counts[tab.id]) + ' 项');
      dom.pageMeta.appendChild(el('span', 'meta-chip blue', countText));
    }
    if (tab.id === 'raw' && state.rawSizeText && state.rawSizeText !== '—') {
      dom.pageMeta.appendChild(el('span', 'meta-chip blue', state.rawSizeText + ' JSON'));
    }
    if (tab.id === 'security' && state.findings.length) {
      var highs = state.findings.filter(function (f) {
        return f.severity === 'critical' || f.severity === 'high';
      }).length;
      if (highs) dom.pageMeta.appendChild(el('span', 'meta-chip bad', '高敏感 ' + highs));
    }
    if (state.versionInfo) {
      var v = state.versionInfo;
      if (v.status === 'at-risk') {
        dom.pageMeta.appendChild(el('span', 'meta-chip bad', '版本风险 ' + v.advisoryCount));
      } else if (v.status === 'outdated' || v.status === 'outdated-high') {
        dom.pageMeta.appendChild(el('span', 'meta-chip warn', '版本落后 ' + (v.referenceGap || 0)));
      } else if (v.status === 'ok') {
        dom.pageMeta.appendChild(el('span', 'meta-chip good', v.statusLabel || '版本参考内'));
      }
    }
  }

  // ================================================================
  // 扫描调度
  // ================================================================
  function showBootOverlay() {
    if (!dom.overlay) return;
    state.bootDismissed = false;
    state.bootHiding = false;
    state.bootShownAt = Date.now();
    dom.overlay.hidden = false;
    dom.overlay.classList.remove('fade-out');
    setProgress(0);
  }

  function hideBootOverlay(manual) {
    if (!dom.overlay || dom.overlay.hidden || state.bootHiding) return;
    state.bootHiding = true;
    if (manual && state.scanning) {
      setSplashStatus('扫描继续在后台进行，你可以在主界面查看进度。');
    }
    dom.overlay.classList.add('fade-out');
    setTimeout(function () {
      dom.overlay.hidden = true;
      dom.overlay.classList.remove('fade-out');
      state.booted = true;
      state.bootDismissed = true;
      state.bootHiding = false;
    }, 190);
  }

  function setSplashStatus(text) {
    if (dom.splashStatus) dom.splashStatus.textContent = text;
    if (dom.scanStatusText) dom.scanStatusText.textContent = text;
    state.currentStage = text;
  }

  function setProgress(percent) {
    var pct = Math.max(0, Math.min(100, Math.round(percent)));
    if (dom.splashBarValue) dom.splashBarValue.style.width = pct + '%';
    if (dom.splashBar) dom.splashBar.setAttribute('aria-valuenow', String(pct));
    if (dom.scanBarValue) dom.scanBarValue.style.width = pct + '%';
    if (dom.scanBar) dom.scanBar.setAttribute('aria-valuenow', String(pct));
  }

  function setScanStep(done, total, text) {
    var pct = total > 0 ? (done / total) * 100 : 0;
    setProgress(pct);
    if (dom.scanPanelCount) dom.scanPanelCount.textContent = done + ' / ' + total;
    if (text) setSplashStatus(text);
    state.scanProgressText = done + ' / ' + total;
    if (dom.statusProgress) {
      dom.statusProgress.textContent = state.scanning ? done + ' / ' + total : total + ' 模块';
    }
    if (dom.toolbarStage) dom.toolbarStage.textContent = text || state.currentStage;
    updateStatusBar();
  }

  function setScanningUI(scanning) {
    state.scanning = scanning;
    if (dom.toolbar) dom.toolbar.classList.toggle('scanning', scanning);
    $$('[data-action="rescan"], [data-action="deep-scan"]').forEach(function (btn) {
      btn.disabled = scanning;
    });
    if (dom.startButton) dom.startButton.disabled = false;
    if (dom.mainTitle) {
      dom.mainTitle.textContent = scanning ? '读机术 - 正在读取本机…' : '读机术 - 机器信息自查';
    }
    updatePageMeta();
    updateStatusBar();
  }

  function withTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error((label || '采集器') + '超时（' + ms + ' ms）'));
      }, ms);
      Promise.resolve(promise).then(
        function (value) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(value);
        },
        function (error) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(error);
        }
      );
    });
  }

  async function runScan(deep, options) {
    var opts = options || {};
    if (state.scanning) {
      showToast('扫描正在进行', '请等待当前扫描完成。');
      return;
    }
    // 若窗口被关闭，重新打开，让用户看到进度。
    if (state.closed || state.minimized) openMain(state.tab);

    state.scanning = true;
    state.deep = !!deep;
    state.results = {};
    state.errors = [];
    state.facts = {};
    state.findings = [];
    state.hashSignals = {};
    state.hash = '';
    state.hashShort = '';
    state.score = null;
    state.deviceInfo = null;
    state.versionInfo = null;
    state.guard = null;
    state.counts = {};
    state.totalItems = 0;
    state.scanStartedAt = Date.now();
    state.scanEndedAt = 0;
    state.scanDuration = 0;
    state.lastBlocked = 0;
    state.rendered = false;
    state.bootDismissed = false;
    setScanningUI(true);
    setProgress(0);
    if (opts.boot) {
      showBootOverlay();
      setSplashStatus('正在启动本地只读探查器…');
    } else {
      setSplashStatus('正在重新读取本机…');
      showToast('开始扫描', deep ? '深度扫描会消耗更多时间与内存，但不会联网。' : '所有探测都在本页完成。');
    }
    if (dom.pageLoading) dom.pageLoading.hidden = false;
    $$('.page', dom.pages).forEach(function (p) { p.hidden = true; });

    var registry = {};
    DJT.collectors.forEach(function (c) { registry[c.id] = c; });
    var list = [];
    EXPECTED_COLLECTORS.forEach(function (id) {
      if (registry[id]) list.push(registry[id]);
    });
    DJT.collectors.forEach(function (c) {
      if (EXPECTED_COLLECTORS.indexOf(c.id) === -1) list.push(c);
    });
    list.sort(function (a, b) { return a.order - b.order; });

    var missing = EXPECTED_COLLECTORS.filter(function (id) { return !registry[id]; });
    missing.forEach(function (id) {
      state.results[id] = {
        status: 'missing',
        data: null,
        duration: 0,
        error: '采集器脚本未加载（js/collectors/' + id + '.js）'
      };
      state.errors.push({
        id: id,
        title: id,
        error: '采集器脚本未加载',
        status: 'missing'
      });
    });

    var total = EXPECTED_COLLECTORS.length + 2;
    var done = missing.length;
    setScanStep(done, total, '准备读取浏览器公开信息…');

    var guardAtStart = DJT.guard ? DJT.guard.snapshot() : null;
    var ctx = {
      deep: !!deep,
      progress: function (message) {
        if (message) setSplashStatus(String(message));
      },
      results: {},
      guard: guardAtStart,
      startedAt: state.scanStartedAt,
      now: U.now()
    };

    for (var i = 0; i < list.length; i++) {
      var collector = list[i];
      setSplashStatus('正在读取：' + collector.title + '…');
      if (dom.toolbarStage) dom.toolbarStage.textContent = '读取：' + collector.title;
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
      var started = U.now();
      var record;
      try {
        var result = await withTimeout(
          Promise.resolve().then(function () { return collector.run(ctx); }),
          9000,
          collector.title
        );
        if (!result || typeof result !== 'object') {
          throw new Error('采集器没有返回有效数据');
        }
        record = {
          status: 'ok',
          data: result,
          duration: U.now() - started,
          error: ''
        };
        state.results[collector.id] = record;
        ctx.results[collector.id] = result;
      } catch (error) {
        record = {
          status: 'error',
          data: null,
          duration: U.now() - started,
          error: error && error.message ? error.message : String(error)
        };
        state.results[collector.id] = record;
        state.errors.push({
          id: collector.id,
          title: collector.title,
          error: record.error,
          status: 'error'
        });
        console.error('[读机术] 采集器失败：' + collector.id, error);
      }
      done++;
      var itemCount = record.data ? countRows(record.data) : 0;
      setScanStep(done, total, '已读取：' + collector.title + '（' + itemCount + ' 项）');
      await new Promise(function (resolve) { setTimeout(resolve, 0); });
    }

    setSplashStatus('正在计算本机指纹…');
    if (dom.toolbarStage) dom.toolbarStage.textContent = '计算本机指纹';
    mergeCollectorData();
    await finalizeFingerprint();
    done++;
    setScanStep(done, total, '正在整理自查结果…');
    await new Promise(function (resolve) { setTimeout(resolve, 0); });

    // 版本级公开漏洞关联（纯本地静态数据）。
    try {
      state.versionInfo = DJT.browserSecurity ? DJT.browserSecurity.analyze(state.facts) : null;
    } catch (error) {
      console.warn('[读机术] 浏览器版本关联失败', error);
      state.versionInfo = null;
    }

    // 移动设备型号：只有手机/平板才按需加载本地型号库。
    if (DJT.deviceModel) {
      setSplashStatus('正在识别移动设备型号…');
      if (dom.toolbarStage) dom.toolbarStage.textContent = '识别移动设备型号';
      try {
        state.deviceInfo = await DJT.deviceModel.resolve({ facts: state.facts, timeout: 5000 });
      } catch (error) {
        console.warn('[读机术] 移动设备型号识别失败', error);
        state.deviceInfo = {
          mobile: false,
          identified: false,
          reason: '移动设备型号识别失败：' + (error && error.message ? error.message : String(error))
        };
      }
    }

    state.scanEndedAt = Date.now();
    state.scanDuration = state.scanEndedAt - state.scanStartedAt;
    state.guard = DJT.guard ? DJT.guard.snapshot() : null;
    state.findings = buildFindings();
    state.score = computeScore();
    done++;
    setScanStep(total, total, '读取完成');

    renderAll();
    state.rendered = true;
    if (dom.pageLoading) dom.pageLoading.hidden = true;
    // 确保页签状态在重建后保持一致
    selectTab(state.tab);
    updateNavCounts();
    updateGuardUI();
    updateStatusBar();
    state.scanning = false;
    setScanningUI(false);
    if (dom.pages) dom.pages.setAttribute('aria-busy', 'false');

    document.title = '读机术 95 — ' + identityText().os + ' · ' + identityText().browser;

    var bootVisible = !!(dom.overlay && !dom.overlay.hidden);
    if (opts.boot && bootVisible) {
      var minVisible = 1100;
      var elapsed = Date.now() - state.bootShownAt;
      if (elapsed < minVisible) {
        await U.delay(minVisible - elapsed);
      }
      setSplashStatus('读取完成：' + countOkCollectors() + ' 个模块，' + formatCount(state.totalItems) + ' 项数据。');
      setProgress(100);
      await U.delay(320);
      hideBootOverlay(false);
    } else {
      showToast('扫描完成', '用时 ' + U.formatDuration(state.scanDuration) + '，' +
        formatCount(state.totalItems) + ' 项数据；外部请求 0。');
    }
  }

  function countOkCollectors() {
    return Object.keys(state.results).filter(function (id) {
      return state.results[id] && state.results[id].status === 'ok';
    }).length;
  }

  function countRows(result) {
    if (!result || !Array.isArray(result.groups)) return 0;
    var n = 0;
    result.groups.forEach(function (g) {
      if (g && Array.isArray(g.rows)) n += g.rows.length;
    });
    return n;
  }

  function countArtifactItems(result) {
    if (!result || !result.artifacts) return 0;
    var a = result.artifacts;
    var n = 0;
    ['badges', 'bars', 'gallery', 'matrices', 'fontGroups', 'entropy', 'code'].forEach(function (key) {
      var group = a[key];
      if (!Array.isArray(group)) return;
      group.forEach(function (entry) {
        if (!entry) return;
        if (key === 'badges' || key === 'bars') n += (entry.items || []).length;
        else if (key === 'matrices') n += (entry.rows || []).length;
        else if (key === 'fontGroups') {
          (entry.fonts || []).forEach(function (f) { if (f && f.present) n++; });
        } else if (key === 'gallery' || key === 'entropy' || key === 'code') n++;
      });
    });
    return n;
  }

  function mergeCollectorData() {
    state.facts = {};
    state.hashSignals = {};
    Object.keys(state.results).forEach(function (id) {
      var record = state.results[id];
      if (!record || !record.data) return;
      var d = record.data;
      if (d.facts && typeof d.facts === 'object') {
        Object.keys(d.facts).forEach(function (key) {
          var value = d.facts[key];
          if (value !== null && value !== undefined && value !== '' && state.facts[key] === undefined) {
            state.facts[key] = value;
          }
        });
      }
      if (d.hashSignals && typeof d.hashSignals === 'object') {
        Object.keys(d.hashSignals).forEach(function (key) {
          var value = d.hashSignals[key];
          if (value !== null && value !== undefined && value !== '') {
            state.hashSignals[key] = value;
          }
        });
      }
    });

    // 主指纹只聚合稳定信号；每种浏览器模式都应得到相同结果。
    // 缺失的可选能力统一使用 "unavailable"，避免因上下文差异导致散列集合变化。
    var stableSignals = {};
    FINGERPRINT_STABLE_KEYS.forEach(function (key) {
      var value = state.hashSignals[key];
      stableSignals[key] = (value === null || value === undefined || value === '') ? 'unavailable' : value;
    });
    state.hashSignals = stableSignals;

    state.totalItems = 0;
    Object.keys(state.results).forEach(function (id) {
      var record = state.results[id];
      if (record && record.data) {
        state.totalItems += countRows(record.data) + countArtifactItems(record.data);
      }
    });
  }

  async function finalizeFingerprint() {
    var keys = Object.keys(state.hashSignals).sort();
    var parts = keys.map(function (key) {
      var value = state.hashSignals[key];
      var text;
      if (typeof value === 'object') {
        try {
          text = U.safeJSON(U.toPlain(value), 0);
        } catch (e) {
          text = String(value);
        }
      } else {
        text = String(value);
      }
      return key + '=' + text;
    });
    var canonical = 'dujishu/1\n' + parts.join('\n');
    state.hash = await U.sha256Hex(canonical);
    state.hashShort = state.hash.slice(0, 16).toUpperCase();
  }

  function findingTopic(finding) {
    var text = ((finding.id || '') + ' ' + (finding.title || '')).toLowerCase();
    if (/browser\.known-nday|browser\.outdated|公开漏洞|版本.*落后|known.?nday/.test(text)) return 'browser-version';
    if (/device.?model|设备型号/.test(text)) return 'device-model';
    if (/canvas/.test(text)) return 'canvas';
    if (/webgl|gpu/.test(text)) return 'gpu';
    if (/audio|音频/.test(text)) return 'audio';
    if (/font|字体/.test(text)) return 'fonts';
    if (/voice|tts|语音/.test(text)) return 'voices';
    if (/media.?device|媒体设备/.test(text)) return 'media';
    if (/webrtc|ice/.test(text)) return 'webrtc';
    if (/ua.?ch|client.?hint/.test(text)) return 'clienthints';
    if (/storage|quota|存储|磁盘/.test(text)) return 'storage';
    if (/batter|电池/.test(text)) return 'battery';
    if (/permission|权限/.test(text)) return 'permissions';
    if (/composite|组合|多信号/.test(text)) return 'composite';
    if (/screen|display|屏幕/.test(text)) return 'display';
    if (/rects|排版/.test(text)) return 'rects';
    if (/network|网络状态/.test(text)) return 'network';
    if (/capabil|能力|api/.test(text)) return 'capability';
    if (/virtual|虚拟|headless|无头|环境/.test(text)) return 'environment';
    if (/codec|编解码/.test(text)) return 'codecs';
    if (/javascript|\bjs\b/.test(text)) return 'js';
    if (/egress|外联/.test(text)) return 'egress';
    return '';
  }

  function buildFindings() {
    var candidates = [];
    var sourcePriority = {
      guard: 0,
      security: 1,
      fingerprint: 2,
      network: 3,
      hardware: 4,
      gpu: 5,
      display: 6,
      fonts: 7,
      capabilities: 8,
      system: 9
    };
    Object.keys(state.results).forEach(function (id) {
      var record = state.results[id];
      if (!record || !record.data || !Array.isArray(record.data.findings)) return;
      record.data.findings.forEach(function (finding, index) {
        if (!finding || typeof finding !== 'object') return;
        var title = String(finding.title || '');
        // 正向审计结果不值得作为“风险发现”占据列表；审计面板会单独展示。
        if (finding.id === 'security.zero-egress' || /审计通过/.test(title)) return;
        var sev = SEVERITY_ORDER.hasOwnProperty(finding.severity) ? finding.severity : 'info';
        candidates.push({
          id: finding.id || id + '#' + index,
          severity: sev,
          title: title || (finding.id || id + '#' + index),
          detail: String(finding.detail || ''),
          advice: String(finding.advice || ''),
          evidence: finding.evidence === undefined ? '' : String(finding.evidence),
          source: id,
          priority: sourcePriority[id] === undefined ? 20 : sourcePriority[id]
        });
      });
    });

    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    if (guard) {
      if (guard.attempts && guard.attempts.length > 0) {
        candidates.push({
          id: 'app.blocked-network',
          severity: 'critical',
          title: '有脚本尝试发起外部网络请求（已被拦截）',
          detail: '零外联守卫记录了 ' + guard.attempts.length + ' 次被拦截的网络调用。正常使用本程序时该数字应为 0。',
          advice: '请检查是否加载了非本工作区的脚本或浏览器扩展改写了页面。',
          evidence: guard.attempts.map(function (a) { return a.kind + ' → ' + a.detail; }).join('；'),
          source: 'guard',
          priority: 0
        });
      }
      if (guard.permissionAttempts && guard.permissionAttempts.length > 0) {
        candidates.push({
          id: 'app.blocked-permission',
          severity: 'critical',
          title: '有脚本尝试调用需要授权的设备 API（已被拦截）',
          detail: '零外联守卫记录了 ' + guard.permissionAttempts.length + ' 次被拦截的授权类调用。',
          advice: '本程序本身不会调用这些 API；请检查是否有额外脚本注入。',
          evidence: guard.permissionAttempts.map(function (a) { return a.kind; }).join('；'),
          source: 'guard',
          priority: 0
        });
      }
      if (guard.externalResources && guard.externalResources.length > 0) {
        candidates.push({
          id: 'app.external-resource',
          severity: 'high',
          title: '页面加载了外部资源',
          detail: '资源审计发现 ' + guard.externalResources.length + ' 个非本机资源。本项目的 CSS、JS、字体和图标都应从本地目录加载。',
          advice: '确认 index.html 及 assets 没有被替换为 CDN 地址。',
          evidence: guard.externalResources.slice(0, 8).map(function (r) { return r.name; }).join('；'),
          source: 'guard',
          priority: 0
        });
      }
    }

    if (state.errors && state.errors.length) {
      candidates.push({
        id: 'app.collector-errors',
        severity: 'low',
        title: '部分探测模块未能完成',
        detail: '以下模块被浏览器限制、超时或未加载：' + state.errors.map(function (e) {
          return e.title + '（' + e.error + '）';
        }).join('；'),
        advice: '升级到最新版 Chromium / Edge / Firefox / Safari 后重试；部分 API 在无头或受限环境中不可用。',
        evidence: '',
        source: 'app',
        priority: 10
      });
    }

    // 浏览器版本级 n-day 关联（不执行利用）。
    if (DJT.browserSecurity && state.versionInfo) {
      try {
        DJT.browserSecurity.toFindings(state.versionInfo).forEach(function (finding) {
          candidates.push({
            id: finding.id,
            severity: finding.severity,
            title: finding.title,
            detail: finding.detail,
            advice: finding.advice,
            evidence: finding.evidence || '',
            source: 'version',
            priority: 2
          });
        });
      } catch (error) {
        console.warn('[读机术] 版本关联结果转换失败', error);
      }
    }

    // 移动设备型号可被 UA 直接识别。
    if (state.deviceInfo && state.deviceInfo.mobile && state.deviceInfo.identified) {
      var deviceInfo = state.deviceInfo;
      candidates.push({
        id: 'app.device-model',
        severity: 'medium',
        title: '移动设备型号可通过 UA 直接解析',
        detail: '当前设备是' + (deviceInfo.kindLabel || '移动设备') + '，UA 中的型号代码「' +
          deviceInfo.code + '」可映射为市场名称「' + deviceInfo.displayName + '」' +
          (deviceInfo.brand ? '（品牌：' + deviceInfo.brand + '）' : '') +
          '。这一步不需要任何权限，也不依赖后端，说明设备型号本身是可被动读取的环境情报。',
        advice: '对隐私敏感的场景，考虑使用会精简 UA 的浏览器或抗指纹配置；本程序只做本地识别，不会上传型号。',
        evidence: '型号库 ' + (deviceInfo.db && deviceInfo.db.version ? 'v' + deviceInfo.db.version : '本地快照') +
          (deviceInfo.db && deviceInfo.db.codeCount ? '，' + U.formatNumber(deviceInfo.db.codeCount) + ' 个型号代码' : ''),
        source: 'app',
        priority: 5
      });
    }

    // 按“守卫 > 安全自查 > 专项采集器”的优先级去重：同一主题只保留最权威的一条。
    candidates.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return (SEVERITY_ORDER[a.severity] === undefined ? 9 : SEVERITY_ORDER[a.severity]) -
        (SEVERITY_ORDER[b.severity] === undefined ? 9 : SEVERITY_ORDER[b.severity]);
    });
    var findings = [];
    var seenIds = Object.create(null);
    var seenTopics = Object.create(null);
    candidates.forEach(function (candidate) {
      if (seenIds[candidate.id]) return;
      seenIds[candidate.id] = true;
      var topic = findingTopic(candidate);
      if (topic && seenTopics[topic]) return;
      if (topic) seenTopics[topic] = true;
      findings.push({
        id: candidate.id,
        severity: candidate.severity,
        title: candidate.title,
        detail: candidate.detail,
        advice: candidate.advice,
        evidence: candidate.evidence,
        source: candidate.source
      });
    });
    return sortFindings(findings);
  }

  function computeScore() {
    var signals = Object.keys(state.hashSignals).length;
    var counts = severityCounts(state.findings);
    var okCollectors = countOkCollectors();
    var signalPart = Math.min(35, Math.round(Math.sqrt(signals) * 6));
    var findingPart = Math.min(35, Math.round(
      counts.critical * 7 + counts.high * 5 + counts.medium * 2.5 + counts.low * 1
    ));
    var breadthPart = Math.min(15, Math.round(okCollectors * 1.5));
    var total = Math.max(8, Math.min(99, signalPart + findingPart + breadthPart));
    var grade = total >= 80 ? '很高' : total >= 60 ? '较高' : total >= 40 ? '中等' : '较低';
    return {
      total: total,
      signalPart: signalPart,
      findingPart: findingPart,
      breadthPart: breadthPart,
      grade: grade,
      counts: counts,
      signalCount: signals,
      okCollectors: okCollectors
    };
  }

  // ================================================================
  // 指纹/身份推断
  // ================================================================
  function inferUA() {
    var ua = navigator.userAgent || '';
    var browser = '未知浏览器';
    var version = '';
    var engine = '未知内核';
    var m;
    if ((m = /Edg\/([\d.]+)/.exec(ua))) {
      browser = 'Microsoft Edge'; version = m[1]; engine = 'Chromium';
    } else if ((m = /OPR\/([\d.]+)/.exec(ua))) {
      browser = 'Opera'; version = m[1]; engine = 'Chromium';
    } else if ((m = /Vivaldi\/([\d.]+)/.exec(ua))) {
      browser = 'Vivaldi'; version = m[1]; engine = 'Chromium';
    } else if ((m = /SamsungBrowser\/([\d.]+)/.exec(ua))) {
      browser = 'Samsung Internet'; version = m[1]; engine = 'Chromium';
    } else if ((m = /Firefox\/([\d.]+)/.exec(ua))) {
      browser = 'Firefox'; version = m[1]; engine = 'Gecko';
    } else if ((m = /CriOS\/([\d.]+)/.exec(ua))) {
      browser = 'Chrome (iOS)'; version = m[1]; engine = 'WebKit';
    } else if ((m = /Chrome\/([\d.]+)/.exec(ua))) {
      browser = 'Chrome'; version = m[1]; engine = 'Chromium';
    } else if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) {
      browser = 'Safari'; version = m[1]; engine = 'WebKit';
    } else if ((m = /Safari\//.exec(ua))) {
      browser = 'Safari'; engine = 'WebKit';
    } else if (/Trident\/|MSIE /.test(ua)) {
      browser = 'Internet Explorer'; engine = 'Trident';
    }

    var os = '未知系统';
    if (/Windows NT 10\.0/.test(ua)) os = 'Windows 10/11';
    else if (/Windows NT 6\.3/.test(ua)) os = 'Windows 8.1';
    else if (/Windows NT 6\.2/.test(ua)) os = 'Windows 8';
    else if (/Windows NT 6\.1/.test(ua)) os = 'Windows 7';
    else if (/Windows NT 6\.0/.test(ua)) os = 'Windows Vista';
    else if (/Windows NT 5\.1/.test(ua)) os = 'Windows XP';
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/.test(ua)) os = /iPad/.test(ua) ? 'iPadOS' : 'iOS';
    else if (/Mac OS X/.test(ua)) os = 'macOS';
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/Linux/.test(ua)) os = 'Linux';

    if (navigator.userAgentData && navigator.userAgentData.platform) {
      var p = navigator.userAgentData.platform;
      if (p === 'Windows') os = os.indexOf('Windows') === 0 ? os : 'Windows';
      else if (p === 'macOS') os = 'macOS';
      else if (p === 'Android') os = 'Android';
      else if (p === 'Chrome OS') os = 'ChromeOS';
      else if (p === 'Linux') os = os === 'Android' ? os : 'Linux';
    }

    var deviceClass = '桌面设备';
    if (navigator.userAgentData && navigator.userAgentData.mobile) deviceClass = '手机/平板';
    else if (/Android|iPhone|iPad|iPod|Mobile/.test(ua)) deviceClass = '手机/平板';
    else if (navigator.maxTouchPoints > 1) deviceClass = '触控设备';
    if (/iPad|Tablet/.test(ua)) deviceClass = '平板';

    return {
      browser: browser,
      browserVersion: version,
      engine: engine,
      os: os,
      deviceClass: deviceClass
    };
  }

  function identityText() {
    var ua = inferUA();
    var os = factText('os', ua.os);
    var osVersion = factText('osVersion', '');
    var browser = factText('browser', ua.browser);
    var browserVersion = factText('browserVersion', ua.browserVersion);
    var engine = factText('engine', ua.engine);
    var deviceClass = factText('deviceClass', ua.deviceClass);
    // UA/型号识别已经明确是手机/平板时，以实际形态为准，避免 UA-CH 被精简造成“桌面”误标。
    if (state.deviceInfo && state.deviceInfo.mobile) {
      deviceClass = state.deviceInfo.kindLabel || '移动设备';
    }
    var arch = factText('arch', '');
    var bitness = factText('bitness', '');
    var archFull = [arch, bitness ? bitness + '-bit' : ''].filter(Boolean).join(' · ');
    var screenText = screenFactText();
    var dprRaw = factRaw('dpr');
    var dpr = dprRaw === null || dprRaw === '' ? String(window.devicePixelRatio || 1) : String(dprRaw);
    if (!/x|dppx/i.test(dpr)) dpr += 'x';
    var timezone = factText('timezone', U.safe(function () {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    }, ''));
    var locale = factText('locale', navigator.language || '');
    var languages = factText('languages', (navigator.languages || []).join(' / '));
    var cpuThreads = factText('cpuThreads', String(navigator.hardwareConcurrency || '—'));
    var deviceMemory = factText('deviceMemoryGB', '');
    if (!deviceMemory) {
      deviceMemory = navigator.deviceMemory ? String(navigator.deviceMemory) + ' GB' : '未暴露';
    } else if (!/GB/i.test(deviceMemory)) {
      deviceMemory += ' GB';
    }
    var gpuRenderer = factText('gpuRenderer', '未读取');
    var gpuVendor = factText('gpuVendor', '');
    var gpuApi = factText('gpuApi', '');
    return {
      os: os,
      osVersion: osVersion,
      browser: browser,
      browserVersion: browserVersion,
      engine: engine,
      deviceClass: deviceClass,
      arch: arch,
      bitness: bitness,
      archFull: archFull,
      screen: screenText,
      dpr: dpr,
      timezone: timezone,
      locale: locale,
      languages: languages,
      cpuThreads: cpuThreads,
      deviceMemory: deviceMemory,
      gpuRenderer: gpuRenderer,
      gpuVendor: gpuVendor,
      gpuApi: gpuApi,
      osLine: os + (osVersion ? ' ' + osVersion : '')
    };
  }

  function screenFactText() {
    var value = factRaw('screen');
    if (typeof value === 'string' && value) return value;
    if (value && typeof value === 'object') {
      var w = value.width || value.w;
      var h = value.height || value.h;
      if (w && h) return w + ' × ' + h;
    }
    return safeScreenText();
  }

  function gpuShortName() {
    var raw = factText('gpuRenderer', '未读取');
    if (!raw || raw === '未读取') return '未读取';
    if (/SwiftShader/i.test(raw)) return 'SwiftShader 软件渲染';
    if (/llvmpipe|softpipe/i.test(raw)) return 'Mesa 软件渲染';
    if (/Microsoft Basic Render/i.test(raw)) return 'Microsoft 基础渲染';
    if (/VMware/i.test(raw)) return 'VMware 虚拟 GPU';
    if (/VirtualBox/i.test(raw)) return 'VirtualBox 虚拟 GPU';
    if (/NVIDIA/i.test(raw)) {
      var nv = /NVIDIA[^,()]*/.exec(raw);
      return nv ? nv[0].trim() : 'NVIDIA GPU';
    }
    if (/Radeon|AMD/i.test(raw)) return 'AMD Radeon';
    if (/Intel/i.test(raw)) return 'Intel 核显';
    if (/Apple/i.test(raw)) return 'Apple GPU';
    if (/Mali/i.test(raw)) return 'ARM Mali';
    if (/Adreno/i.test(raw)) return 'Qualcomm Adreno';
    if (/ANGLE/i.test(raw)) return 'ANGLE 图形栈';
    return U.truncate(raw, 26);
  }

  function safeScreenText() {
    try {
      return screen.width + ' × ' + screen.height;
    } catch (e) {
      return '—';
    }
  }

  // ================================================================
  // 渲染入口
  // ================================================================
  function renderAll() {
    DJT.TABS.forEach(function (tab) {
      var page = $('#page-' + tab.id);
      if (!page) return;
      clear(page);
      if (tab.id === 'overview') renderOverview(page);
      else if (tab.id === 'security') renderSecurity(page);
      else if (tab.id === 'raw') renderRaw(page);
      else renderCollectorTab(page, tab);
    });
    state.rendered = true;
    if (dom.pageLoading) dom.pageLoading.hidden = true;
    $$('.page', dom.pages).forEach(function (p) {
      p.hidden = p.id !== 'page-' + state.tab;
    });
    updateNavCounts();
    updateAllPageMeta();
    updateGuardUI();
  }

  function updateAllPageMeta() {
    updatePageMeta();
  }

  function updateNavCounts() {
    var counts = {};
    DJT.TABS.forEach(function (tab) {
      var count = 0;
      if (tab.id === 'overview') {
        count = state.totalItems;
      } else if (tab.id === 'security') {
        count = state.findings.length;
      } else if (tab.id === 'raw') {
        count = 0;
      } else {
        DJT.collectorsForTab(tab.id).forEach(function (c) {
          var record = state.results[c.id];
          if (record && record.data) count += countRows(record.data) + countArtifactItems(record.data);
        });
      }
      counts[tab.id] = count;
    });
    state.counts = counts;

    $$('.nav-item', dom.nav).forEach(function (item) {
      var id = item.getAttribute('data-tab');
      var countEl = $('.nav-count', item);
      var dot = $('.nav-dot', item);
      if (countEl) {
        if (id === 'raw') countEl.textContent = state.rendered ? 'JSON' : '—';
        else countEl.textContent = state.rendered ? formatCount(counts[id] || 0) : '—';
      }
      if (dot) {
        dot.className = 'nav-dot';
        var tab = DJT.getTab(id);
        var collectors = DJT.collectorsForTab(id);
        if (collectors.length) {
          var hasError = collectors.some(function (c) {
            var r = state.results[c.id];
            return !r || r.status !== 'ok';
          });
          dot.classList.add(hasError ? 'error' : 'ok');
        } else {
          dot.classList.add(state.rendered ? 'ok' : '');
        }
      }
    });
    updatePageMeta();
  }

  function collectorRecordMeta(id) {
    var c = null;
    for (var i = 0; i < DJT.collectors.length; i++) {
      if (DJT.collectors[i].id === id) { c = DJT.collectors[i]; break; }
    }
    var record = state.results[id];
    return { collector: c, record: record };
  }

  function renderCollectorTab(page, tab) {
    var collectors = DJT.collectorsForTab(tab.id);
    if (!collectors.length) {
      page.appendChild(emptyState('该页没有加载采集器',
        '请确认 js/collectors 下的脚本已经完整加载。页面本身仍可正常使用。'));
      return;
    }
    collectors.forEach(function (collector) {
      var record = state.results[collector.id];
      page.appendChild(renderCollectorBlock(collector, record, collectors.length > 1));
    });
    var failures = collectors.filter(function (c) {
      var r = state.results[c.id];
      return !r || r.status !== 'ok';
    });
    if (failures.length && failures.length < collectors.length) {
      var note = el('div', 'group-note');
      note.style.marginTop = '8px';
      note.textContent = '注意：本页有 ' + failures.length + ' 个模块未完成，结果可能不完整。';
      page.appendChild(note);
    }
  }

  function renderCollectorBlock(collector, record, showHead) {
    var block = el('div', 'collector-block');
    var head = el('div', 'collector-head');
    var iconBox = el('div', 'collector-icon');
    iconBox.appendChild(icon(collector.icon));
    var title = el('div', 'collector-title', collector.title);
    var metaText = '—';
    if (record) {
      metaText = record.status === 'ok'
        ? countRows(record.data) + ' 项 · ' + Math.round(record.duration) + ' ms'
        : (record.status === 'missing' ? '未加载' : '失败');
    }
    var meta = el('div', 'collector-meta', metaText);
    append(head, iconBox, title, meta);
    if (showHead !== false) block.appendChild(head);

    if (!record) {
      block.appendChild(emptyState('未运行', '该采集器还没有执行。'));
      return block;
    }
    if (record.status !== 'ok' || !record.data) {
      var err = el('div', 'collector-error');
      append(err,
        el('strong', null, (collector.title || '本模块') + ' 未完成。'),
        el('div', null, record.error || '未知错误'),
      );
      block.appendChild(err);
      return block;
    }

    var data = record.data;
    renderArtifacts(block, data.artifacts);
    if (Array.isArray(data.groups)) {
      data.groups.forEach(function (group) {
        if (!group) return;
        block.appendChild(renderGroup(group));
      });
    }
    if ((!data.groups || !data.groups.length) && (!data.artifacts || !Object.keys(data.artifacts).length)) {
      block.appendChild(emptyState('没有可视化数据', '该模块可能没有返回可渲染的内容，原始数据仍会出现在“原始数据”页。'));
    }
    return block;
  }

  // ================================================================
  // 通用渲染器
  // ================================================================
  function renderGroup(group) {
    var fs = el('fieldset', 'prop-group');
    var legend = el('legend');
    if (group.icon) {
      var ico = icon(group.icon, 'group-title-icon');
      legend.appendChild(ico);
    }
    legend.appendChild(document.createTextNode(group.title || '数据'));
    var rows = Array.isArray(group.rows) ? group.rows.filter(function (row) {
      if (!row) return false;
      return !/^(说明|备注|注意|本程序的态度|漏洞利用|局限)$/.test(row.label || '');
    }) : [];
    if (rows.length) {
      legend.appendChild(document.createTextNode('（' + rows.length + '）'));
    }
    fs.appendChild(legend);

    if (!rows.length) {
      fs.appendChild(el('div', 'group-note', '该组没有可显示的字段。'));
      return fs;
    }
    var table = el('table', 'prop-table');
    var tbody = el('tbody');
    rows.forEach(function (row) {
      if (!row) return;
      var tr = el('tr');
      var th = el('th');
      th.scope = 'row';
      th.appendChild(el('span', 'prop-label', row.label || ''));
      if (row.badge && row.badge.text) {
        th.appendChild(el('span', 'prop-badge ' + (row.badge.tone || 'info'), row.badge.text));
      }
      tr.appendChild(th);
      var td = el('td');
      renderRowValue(td, row);
      tr.appendChild(td);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    fs.appendChild(table);
    return fs;
  }

  function renderRowValue(td, row) {
    var value = row.value;
    var missing = value === null || value === undefined || value === '' ||
      (Array.isArray(value) && value.length === 0);
    var valueWrap = el('div', 'prop-value');
    if (row.mono || isMonoValue(value)) valueWrap.classList.add('mono');

    if (missing) {
      valueWrap.appendChild(el('span', 'na', '未暴露 / 不适用'));
    } else if (Array.isArray(value)) {
      value.forEach(function (v) {
        var line = el('div', 'val-line');
        line.textContent = scalarText(v);
        valueWrap.appendChild(line);
      });
    } else if (typeof value === 'object') {
      valueWrap.textContent = U.safeJSON(U.toPlain(value), 0);
    } else if (typeof value === 'boolean') {
      valueWrap.textContent = value ? '是' : '否';
    } else {
      valueWrap.textContent = String(value);
    }
    td.appendChild(valueWrap);

    if (!missing && shouldShowCopy(row, value)) {
      var copy = el('button', 'copy-btn');
      copy.type = 'button';
      copy.setAttribute('title', '复制该值');
      copy.setAttribute('aria-label', '复制 ' + (row.label || '') + ' 的值');
      copy.appendChild(icon('copy'));
      copy.addEventListener('click', function (event) {
        event.stopPropagation();
        saveText(valueToText(value), row.label || '字段值');
      });
      valueWrap.appendChild(copy);
    }
  }

  function scalarText(v) {
    if (v === null || v === undefined) return '—';
    if (typeof v === 'boolean') return v ? '是' : '否';
    if (typeof v === 'object') {
      try { return U.safeJSON(U.toPlain(v), 0); } catch (e) { return String(v); }
    }
    return String(v);
  }

  function valueToText(value) {
    if (Array.isArray(value)) return value.map(scalarText).join('\n');
    if (value && typeof value === 'object') return U.safeJSON(U.toPlain(value), 0);
    return scalarText(value);
  }

  function isMonoValue(value) {
    if (typeof value !== 'string') return false;
    return value.length >= 24 && /^[0-9a-fA-F:._\-+/= ]+$/.test(value);
  }

  function shouldShowCopy(row, value) {
    if (row.copy === false) return false;
    if (row.copy === true) return true;
    var text = valueToText(value);
    return text.length >= 28 || /^https?:|^data:|[A-Fa-f0-9]{24,}/.test(text);
  }

  function renderArtifacts(container, artifacts) {
    if (!artifacts || typeof artifacts !== 'object') return;
    if (Array.isArray(artifacts.badges) && artifacts.badges.length) {
      artifacts.badges.forEach(function (group) {
        if (!group) return;
        var fs = artifactFieldset(group.title || '能力状态');
        var wall = el('div', 'badge-wall');
        (group.items || []).forEach(function (item) {
          if (!item) return;
          var badge = el('span', 'cap-badge state-' + (item.state || 'info'));
          badge.appendChild(el('span', 'state-dot'));
          badge.appendChild(el('span', 'badge-label', item.label || ''));
          wall.appendChild(badge);
        });
        fs.body.appendChild(wall);
        container.appendChild(fs.el);
      });
    }

    if (Array.isArray(artifacts.bars) && artifacts.bars.length) {
      artifacts.bars.forEach(function (group) {
        if (!group) return;
        var fs = artifactFieldset(group.title || '指标');
        var list = el('div', 'bar-list');
        (group.items || []).forEach(function (item) {
          if (!item) return;
          var max = Number(item.max) || 100;
          var value = Number(item.value);
          if (!isFinite(value)) value = 0;
          var pct = Math.max(0, Math.min(100, (value / max) * 100));
          var row = el('div', 'bar-row tone-' + (item.tone || 'info'));
          row.appendChild(el('span', 'bar-label', item.label || ''));
          var bar = el('div', 'progress-bar');
          bar.setAttribute('role', 'progressbar');
          bar.setAttribute('aria-valuemin', '0');
          bar.setAttribute('aria-valuemax', String(max));
          bar.setAttribute('aria-valuenow', String(value));
          var fill = el('div', 'progress-bar-value');
          fill.style.width = pct + '%';
          bar.appendChild(fill);
          row.appendChild(bar);
          row.appendChild(el('span', 'bar-text', item.text || (value.toFixed(1) + ' / ' + max)));
          list.appendChild(row);
        });
        fs.body.appendChild(list);
        container.appendChild(fs.el);
      });
    }

    if (Array.isArray(artifacts.gallery) && artifacts.gallery.length) {
      var galleryFs = artifactFieldset('渲染预览');
      var gallery = el('div', 'gallery');
      artifacts.gallery.forEach(function (item) {
        if (!item || typeof item.dataUrl !== 'string') return;
        if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(item.dataUrl)) return;
        var figure = el('figure');
        var img = document.createElement('img');
        img.src = item.dataUrl;
        img.alt = item.label || '渲染预览';
        img.loading = 'lazy';
        if (item.width) img.width = item.width;
        if (item.height) img.height = item.height;
        figure.appendChild(img);
        var caption = el('figcaption', null, item.label || '渲染预览');
        figure.appendChild(caption);
        gallery.appendChild(figure);
      });
      galleryFs.body.appendChild(gallery);
      container.appendChild(galleryFs.el);
    }

    if (Array.isArray(artifacts.matrices) && artifacts.matrices.length) {
      artifacts.matrices.forEach(function (matrix) {
        if (!matrix || !Array.isArray(matrix.headers) || !Array.isArray(matrix.rows)) return;
        var fs = artifactFieldset(matrix.title || '数据表');
        var wrap = el('div', 'matrix-wrap');
        var table = el('table', 'djt-table');
        var thead = el('thead');
        var htr = el('tr');
        matrix.headers.forEach(function (h, index) {
          var th = el('th', matrix.mono || index === 0 ? '' : '');
          th.scope = 'col';
          th.textContent = scalarText(h);
          htr.appendChild(th);
        });
        thead.appendChild(htr);
        table.appendChild(thead);
        var tbody = el('tbody');
        matrix.rows.forEach(function (cells) {
          var tr = el('tr');
          (cells || []).forEach(function (cell) {
            var td = el('td');
            if (matrix.mono || isMonoValue(String(cell))) td.className = 'mono';
            td.textContent = scalarText(cell);
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        fs.body.appendChild(wrap);
        container.appendChild(fs.el);
      });
    }

    if (Array.isArray(artifacts.fontGroups) && artifacts.fontGroups.length) {
      var fontsFs = artifactFieldset('系统字体检测');
      var groupsWrap = el('div', 'font-groups');
      artifacts.fontGroups.forEach(function (group) {
        if (!group || !Array.isArray(group.fonts)) return;
        var wrap = el('div');
        wrap.appendChild(el('div', 'font-group-title',
          (group.title || '字体') + ' · 已检测 ' + group.fonts.filter(function (f) { return f && f.present; }).length + ' / ' + group.fonts.length));
        var wall = el('div', 'font-wall');
        var missing = [];
        group.fonts.forEach(function (font) {
          if (!font) return;
          if (font.present) {
            var chip = el('span', 'font-chip', font.name || '');
            wall.appendChild(chip);
          } else {
            missing.push(font.name || '');
          }
        });
        wrap.appendChild(wall);
        if (missing.length) {
          var details = document.createElement('details');
          details.className = 'font-missing-wrap';
          var summary = document.createElement('summary');
          summary.textContent = '显示 ' + missing.length + ' 个未检测到的字体';
          details.appendChild(summary);
          var missingWall = el('div', 'font-wall');
          missing.forEach(function (name) {
            missingWall.appendChild(el('span', 'font-chip missing', name));
          });
          details.appendChild(missingWall);
          wrap.appendChild(details);
        }
        groupsWrap.appendChild(wrap);
      });
      fontsFs.body.appendChild(groupsWrap);
      container.appendChild(fontsFs.el);
    }

    if (Array.isArray(artifacts.entropy) && artifacts.entropy.length) {
      var entropyFs = artifactFieldset('熵贡献估算');
      var total = artifacts.entropy.reduce(function (sum, item) {
        return sum + (Number(item && item.bits) || 0);
      }, 0);
      var totalEl = el('div', 'entropy-total');
      append(totalEl,
        el('span', 'big', total.toFixed(1)),
        el('span', 'unit', 'bit · 启发式估算（非实测唯一性）')
      );
      entropyFs.body.appendChild(totalEl);
      var bars = el('div', 'bar-list');
      artifacts.entropy.forEach(function (item) {
        if (!item) return;
        var bits = Number(item.bits) || 0;
        var max = 12;
        var row = el('div', 'bar-row tone-info');
        row.appendChild(el('span', 'bar-label', item.label || ''));
        var bar = el('div', 'progress-bar');
        var fill = el('div', 'progress-bar-value');
        fill.style.width = Math.min(100, (bits / max) * 100) + '%';
        bar.appendChild(fill);
        row.appendChild(bar);
        row.appendChild(el('span', 'bar-text', bits.toFixed(1) + ' bit'));
        bars.appendChild(row);
      });
      entropyFs.body.appendChild(bars);
      container.appendChild(entropyFs.el);
    }

    if (Array.isArray(artifacts.code) && artifacts.code.length) {
      artifacts.code.forEach(function (code) {
        if (!code) return;
        var fs = artifactFieldset(code.title || '原始输出');
        var pre = el('pre', 'code-block', code.text || '');
        fs.body.appendChild(pre);
        container.appendChild(fs.el);
      });
    }
  }

  function artifactFieldset(title) {
    var fs = el('fieldset', 'artifact-group');
    var legend = el('legend', null, title);
    fs.appendChild(legend);
    var body = el('div');
    fs.appendChild(body);
    return { el: fs, body: body };
  }

  function emptyState(title, text) {
    var wrap = el('div', 'empty-state');
    wrap.appendChild(icon('info', 'icon-32'));
    var body = el('div');
    body.appendChild(el('strong', null, title));
    body.appendChild(el('div', null, text));
    wrap.appendChild(body);
    return wrap;
  }

  // ================================================================
  // 概览页
  // ================================================================
  function renderOverview(page) {
    var identity = identityText();
    var score = state.score || computeScore();
    state.score = score;
    var findingCounts = severityCounts(state.findings);

    var hero = el('div', 'ov-hero');
    var identityBox = el('div', 'ov-identity');
    var logo = el('div', 'ov-logo');
    logo.appendChild(icon('reader'));
    var idText = el('div', 'ov-identity-text');
    idText.appendChild(el('div', 'ov-kicker', '本机画像 / MACHINE PROFILE'));
    idText.appendChild(el('h2', null, identity.osLine));
    var subline = el('div', 'ov-subline');
    subline.textContent = [identity.deviceClass, identity.browser + (identity.browserVersion ? ' ' + identity.browserVersion : ''),
      identity.engine, identity.archFull].filter(Boolean).join(' · ');
    idText.appendChild(subline);
    var chips = el('div', 'ov-chips');
    [
      identity.screen + ' @ ' + identity.dpr,
      identity.timezone,
      identity.locale,
      'CPU ' + identity.cpuThreads + ' 线程',
      gpuShortName()
    ].forEach(function (text) {
      if (text && text !== ' @ ') chips.appendChild(el('span', 'ov-chip', shortFact(text, '', 46)));
    });
    idText.appendChild(chips);
    append(identityBox, logo, idText);

    var scorePanel = buildScorePanel(score, false);
    append(hero, identityBox, scorePanel);
    page.appendChild(hero);

    appendVersionAlert(page);
    renderDevicePanel(page);

    // 指纹行
    var hashRow = el('div', 'ov-hash');
    hashRow.appendChild(el('div', 'ov-hash-label', '本机指纹'));
    var hashValue = el('div', 'ov-hash-value', state.hash ? state.hash.toUpperCase() : '正在计算…');
    hashValue.title = state.hash ? 'SHA-256: ' + state.hash : '';
    hashRow.appendChild(hashValue);
    var hashActions = el('div', 'ov-hash-actions');
    var copyHash = el('button', null, '复制');
    copyHash.type = 'button';
    copyHash.setAttribute('data-action', 'copy-hash');
    var viewRaw = el('button', null, '原始数据');
    viewRaw.type = 'button';
    viewRaw.setAttribute('data-action', 'tab-raw');
    append(hashActions, copyHash, viewRaw);
    hashRow.appendChild(hashActions);
    page.appendChild(hashRow);

    // 统计卡片
    var statGrid = el('div', 'stat-grid');
    [
      {
        icon: 'chip', label: 'CPU / 逻辑处理器',
        value: identity.cpuThreads + ' 线程',
        sub: buildCpuSub(identity)
      },
      {
        icon: 'disk', label: '内存 / 存储',
        value: identity.deviceMemory === '未暴露' ? '未暴露' : identity.deviceMemory + ' 内存',
        sub: '配额 ' + factText('storageQuota', '未暴露') +
          (factText('storageUsage', '') !== '' ? ' · 已用 ' + factText('storageUsage', '') : '')
      },
      {
        icon: 'gpu', label: '图形处理器',
        value: gpuShortName(),
        sub: [factText('gpuVendor', ''), factText('gpuApi', '')].filter(Boolean).join(' · ') || 'GPU 能力'
      },
      {
        icon: 'display', label: '屏幕 / 显示',
        value: identity.screen,
        sub: identity.dpr + ' · ' + factText('colorDepth', safeColorDepth()) + ' 色深'
      },
      {
        icon: 'font', label: '系统字体',
        value: factText('fontCount', '—') + ' 种',
        sub: factText('fontSamples', '字体列表未读取')
      },
      {
        icon: 'media', label: '媒体与语音',
        value: factText('mediaDeviceCount', '—') + ' 个设备',
        sub: factText('voiceCount', '—') + ' 个 TTS 语音'
      },
      {
        icon: 'network', label: '网络状态',
        value: networkTypeText(),
        sub: buildNetworkSub()
      },
      {
        icon: 'clock', label: '时区 / 区域',
        value: identity.timezone || '—',
        sub: identity.locale + (identity.languages && identity.languages !== identity.locale ? ' · ' + shortFact(identity.languages, '', 42) : '')
      },
      {
        icon: 'capability', label: '浏览器能力',
        value: factText('capabilityCount', '—') + ' 项 Web API',
        sub: 'CSS / WebAssembly / JS 特性矩阵'
      },
      {
        icon: 'shield', label: '安全发现',
        value: state.findings.length + ' 项',
        sub: (findingCounts.critical ? '严重 ' + findingCounts.critical + ' · ' : '') + '高 ' + findingCounts.high + ' · 中 ' + findingCounts.medium + ' · 低 ' + findingCounts.low
      }
    ].forEach(function (stat) {
      statGrid.appendChild(buildStatCard(stat.icon, stat.label, stat.value, stat.sub));
    });
    page.appendChild(statGrid);

    var columns = el('div', 'ov-columns');

    // 关键发现
    var findingsCol = el('div', 'ov-col');
    var findingsHead = el('div', 'section-head');
    findingsHead.appendChild(icon('warn'));
    findingsHead.appendChild(el('h3', null, '关键发现'));
    var more = el('button', 'section-action', '查看全部');
    more.type = 'button';
    more.setAttribute('data-action', 'tab-security');
    findingsHead.appendChild(more);
    findingsCol.appendChild(findingsHead);
    var findingsList = el('div', 'finding-list');
    var topFindings = state.findings.slice(0, 5);
    if (!topFindings.length) {
      findingsList.appendChild(emptyState('未发现需要特别提示的暴露面',
        '仍然建议查看“安全自查”页中的权限、零外联审计和加固建议。'));
    } else {
      topFindings.forEach(function (finding) {
        findingsList.appendChild(renderFindingCompact(finding));
      });
      if (state.findings.length > topFindings.length) {
        findingsList.appendChild(el('div', 'group-note',
          '另有 ' + (state.findings.length - topFindings.length) + ' 项发现，详见安全自查页。'));
      }
    }
    findingsCol.appendChild(findingsList);

    // 扫描摘要
    var summaryCol = el('div', 'ov-col');
    var summaryHead = el('div', 'section-head');
    summaryHead.appendChild(icon('report'));
    summaryHead.appendChild(el('h3', null, '扫描摘要'));
    summaryCol.appendChild(summaryHead);
    summaryCol.appendChild(buildSummaryPanel());
    columns.appendChild(findingsCol);
    columns.appendChild(summaryCol);
    page.appendChild(columns);

  }

  function renderDevicePanel(page) {
    var info = state.deviceInfo;
    if (!info || !info.mobile) return;
    var panel = el('div', 'ov-device');
    var iconBox = el('div', 'ov-device-icon');
    iconBox.appendChild(icon(info.kind === 'tablet' ? 'display' : 'phone'));
    panel.appendChild(iconBox);

    var body = el('div', 'ov-device-main');
    var head = el('div', 'ov-device-head');
    head.appendChild(el('span', 'ov-device-kicker', '移动设备 / MOBILE DEVICE'));
    head.appendChild(el('span', 'ov-device-kind', info.kindLabel || '移动设备'));
    if (info.identified) head.appendChild(el('span', 'ov-device-kind good', '型号库命中'));
    body.appendChild(head);

    var title;
    if (info.identified) {
      title = info.displayName || info.modelName || info.code;
    } else if (info.ios) {
      title = 'iPhone / iPad（型号未暴露）';
    } else {
      title = info.code ? 'UA 型号：' + info.code : '未能解析具体型号';
    }
    body.appendChild(el('div', 'ov-device-name', title));

    var metaParts = [];
    if (info.code) metaParts.push('型号代码：' + info.code);
    if (info.brand) metaParts.push('品牌：' + info.brand);
    if (info.candidateSource) metaParts.push('来源：' + info.candidateSource);
    if (metaParts.length) body.appendChild(el('div', 'ov-device-code', metaParts.join(' · ')));

    if (info.identified && info.modelName && info.modelName !== info.displayName) {
      body.appendChild(el('div', 'ov-device-sub', '库内市场名称：' + info.modelName));
    }
    if (info.reason) body.appendChild(el('div', 'ov-device-note', info.reason));
    if (info.alternatives && info.alternatives.length) {
      body.appendChild(el('div', 'ov-device-note', '其他候选：' + info.alternatives.join(' / ')));
    }

    panel.appendChild(body);
    page.appendChild(panel);
  }

  function appendVersionAlert(page) {
    var info = state.versionInfo;
    if (!info) return;
    var issue = info.status === 'at-risk' || info.status === 'outdated' || info.status === 'outdated-high';
    if (!issue) return;
    var box = el('div', 'ov-version-alert' + (info.status === 'at-risk' ? ' danger' : ''));
    var iconBox = el('div', 'ov-version-icon');
    iconBox.appendChild(icon('warn'));
    box.appendChild(iconBox);
    var body = el('div', 'ov-version-main');
    var title = info.status === 'at-risk'
      ? '浏览器版本关联到 ' + info.advisoryCount + ' 个公开漏洞示例'
      : '浏览器版本低于参考基线 ' + (info.referenceGap || 0) + ' 个主版本';
    body.appendChild(el('div', 'ov-version-title', title));
    body.appendChild(el('div', 'ov-version-sub', info.summary));
    var line = '当前：' + (info.browser || '未知浏览器') + ' ' + (info.version || '版本未知') +
      (info.baseline ? ' · 参考基线：' + info.baseline.label : '');
    body.appendChild(el('div', 'ov-version-meta', line));
    box.appendChild(body);
    var btn = el('button', 'ov-version-button', '查看关联');
    btn.type = 'button';
    btn.setAttribute('data-action', 'tab-security');
    box.appendChild(btn);
    page.appendChild(box);
  }

  function buildCpuSub(identity) {
    var parts = [];
    var mem = factText('deviceMemoryGB', '');
    if (mem) parts.push('内存档位 ' + mem + ' GB');
    var heap = factText('jsHeapLimit', '');
    if (heap) parts.push('JS 堆上限 ' + heap);
    if (!parts.length) parts.push('navigator.hardwareConcurrency');
    return parts.join(' · ');
  }

  function buildMemorySub(identity) {
    var quota = factText('storageUsage', '');
    var disk = factText('diskGuess', '');
    if (quota && disk) return '已用 ' + quota + ' · 磁盘估计 ' + disk;
    if (disk) return '磁盘容量估计 ' + disk;
    if (quota) return '已用 ' + quota;
    return 'StorageManager 未暴露';
  }

  function safeColorDepth() {
    try { return String(screen.colorDepth) + ' bit'; } catch (e) { return '—'; }
  }

  function networkTypeText() {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return navigator.onLine ? '在线' : '离线';
    return (conn.effectiveType ? String(conn.effectiveType).toUpperCase() : (navigator.onLine ? '在线' : '离线'));
  }

  function buildNetworkSub() {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return 'navigator.onLine';
    var parts = [];
    if (conn.rtt) parts.push('RTT ≈ ' + conn.rtt + ' ms');
    if (conn.downlink) parts.push('↓ ' + conn.downlink + ' Mbps');
    if (conn.saveData) parts.push('省流量模式');
    return parts.join(' · ') || '连接信息已读取';
  }

  function buildStatCard(iconName, label, value, sub) {
    var card = el('div', 'stat-card');
    var iconBox = el('div', 'stat-icon');
    iconBox.appendChild(icon(iconName));
    var body = el('div', 'stat-body');
    body.appendChild(el('div', 'stat-label', label));
    body.appendChild(el('div', 'stat-value', value || '—'));
    if (sub) body.appendChild(el('div', 'stat-sub', shortFact(sub, '', 70)));
    append(card, iconBox, body);
    return card;
  }

  function buildScorePanel(score, compact) {
    var panel = el('div', compact ? 'sec-score-panel' : 'ov-score');
    panel.appendChild(el('div', 'score-label', '机器可识别度 / EXPOSURE INDEX'));
    var line = el('div', 'score-line');
    line.appendChild(el('span', 'score-number', String(score.total)));
    line.appendChild(el('span', 'score-max', '/ 100'));
    panel.appendChild(line);

    var bar = el('div', 'progress-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(score.total));
    var fill = el('div', 'progress-bar-value');
    fill.style.width = score.total + '%';
    bar.appendChild(fill);
    panel.appendChild(bar);

    var verdict = el('div', 'score-verdict');
    verdict.appendChild(document.createTextNode('暴露面评级：'));
    var bold = el('b', null, score.grade);
    verdict.appendChild(bold);
    verdict.appendChild(document.createTextNode('。'));
    panel.appendChild(verdict);

    var summary = el('div', 'score-sub');
    summary.textContent = '共 ' + score.signalCount + ' 个标识信号、' +
      state.findings.length + ' 项安全发现；' + score.okCollectors + ' 个模块完成读取。';
    panel.appendChild(summary);

    var bars = el('div', 'score-bars');
    [
      { label: '标识信号', value: score.signalPart, max: 35 },
      { label: '暴露发现', value: score.findingPart, max: 35 },
      { label: '采集广度', value: score.breadthPart, max: 15 }
    ].forEach(function (item) {
      var row = el('div', 'bar-row tone-info');
      row.appendChild(el('span', 'bar-label', item.label));
      var b = el('div', 'progress-bar');
      var f = el('div', 'progress-bar-value');
      f.style.width = Math.round((item.value / item.max) * 100) + '%';
      b.appendChild(f);
      row.appendChild(b);
      row.appendChild(el('span', 'bar-text', String(item.value)));
      bars.appendChild(row);
    });
    panel.appendChild(bars);
    if (!compact) {
    }
    return panel;
  }

  function renderFindingCompact(finding) {
    var wrap = el('div', 'finding');
    var sev = el('span', 'sev sev-' + finding.severity, SEVERITY_LABEL[finding.severity] || '信息');
    var body = el('div', 'finding-body');
    body.appendChild(el('div', 'finding-title', finding.title));
    if (finding.detail) body.appendChild(el('div', 'finding-detail', U.truncate(finding.detail, 160)));
    append(wrap, sev, body);
    return wrap;
  }

  function buildSummaryPanel() {
    var box = el('div', 'summary-rows');
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    var rows = [
      ['扫描时刻', state.scanEndedAt ? U.formatDateTime(state.scanEndedAt) : '—', false],
      ['扫描用时', state.scanDuration ? U.formatDuration(state.scanDuration) : '—', false],
      ['采集模块', countOkCollectors() + ' / ' + EXPECTED_COLLECTORS.length + ' 完成', false],
      ['数据项', formatCount(state.totalItems) + ' 项', false],
      ['指纹信号', formatCount(Object.keys(state.hashSignals).length) + ' 个', false],
      ['指纹短码', state.hashShort || '—', true],
      ['外部请求', guard ? (guard.attempts.length + ' 次被拦截 / ' + (guard.externalCount || 0) + ' 个外部资源') : '—', false],
      ['权限调用', guard ? (guard.permissionAttempts.length + ' 次被拦截') : '—', false],
      ['本地资源', guard ? (guard.resources.length + ' 个') : '—', false],
      ['异常模块', state.errors.length ? state.errors.map(function (e) { return e.title; }).join('、') : '无', false]
    ];
    rows.forEach(function (row) {
      var line = el('div', 'summary-row');
      line.appendChild(el('span', 'k', row[0]));
      line.appendChild(el('span', 'v' + (row[2] ? ' mono' : ''), row[1]));
      box.appendChild(line);
    });
    return box;
  }

  // ================================================================
  // 安全自查页
  // ================================================================
  function renderSecurity(page) {
    var score = state.score || computeScore();
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    var counts = severityCounts(state.findings);

    var hero = el('div', 'sec-hero');
    hero.appendChild(buildScorePanel(score, true));

    var audit = el('fieldset', 'artifact-group');
    audit.appendChild(el('legend', null, '零外联审计'));
    var auditBody = el('div');
    var grid = el('div', 'audit-grid');
    [
      {
        label: '外部网络请求',
        value: guard ? String(guard.attempts.length) : '0',
        ok: guard ? guard.attempts.length === 0 : true,
        hint: 'fetch / XHR / WebSocket / Beacon'
      },
      {
        label: '外部资源',
        value: guard ? String(guard.externalCount || 0) : '0',
        ok: guard ? (guard.externalCount || 0) === 0 : true,
        hint: 'CSS / JS / 图标 / 字体'
      },
      {
        label: '权限申请',
        value: guard ? String(guard.permissionAttempts.length) : '0',
        ok: guard ? guard.permissionAttempts.length === 0 : true,
        hint: '摄像头 / 麦克风 / 定位 / 通知等'
      },
      {
        label: 'CSP 违规',
        value: guard ? String((guard.violations || []).length) : '0',
        ok: guard ? (guard.violations || []).length === 0 : true,
        hint: '策略拦截记录'
      }
    ].forEach(function (cell) {
      var box = el('div', 'audit-cell');
      box.appendChild(el('div', 'audit-number ' + (cell.ok ? 'ok' : 'bad'), cell.value));
      box.appendChild(el('div', 'audit-label', cell.label));
      box.appendChild(el('div', 'audit-label', cell.hint));
      grid.appendChild(box);
    });
    auditBody.appendChild(grid);
    var details = document.createElement('details');
    details.className = 'audit-details';
    var summary = document.createElement('summary');
    summary.textContent = '查看资源审计明细（' + (guard && guard.resources ? guard.resources.length : 0) + ' 个本地资源）';
    details.appendChild(summary);
    var resourceList = el('ul');
    var resources = (guard && guard.resources) || [];
    if (!resources.length) {
      resourceList.appendChild(el('li', null, '暂无资源记录（页面可能仍在加载）。'));
    } else {
      resources.forEach(function (resource) {
        var name = resource.name || '';
        try {
          if (location.protocol !== 'file:') {
            var url = new URL(name);
            name = url.pathname.split('/').pop() || name;
          } else {
            name = name.split('/').pop() || name;
          }
          try { name = decodeURIComponent(name); } catch (e2) { /* keep */ }
        } catch (e) { /* keep */ }
        resourceList.appendChild(el('li', null,
          (resource.local ? '[本地] ' : '[外部!] ') + (resource.type || '') + ' · ' + name));
      });
    }
    details.appendChild(resourceList);
    auditBody.appendChild(details);
    audit.appendChild(auditBody);
    hero.appendChild(audit);
    page.appendChild(hero);

    page.appendChild(renderBrowserVersionPanel());

    // 安全发现
    var fs = el('fieldset', 'artifact-group');
    fs.appendChild(el('legend', null, '安全发现清单（' + state.findings.length + '）'));
    var fsBody = el('div');
    var sevSummary = el('div', 'severity-summary');
    [
      ['critical', '严重'], ['high', '高'], ['medium', '中'], ['low', '低'], ['info', '信息']
    ].forEach(function (pair) {
      var chip = el('span', 'sev sev-' + pair[0], pair[1] + ' ' + counts[pair[0]]);
      sevSummary.appendChild(chip);
    });
    fsBody.appendChild(sevSummary);
    var list = el('div', 'sec-findings');
    list.style.marginTop = '7px';
    if (!state.findings.length) {
      list.appendChild(emptyState('暂无安全发现', '这通常意味着浏览器对主动暴露控制得较好，或部分采集器未完成。'));
    } else {
      state.findings.forEach(function (finding) {
        list.appendChild(renderFindingFull(finding));
      });
    }
    fsBody.appendChild(list);
    fs.appendChild(fsBody);
    page.appendChild(fs);

    // 安全采集器的详细数据
    var securityCollector = null;
    for (var i = 0; i < DJT.collectors.length; i++) {
      if (DJT.collectors[i].id === 'security') { securityCollector = DJT.collectors[i]; break; }
    }
    if (securityCollector) {
      page.appendChild(renderCollectorBlock(securityCollector, state.results['security'], false));
    }


  }

  function renderBrowserVersionPanel() {
    var info = state.versionInfo;
    var fs = el('fieldset', 'artifact-group version-panel');
    fs.appendChild(el('legend', null, '浏览器版本与公开 n-day 关联'));
    var body = el('div');

    if (!info) {
      body.appendChild(emptyState('版本关联不可用', '浏览器版本分析模块未返回结果。'));
      fs.appendChild(body);
      return fs;
    }

    var statusClass = info.status === 'at-risk' ? 'danger'
      : (info.status === 'outdated' || info.status === 'outdated-high') ? 'warn'
      : info.status === 'ok' ? 'ok' : 'unknown';
    var summary = el('div', 'version-summary');
    var badge = el('div', 'version-badge ' + statusClass);
    badge.appendChild(icon(statusClass === 'danger' || statusClass === 'warn' ? 'warn' : (statusClass === 'ok' ? 'check' : 'info')));
    badge.appendChild(el('span', null, info.statusLabel || '未知'));
    summary.appendChild(badge);
    var summaryText = el('div', 'version-summary-text');
    summaryText.appendChild(el('strong', null,
      (info.browser || '未知浏览器') + ' ' + (info.version || '版本未知') +
      (info.kernelMajor ? ' · Chromium 内核 ' + info.kernelMajor : '')));
    summaryText.appendChild(el('div', 'version-summary-sub', info.summary || ''));
    summary.appendChild(summaryText);
    body.appendChild(summary);

    var table = el('table', 'prop-table');
    var tbody = el('tbody');
    function kv(label, value, mono) {
      var tr = el('tr');
      var th = el('th');
      th.scope = 'row';
      th.appendChild(el('span', 'prop-label', label));
      tr.appendChild(th);
      var td = el('td');
      td.appendChild(el('div', 'prop-value' + (mono ? ' mono' : ''), value || '—'));
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    kv('浏览器家族', info.familyLabel || '未知');
    kv('检测版本', info.browser + ' ' + (info.version || '—'), true);
    kv('可比较内核', info.kernelMajor ? 'Chromium 主版本 ' + info.kernelMajor : '不可直接比较');
    kv('参考基线', info.baseline
      ? info.baseline.label + (info.referenceGap ? ' · 落后 ' + info.referenceGap + ' 个主版本' : '')
      : '未内置该浏览器的参考基线');
    kv('公开漏洞示例', info.advisoryCount ? info.advisoryCount + ' 条命中（最高 ' + (info.worstSeverity || '') + '）' : '未命中内置示例库');
    table.appendChild(tbody);
    body.appendChild(table);

    if (info.advisories && info.advisories.length) {
      body.appendChild(el('div', 'version-table-title', '命中的公开漏洞示例'));
      var wrap = el('div', 'matrix-wrap');
      var table2 = el('table', 'djt-table');
      var thead = el('thead');
      var htr = el('tr');
      ['公开编号', '等级', '在野利用', '描述', '公开修复版本'].forEach(function (h) {
        var th = el('th', null, h);
        htr.appendChild(th);
      });
      thead.appendChild(htr);
      table2.appendChild(thead);
      var tbody2 = el('tbody');
      info.advisories.forEach(function (adv) {
        var tr = el('tr');
        [adv.id, adv.severityLabel + (adv.cvss ? ' (' + adv.cvss + ')' : ''), adv.exploited ? '是' : '未见公开报告',
          adv.title + '：' + adv.summary, adv.fixedLabel + (adv.confidence === '中' ? '（置信度中）' : '')].forEach(function (value, index) {
          var td = el('td', index === 0 ? 'mono' : null, value);
          tr.appendChild(td);
        });
        tbody2.appendChild(tr);
      });
      table2.appendChild(tbody2);
      wrap.appendChild(table2);
      body.appendChild(wrap);
    }

    if (info.reason) body.appendChild(el('div', 'group-note', info.reason));
    fs.appendChild(body);
    return fs;
  }

  function renderFindingFull(finding) {
    var wrap = el('div', 'sec-finding');
    wrap.appendChild(el('span', 'sev sev-' + finding.severity, SEVERITY_LABEL[finding.severity] || '信息'));
    var body = el('div', 'finding-body');
    body.appendChild(el('div', 'finding-title', finding.title));
    if (finding.detail) body.appendChild(el('div', 'finding-detail', finding.detail));
    if (finding.advice) {
      var advice = el('div', 'finding-advice');
      advice.textContent = '建议：' + finding.advice;
      body.appendChild(advice);
    }
    wrap.appendChild(body);
    return wrap;
  }

  // ================================================================
  // 原始数据页
  // ================================================================

  function renderRaw(page) {
    var exportObject = buildExportObject();
    var json = U.safeJSON(exportObject, 2);
    state.rawSizeText = U.formatBytes(new Blob([json]).size);

    var head = el('div', 'raw-head');
    var copyJson = el('button', null, '复制 JSON');
    copyJson.type = 'button';
    copyJson.setAttribute('data-action', 'copy-json');
    var exportBtn = el('button', null, '导出 JSON 文件');
    exportBtn.type = 'button';
    exportBtn.setAttribute('data-action', 'export-json');
    var hashBtn = el('button', null, '复制指纹');
    hashBtn.type = 'button';
    hashBtn.setAttribute('data-action', 'copy-hash');
    append(head, copyJson, exportBtn, hashBtn,
      el('span', 'raw-size', state.rawSizeText + ' · ' + formatCount(state.totalItems) + ' 项'));
    page.appendChild(head);

    var hashSection = el('div', 'raw-section');
    hashSection.appendChild(el('h3', null, '机器指纹 · SHA-256'));
    var hashBlock = el('div', 'hash-block');
    hashBlock.appendChild(el('code', null, state.hash || '尚未计算'));
    var copy = el('button', null, '复制');
    copy.type = 'button';
    copy.setAttribute('data-action', 'copy-hash');
    hashBlock.appendChild(copy);
    hashSection.appendChild(hashBlock);
    page.appendChild(hashSection);

    var signalsSection = el('div', 'raw-section');
    signalsSection.appendChild(el('h3', null, '参与指纹计算的信号'));
    var signalsPre = el('pre', 'raw-pre', U.safeJSON(state.hashSignals, 2));
    signalsSection.appendChild(signalsPre);
    page.appendChild(signalsSection);

    var auditSection = el('div', 'raw-section');
    auditSection.appendChild(el('h3', null, '零外联审计（原始记录）'));
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    var guardForExport = sanitizeGuard(guard);
    var auditPre = el('pre', 'raw-pre', U.safeJSON(guardForExport, 2));
    auditSection.appendChild(auditPre);
    page.appendChild(auditSection);

    var dataSection = el('div', 'raw-section');
    dataSection.appendChild(el('h3', null, '完整导出对象'));
    var dataPre = el('pre', 'raw-pre', json);
    dataSection.appendChild(dataPre);
    page.appendChild(dataSection);
  }

  function sanitizeGuard(guard) {
    if (!guard) return null;
    return {
      installedAt: U.iso(guard.installedAt),
      blockedCount: guard.blockedCount,
      iceStripped: guard.iceStripped,
      attempts: guard.attempts,
      permissionAttempts: guard.permissionAttempts,
      externalCount: guard.externalCount,
      resourceTimingCount: guard.resourceTimingCount || 0,
      violations: guard.violations,
      cspMeta: guard.cspMeta || '',
      resources: (guard.resources || []).map(function (r) {
        var name = r.name || '';
        try {
          if (location.protocol === 'file:') name = name.split('/').pop() || name;
          else {
            var u = new URL(name);
            name = u.origin === location.origin ? (u.pathname.split('/').pop() || u.pathname) : name;
          }
          try { name = decodeURIComponent(name); } catch (e) { /* keep */ }
        } catch (e) { /* keep */ }
        return { name: name, type: r.type, local: r.local, size: r.size, duration: r.duration };
      })
    };
  }

  function buildExportObject() {
    var identity = identityText();
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    var exportCollectors = {};
    Object.keys(state.results).forEach(function (id) {
      var record = state.results[id];
      if (!record) return;
      exportCollectors[id] = {
        status: record.status,
        durationMs: Math.round(record.duration || 0),
        error: record.error || '',
        raw: record.data ? U.toPlain(record.data.raw) : null,
        facts: record.data ? U.toPlain(record.data.facts) : null,
        hashSignals: record.data ? U.toPlain(record.data.hashSignals) : null,
        findings: record.data && Array.isArray(record.data.findings) ? U.toPlain(record.data.findings) : null,
        groupCount: record.data && Array.isArray(record.data.groups) ? record.data.groups.length : 0,
        rowCount: record.data ? countRows(record.data) : 0
      };
    });
    return {
      schema: 'dujishu/self-check@1',
      app: {
        name: '读机术',
        version: DJT.VERSION,
        build: DJT.BUILD,
        codename: DJT.CODENAME,
        generatedAt: U.iso(),
        generator: '纯前端 · 零外联'
      },
      environment: {
        protocol: location.protocol,
        origin: (location.protocol === 'http:' || location.protocol === 'https:') ? location.origin : '(local/file)',
        secureContext: !!window.isSecureContext,
        documentVisibility: document.visibilityState
      },
      scan: {
        startedAt: U.iso(state.scanStartedAt),
        endedAt: U.iso(state.scanEndedAt),
        durationMs: state.scanDuration,
        deep: state.deep,
        collectorsExpected: EXPECTED_COLLECTORS.length,
        collectorsCompleted: countOkCollectors()
      },
      machine: {
        identity: identity,
        facts: U.toPlain(state.facts),
        fingerprintSha256: state.hash,
        fingerprintShort: state.hashShort,
        hashSignalCount: Object.keys(state.hashSignals).length,
        hashSignals: U.toPlain(state.hashSignals),
        exposureScore: state.score,
        deviceModel: U.toPlain(state.deviceInfo)
      },
      browserSecurity: U.toPlain(state.versionInfo),
      dataSources: {
        deviceModel: {
          source: '@devicefarmer/stf-device-db',
          license: 'CC-BY-SA-4.0',
          version: state.deviceInfo && state.deviceInfo.db ? state.deviceInfo.db.version : null
        },
        browserAdvisories: '人工整理的公开 CVE 版本关联示例库，不是完整漏洞数据库'
      },
      findings: U.toPlain(state.findings),
      errors: U.toPlain(state.errors),
      privacy: {
        zeroEgress: !guard || ((guard.attempts || []).length === 0 && (guard.externalCount || 0) === 0),
        guard: sanitizeGuard(guard),
        methodology: '网络原语在页面加载前被替换为拦截器；WebRTC 的 iceServers 被强制清空；不申请任何设备权限；不写入本地存储；不加载外部资源。'
      },
      collectors: exportCollectors
    };
  }

  // ================================================================
  // 报告文本
  // ================================================================
  function buildReportText() {
    if (!state.rendered) {
      return '读机术 · 机器信息自查报告\n生成时间：' + U.formatDateTime(Date.now()) +
        '\n\n扫描尚未完成，暂无完整数据。';
    }
    var identity = identityText();
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    var score = state.score || computeScore();
    var lines = [];
    function add(text) { lines.push(text); }
    add('读机术 · 机器信息自查报告');
    add('='.repeat(48));
    add('生成时间：' + U.formatDateTime(Date.now()));
    add('程序版本：读机术 ' + DJT.VERSION + '（' + DJT.BUILD + '）');
    add('零外联校验：外部请求 ' + (guard ? guard.attempts.length : 0) +
      ' 次被拦截 · 外部资源 ' + (guard ? guard.externalCount || 0 : 0) +
      ' 个 · 权限申请 ' + (guard ? guard.permissionAttempts.length : 0) + ' 次');
    add('');
    add('【机器画像】');
    add('操作系统：' + identity.osLine);
    add('浏览器：' + identity.browser + (identity.browserVersion ? ' ' + identity.browserVersion : '') + '（' + identity.engine + '）');
    add('设备类别：' + identity.deviceClass);
    if (state.deviceInfo && state.deviceInfo.mobile) {
      var deviceInfo = state.deviceInfo;
      if (deviceInfo.identified) {
        add('设备型号：' + deviceInfo.displayName + '（UA 型号 ' + deviceInfo.code + '，品牌 ' + (deviceInfo.brand || '未知') + '）');
      } else {
        add('设备型号：' + (deviceInfo.displayName || '未解析') +
          (deviceInfo.reason ? '（' + deviceInfo.reason + '）' : ''));
      }
    }
    add('CPU 架构：' + (identity.archFull || '未读取') + '；逻辑处理器：' + identity.cpuThreads);
    add('设备内存档位：' + identity.deviceMemory);
    add('GPU：' + identity.gpuRenderer + (identity.gpuVendor ? ' / ' + identity.gpuVendor : ''));
    add('屏幕：' + identity.screen + ' @ ' + identity.dpr + '；色深：' + safeColorDepth());
    add('时区：' + identity.timezone + '；区域：' + identity.locale);
    add('语言：' + identity.languages);
    add('字体：' + factText('fontCount', '—') + ' 种；媒体设备：' + factText('mediaDeviceCount', '—') +
      ' 个；TTS 语音：' + factText('voiceCount', '—') + ' 个');
    add('');
    add('【机器指纹】');
    add('SHA-256：' + (state.hash || '—'));
    add('短码：' + (state.hashShort || '—'));
    add('参与信号：' + Object.keys(state.hashSignals).length + ' 个');
    add('');
    add('【可识别度】');
    add('评分：' + score.total + ' / 100（' + score.grade + '）');
    add('构成：标识信号 ' + score.signalPart + '/35 · 暴露发现 ' + score.findingPart +
      '/35 · 采集广度 ' + score.breadthPart + '/15');
    add('');
    add('【浏览器版本与公开 n-day 关联】');
    if (state.versionInfo) {
      var versionInfo = state.versionInfo;
      add('浏览器：' + (versionInfo.browser || '未知') + ' ' + (versionInfo.version || '') +
        '（' + (versionInfo.familyLabel || '未知内核') + '）');
      add('状态：' + (versionInfo.statusLabel || '未知') + '。' + (versionInfo.summary || ''));
      if (versionInfo.baseline) {
        add('参考基线：' + versionInfo.baseline.label +
          (versionInfo.referenceGap ? '，当前落后 ' + versionInfo.referenceGap + ' 个主版本' : ''));
      }
      if (versionInfo.advisories && versionInfo.advisories.length) {
        add('命中的公开漏洞示例：');
        versionInfo.advisories.forEach(function (adv) {
          add('· ' + adv.id + ' [' + adv.severityLabel + '] ' + adv.title +
            '（公开修复：' + adv.fixedLabel + (adv.exploited ? '；已有在野利用报告' : '') + '）');
        });
      } else if (versionInfo.status === 'unknown') {
        add('未能完成版本级关联：' + (versionInfo.reason || '缺少可比较的版本信息') + '。');
      } else {
        add('未命中内置公开漏洞示例。');
      }
    } else {
      add('版本关联未完成。');
    }
    add('');
    add('【安全发现】');
    if (!state.findings.length) {
      add('未发现需要特别提示的暴露面。');
    } else {
      state.findings.forEach(function (f, index) {
        add('[' + (SEVERITY_LABEL[f.severity] || '信息') + '] ' + (index + 1) + '. ' + f.title);
        if (f.detail) add('    说明：' + f.detail);
        if (f.advice) add('    建议：' + f.advice);
      });
    }
    add('');
    add('【本程序未能读取的信息】');
    [
      '精确定位、IP 归属地：需要定位授权或外部 IP 服务，本程序不使用。',
      '摄像头/麦克风画面与声音：需要 getUserMedia 授权，本程序不申请。',
      '屏幕捕获、剪贴板内容、本地文件、通讯录：需要用户交互或系统权限。',
      '公网 IP、ISP、DNS、Wi-Fi SSID/BSSID、MAC 地址、硬件序列号：前端无法被动获取。',
      '已安装应用列表、进程、操作系统用户名、主机名：浏览器沙箱之外。',
      '其他站点的 Cookie、密码、浏览历史：同源策略隔离。'
    ].forEach(function (line) { add('· ' + line); });
    add('');
    add('【加固建议】');
    [
      '保持浏览器为最新版本，及时获得反指纹与安全修复。',
      '对隐私敏感的场景使用 Tor Browser、Firefox（严格隐私模式）或 Brave 等抗指纹浏览器。',
      '用 NoScript/uBlock 等按需限制 JavaScript 与第三方请求；但限制 JS 会影响许多网站。',
      '定期检查并收紧站点权限（位置、摄像头、麦克风、通知、剪贴板）。',
      '不随意授予传感器、蓝牙、USB、串口等硬件权限；不用时物理遮挡摄像头。',
      '使用独立的浏览器 Profile 进行敏感浏览，定期清理站点数据。',
      '不要仅依赖“无痕模式”：它不会阻止指纹识别。'
    ].forEach(function (line, i) { add((i + 1) + '. ' + line); });
    add('');
    add('');
    return lines.join('\n');
  }

  function exportReportText() {
    downloadText('dujishu-report-' + stampForFile() + '.txt',
      '\ufeff' + buildReportText(), 'text/plain;charset=utf-8');
  }

  function exportJSON() {
    if (state.scanning || !state.rendered) {
      showToast('扫描尚未完成', '请等待本机读取完成后再导出数据。', true);
      return;
    }
    var data = buildExportObject();
    downloadText('dujishu-data-' + stampForFile() + '.json',
      U.safeJSON(data, 2), 'application/json;charset=utf-8');
  }

  // ================================================================
  // 对话框
  // ================================================================
  function textParagraphs(paragraphs) {
    var wrap = el('div', 'dialog-text');
    (paragraphs || []).forEach(function (p) {
      wrap.appendChild(el('p', null, p));
    });
    return wrap;
  }

  function dialogList(items) {
    var ul = el('ul');
    (items || []).forEach(function (item) {
      ul.appendChild(el('li', null, item));
    });
    return ul;
  }

  function openDialog(options) {
    closeDialog();
    var opts = options || {};
    var win = el('div', 'window dialog' + (opts.wide ? ' dialog-wide' : ''));
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-modal', 'true');
    win.setAttribute('aria-label', opts.title || '对话框');

    var titleBar = el('div', 'title-bar active');
    titleBar.appendChild(icon(opts.icon || 'info', 'title-icon'));
    titleBar.appendChild(el('div', 'title-bar-text', opts.title || '读机术'));
    var buttonsBox = el('div', 'title-bar-buttons');
    var closeBtn = el('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('data-close', '');
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.addEventListener('click', closeDialog);
    buttonsBox.appendChild(closeBtn);
    titleBar.appendChild(buttonsBox);

    var body = el('div', 'window-body');
    var content = el('div', 'dialog-content');
    if (opts.content) {
      if (typeof opts.content === 'string') content.appendChild(textParagraphs([opts.content]));
      else content.appendChild(opts.content);
    }
    body.appendChild(content);

    var footer = el('div', 'dialog-buttons');
    var buttonList = opts.buttons && opts.buttons.length ? opts.buttons : [{ label: '确定' }];
    buttonList.forEach(function (spec) {
      var btn = el('button', spec.primary ? 'primary' : null, spec.label || '确定');
      btn.type = 'button';
      btn.addEventListener('click', function () {
        var keepOpen = false;
        try {
          if (spec.action) keepOpen = spec.action() === true;
        } catch (e) {
          console.error(e);
          showToast('操作失败', String(e && e.message ? e.message : e), true);
        }
        if (!keepOpen && spec.close !== false) closeDialog();
      });
      footer.appendChild(btn);
    });
    body.appendChild(footer);
    append(win, titleBar, body);

    dom.modalRoot.textContent = '';
    dom.modalRoot.appendChild(win);
    dom.modalRoot.hidden = false;
    state.dialogOpen = true;
    setTimeout(function () {
      var first = footer.querySelector('button.primary') || footer.querySelector('button');
      if (first) first.focus();
    }, 10);
  }

  function closeDialog() {
    if (!dom.modalRoot) return;
    dom.modalRoot.textContent = '';
    dom.modalRoot.hidden = true;
    state.dialogOpen = false;
  }

  function showAboutDialog() {
    var content = el('div', 'dialog-text');
    var row = el('div', 'about-logo-row');
    var logoBox = el('div', 'about-logo');
    logoBox.appendChild(icon('reader'));
    var text = el('div');
    text.appendChild(el('div', 'about-name', '读机术'));
    text.appendChild(el('div', 'about-sub', 'MACHINE READER 95'));
    text.appendChild(el('div', 'about-version', '版本 ' + DJT.VERSION + ' · Build ' + DJT.BUILD));
    append(row, logoBox, text);
    content.appendChild(row);
    content.appendChild(el('p', null, '纯前端、零外联的浏览器与机器信息自查工具。'));

    var fs = el('fieldset', 'prop-group');
    fs.appendChild(el('legend', null, '许可与来源'));
    var ul = el('ul');
    [
      'Windows 95 主题：classic-stylesheets（MIT）',
      '图标：KDE Classic 图标集',
      '设备型号数据：@devicefarmer/stf-device-db（CC-BY-SA-4.0）'
    ].forEach(function (line) { ul.appendChild(el('li', null, line)); });
    fs.appendChild(ul);
    content.appendChild(fs);

    openDialog({
      title: '关于 读机术',
      icon: 'reader',
      content: content,
      buttons: [{ label: '确定', primary: true }]
    });
  }

  function showHelpDialog() {
    var content = el('div', 'dialog-text');
    content.appendChild(el('p', null, '读机术只在本页读取浏览器公开信息，不发起网络请求，不申请设备权限。'));
    content.appendChild(dialogList([
      '左侧目录切换功能页。',
      '字段值可选中复制；长值右侧有复制按钮。',
      '“生成报告”和“导出数据”只保存到本机。',
      '“深度扫描”需手动点击，耗时与资源占用更高。',
      '关闭窗口后，双击桌面上的“读机术”图标可重新打开。'
    ]));
    openDialog({
      title: '使用说明',
      icon: 'help',
      content: content,
      buttons: [{ label: '确定', primary: true }]
    });
  }

  function showDeepScanDialog() {
    if (state.scanning) {
      showToast('扫描正在进行', '请等待当前扫描完成。');
      return;
    }
    var content = el('div', 'dialog-text');
    content.appendChild(el('p', null,
      '深度扫描会增加内存粗测和更长的 CPU 基准，耗时与资源占用更高；不会联网、不申请权限。'));
    openDialog({
      title: '深度扫描',
      icon: 'search',
      content: content,
      buttons: [
        { label: '开始深度扫描', primary: true, action: function () { runScan(true, {}); } },
        { label: '取消' }
      ]
    });
  }

  function showShutdownDialog() {
    var content = el('div', 'dialog-text');
    content.appendChild(el('p', null, '要关闭读机术窗口，还是重新启动一次扫描？'));
    openDialog({
      title: '关闭系统',
      icon: 'power',
      content: content,
      buttons: [
        { label: '重新启动', primary: true, action: function () { openMain(state.tab); showBootOverlay(); runScan(false, { boot: true }); } },
        { label: '关闭窗口', action: closeMain },
        { label: '取消' }
      ]
    });
  }

  function showReportDialog() {
    if (!state.rendered) {
      showToast('扫描尚未完成', '请等待主机读取完成后再生成报告。');
      return;
    }
    var content = el('div');
    var row = el('div', 'dialog-title-row');
    row.appendChild(icon('report', 'dialog-icon'));
    var head = el('div');
    head.appendChild(el('h2', null, '机器信息自查报告'));
    head.appendChild(el('p', null, '生成于 ' + U.formatDateTime(Date.now()) + ' · 可复制或导出为本地文件'));
    row.appendChild(head);
    content.appendChild(row);
    var pre = el('pre', 'report-pre', buildReportText());
    content.appendChild(pre);
    var note = el('div', 'dialog-note');
    note.textContent = '导出或发送前请注意：报告可能包含设备型号、字体、GPU、时区等可用于关联你的信息。';
    content.appendChild(note);
    openDialog({
      title: '探测报告',
      icon: 'report',
      wide: true,
      content: content,
      buttons: [
        { label: '复制全文', action: function () { saveText(buildReportText(), '报告全文'); return true; } },
        { label: '导出 .txt', action: exportReportText, close: false },
        { label: '关闭', primary: true }
      ]
    });
  }

  function showDialog(options) {
    openDialog(options);
  }

  // ================================================================
  // 事件绑定
  // ================================================================
  function bindMenuActions() {
    document.addEventListener('click', function (event) {
      var actionEl = event.target.closest('[data-action]');
      if (!actionEl) return;
      var action = actionEl.getAttribute('data-action');
      var handler = ACTIONS[action];
      if (!handler) return;
      event.preventDefault();
      closeStartMenu();
      closeMenubar();
      try {
        handler();
      } catch (e) {
        console.error('[读机术] 操作失败', e);
        showToast('操作失败', String(e && e.message ? e.message : e), true);
      }
    });

    document.addEventListener('pointerdown', function (event) {
      if (!event.target.closest('.app-menubar') && !event.target.closest('[role="menu"]')) {
        closeMenubar();
      }
      if (!event.target.closest('#start-menu') && !event.target.closest('#start-button')) {
        closeStartMenu();
      }
    });
  }

  var ACTIONS = {
    rescan: function () { runScan(false, {}); },
    'deep-scan': showDeepScanDialog,
    'show-report': showReportDialog,
    'export-json': exportJSON,
    'export-text': exportReportText,
    'copy-summary': function () { saveText(buildReportText(), '报告全文'); },
    'copy-hash': function () {
      if (!state.hash) { showToast('指纹尚未生成', '请等待扫描完成。', true); return; }
      saveText(state.hash.toUpperCase(), '机器指纹');
    },
    'copy-json': function () {
      if (!state.rendered || state.scanning) { showToast('扫描尚未完成', '请等待主机读取完成。', true); return; }
      saveText(U.safeJSON(buildExportObject(), 2), '完整 JSON');
    },
    'close-window': closeMain,
    'toggle-maximize': toggleMaximize,
    'toggle-fullscreen': toggleFullscreen,
    'tab-overview': function () { openMain(); selectTab('overview'); },
    'tab-security': function () { openMain(); selectTab('security'); },
    'tab-raw': function () { openMain(); selectTab('raw'); },
    help: showHelpDialog,
    about: showAboutDialog
  };

  function closeMenubar() {
    var active = document.activeElement;
    if (active && active.closest && active.closest('.app-menubar')) active.blur();
  }

  function bindGlobalEvents() {
    document.addEventListener('keydown', function (event) {
      if ((event.key === 'Enter' || event.key === ' ') &&
          document.activeElement &&
          document.activeElement.matches &&
          document.activeElement.matches('.app-menubar [data-action]')) {
        event.preventDefault();
        document.activeElement.click();
        return;
      }
      if (event.key === 'Escape') {
        if (state.dialogOpen) {
          closeDialog();
          event.preventDefault();
          return;
        }
        if (!dom.startMenu.hidden) {
          closeStartMenu();
          event.preventDefault();
          return;
        }
        closeMenubar();
      }
    });

    if (dom.splashSkip) dom.splashSkip.addEventListener('click', function () { hideBootOverlay(true); });
    if (dom.splashClose) dom.splashClose.addEventListener('click', function () { hideBootOverlay(true); });

    if (dom.trayNet) {
      dom.trayNet.addEventListener('click', function () {
        openMain('network');
      });
    }
    if (dom.trayClock) {
      dom.trayClock.addEventListener('click', function () {
        showToast('本机时间', new Date().toLocaleString('zh-CN') + ' · ' + state.currentStage);
      });
    }
    window.addEventListener('djt:egress', function () {
      state.guard = DJT.guard ? DJT.guard.snapshot() : state.guard;
      var blocked = state.guard ? state.guard.attempts.length : 0;
      if (blocked > state.lastBlocked) {
        state.lastBlocked = blocked;
        showToast('零外联守卫拦截了外部请求', '这不影响本地扫描，请查看安全自查页。', true);
      }
      updateGuardUI();
      updateStatusBar();
    });
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (!state.maximized) positionMainWindow();
      }, 80);
    });
    window.addEventListener('online', updateGuardUI);
    window.addEventListener('offline', updateGuardUI);
  }

  function bindWindowEvents() {
    if (!dom.win) return;
    $$('[data-minimize]', dom.win).forEach(function (btn) {
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        minimizeMain();
      });
    });
    $$('[data-maximize]', dom.win).forEach(function (btn) {
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        toggleMaximize();
      });
    });
    $$('[data-close]', dom.win).forEach(function (btn) {
      btn.addEventListener('click', function (event) {
        event.stopPropagation();
        closeMain();
      });
    });
    dom.titlebar.addEventListener('dblclick', function (event) {
      if (event.target.closest('button')) return;
      toggleMaximize();
    });
    dom.titlebar.addEventListener('pointerdown', function (event) {
      if (event.button !== 0 || event.target.closest('button')) return;
      if (state.maximized) return;
      var rect = dom.win.getBoundingClientRect();
      dragState = {
        startX: event.clientX,
        startY: event.clientY,
        left: rect.left,
        top: rect.top
      };
      dom.titlebar.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    dom.titlebar.addEventListener('pointermove', function (event) {
      if (!dragState) return;
      var dx = event.clientX - dragState.startX;
      var dy = event.clientY - dragState.startY;
      dom.win.style.left = Math.max(-40, dragState.left + dx) + 'px';
      dom.win.style.top = Math.max(0, dragState.top + dy) + 'px';
    });
    dom.titlebar.addEventListener('pointerup', function (event) {
      if (!dragState) return;
      dragState = null;
      try { dom.titlebar.releasePointerCapture(event.pointerId); } catch (e) { /* ignore */ }
    });
    dom.titlebar.addEventListener('pointercancel', function () {
      dragState = null;
    });
  }

  function bindStartMenu() {
    if (!dom.startButton) return;
    dom.startButton.addEventListener('click', function (event) {
      event.stopPropagation();
      if (dom.startMenu.hidden) {
        dom.startMenu.hidden = false;
        dom.startButton.classList.add('open');
        dom.startButton.setAttribute('aria-expanded', 'true');
        closeMenubar();
      } else {
        closeStartMenu();
      }
    });
    $$('[data-start]', dom.startMenu).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var action = btn.getAttribute('data-start');
        closeStartMenu();
        if (action === 'rescan') { openMain(); runScan(false, {}); }
        else if (action === 'report') showReportDialog();
        else if (action === 'security') { openMain('security'); }
        else if (action === 'help') showHelpDialog();
        else if (action === 'about') showAboutDialog();
        else if (action === 'shutdown') showShutdownDialog();
      });
    });
  }

  function closeStartMenu() {
    if (!dom.startMenu || dom.startMenu.hidden) return;
    dom.startMenu.hidden = true;
    if (dom.startButton) {
      dom.startButton.classList.remove('open');
      dom.startButton.setAttribute('aria-expanded', 'false');
    }
  }

  function bindDesktopIcons() {
    $$('.desktop-icon').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $$('.desktop-icon').forEach(function (other) { other.classList.remove('selected'); });
        btn.classList.add('selected');
        var target = btn.getAttribute('data-open');
        if (target === 'main') openMain();
        else if (target === 'system' || target === 'network' || target === 'security') {
          openMain(target);
        }
      });
    });
  }

  function bindScanControls() {
    // 使用事件委托处理 data-action，此处仅保留按钮的键盘可访问性。
    $$('[data-action="rescan"], [data-action="deep-scan"]').forEach(function (btn) {
      btn.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          // 让默认 click 处理，避免重复触发
        }
      });
    });
  }

  function startClock() {
    function tick() {
      if (!dom.trayClock) return;
      var d = new Date();
      dom.trayClock.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      dom.trayClock.title = d.toLocaleString('zh-CN');
      clockTimer = setTimeout(tick, 1000 - (Date.now() % 1000));
    }
    tick();
  }

  // ================================================================
  // 窗口管理
  // ================================================================
  function addTaskButton() {
    if (!dom.taskButtons || $('.task-btn', dom.taskButtons)) return;
    var btn = el('button', 'task-btn active');
    btn.type = 'button';
    btn.appendChild(icon('reader'));
    btn.appendChild(el('span', null, '读机术 - 机器信息自查'));
    btn.addEventListener('click', function () {
      if (state.closed) openMain();
      else if (state.minimized) restoreMain();
      else minimizeMain();
    });
    dom.taskButtons.appendChild(btn);
  }

  function removeTaskButton() {
    if (!dom.taskButtons) return;
    clear(dom.taskButtons);
  }

  function setTaskActive(active) {
    var btn = $('.task-btn', dom.taskButtons);
    if (btn) btn.classList.toggle('active', !!active);
  }

  function positionMainWindow() {
    if (!dom.win) return;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var taskbarEl = $('#taskbar');
    var tb = taskbarEl ? taskbarEl.offsetHeight : 30;
    var availH = vh - tb;
    if (vw < 760 || availH < 500) {
      if (!state.maximized) {
        state.maximized = true;
        dom.win.classList.add('maximized');
      }
      return;
    }
    var w = Math.min(1240, vw - 48);
    var h = Math.min(830, availH - 36);
    dom.win.style.width = w + 'px';
    dom.win.style.height = h + 'px';
    dom.win.style.left = Math.round((vw - w) / 2) + 'px';
    dom.win.style.top = Math.round((availH - h) / 2) + 'px';
  }

  function toggleMaximize() {
    if (!dom.win) return;
    state.maximized = !state.maximized;
    dom.win.classList.toggle('maximized', state.maximized);
    if (!state.maximized) {
      positionMainWindow();
    }
  }

  function minimizeMain() {
    if (!dom.win || state.closed) return;
    state.minimized = true;
    dom.win.classList.add('minimized');
    setTaskActive(false);
  }

  function restoreMain() {
    if (!dom.win) return;
    state.minimized = false;
    state.closed = false;
    dom.win.classList.remove('minimized', 'hidden-window');
    addTaskButton();
    setTaskActive(true);
  }

  function closeMain() {
    if (!dom.win) return;
    state.closed = true;
    state.minimized = false;
    dom.win.classList.add('hidden-window');
    dom.win.classList.remove('minimized');
    removeTaskButton();
    showToast('窗口已关闭', '扫描数据仍在当前页面内存中；双击桌面上的“读机术”图标可重新打开。');
  }

  function openMain(tab) {
    if (!dom.win) return;
    restoreMain();
    if (tab) selectTab(tab);
  }

  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () { /* ignore */ });
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function () {
          showToast('无法进入全屏', '浏览器拒绝了全屏请求。', true);
        });
      }
    } catch (e) {
      showToast('无法进入全屏', '浏览器不支持全屏 API。', true);
    }
  }

  // ================================================================
  // 状态与审计 UI
  // ================================================================
  function updateStatusBar() {
    if (!dom.statusMain) return;
    var guard = state.guard || (DJT.guard ? DJT.guard.snapshot() : null);
    if (state.scanning) {
      dom.statusMain.textContent = state.currentStage || '正在读取…';
    } else if (state.scanEndedAt) {
      dom.statusMain.textContent = '读取完成 · ' + U.formatTime(state.scanEndedAt);
    } else {
      dom.statusMain.textContent = '就绪';
    }
    var attempts = guard ? guard.attempts.length : 0;
    var external = guard ? guard.externalCount || 0 : 0;
    if (dom.statusEgress) {
      dom.statusEgress.textContent = '零外联：' + attempts + ' 请求';
      dom.statusEgress.classList.toggle('bad', attempts > 0 || external > 0);
      dom.statusEgress.classList.toggle('good', attempts === 0 && external === 0 && !!guard);
      dom.statusEgress.title = guard
        ? '网络拦截 ' + attempts + ' 次；外部资源 ' + external + ' 个；权限调用拦截 ' + guard.permissionAttempts.length + ' 次'
        : '零外联守卫';
    }
    if (dom.statusProgress) {
      if (state.scanning) {
        dom.statusProgress.textContent = state.scanProgressText || '读取中';
      } else {
        dom.statusProgress.textContent = countOkCollectors() + ' / ' + EXPECTED_COLLECTORS.length + ' 模块';
      }
    }
    if (dom.statusHash) {
      dom.statusHash.textContent = '指纹：' + (state.hashShort || '—');
      dom.statusHash.title = state.hash ? 'SHA-256: ' + state.hash : '机器指纹尚未生成';
    }
    if (dom.toolbarStage) {
      if (!state.scanning) {
        dom.toolbarStage.textContent = state.scanEndedAt
          ? (state.deep ? '深度读取完成 ' : '读取完成 ') + U.formatTime(state.scanEndedAt)
          : '准备中';
      }
    }
    if (dom.trayShield) {
      dom.trayShield.classList.toggle('alert', attempts > 0 || external > 0);
      dom.trayShield.title = guard
        ? '零外联守卫已启用；拦截 ' + attempts + ' 次网络调用、' + guard.permissionAttempts.length + ' 次授权调用'
        : '零外联守卫已启用';
    }
    if (dom.trayNet) {
      dom.trayNet.title = navigator.onLine ? '在线（仅用于显示，本程序不联网）' : '离线';
    }
    if (dom.sidebarEgress) {
      clear(dom.sidebarEgress);
      dom.sidebarEgress.appendChild(icon('shield'));
      var span = el('span', null,
        attempts === 0 && external === 0
          ? '零外联守卫：已启用，0 请求'
          : '零外联守卫：已拦截 ' + attempts + ' 次请求');
      dom.sidebarEgress.appendChild(span);
      dom.sidebarEgress.classList.toggle('alert', attempts > 0 || external > 0);
    }
  }

  function updateGuardUI() {
    if (DJT.guard) state.guard = DJT.guard.snapshot();
    updateStatusBar();
  }

  // ================================================================
  // 启动
  // ================================================================
  // 只读调试接口：方便本地验证和二次开发；不发起网络请求。
  window.DJT_APP = {
    getState: function () { return state; },
    buildReport: buildReportText,
    buildExport: buildExportObject
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
