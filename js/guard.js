/*
 * 读机术 · 零外联守卫
 * ------------------------------------------------------------------
 * 这个脚本必须在所有其它脚本之前加载。它做三件事：
 *   1. 拦截一切出站网络原语（fetch / XHR / WebSocket / EventSource /
 *      sendBeacon / service worker 注册），并记录任何尝试。
 *   2. 把 WebRTC 的 iceServers 强制清空，保证 ICE 只收集本机候选，
 *      不会向 STUN/TURN 服务器发包。
 *   3. 包一层需要用户授权/交互的敏感 API（摄像头、麦克风、定位、
 *      通知、蓝牙、USB、串口、剪贴板读取等），本程序永远不会真正
 *      调用它们；如果真的被调用，会直接拒绝并记录，因此不会出现
 *      权限弹窗。
 *
 * 所有记录只保存在内存里，随页面关闭而消失。
 */
(function () {
  'use strict';

  var DJT = (window.DJT = window.DJT || {});

  var G = {
    installedAt: Date.now(),
    attempts: [],          // 被拦截的网络请求
    permissionAttempts: [],// 被拦截的授权类调用
    resources: [],         // 通过 <script>/<link>/<img> 等加载的资源
    violations: [],        // CSP 违规
    blockedCount: 0,
    iceStripped: 0
  };

  function emit() {
    try {
      window.dispatchEvent(new CustomEvent('djt:egress'));
    } catch (e) { /* ignore */ }
  }

  function record(kind, detail, meta) {
    var item = {
      kind: kind,
      detail: String(detail == null ? '' : detail).slice(0, 500),
      time: Date.now(),
      meta: meta || null
    };
    G.attempts.push(item);
    G.blockedCount++;
    emit();
    return item;
  }

  function recordPermission(kind, detail) {
    G.permissionAttempts.push({ kind: kind, detail: detail || '', time: Date.now() });
    emit();
  }

  function urlOf(input) {
    try {
      if (typeof input === 'string') return input;
      if (input && typeof input.url === 'string') return input.url;
      if (input && typeof input.href === 'string') return input.href;
    } catch (e) { /* ignore */ }
    return '[无法解析的地址]';
  }

  function isLocalUrl(raw) {
    if (!raw) return true;
    var url = String(raw);
    if (/^(data|blob):/i.test(url)) return true;
    try {
      var u = new URL(url, location.href);
      if (u.protocol === 'file:' || u.protocol === 'about:') return true;
      if (location.protocol === 'file:') return false;
      return u.origin === location.origin;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------
  // 网络原语拦截
  // ---------------------------------------------------------------
  if (typeof window.fetch === 'function') {
    var nativeFetch = window.fetch;
    window.fetch = function (input) {
      record('fetch', urlOf(input));
      return Promise.reject(new TypeError('读机术已禁用网络请求（零外联模式）'));
    };
    // 保留原生引用，仅供调试面板证明它从未被使用
    G.nativeFetch = nativeFetch;
  }

  (function guardXHR() {
    if (typeof XMLHttpRequest === 'undefined') return;
    var proto = XMLHttpRequest.prototype;
    var nativeOpen = proto.open;
    proto.open = function (method, url) {
      record('xhr.open', String(method) + ' ' + urlOf(url));
      // 不真正打开，避免任何可能由 send 造成的出站连接
      throw new DOMException('读机术已禁用网络请求（零外联模式）', 'NetworkError');
    };
    proto.nativeOpen = nativeOpen;
  })();

  (function guardWebSocket() {
    if (typeof WebSocket === 'undefined') return;
    var NativeWS = WebSocket;
    function BlockedWebSocket(url) {
      record('websocket', urlOf(url));
      throw new DOMException('读机术已禁用网络请求（零外联模式）', 'NetworkError');
    }
    try {
      BlockedWebSocket.prototype = NativeWS.prototype;
      Object.defineProperty(BlockedWebSocket, 'CONNECTING', { value: 0 });
      Object.defineProperty(BlockedWebSocket, 'OPEN', { value: 1 });
      Object.defineProperty(BlockedWebSocket, 'CLOSING', { value: 2 });
      Object.defineProperty(BlockedWebSocket, 'CLOSED', { value: 3 });
      window.WebSocket = BlockedWebSocket;
    } catch (e) { /* ignore */ }
  })();

  (function guardEventSource() {
    if (typeof EventSource === 'undefined') return;
    var NativeES = EventSource;
    function BlockedEventSource(url) {
      record('eventsource', urlOf(url));
      throw new DOMException('读机术已禁用网络请求（零外联模式）', 'NetworkError');
    }
    try {
      BlockedEventSource.prototype = NativeES.prototype;
      window.EventSource = BlockedEventSource;
    } catch (e) { /* ignore */ }
  })();

  (function guardBeacon() {
    if (!navigator.sendBeacon) return;
    try {
      navigator.sendBeacon = function (url) {
        record('sendBeacon', urlOf(url));
        return false;
      };
    } catch (e) { /* ignore */ }
  })();

  (function guardServiceWorker() {
    if (!navigator.serviceWorker || !navigator.serviceWorker.register) return;
    try {
      var sw = navigator.serviceWorker;
      var nativeRegister = sw.register.bind(sw);
      sw.register = function (url) {
        record('serviceWorker.register', urlOf(url));
        return Promise.reject(new DOMException('读机术不注册 Service Worker', 'NotAllowedError'));
      };
      G.nativeServiceWorkerRegister = nativeRegister;
    } catch (e) { /* ignore */ }
  })();

  // ---------------------------------------------------------------
  // WebRTC：只允许本机候选，移除所有 STUN/TURN
  // ---------------------------------------------------------------
  (function guardRTC() {
    if (typeof window.RTCPeerConnection !== 'function') return;
    var NativePC = window.RTCPeerConnection;
    try {
      window.RTCPeerConnection = new Proxy(NativePC, {
        construct: function (target, args) {
          var config = Object.assign({}, args[0] || {});
          if (Array.isArray(config.iceServers) && config.iceServers.length > 0) {
            G.iceStripped++;
            record('rtc.iceServers', '已移除 ' + config.iceServers.length + ' 个 STUN/TURN 服务器', {
              stripped: true
            });
          }
          config.iceServers = [];
          config.iceCandidatePoolSize = 0;
          args[0] = config;
          return Reflect.construct(target, args);
        }
      });
    } catch (e) { /* ignore */ }
  })();

  // ---------------------------------------------------------------
  // 授权类 API：一律拒绝并记录（本程序不会主动调用这些方法）
  // ---------------------------------------------------------------
  function deny(name, fn) {
    try {
      if (fn && typeof fn === 'function') {
        var wrapped = function () {
          recordPermission(name, '调用已阻止');
          return Promise.reject(new DOMException('读机术不会申请该权限', 'NotAllowedError'));
        };
        wrapped.__djtGuard = true;
        return wrapped;
      }
    } catch (e) { /* ignore */ }
    return fn;
  }

  (function guardPermissions() {
    // 定位
    if (navigator.geolocation) {
      try {
        navigator.geolocation.getCurrentPosition = deny('geolocation.getCurrentPosition');
        navigator.geolocation.watchPosition = deny('geolocation.watchPosition');
      } catch (e) { /* ignore */ }
    }
    // 摄像头 / 麦克风 / 屏幕捕获
    if (navigator.mediaDevices) {
      try {
        navigator.mediaDevices.getUserMedia = deny('mediaDevices.getUserMedia');
        navigator.mediaDevices.getDisplayMedia = deny('mediaDevices.getDisplayMedia');
      } catch (e) { /* ignore */ }
    }
    if (navigator.getDisplayMedia) {
      try {
        navigator.getDisplayMedia = deny('navigator.getDisplayMedia');
      } catch (e) { /* ignore */ }
    }
    // 通知
    if (typeof Notification !== 'undefined') {
      try {
        Notification.requestPermission = deny('Notification.requestPermission');
      } catch (e) { /* ignore */ }
    }
    // MIDI（请求授权版）
    if (navigator.requestMIDIAccess) {
      try {
        navigator.requestMIDIAccess = deny('requestMIDIAccess');
      } catch (e) { /* ignore */ }
    }
    // 蓝牙 / USB / 串口 / HID / NFC
    var hardware = [
      [navigator.bluetooth, 'requestDevice', 'bluetooth.requestDevice'],
      [navigator.usb, 'requestDevice', 'usb.requestDevice'],
      [navigator.serial, 'requestPort', 'serial.requestPort'],
      [navigator.hid, 'requestDevice', 'hid.requestDevice'],
      [navigator.nfc, 'scan', 'nfc.scan']
    ];
    hardware.forEach(function (entry) {
      if (!entry[0] || !entry[0][entry[1]]) return;
      try {
        entry[0][entry[1]] = deny(entry[2]);
      } catch (e) { /* ignore */ }
    });
    // 剪贴板读取（写入也不做，避免修改本机剪贴板）
    if (navigator.clipboard) {
      try {
        navigator.clipboard.readText = deny('clipboard.readText');
        navigator.clipboard.read = deny('clipboard.read');
      } catch (e) { /* ignore */ }
    }
    // 文件系统选择器（需要用户手势，本程序不启用）
    if (window.showOpenFilePicker) {
      try {
        window.showOpenFilePicker = deny('showOpenFilePicker');
        window.showSaveFilePicker = deny('showSaveFilePicker');
        window.showDirectoryPicker = deny('showDirectoryPicker');
      } catch (e) { /* ignore */ }
    }
    // 联系人、分享等（即使存在也不调用）
    if (navigator.contacts) {
      try {
        ['select', 'getProperties'].forEach(function (m) {
          if (navigator.contacts[m]) navigator.contacts[m] = deny('contacts.' + m);
        });
      } catch (e) { /* ignore */ }
    }
  })();

  // ---------------------------------------------------------------
  // 资源加载与 CSP 审计
  // ---------------------------------------------------------------
  function absoluteUrl(raw) {
    try {
      return new URL(raw, location.href).href;
    } catch (e) {
      return String(raw || '');
    }
  }

  function scanDomResources() {
    // 资源时间线在 file:// 或某些隐私模式下可能不可用；
    // DOM 审计直接检查当前文档声明加载的资源，作为交叉验证。
    var found = [];
    var seen = Object.create(null);
    var selectors = [
      ['script[src]', 'src', 'script'],
      ['link[href]', 'href', 'css'],
      ['img[src]', 'src', 'image'],
      ['source[src]', 'src', 'media'],
      ['video[src]', 'src', 'media'],
      ['audio[src]', 'src', 'media'],
      ['iframe[src]', 'src', 'frame'],
      ['embed[src]', 'src', 'plugin'],
      ['object[data]', 'data', 'plugin']
    ];
    selectors.forEach(function (entry) {
      try {
        var nodes = document.querySelectorAll(entry[0]);
        Array.prototype.forEach.call(nodes, function (node) {
          var raw = node.getAttribute(entry[1]);
          if (!raw) return;
          if (/^(data|blob|about):/i.test(raw)) return;
          var name = absoluteUrl(raw);
          var key = entry[2] + '|' + name;
          if (seen[key]) return;
          seen[key] = true;
          found.push({
            name: name,
            type: entry[2],
            duration: 0,
            size: 0,
            local: isLocalUrl(name),
            source: 'dom'
          });
        });
      } catch (e) { /* ignore */ }
    });
    return found;
  }

  function scanResources() {
    var list = [];
    var seen = Object.create(null);
    var timingCount = 0;
    try {
      var entries = performance.getEntriesByType('resource') || [];
      timingCount = entries.length;
      entries.forEach(function (e) {
        var key = 'entry|' + e.name;
        seen[key] = true;
        list.push({
          name: e.name,
          type: e.initiatorType || 'other',
          duration: Math.round(e.duration * 10) / 10,
          size: e.transferSize || 0,
          local: isLocalUrl(e.name),
          source: 'timing'
        });
      });
    } catch (e) { /* ignore */ }
    scanDomResources().forEach(function (item) {
      var key = 'dom|' + item.name;
      var entryKey = 'entry|' + item.name;
      if (seen[entryKey] || seen[key]) return;
      seen[key] = true;
      list.push(item);
    });
    G.resources = list;
    G.resourceTimingCount = timingCount;
    return list;
  }

  try {
    if (typeof PerformanceObserver === 'function') {
      var obs = new PerformanceObserver(function () {
        scanResources();
        emit();
      });
      obs.observe({ type: 'resource', buffered: true });
      G.performanceObserver = obs;
    }
  } catch (e) { /* ignore */ }

  try {
    document.addEventListener('securitypolicyviolation', function (e) {
      G.violations.push({
        blockedURI: e.blockedURI,
        directive: e.violatedDirective,
        time: Date.now()
      });
      emit();
    });
  } catch (e) { /* ignore */ }

  // CSP 与浏览器的网络拦截无法触及的极少数路径（如 <img src>）
  // 通过资源时间线审计；只有本文件与页面的本地资源才应出现。
  G.snapshot = function () {
    scanResources();
    var external = G.resources.filter(function (r) { return !r.local; });
    var csp = '';
    try {
      var meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      if (meta) csp = meta.getAttribute('content') || '';
    } catch (e) { /* ignore */ }
    return {
      installedAt: G.installedAt,
      attempts: G.attempts.slice(),
      permissionAttempts: G.permissionAttempts.slice(),
      blockedCount: G.blockedCount,
      iceStripped: G.iceStripped,
      resources: G.resources.slice(),
      resourceTimingCount: G.resourceTimingCount || 0,
      externalResources: external,
      externalCount: external.length,
      violations: G.violations.slice(),
      cspMeta: csp,
      isLocalUrl: isLocalUrl
    };
  };

  DJT.guard = G;
})();
