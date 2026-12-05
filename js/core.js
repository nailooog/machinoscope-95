/*
 * 读机术 · 内核
 * ------------------------------------------------------------------
 * 提供公共工具、指纹散列、采集器注册表与界面页签定义。
 * 这里没有任何网络请求，也不依赖任何第三方库。
 */
(function () {
  'use strict';

  var DJT = (window.DJT = window.DJT || {});
  var U = {};

  // -----------------------------------------------------------------
  // 基础控制流
  // -----------------------------------------------------------------
  U.safe = function (fn, fallback) {
    try {
      return fn();
    } catch (e) {
      return fallback;
    }
  };

  U.safeAsync = async function (fn, fallback) {
    try {
      return await fn();
    } catch (e) {
      return fallback;
    }
  };

  U.delay = function (ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  };

  U.withTimeout = function (promise, ms, fallback) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) {
          done = true;
          resolve(fallback);
        }
      }, ms);
      Promise.resolve(promise).then(
        function (value) {
          if (!done) {
            done = true;
            clearTimeout(timer);
            resolve(value);
          }
        },
        function () {
          if (!done) {
            done = true;
            clearTimeout(timer);
            resolve(fallback);
          }
        }
      );
    });
  };

  // -----------------------------------------------------------------
  // 媒体查询 / CSS 能力
  // -----------------------------------------------------------------
  U.mquery = function (query) {
    try {
      return window.matchMedia(query).matches;
    } catch (e) {
      return null;
    }
  };

  U.mqueries = function (list) {
    var out = {};
    (list || []).forEach(function (q) {
      var v = U.mquery(q);
      if (v !== null) out[q] = v;
    });
    return out;
  };

  U.cssSupports = function (property, value) {
    try {
      return CSS.supports(property, value);
    } catch (e) {
      return null;
    }
  };

  U.cssSupportsText = function (text) {
    try {
      return CSS.supports(text);
    } catch (e) {
      return null;
    }
  };

  // -----------------------------------------------------------------
  // 格式化
  // -----------------------------------------------------------------
  U.formatNumber = function (n) {
    if (n === null || n === undefined || n === '' || isNaN(Number(n))) return '—';
    try {
      return Number(n).toLocaleString('en-US');
    } catch (e) {
      return String(n);
    }
  };

  U.formatBytes = function (bytes, digits) {
    var n = Number(bytes);
    if (!isFinite(n) || n < 0) return '—';
    var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    var i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    var d = digits === undefined ? (i === 0 ? 0 : 2) : digits;
    return (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString('en-US') + ' ' + units[i];
  };

  U.formatPercent = function (value, digits) {
    var n = Number(value);
    if (!isFinite(n)) return '—';
    var d = digits === undefined ? 1 : digits;
    return n.toFixed(d) + '%';
  };

  U.formatDuration = function (ms) {
    var n = Number(ms);
    if (!isFinite(n)) return '—';
    if (n < 1) return '<1 ms';
    if (n < 1000) return Math.round(n) + ' ms';
    if (n < 60000) return (Math.round(n / 100) / 10).toFixed(1) + ' s';
    return Math.floor(n / 60000) + ' 分 ' + Math.round((n % 60000) / 1000) + ' 秒';
  };

  U.formatTime = function (ts) {
    try {
      return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false });
    } catch (e) {
      return '—';
    }
  };

  U.formatDateTime = function (ts) {
    try {
      return new Date(ts).toLocaleString('zh-CN', { hour12: false });
    } catch (e) {
      return String(ts);
    }
  };

  U.iso = function (ts) {
    try {
      return new Date(ts === undefined ? Date.now() : ts).toISOString();
    } catch (e) {
      return '—';
    }
  };

  U.now = function () {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  };

  U.yn = function (value) {
    if (value === true) return '是';
    if (value === false) return '否';
    return '—';
  };

  U.list = function (value) {
    if (value === null || value === undefined) return [];
    return Array.isArray(value) ? value.slice() : [value];
  };

  U.unique = function (values) {
    var seen = Object.create(null);
    var out = [];
    (values || []).forEach(function (v) {
      var key = typeof v + ':' + String(v);
      if (!seen[key]) {
        seen[key] = true;
        out.push(v);
      }
    });
    return out;
  };

  U.sortStrings = function (values) {
    return (values || []).slice().sort(function (a, b) {
      return String(a).localeCompare(String(b));
    });
  };

  U.truncate = function (text, limit) {
    var s = String(text == null ? '' : text);
    var n = limit || 120;
    return s.length > n ? s.slice(0, n - 1) + '…' : s;
  };

  U.escapeHtml = function (text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  U.titleCase = function (text) {
    var s = String(text || '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  // -----------------------------------------------------------------
  // 权限（只查询状态，不申请权限）
  // -----------------------------------------------------------------
  U.permissionQuery = async function (name) {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return 'unsupported';
      var status = await navigator.permissions.query({ name: name });
      return status && status.state ? status.state : 'unknown';
    } catch (e) {
      return 'unsupported';
    }
  };

  U.PERMISSION_LABELS = {
    granted: '已授权',
    denied: '已拒绝',
    prompt: '未决定（会弹窗）',
    unsupported: '不支持/未暴露',
    unknown: '未知'
  };

  // -----------------------------------------------------------------
  // 指纹散列
  // -----------------------------------------------------------------
  U.fnv1a = function (text) {
    var h = 0x811c9dc5;
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  };

  U.sha256Hex = async function (text) {
    var s = String(text == null ? '' : text);
    try {
      if (window.crypto && crypto.subtle && window.TextEncoder) {
        var data = new TextEncoder().encode(s);
        var buf = await crypto.subtle.digest('SHA-256', data);
        var bytes = new Uint8Array(buf);
        var hex = '';
        for (var i = 0; i < bytes.length; i++) {
          hex += ('00' + bytes[i].toString(16)).slice(-2);
        }
        return hex;
      }
    } catch (e) { /* fall through */ }
    // 没有 SubtleCrypto 时退化为 8 轮 FNV-1a 拼接，仅用于界面展示
    var out = '';
    for (var r = 0; r < 8; r++) out += U.fnv1a(s + '#' + r);
    return out;
  };

  U.hashPreview = function (hash, groups) {
    if (!hash) return '—';
    var g = groups || 4;
    return hash.slice(0, g * 4).replace(/(.{4})/g, '$1 ').trim();
  };

  // -----------------------------------------------------------------
  // JSON 安全化（防止循环引用/函数/DOM 节点）
  // -----------------------------------------------------------------
  U.toPlain = function (value, depth, seen) {
    var d = depth === undefined ? 0 : depth;
    var s = seen || [];
    if (value === null || value === undefined) return value === undefined ? null : value;
    var t = typeof value;
    if (t === 'string' || t === 'number' || t === 'boolean') {
      if (t === 'number' && !isFinite(value)) return String(value);
      return value;
    }
    if (t === 'function' || t === 'symbol') return '[Function]';
    if (t === 'bigint') return value.toString() + 'n';
    if (d > 8) return '[MaxDepth]';
    if (s.indexOf(value) !== -1) return '[Circular]';
    s.push(value);
    var out;
    if (Array.isArray(value)) {
      out = value.map(function (v) { return U.toPlain(v, d + 1, s); });
    } else if (value instanceof Date) {
      out = value.toISOString();
    } else if (typeof Node !== 'undefined' && value instanceof Node) {
      out = '[DOM Node]';
    } else {
      out = {};
      Object.keys(value).forEach(function (key) {
        try {
          out[key] = U.toPlain(value[key], d + 1, s);
        } catch (e) {
          out[key] = '[Unreadable]';
        }
      });
    }
    s.pop();
    return out;
  };

  U.safeJSON = function (value, space) {
    try {
      return JSON.stringify(U.toPlain(value), null, space === undefined ? 2 : space);
    } catch (e) {
      return '{\n  "error": "无法序列化数据"\n}';
    }
  };

  U.jsonSize = function (value) {
    return U.formatBytes(new Blob([U.safeJSON(value)]).size);
  };

  // -----------------------------------------------------------------
  // 行/组构造辅助
  // -----------------------------------------------------------------
  U.row = function (label, value, opts) {
    var row = { label: label, value: value };
    if (opts) {
      Object.keys(opts).forEach(function (k) { row[k] = opts[k]; });
    }
    return row;
  };

  U.group = function (title, rows, opts) {
    var g = { title: title, rows: rows || [] };
    if (opts) {
      Object.keys(opts).forEach(function (k) { g[k] = opts[k]; });
    }
    return g;
  };

  U.badge = function (text, tone) {
    return { text: text, tone: tone || 'info' };
  };

  U.finding = function (id, severity, title, detail, advice) {
    return {
      id: id,
      severity: severity || 'info',
      title: title || '',
      detail: detail || '',
      advice: advice || ''
    };
  };

  // -----------------------------------------------------------------
  // 地址分类
  // -----------------------------------------------------------------
  U.isLocalUrl = function (raw) {
    try {
      if (!raw) return true;
      var s = String(raw);
      if (/^(data|blob):/i.test(s)) return true;
      var u = new URL(s, location.href);
      if (u.protocol === 'file:' || u.protocol === 'about:') return true;
      if (location.protocol === 'file:') return false;
      return u.origin === location.origin;
    } catch (e) {
      return false;
    }
  };

  // -----------------------------------------------------------------
  // 注册表与页签
  // -----------------------------------------------------------------
  DJT.VERSION = '1.2.2';
  DJT.CODENAME = 'MachineReader';
  DJT.BUILD = '2026-12-05';
  DJT.util = U;
  DJT.collectors = [];
  DJT.state = {
    scanning: false,
    deep: false,
    results: {},
    errors: [],
    scanStartedAt: 0,
    scanEndedAt: 0,
    hash: '',
    hashShort: '',
    hashSignals: {}
  };

  DJT.TABS = [
    {
      id: 'overview', title: '概览', icon: 'home', section: 'machine',
      desc: '机器画像、可识别度与关键发现',
      kicker: 'DASHBOARD'
    },
    {
      id: 'system', title: '系统与浏览器', icon: 'computer', section: 'machine',
      desc: '操作系统、浏览器内核、语言与区域设置',
      kicker: 'SYSTEM'
    },
    {
      id: 'display', title: '显示与图形', icon: 'display', section: 'machine',
      desc: '屏幕、窗口、GPU 与图形栈',
      kicker: 'DISPLAY / GPU'
    },
    {
      id: 'hardware', title: '硬件与媒体', icon: 'chip', section: 'machine',
      desc: 'CPU、内存、存储、电池与音视频外设',
      kicker: 'HARDWARE'
    },
    {
      id: 'network', title: '网络与连接', icon: 'network', section: 'machine',
      desc: '连接类型、WebRTC 本机候选与存储配额',
      kicker: 'NETWORK'
    },
    {
      id: 'fingerprint', title: '浏览器指纹', icon: 'fingerprint', section: 'machine',
      desc: '稳定信号指纹：Canvas / WebGL / 音频 / 字体',
      kicker: 'FINGERPRINT'
    },
    {
      id: 'capability', title: '能力探测', icon: 'capability', section: 'machine',
      desc: 'Web API、CSS、WebAssembly 与引擎特性矩阵',
      kicker: 'CAPABILITIES'
    },
    {
      id: 'security', title: '安全自查', icon: 'shield', section: 'safety',
      desc: '暴露面、零外联审计与加固建议',
      kicker: 'SECURITY'
    },
    {
      id: 'raw', title: '原始数据', icon: 'raw', section: 'data',
      desc: '完整 JSON 数据与指纹散列详情',
      kicker: 'RAW DATA'
    }
  ];

  DJT.getTab = function (id) {
    for (var i = 0; i < DJT.TABS.length; i++) {
      if (DJT.TABS[i].id === id) return DJT.TABS[i];
    }
    return null;
  };

  DJT.registerCollector = function (definition) {
    if (!definition || !definition.id) throw new Error('collector 缺少 id');
    if (typeof definition.run !== 'function') throw new Error('collector ' + definition.id + ' 缺少 run()');
    if (!DJT.getTab(definition.tab)) throw new Error('collector ' + definition.id + ' 的 tab 不存在: ' + definition.tab);
    for (var i = 0; i < DJT.collectors.length; i++) {
      if (DJT.collectors[i].id === definition.id) throw new Error('collector id 重复: ' + definition.id);
    }
    if (!definition.order) definition.order = 100;
    if (!definition.title) definition.title = definition.id;
    if (!definition.icon) definition.icon = 'dot';
    DJT.collectors.push(definition);
  };

  DJT.collectorsForTab = function (tabId) {
    return DJT.collectors
      .filter(function (c) { return c.tab === tabId; })
      .sort(function (a, b) { return a.order - b.order; });
  };
})();
