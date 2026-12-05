/*
 * 读机术 · 网络与连接
 * ------------------------------------------------------------------
 * 被动、无外联的网络信息采集：
 *   - 连接状态（navigator.onLine / connection.*）；
 *   - WebRTC 本机 ICE 候选与音视频编解码能力（空 iceServers，仅本机）；
 *   - 隔离与上下文（跨源隔离、安全上下文、iframe/opener、referrer）；
 *   - 存储与服务存在性（Service Worker、Cache、IndexedDB 等，只检测不写入）；
 *   - 页面加载资源与零外联审计摘要（全部来自 guard 的拦截记录）。
 *
 * 安全边界：
 *   - 不发起任何网络请求，不访问 STUN/TURN；创建 RTCPeerConnection 时
 *     iceServers 为空，guard 会再次强制清空；
 *   - 不通过图片/请求探测公网 IP、ISP、DNS、地理位置，因此这些项明确
 *     显示“未获取（需要外部服务，本程序禁止）”；
 *   - 不扫描候选地址与端口，不访问任何候选地址；
 *   - 不申请任何权限、不读取 Cookie 值、不写入任何存储。
 */
(function () {
  'use strict';

  var U = DJT.util;

  var RTC_TIMEOUT_MS = 2000;
  var SW_TIMEOUT_MS = 1200;

  // =================================================================
  // 基础辅助
  // =================================================================
  function txt(value) {
    try {
      return value === null || value === undefined ? '' : String(value);
    } catch (e) {
      return '';
    }
  }

  function has(value) {
    return value !== null && value !== undefined && value !== '' && value !== 'unknown';
  }

  function show(value) {
    return has(value) ? txt(value) : '未暴露';
  }

  function boolLabel(value) {
    if (value === true) return '是';
    if (value === false) return '否';
    return '未知';
  }

  function safeGet(obj, key) {
    try {
      return obj ? obj[key] : undefined;
    } catch (e) {
      return undefined;
    }
  }

  function progress(ctx, text) {
    try {
      if (ctx && typeof ctx.progress === 'function') ctx.progress(text);
    } catch (e) { /* ignore */ }
  }

  function typeOfGlobal(name) {
    try {
      return typeof window[name];
    } catch (e) {
      return 'undefined';
    }
  }

  function typeOfNavigator(name) {
    try {
      return typeof navigator[name];
    } catch (e) {
      return 'undefined';
    }
  }

  // =================================================================
  // 连接状态
  // =================================================================
  function getConnection() {
    try {
      var nav = typeof navigator !== 'undefined' ? navigator : null;
      if (!nav) return null;
      return safeGet(nav, 'connection') || safeGet(nav, 'mozConnection') || safeGet(nav, 'webkitConnection') || null;
    } catch (e) {
      return null;
    }
  }

  function collectConnection() {
    var rest = {
      online: null,
      api: false,
      type: null,
      effectiveType: null,
      rtt: null,
      downlink: null,
      downlinkMax: null,
      saveData: null,
      events: false
    };
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
        rest.online = navigator.onLine;
      }
    } catch (e) { /* ignore */ }
    var conn = getConnection();
    if (!conn) return rest;
    rest.api = true;
    try {
      var type = safeGet(conn, 'type');
      if (has(type)) rest.type = txt(type);
      var effectiveType = safeGet(conn, 'effectiveType');
      if (has(effectiveType)) rest.effectiveType = txt(effectiveType);
      var rtt = safeGet(conn, 'rtt');
      if (typeof rtt === 'number' && isFinite(rtt)) rest.rtt = rtt;
      var downlink = safeGet(conn, 'downlink');
      if (typeof downlink === 'number' && isFinite(downlink)) rest.downlink = downlink;
      var downlinkMax = safeGet(conn, 'downlinkMax');
      if (typeof downlinkMax === 'number' && isFinite(downlinkMax)) rest.downlinkMax = downlinkMax;
      var saveData = safeGet(conn, 'saveData');
      if (typeof saveData === 'boolean') rest.saveData = saveData;
      rest.events = typeof safeGet(conn, 'addEventListener') === 'function';
    } catch (e) { /* ignore */ }
    return rest;
  }

  function inferNetwork(conn) {
    var type = txt(conn.type).toLowerCase();
    var effectiveType = txt(conn.effectiveType).toLowerCase();
    var kind = '无法判断（连接类型未暴露）';
    var byType = {
      wifi: 'Wi-Fi（无线局域网）',
      cellular: '蜂窝网络（移动数据）',
      ethernet: '以太网',
      bluetooth: '蓝牙共享网络',
      wimax: 'WiMAX（少见）',
      none: '无网络连接',
      other: '其他/未知连接'
    };
    if (byType[type]) {
      kind = byType[type];
    } else if (effectiveType === 'slow-2g') {
      kind = '推测为极低速蜂窝网络（slow-2G 档）';
    } else if (effectiveType === '2g') {
      kind = '推测为蜂窝网络（2G 档）';
    } else if (effectiveType === '3g') {
      kind = '推测为蜂窝网络/限速网络（3G 档）';
    } else if (effectiveType === '4g') {
      kind = '推测为较快网络（4G 档或以上，无法区分 Wi-Fi 与宽带）';
    }
    if (conn.online === false) kind = '当前报告为离线';

    var metered = '无法判断';
    if (type === 'cellular') metered = '很可能是计费网络（移动数据）';
    else if (type === 'wifi' || type === 'ethernet') metered = '无法判断（Wi-Fi 也可能计费，例如手机热点）';
    else if (type === 'none') metered = '无网络连接';
    else if (conn.saveData === true) metered = '未知；系统已开启省流量模式，通常与计费网络相关';

    return {
      kind: kind,
      metered: metered,
      saveData: conn.saveData === true ? '已开启' : (conn.saveData === false ? '已关闭' : '未暴露'),
      online: conn.online === true ? '在线' : (conn.online === false ? '离线' : '未暴露')
    };
  }

  // =================================================================
  // WebRTC：地址分类与候选解析
  // =================================================================
  function emptyRTC() {
    return {
      supported: false,
      error: null,
      reason: '',
      gatheringState: '',
      candidates: [],
      counts: { total: 0, udp: 0, tcp: 0, host: 0, srflx: 0, relay: 0, prflx: 0, other: 0 },
      mdns: false,
      privateAddresses: [],
      publicAddressSeen: false,
      sdpSummary: ''
    };
  }

  function classifyAddress(rawAddress) {
    var address = txt(rawAddress).toLowerCase();
    var info = {
      kind: '未知',
      label: '未知地址',
      mdns: false,
      private: false,
      loopback: false,
      ipv6: false,
      public: false
    };
    if (!address) return info;
    if (/\.local$/.test(address)) {
      info.kind = 'mDNS';
      info.label = 'mDNS（.local）';
      info.mdns = true;
      return info;
    }
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) {
      if (/^127\./.test(address)) {
        info.kind = 'IPv4 回环';
        info.label = address + '（IPv4 回环）';
        info.loopback = true;
        info.private = true;
      } else if (/^10\./.test(address) || /^192\.168\./.test(address) || /^172\.(?:1[6-9]|2\d|3[01])\./.test(address)) {
        info.kind = 'IPv4 私有';
        info.label = address + '（IPv4 私有）';
        info.private = true;
      } else if (/^169\.254\./.test(address)) {
        info.kind = 'IPv4 链路本地';
        info.label = address + '（IPv4 链路本地）';
        info.private = true;
      } else if (/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address)) {
        info.kind = 'IPv4 运营商级 NAT';
        info.label = address + '（IPv4 CGNAT）';
        info.private = true;
      } else {
        info.kind = 'IPv4 公网';
        info.label = '公网 IPv4（已隐去）';
        info.public = true;
      }
      return info;
    }
    if (address.indexOf(':') !== -1) {
      info.ipv6 = true;
      if (address === '::1' || address === '0:0:0:0:0:0:0:1') {
        info.kind = 'IPv6 回环';
        info.label = 'IPv6 回环地址';
        info.loopback = true;
        info.private = true;
      } else if (/^fe[89ab]/.test(address)) {
        info.kind = 'IPv6 链路本地';
        info.label = address + '（IPv6 链路本地）';
        info.private = true;
      } else if (/^f[cd]/.test(address)) {
        info.kind = 'IPv6 私有（ULA）';
        info.label = address + '（IPv6 ULA）';
        info.private = true;
      } else if (/^::ffff:/i.test(address) && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(address.split(':').pop())) {
        var embedded = classifyAddress(address.split(':').pop());
        info.kind = 'IPv6 内嵌 ' + embedded.kind;
        info.label = embedded.label;
        info.private = embedded.private;
        info.loopback = embedded.loopback;
        info.public = embedded.public;
      } else {
        info.kind = 'IPv6 公网';
        info.label = '公网 IPv6（已隐去）';
        info.public = true;
      }
      return info;
    }
    return info;
  }

  function parseCandidateLine(line) {
    try {
      var clean = txt(line).trim();
      clean = clean.replace(/^a=/, '');
      if (clean.indexOf('candidate:') !== 0) return null;
      var parts = clean.split(/\s+/);
      if (parts.length < 8) return null;
      if (parts[6] !== 'typ') return null;
      var extra = {};
      for (var i = 8; i + 1 < parts.length; i += 2) {
        extra[parts[i]] = parts[i + 1];
      }
      var addressInfo = classifyAddress(parts[4]);
      return {
        foundation: parts[0].slice('candidate:'.length),
        component: parts[1],
        transport: txt(parts[2]).toLowerCase(),
        priority: parts[3],
        port: parts[5],
        type: txt(parts[7]).toLowerCase(),
        addressKind: addressInfo.kind,
        addressLabel: addressInfo.label,
        mdns: addressInfo.mdns,
        privateAddress: addressInfo.private,
        publicAddress: addressInfo.public,
        ipv6: addressInfo.ipv6,
        networkCost: has(extra['network-cost']) ? txt(extra['network-cost']) : null,
        networkId: has(extra['network-id']) ? txt(extra['network-id']) : null,
        generation: has(extra.generation) ? txt(extra.generation) : null
      };
    } catch (e) {
      return null;
    }
  }

  function analyzeSdp(rtc, sdp) {
    var lines = txt(sdp).split(/\r?\n/);
    var candidates = [];
    lines.forEach(function (line) {
      if (line.indexOf('a=candidate:') !== 0) return;
      var parsed = parseCandidateLine(line);
      if (parsed) candidates.push(parsed);
    });
    rtc.candidates = candidates;
    rtc.counts = { total: candidates.length, udp: 0, tcp: 0, host: 0, srflx: 0, relay: 0, prflx: 0, other: 0 };
    rtc.mdns = false;
    rtc.privateAddresses = [];
    rtc.publicAddressSeen = false;
    var seenAddresses = {};
    candidates.forEach(function (candidate) {
      if (candidate.transport === 'udp') rtc.counts.udp++;
      else if (candidate.transport === 'tcp') rtc.counts.tcp++;
      if (candidate.type === 'host' || candidate.type === 'srflx' || candidate.type === 'relay' || candidate.type === 'prflx') {
        rtc.counts[candidate.type]++;
      } else {
        rtc.counts.other++;
      }
      if (candidate.mdns) rtc.mdns = true;
      if (candidate.publicAddress) rtc.publicAddressSeen = true;
      if (candidate.privateAddress && !candidate.mdns && !seenAddresses[candidate.addressLabel]) {
        seenAddresses[candidate.addressLabel] = true;
        rtc.privateAddresses.push(candidate.addressLabel);
      }
    });
    rtc.counts.total = candidates.length;
  }

  function buildSdpSummary(sdp) {
    var lines = txt(sdp).split(/\r?\n/);
    var picked = [];
    for (var i = 0; i < lines.length && picked.length < 20; i++) {
      if (lines[i].indexOf('a=candidate:') !== 0) continue;
      var line = lines[i];
      picked.push(line.length > 180 ? line.slice(0, 179) + '…' : line);
    }
    if (!picked.length) return '未收集到 ICE 候选（浏览器可能限制本地候选，或等待超时）。';
    return picked.join('\n');
  }

  function collectRTC() {
    return new Promise(function (resolve) {
      var result = emptyRTC();
      var PC = safeGet(window, 'RTCPeerConnection');
      if (typeof PC !== 'function') {
        result.error = '浏览器未暴露 RTCPeerConnection';
        resolve(result);
        return;
      }
      result.supported = true;
      var pc = null;
      var settled = false;
      var timer = null;

      function finish(reason) {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        result.reason = reason;
        var sdp = '';
        try {
          if (pc && pc.localDescription) sdp = txt(pc.localDescription.sdp);
        } catch (e) { /* ignore */ }
        try {
          if (pc && pc.iceGatheringState) result.gatheringState = txt(pc.iceGatheringState);
        } catch (e) { /* ignore */ }
        try {
          if (pc && typeof pc.close === 'function') pc.close();
        } catch (e) { /* ignore */ }
        pc = null;
        analyzeSdp(result, sdp);
        result.sdpSummary = buildSdpSummary(sdp);
        resolve(result);
      }

      try {
        pc = new PC({ iceServers: [] });
      } catch (e) {
        result.supported = false;
        result.error = '创建 RTCPeerConnection 失败：' + U.truncate(txt(e && e.message ? e.message : e), 120);
        resolve(result);
        return;
      }

      timer = setTimeout(function () { finish('timeout'); }, RTC_TIMEOUT_MS);

      try {
        pc.onicecandidate = function (event) {
          try {
            if (!event || !event.candidate) finish('ice-candidate-null');
          } catch (e) {
            finish('ice-candidate-error');
          }
        };
        pc.onicegatheringstatechange = function () {
          try {
            if (pc && pc.iceGatheringState === 'complete') finish('gathering-complete');
          } catch (e) { /* ignore */ }
        };
        pc.createDataChannel('djt-local-probe');
        pc.createOffer()
          .then(function (offer) { return pc && pc.setLocalDescription(offer); })
          .then(function () {
            if (settled) return;
            try {
              if (pc && pc.iceGatheringState === 'complete') finish('immediate-complete');
            } catch (e) { /* ignore */ }
          })
          .catch(function (error) {
            finish('offer-failed：' + U.truncate(txt(error && error.message ? error.message : error), 100));
          });
      } catch (e) {
        finish('exception：' + U.truncate(txt(e && e.message ? e.message : e), 100));
      }
    });
  }

  // =================================================================
  // WebRTC 编解码能力（不请求权限、不建立媒体连接）
  // =================================================================
  function emptyCodecs() {
    return { supported: false, audio: [], video: [], error: null };
  }

  function collectCodecs() {
    var out = emptyCodecs();
    var Sender = safeGet(window, 'RTCRtpSender');
    if (!Sender || typeof Sender.getCapabilities !== 'function') {
      out.error = 'RTCRtpSender.getCapabilities 不可用';
      return out;
    }
    ['audio', 'video'].forEach(function (kind) {
      try {
        var capabilities = Sender.getCapabilities(kind);
        var list = capabilities && Array.isArray(capabilities.codecs) ? capabilities.codecs : [];
        out[kind] = list.map(function (codec) {
          return {
            mimeType: txt(codec && codec.mimeType),
            clockRate: codec && typeof codec.clockRate === 'number' ? codec.clockRate : 0,
            channels: codec && typeof codec.channels === 'number' ? codec.channels : 0,
            sdpFmtpLine: U.truncate(txt(codec && codec.sdpFmtpLine), 120)
          };
        });
        out.supported = out.supported || out[kind].length > 0;
      } catch (e) {
        out[kind] = [];
      }
    });
    return out;
  }

  function shortenCodecName(mimeType) {
    var value = txt(mimeType);
    var slash = value.indexOf('/');
    return slash >= 0 ? value.slice(slash + 1) : value;
  }

  function codecNameList(codecs, kind) {
    var names = (codecs && codecs[kind] ? codecs[kind] : []).map(function (codec) {
      return shortenCodecName(codec.mimeType);
    });
    return U.unique(names).filter(Boolean);
  }

  function codecMatrixRows(codecs) {
    var rows = [];
    ['audio', 'video'].forEach(function (kind) {
      var label = kind === 'audio' ? '音频' : '视频';
      var list = codecs && codecs[kind] ? codecs[kind] : [];
      list.forEach(function (codec) {
        rows.push([
          label,
          shortenCodecName(codec.mimeType) || '—',
          codec.clockRate ? codec.clockRate + ' Hz' : '—',
          codec.channels ? String(codec.channels) : '—',
          codec.sdpFmtpLine ? U.truncate(codec.sdpFmtpLine, 70) : '—'
        ]);
      });
    });
    if (!rows.length) {
      rows.push(['—', '未获取到编解码器', '—', '—', 'RTCRtpSender 不可用，或浏览器未暴露能力列表']);
    }
    return rows;
  }

  function codecSignalString(codecs) {
    var parts = [];
    ['audio', 'video'].forEach(function (kind) {
      var list = codecs && codecs[kind] ? codecs[kind].slice() : [];
      list.sort(function (a, b) {
        return txt(a.mimeType).localeCompare(txt(b.mimeType)) || (a.clockRate || 0) - (b.clockRate || 0);
      });
      list.forEach(function (codec) {
        parts.push([kind, codec.mimeType, codec.clockRate, codec.channels, codec.sdpFmtpLine].join(':'));
      });
    });
    return parts.join('|') || 'none';
  }

  // =================================================================
  // 隔离与上下文
  // =================================================================
  function collectContext() {
    var out = {
      crossOriginIsolated: null,
      isSecureContext: null,
      protocol: null,
      origin: null,
      referrer: null,
      frameCount: null,
      topLevel: null,
      embedded: null,
      opener: null
    };
    try {
      if (typeof window.crossOriginIsolated === 'boolean') out.crossOriginIsolated = window.crossOriginIsolated;
    } catch (e) { /* ignore */ }
    try {
      if (typeof window.isSecureContext === 'boolean') out.isSecureContext = window.isSecureContext;
    } catch (e) { /* ignore */ }
    try {
      if (typeof location !== 'undefined') {
        out.protocol = txt(location.protocol);
        out.origin = txt(location.origin);
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof document !== 'undefined') {
        var referrer = txt(document.referrer);
        out.referrer = referrer ? U.truncate(referrer, 160) : '';
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof window.length === 'number') out.frameCount = window.length;
    } catch (e) { /* ignore */ }
    try {
      var topLevel = window.top === window;
      out.topLevel = topLevel;
      out.embedded = !topLevel;
    } catch (e) { /* ignore */ }
    try {
      out.opener = window.opener === null ? null : true;
    } catch (e) { /* ignore */ }
    return out;
  }

  // =================================================================
  // Service Worker / 存储 / 网络 API 能力
  // =================================================================
  function collectServiceWorkers() {
    return U.safeAsync(async function () {
      var out = {
        supported: false,
        controller: null,
        registrations: [],
        count: 0,
        error: null
      };
      var sw = null;
      try {
        sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : null;
      } catch (e) { /* ignore */ }
      if (!sw) return out;
      out.supported = true;
      try {
        out.controller = sw.controller ? true : false;
      } catch (e) { /* ignore */ }
      try {
        if (typeof sw.getRegistrations === 'function') {
          var registrations = await U.withTimeout(sw.getRegistrations(), SW_TIMEOUT_MS, null);
          if (!registrations) {
            out.error = 'getRegistrations 超时或失败';
          } else {
            out.count = registrations.length;
            out.registrations = registrations.slice(0, 5).map(function (registration) {
              var scope = '';
              try {
                scope = registration && registration.scope ? U.truncate(txt(registration.scope), 100) : '';
              } catch (e) { /* ignore */ }
              return {
                scope: scope,
                active: !!(registration && registration.active),
                waiting: !!(registration && registration.waiting),
                installing: !!(registration && registration.installing)
              };
            });
          }
        } else {
          out.error = 'getRegistrations 不可用';
        }
      } catch (e) {
        out.error = 'Service Worker 状态查询失败';
      }
      return out;
    }, {
      supported: false,
      controller: null,
      registrations: [],
      count: 0,
      error: 'Service Worker 查询失败'
    });
  }

  function countCookies() {
    // 为遵守“不读取 Cookie”原则，本程序不访问 document.cookie。
    return null;
  }

  function collectStorageAndServices() {
    var out = {
      cookieEnabled: null,
      cookieCount: null,
      caches: false,
      indexedDB: false,
      idbDatabasesApi: false,
      localStorage: false,
      sessionStorage: false,
      storageManager: false,
      storagePersistedApi: false,
      storageEstimateApi: false
    };
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.cookieEnabled === 'boolean') {
        out.cookieEnabled = navigator.cookieEnabled;
      }
    } catch (e) { /* ignore */ }
    out.cookieCount = countCookies();
    try { out.caches = typeof caches !== 'undefined'; } catch (e) { /* ignore */ }
    try { out.indexedDB = typeof indexedDB !== 'undefined'; } catch (e) { /* ignore */ }
    try {
      out.idbDatabasesApi = typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function';
    } catch (e) { /* ignore */ }
    try { out.localStorage = typeof localStorage !== 'undefined'; } catch (e) { /* ignore */ }
    try { out.sessionStorage = typeof sessionStorage !== 'undefined'; } catch (e) { /* ignore */ }
    try {
      var storage = typeof navigator !== 'undefined' ? navigator.storage : null;
      out.storageManager = !!storage;
      out.storagePersistedApi = !!(storage && typeof storage.persisted === 'function');
      out.storageEstimateApi = !!(storage && typeof storage.estimate === 'function');
    } catch (e) { /* ignore */ }
    return out;
  }

  function detectCapabilities() {
    function isFunctionType(type) {
      return type === 'function';
    }
    var checks = [
      ['Fetch API', typeOfGlobal('fetch'), 'guard 已拦截；本程序不调用'],
      ['XMLHttpRequest', typeOfGlobal('XMLHttpRequest'), 'guard 已拦截 open；本程序不调用'],
      ['WebSocket', typeOfGlobal('WebSocket'), 'guard 已替换为拦截器；本程序不调用'],
      ['EventSource', typeOfGlobal('EventSource'), 'guard 已替换为拦截器；本程序不调用'],
      ['WebTransport', typeOfGlobal('WebTransport'), '存在；guard 未覆盖，但本程序代码中没有调用'],
      ['WebRTC（RTCPeerConnection）', typeOfGlobal('RTCPeerConnection'), '仅用空 iceServers 收集本机候选'],
      ['RTCDataChannel', typeOfGlobal('RTCDataChannel'), '仅用于触发本机候选收集'],
      ['navigator.sendBeacon', typeOfNavigator('sendBeacon'), 'guard 已包装为拒绝并记录；本程序不调用'],
      ['Service Worker', typeOfNavigator('serviceWorker'), 'guard 已拦截 register；本程序不注册'],
      ['Shared Worker', typeOfGlobal('SharedWorker'), '本程序不创建'],
      ['BroadcastChannel', typeOfGlobal('BroadcastChannel'), '本程序不使用'],
      ['Connection API', getConnection() ? 'object' : 'undefined', '只读取字段，不监听网络事件']
    ];
    return checks.map(function (item) {
      var available = isFunctionType(item[1]) || item[1] === 'object';
      return {
        api: item[0],
        available: available,
        note: available ? item[2] : '当前浏览器未暴露'
      };
    });
  }

  // =================================================================
  // 零外联审计（全部来自 guard 记录，本采集器不制造请求）
  // =================================================================
  function displayResourceName(name) {
    var raw = txt(name);
    try {
      if (/^file:/i.test(raw)) {
        var part = raw.split('/').pop() || raw;
        try { part = decodeURIComponent(part); } catch (e) { /* keep */ }
        return part;
      }
      if (location.protocol !== 'file:' && raw.indexOf(location.origin) === 0) {
        var u = new URL(raw);
        return u.pathname.split('/').pop() || u.pathname;
      }
    } catch (e) { /* keep raw */ }
    return raw;
  }

  function sanitizeLocalResources(items) {
    return (items || []).map(function (item) {
      if (!item || item.local === false) return item;
      var copy = {};
      Object.keys(item).forEach(function (key) { copy[key] = item[key]; });
      copy.name = displayResourceName(item.name);
      return copy;
    });
  }

  function guardSnapshot(ctx) {
    var snapshot = null;
    // 优先取 guard 的最新快照，确保能记录到本次扫描期间的新增拦截；失败再退回 ctx.guard。
    try {
      if (DJT.guard && typeof DJT.guard.snapshot === 'function') snapshot = DJT.guard.snapshot();
    } catch (e) { /* ignore */ }
    if (!snapshot && ctx && ctx.guard && typeof ctx.guard === 'object') snapshot = ctx.guard;
    if (!snapshot) snapshot = {};
    var attempts = Array.isArray(snapshot.attempts) ? snapshot.attempts : [];
    var permissionAttempts = Array.isArray(snapshot.permissionAttempts) ? snapshot.permissionAttempts : [];
    var rawResources = Array.isArray(snapshot.resources) ? snapshot.resources : [];
    var resources = sanitizeLocalResources(rawResources);
    var externalResources = Array.isArray(snapshot.externalResources) ? snapshot.externalResources : rawResources.filter(function (item) {
      return item && item.local === false;
    });
    var violations = Array.isArray(snapshot.violations) ? snapshot.violations : [];
    var counts = {};
    attempts.forEach(function (item) {
      var kind = txt(item && item.kind) || 'unknown';
      counts[kind] = (counts[kind] || 0) + 1;
    });
    return {
      attempts: attempts,
      permissionAttempts: permissionAttempts,
      resources: resources,
      externalResources: externalResources,
      violations: violations,
      counts: counts,
      iceStripped: Number(snapshot.iceStripped) || 0,
      installedAt: snapshot.installedAt || null
    };
  }

  function auditDetailRows(audit) {
    var rows = [];
    var kinds = Object.keys(audit.counts || {});
    if (kinds.length) {
      rows.push(U.row('拦截明细', kinds.map(function (kind) {
        return kind + ' × ' + audit.counts[kind];
      }), { mono: true }));
    }
    if (audit.permissionAttempts.length) {
      rows.push(U.row('权限调用明细', audit.permissionAttempts.slice(0, 8).map(function (item) {
        return U.truncate(txt(item && item.detail ? item.detail : item && item.kind), 90);
      })));
    }
    if (audit.externalResources.length) {
      rows.push(U.row('外部资源明细', audit.externalResources.slice(0, 8).map(function (item) {
        return U.truncate(txt(item && item.name), 100);
      }), { badge: U.badge('发现外联', 'danger') }));
    }
    return rows;
  }

  // =================================================================
  // findings
  // =================================================================
  function buildFindings(data) {
    var findings = [];
    var rtc = data.rtc;
    var audit = data.audit;

    if (audit.externalResources.length > 0) {
      findings.push(U.finding(
        'network.external-resources',
        'high',
        '页面加载了外部网络资源',
        '资源时间线中出现了 ' + audit.externalResources.length + ' 个非同源资源，说明页面仍在向外发起连接。',
        '确认页面只使用本地文件；导出 JSON 审计面板可查看明细。'
      ));
    }
    if (audit.attempts.length > 0) {
      findings.push(U.finding(
        'network.egress-attempt',
        'medium',
        '检测到被拦截的网络请求尝试',
        '零外联守卫拦截了 ' + audit.attempts.length + ' 次出站请求尝试；虽然全部被拒绝，但说明有代码在尝试联网。',
        '检查页面脚本来源与第三方依赖；保持严格 CSP 与零外联守卫。'
      ));
    }
    if (audit.violations.length > 0) {
      findings.push(U.finding(
        'network.csp-violation',
        'medium',
        '检测到 CSP 违规',
        '共有 ' + audit.violations.length + ' 次内容安全策略违规被记录，可能存在被注入或误配的资源。',
        '检查页面 CSP 配置与资源清单。'
      ));
    }
    if (rtc.supported) {
      if (rtc.counts.total > 0 && !rtc.mdns) {
        findings.push(U.finding(
          'network.rtc-local-candidates',
          'medium',
          'WebRTC 未使用 mDNS，暴露本机网络地址',
          '在空 iceServers 配置下仍收集到 ' + rtc.counts.total + ' 个本机候选，且未见 .local 混淆，站点无需授权即可读到本机私有地址。',
          '在浏览器设置中限制 WebRTC 本机候选暴露，或使用支持 mDNS 混淆的浏览器/抗指纹配置。'
        ));
      } else if (rtc.counts.total > 0 && rtc.mdns) {
        findings.push(U.finding(
          'network.rtc-local-candidates',
          'low',
          'WebRTC 仍可枚举本机候选（已用 mDNS 混淆）',
          '收集到 ' + rtc.counts.total + ' 个本机候选，私有地址被 .local mDNS 名称替代；但候选数量、协议与网络接口数量仍是可区分信号。',
          '如无视频会议需求，可在浏览器中关闭 WebRTC 或限制本机候选。'
        ));
      } else {
        findings.push(U.finding(
          'network.rtc-enabled',
          'info',
          'WebRTC 已启用但未收集到本机候选',
          '浏览器暴露 RTCPeerConnection；本次空配置采集未产生候选，可能被浏览器策略限制或环境无可用网络接口。',
          '无需处理；仅说明 WebRTC 能力存在。'
        ));
      }
    }
    if (data.sw && data.sw.count > 0) {
      findings.push(U.finding(
        'network.service-worker',
        'low',
        '本站已注册 Service Worker',
        '当前源存在 ' + data.sw.count + ' 个 Service Worker 注册，站点可拦截/缓存请求并在后台运行脚本，持久性高于普通页面。',
        '非必要站点可清理站点数据；开发时避免遗留调试用 Service Worker。'
      ));
    }
    if (data.capabilities && data.capabilities.length) {
      var readable = data.connection.online !== null || data.connection.api || data.context.embedded !== null;
      if (readable) {
        findings.push(U.finding(
          'network.state-readable',
          'low',
          '网络状态与页面上下文可被脚本读取',
          '脚本无需授权即可读取在线状态' + (data.connection.api ? '、连接类型/有效类型/估算速率' : '') +
            (data.context.embedded !== null ? '、是否被 iframe 嵌套' : '') + '；这些值可辅助识别环境与网络切换行为。',
          '使用隐私浏览器并对站点按需授予能力；连接信息本身无法完全关闭。'
        ));
      }
    }
    if (data.context && data.context.embedded === true) {
      findings.push(U.finding(
        'network.iframe-embedded',
        'info',
        '页面运行在 iframe 内',
        'window.top 与当前窗口不一致，当前页面被其他页面嵌套；嵌入方可能读取到本页的部分环境信息。',
        '确认嵌入来源可信；独立使用时直接打开页面。'
      ));
    }
    if (data.codecs && data.codecs.supported) {
      findings.push(U.finding(
        'network.media-codecs',
        'info',
        '音视频编解码能力可被动枚举',
        'RTCRtpSender 能力列表无需授权即可读取，可反映系统媒体栈与浏览器编译选项，是低权重指纹信号。',
        '一般无需处理；抗指纹浏览器会统一这类能力列表。'
      ));
    }
    return findings;
  }

  // =================================================================
  // 注册采集器
  // =================================================================
  DJT.registerCollector({
    id: 'network',
    tab: 'network',
    title: '网络与连接',
    icon: 'network',
    order: 50,
    summary: '连接状态、WebRTC 本机候选、编解码能力与零外联审计',
    run: async function (ctx) {
      try {
        progress(ctx, '网络：读取连接状态');

        // 异步任务先启动：WebRTC 候选（最多 2 秒）与 Service Worker 只读查询
        var rtcPromise = U.safeAsync(function () { return collectRTC(); }, emptyRTC());
        var swPromise = U.safeAsync(function () { return collectServiceWorkers(); }, {
          supported: false,
          controller: null,
          registrations: [],
          count: 0,
          error: 'Service Worker 查询失败'
        });

        // 同步采集部分
        var connection = collectConnection();
        var inference = inferNetwork(connection);
        var context = collectContext();
        var storage = collectStorageAndServices();
        var capabilities = detectCapabilities();
        var codecs = U.safe(collectCodecs, emptyCodecs());

        progress(ctx, '网络：采集 WebRTC 本机候选');
        var rtc = await U.withTimeout(rtcPromise, RTC_TIMEOUT_MS + 600, emptyRTC());
        var sw = await U.withTimeout(swPromise, SW_TIMEOUT_MS + 600, {
          supported: false,
          controller: null,
          registrations: [],
          count: 0,
          error: 'Service Worker 查询超时'
        });

        progress(ctx, '网络：汇总零外联审计');
        var audit = guardSnapshot(ctx);

        var data = {
          connection: connection,
          inference: inference,
          rtc: rtc,
          codecs: codecs,
          context: context,
          sw: sw,
          storage: storage,
          capabilities: capabilities,
          audit: audit
        };

        // ---------- 分组 1：连接状态 ----------
        var connectionRows = [
          U.row('在线状态', inference.online, {
            badge: connection.online === true ? U.badge('在线', 'ok') : (connection.online === false ? U.badge('离线', 'warn') : U.badge('未暴露', 'info'))
          }),
          U.row('连接类型', show(connection.type), {
            note: connection.type ? 'navigator.connection.type' : '浏览器未暴露 type 字段'
          }),
          U.row('有效连接类型', show(connection.effectiveType), {
            note: 'effectiveType 是浏览器对链路质量的粗分类，不代表真实带宽'
          }),
          U.row('估算往返延迟', connection.rtt !== null ? connection.rtt + ' ms' : '未暴露', {
            note: '由浏览器按隐私策略取整/粗化，不能当作实时网络延迟'
          }),
          U.row('估算下行带宽', connection.downlink !== null ? connection.downlink + ' Mbps' : '未暴露', {
            note: '估算值，可能被刻意截断；不能代表真实带宽'
          }),
          U.row('声称的最大下行带宽', connection.downlinkMax !== null ? connection.downlinkMax + ' Mbps' : '未暴露'),
          U.row('省流量模式', inference.saveData, connection.saveData === true ? { badge: U.badge('已开启', 'warn') } : undefined),
          U.row('Connection API 事件', connection.events ? '支持 change 事件（本程序不监听）' : (connection.api ? '存在 API，但未暴露 addEventListener' : '未暴露')),
          U.row('推断 · 连接类型', inference.kind, { badge: U.badge('推断', 'info') }),
          U.row('推断 · 是否可能计费网络', inference.metered, { badge: U.badge('推断', 'info') }),
          U.row('推断 · 页面嵌入状态', context.embedded === null ? '无法判断' : (context.embedded ? '处于 iframe 中' : '顶层窗口'), {
            badge: U.badge('推断', 'info')
          })
        ];

        // ---------- 分组 2：公网 IP 与地理位置（未获取） ----------
        var notCollectedRows = [
          U.row('公网 IP 地址', '未获取（需要外部服务，本程序禁止）', {
            badge: U.badge('未获取', 'info'),
            note: '页面只能通过与后端或 STUN/TURN 通信得知出口 IP，本程序不建立任何外部连接'
          }),
          U.row('ISP / 运营网络', '未获取（需要外部服务，本程序禁止）', {
            badge: U.badge('未获取', 'info'),
            note: '通常由 IP 反查数据库得出，属于外部服务能力'
          }),
          U.row('地理定位（网络/IP 定位）', '未获取（需要外部服务或定位权限）', {
            badge: U.badge('未获取', 'info'),
            note: '精确定位需要 geolocation 权限并弹窗，本程序只查询权限状态，不请求定位'
          }),
          U.row('DNS 服务器 / 解析信息', '未获取（无标准被动 API；主动探测需外部服务）', {
            badge: U.badge('未获取', 'info'),
            note: '浏览器不向页面暴露本机 DNS 配置；通过 DNS 泄漏测试需要连接外部域名，本程序禁止'
          }),
          U.row('出口 IP 探测', '未执行', {
            badge: U.badge('未执行', 'ok'),
            note: '不会创建指向公网 IP 服务的图片、fetch 或 WebRTC STUN 连接'
          })
        ];

        // ---------- 分组 3：WebRTC 本机候选 ----------
        var rtcRows = [];
        if (!rtc.supported) {
          rtcRows.push(U.row('RTCPeerConnection', '不可用', {
            note: rtc.error || '浏览器未暴露该 API'
          }));
          rtcRows.push(U.row('候选收集', '未进行', { badge: U.badge('不可用', 'info') }));
        } else {
          rtcRows.push(U.row('RTCPeerConnection', '可用', { badge: U.badge('可用', 'ok') }));
          rtcRows.push(U.row('ICE 候选数量', String(rtc.counts.total), {
            badge: rtc.counts.total > 0 ? U.badge('已收集', 'info') : U.badge('无候选', 'info')
          }));
          rtcRows.push(U.row('候选类型', 'host ' + rtc.counts.host + ' · srflx ' + rtc.counts.srflx + ' · relay ' + rtc.counts.relay + ' · prflx ' + rtc.counts.prflx, {
            note: 'iceServers 为空时通常只有 host 候选；srflx/relay 需要 STUN/TURN，本程序不会产生'
          }));
          rtcRows.push(U.row('传输协议', 'UDP ' + rtc.counts.udp + ' · TCP ' + rtc.counts.tcp));
          rtcRows.push(U.row('mDNS 混淆', rtc.counts.total === 0 ? '不适用（无候选）' : (rtc.mdns ? '是（.local）' : '否'), {
            badge: rtc.mdns ? U.badge('已混淆', 'ok') : (rtc.counts.total > 0 ? U.badge('未混淆', 'warn') : U.badge('无候选', 'info')),
            note: '现代浏览器常用随机 .local 名称隐藏私有 IP；未混淆时读到的就是本机地址'
          }));
          rtcRows.push(U.row('本机私有地址（若有）', rtc.privateAddresses.length ? rtc.privateAddresses : '未暴露（无私有 IP 候选，或已被 mDNS 混淆）', {
            mono: true
          }));
          rtcRows.push(U.row('公网地址候选', rtc.publicAddressSeen ? '出现（地址已隐去）' : '未出现', {
            note: '空 iceServers 下一般不会出现公网候选'
          }));
          rtcRows.push(U.row('ICE 收集状态', rtc.gatheringState || '未暴露', { note: '结束原因：' + (rtc.reason || '未知') }));
          rtcRows.push(U.row('说明', '使用空 iceServers 创建连接并立即 close；最多等待 ' + (RTC_TIMEOUT_MS / 1000) + ' 秒；不扫描端口、不访问候选地址。'));
        }

        // ---------- 分组 4：WebRTC 编解码能力 ----------
        var audioNames = codecNameList(codecs, 'audio');
        var videoNames = codecNameList(codecs, 'video');
        var codecRows = [
          U.row('RTCRtpSender 能力查询', codecs.error ? '不可用（' + codecs.error + '）' : (codecs.supported ? '可用' : '无数据'), {
            badge: codecs.supported ? U.badge('可读', 'info') : U.badge('不可读', 'info')
          }),
          U.row('音频编解码器', audioNames.length ? audioNames : '未获取'),
          U.row('视频编解码器', videoNames.length ? videoNames : '未获取'),
          U.row('音频编解码器数量', String(audioNames.length)),
          U.row('视频编解码器数量', String(videoNames.length)),
          U.row('说明', '该能力列表无需授权即可读取，可反映系统媒体栈与浏览器编译选项，属于低权重被动信号；本程序不请求摄像头/麦克风权限。')
        ];

        // ---------- 分组 5：隔离与上下文 ----------
        var contextRows = [
          U.row('安全上下文', boolLabel(context.isSecureContext), {
            badge: context.isSecureContext === true ? U.badge('安全', 'ok') : (context.isSecureContext === false ? U.badge('不安全', 'warn') : U.badge('未知', 'info')),
            note: 'isSecureContext；HTTPS 或 localhost/file 等可信来源为 true'
          }),
          U.row('跨源隔离', boolLabel(context.crossOriginIsolated), {
            note: 'crossOriginIsolated；为 true 时 SharedArrayBuffer 与高精度计时器可用，页面计时侧信道能力更强'
          }),
          U.row('协议', show(context.protocol)),
          U.row('源（origin）', show(context.origin)),
          U.row('iframe 嵌套', context.embedded === null ? '无法判断' : (context.embedded ? '是（当前页面被嵌入）' : '否（顶层窗口）'), {
            badge: context.embedded === true ? U.badge('被嵌套', 'warn') : (context.embedded === false ? U.badge('顶层', 'ok') : U.badge('未知', 'info'))
          }),
          U.row('window.length', context.frameCount === null ? '未暴露' : String(context.frameCount), {
            note: '当前窗口内的子框架数量，不代表页面嵌套层级'
          }),
          U.row('window.opener', context.opener === null ? '无（null）' : (context.opener === true ? '存在（非 null）' : '未暴露')),
          U.row('document.referrer', context.referrer === '' ? '空（未设置或按隐私策略省略）' : show(context.referrer), {
            mono: true
          })
        ];

        // ---------- 分组 6：存储与服务 ----------
        var storageRows = [
          U.row('Service Worker 支持', sw.supported ? '支持' : '不支持 / 未暴露'),
          U.row('Service Worker 控制器', sw.supported ? (sw.controller ? '已受控（controller 非 null）' : '未受控（controller 为 null）') : '不适用'),
          U.row('已注册 Service Worker', sw.supported ? String(sw.count) + ' 个' : '不适用', {
            badge: sw.count > 0 ? U.badge('存在注册', 'warn') : U.badge('无注册', 'ok')
          })
        ];
        if (sw.registrations.length) {
          storageRows.push(U.row('注册 scope 摘要', sw.registrations.map(function (registration) {
            return U.truncate(registration.scope || '（空白 scope）', 80);
          }), { mono: true, note: '只显示 scope 摘要，不读取 Service Worker 脚本内容' }));
        }
        storageRows.push(U.row('Cache Storage API', storage.caches ? '存在（未读取缓存内容）' : '不存在'));
        storageRows.push(U.row('IndexedDB', storage.indexedDB ? '存在（未打开数据库）' : '不存在'));
        storageRows.push(U.row('IndexedDB.databases()', storage.idbDatabasesApi ? '可用（本程序未调用）' : '不可用'));
        storageRows.push(U.row('localStorage / sessionStorage', (storage.localStorage ? 'localStorage 存在' : 'localStorage 不存在') + ' / ' + (storage.sessionStorage ? 'sessionStorage 存在' : 'sessionStorage 不存在'), {
          note: '只做存在性检测，未读取或写入任何值'
        }));
        storageRows.push(U.row('Storage Manager', storage.storageManager ? '存在' + (storage.storagePersistedApi ? '（persisted 可用）' : '') + (storage.storageEstimateApi ? '（estimate 可用）' : '') : '不存在'));
        storageRows.push(U.row('Cookie 启用', boolLabel(storage.cookieEnabled), {
          note: '仅查询 navigator.cookieEnabled；为遵守隐私边界，本程序不访问 document.cookie'
        }));

        // ---------- 分组 7：网络请求审计 ----------
        var auditRows = [
          U.row('被拦截的网络请求', audit.attempts.length + ' 次', {
            badge: audit.attempts.length === 0 ? U.badge('0 次', 'ok') : U.badge(audit.attempts.length + ' 次', 'danger'),
            note: 'guard 拦截 fetch / XHR / WebSocket / EventSource / sendBeacon / Service Worker 注册'
          }),
          U.row('被拦截的权限调用', audit.permissionAttempts.length + ' 次', {
            badge: audit.permissionAttempts.length === 0 ? U.badge('0 次', 'ok') : U.badge('发现调用', 'danger'),
            note: 'guard 对摄像头/麦克风/定位/通知/蓝牙/USB/串口/剪贴板等授权入口一律拒绝并记录'
          }),
          U.row('页面加载资源总数', audit.resources.length + ' 个'),
          U.row('本地资源', (audit.resources.length - audit.externalResources.length) + ' 个', {
            note: '脚本、样式、字体等本地文件'
          }),
          U.row('外部资源', audit.externalResources.length + ' 个', {
            badge: audit.externalResources.length === 0 ? U.badge('0 个', 'ok') : U.badge('存在外联', 'danger')
          }),
          U.row('CSP 违规', audit.violations.length + ' 次', {
            badge: audit.violations.length === 0 ? U.badge('0 次', 'ok') : U.badge('发现违规', 'warn')
          }),
          U.row('WebRTC iceServers 强制清空', audit.iceStripped + ' 次', {
            note: 'guard 会把任何非空 iceServers 清空；本采集器本身只传入空数组'
          })
        ].concat(auditDetailRows(audit));
        var auditClean = audit.attempts.length === 0 && audit.externalResources.length === 0 && audit.violations.length === 0 && audit.permissionAttempts.length === 0;
        auditRows.push(U.row('结论', auditClean ? '没有发起任何外部网络请求；所有计算在本地完成。' : '发现网络/权限相关记录，请查看明细与导出 JSON。', {
          badge: auditClean ? U.badge('零外联', 'ok') : U.badge('需核查', 'danger')
        }));

        var groups = [
          U.group('连接状态', connectionRows, {
            note: '这些字段由浏览器按隐私策略粗化，不能代表真实带宽或实时网络质量；不同浏览器支持差异较大。'
          }),
          U.group('公网 IP 与地理位置（未获取）', notCollectedRows, {
            note: '本程序禁止连接任何后端、STUN/TURN 或公网 IP 服务，因此无法也无意获取出口 IP、ISP、网络定位与 DNS 信息。这不是采集失败，而是设计约束。'
          }),
          U.group('WebRTC 本机候选', rtcRows, {
            note: 'WebRTC 在无授权下可能暴露本机网络接口信息；本程序只创建空 iceServers 连接收集本机候选，不做任何端口扫描或地址访问。'
          }),
          U.group('WebRTC 编解码能力', codecRows, {
            note: '编解码能力来自浏览器静态能力查询，不会打开摄像头/麦克风，也不会建立媒体连接。'
          }),
          U.group('隔离与上下文', contextRows, {
            note: '跨源隔离、iframe 嵌套与 referrer 会影响站点能读取到的信息范围。'
          }),
          U.group('存储与服务', storageRows, {
            note: '本程序只检测这些存储/服务是否可用，不注册 Service Worker、不读取缓存或数据库内容、不写入任何数据。'
          }),
          U.group('网络请求审计', auditRows, {
            note: '全部记录来自零外联守卫（guard）的拦截与资源时间线审计，本采集器不会主动制造请求；完整资源明细见导出 JSON 的 raw 数据。'
          })
        ];

        // ---------- artifacts ----------
        var matrices = [];
        if (audit.resources.length) {
          matrices.push({
            title: '页面加载资源审计',
            headers: ['资源', '类型', '本地 / 外部', '耗时'],
            mono: true,
            rows: audit.resources.slice(0, 60).map(function (item) {
              return [
                U.truncate(txt(item && item.name), 90) || '—',
                txt(item && item.type) || 'other',
                item && item.local === false ? '外部' : '本地',
                item && typeof item.duration === 'number' ? item.duration.toFixed(1) + ' ms' : '—'
              ];
            })
          });
        }
        if (rtc.supported && rtc.candidates.length) {
          matrices.push({
            title: 'WebRTC 本机 ICE 候选',
            headers: ['#', 'foundation', '组件', '协议', '优先级', '候选类型', '地址类别', 'network-cost'],
            mono: true,
            rows: rtc.candidates.slice(0, 24).map(function (candidate, index) {
              return [
                String(index + 1),
                U.truncate(candidate.foundation, 16),
                candidate.component,
                candidate.transport.toUpperCase(),
                candidate.priority,
                candidate.type,
                candidate.addressLabel,
                candidate.networkCost === null ? '—' : candidate.networkCost
              ];
            })
          });
        }
        matrices.push({
          title: 'WebRTC 音视频编解码能力矩阵',
          headers: ['媒体', '编解码器', '时钟频率', '声道', 'SDP 参数摘要'],
          mono: true,
          rows: codecMatrixRows(codecs)
        });

        var codeArtifacts = [];
        if (rtc.supported) {
          codeArtifacts.push({
            title: '本机 ICE 候选 SDP 摘要',
            text: rtc.sdpSummary || '未收集到候选。',
            note: '只展示 a=candidate 行，已省略 ICE 凭据（ufrag/pwd）与 DTLS 指纹；最多 20 行。'
          });
        }

        var badges = [
          {
            title: '网络能力',
            items: [
              {
                label: '在线',
                state: connection.online === true ? 'yes' : (connection.online === false ? 'no' : 'info'),
                note: inference.online
              },
              {
                label: 'WebRTC',
                state: rtc.supported ? 'yes' : 'no',
                note: rtc.supported ? (rtc.counts.total + ' 个本机候选') : '未暴露'
              },
              {
                label: 'mDNS 混淆',
                state: rtc.counts.total === 0 ? 'info' : (rtc.mdns ? 'yes' : 'no'),
                note: rtc.counts.total === 0 ? '无候选' : (rtc.mdns ? '私有地址已混淆' : '可能暴露本机地址')
              },
              {
                label: 'Service Worker',
                state: sw.supported ? (sw.count > 0 ? 'yes' : 'partial') : 'no',
                note: sw.supported ? (sw.count + ' 个注册') : '不支持'
              },
              {
                label: '跨域隔离',
                state: context.crossOriginIsolated === true ? 'yes' : (context.crossOriginIsolated === false ? 'no' : 'info'),
                note: context.crossOriginIsolated === true ? '已隔离' : '未隔离'
              }
            ]
          }
        ];

        // ---------- facts / hashSignals / raw ----------
        var facts = {};
        if (has(connection.type)) facts.networkType = txt(connection.type);
        if (has(connection.effectiveType)) facts.effectiveType = txt(connection.effectiveType);
        if (connection.rtt !== null) facts.rtt = connection.rtt + ' ms';
        if (connection.downlink !== null) facts.downlink = connection.downlink + ' Mbps';
        if (connection.saveData !== null) facts.saveData = connection.saveData ? '开启' : '关闭';
        facts.online = inference.online;
        facts.isSecureContext = boolLabel(context.isSecureContext);
        facts.crossOriginIsolated = boolLabel(context.crossOriginIsolated);
        facts.rtcCandidates = rtc.counts.total;
        facts.rtcMdns = rtc.counts.total === 0 ? '不适用' : boolLabel(rtc.mdns);
        facts.rtcCodecs = 'A' + audioNames.length + '/V' + videoNames.length;

        var hashSignals = {
          'network.rtcCodecs': U.fnv1a(codecSignalString(codecs)),
          'network.rtc': U.fnv1a([
            'supported=' + (rtc.supported ? 1 : 0),
            'total=' + rtc.counts.total,
            'udp=' + rtc.counts.udp,
            'tcp=' + rtc.counts.tcp,
            'host=' + rtc.counts.host,
            'srflx=' + rtc.counts.srflx,
            'relay=' + rtc.counts.relay,
            'mdns=' + (rtc.mdns ? 1 : 0)
          ].join(';'))
        };

        return {
          groups: groups,
          artifacts: {
            badges: badges,
            matrices: matrices,
            code: codeArtifacts
          },
          facts: facts,
          findings: buildFindings(data),
          hashSignals: hashSignals,
          raw: {
            connection: connection,
            inference: inference,
            context: context,
            serviceWorkers: sw,
            storage: storage,
            capabilities: capabilities,
            webrtc: rtc,
            codecs: codecs,
            audit: {
              attempts: audit.attempts,
              permissionAttempts: audit.permissionAttempts,
              resourceCount: audit.resources.length,
              externalCount: audit.externalResources.length,
              externalResources: audit.externalResources,
              resources: audit.resources,
              violations: audit.violations,
              iceStripped: audit.iceStripped,
              installedAt: audit.installedAt
            }
          }
        };
      } catch (error) {
        return {
          groups: [
            U.group('网络与连接 · 采集异常', [
              U.row('错误', U.truncate(txt(error && error.message ? error.message : error), 180), {
                badge: U.badge('异常', 'danger')
              }),
              U.row('说明', '采集器在异常路径返回，未发起任何网络请求，也未申请权限。')
            ])
          ],
          findings: [
            U.finding(
              'network.collector-error',
              'info',
              '网络采集器未完成',
              '采集过程中出现异常，部分网络信息未读取。',
              '重新扫描；若持续失败请导出 JSON 查看错误详情。'
            )
          ],
          raw: { error: txt(error && error.message ? error.message : error) }
        };
      }
    }
  });
})();
