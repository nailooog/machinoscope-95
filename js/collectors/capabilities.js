/*
 * 读机术 · 能力探测
 * ------------------------------------------------------------------
 * 以「只查询、不调用」的方式枚举当前浏览器暴露的 Web API、CSS 语法、
 * WebAssembly 特性与 JavaScript 引擎能力，并用矩阵形式展示。
 *
 * 安全边界：不发起网络请求、不申请任何权限、不实例化摄像头/麦克风/
 * 蓝牙/串口/HID/文件选择器等敏感组件、不弹窗、不写入存储。
 * 其中网络相关接口仅做存在性检查（本程序的 guard.js 也会拦截实际调用）。
 */
(function () {
  'use strict';

  var U = DJT.util;

  // =================================================================
  // 探测小工具（全部只读/只查询）
  // =================================================================

  function hasGlobal(name) {
    try {
      return typeof window[name] !== 'undefined';
    } catch (e) {
      return false;
    }
  }

  function globFn(name) {
    try {
      return typeof window[name] === 'function';
    } catch (e) {
      return false;
    }
  }

  function hasNav(name) {
    try {
      return !!(navigator && navigator[name]);
    } catch (e) {
      return false;
    }
  }

  function navFn(name) {
    try {
      return !!(navigator && typeof navigator[name] === 'function');
    } catch (e) {
      return false;
    }
  }

  function protoFn(ctor, name) {
    try {
      return typeof ctor !== 'undefined' && !!ctor && !!ctor.prototype &&
        typeof ctor.prototype[name] === 'function';
    } catch (e) {
      return false;
    }
  }

  function hasIn(target, name) {
    try {
      return !!target && name in target;
    } catch (e) {
      return false;
    }
  }

  function tryReturn(fn) {
    try {
      return fn();
    } catch (e) {
      return null;
    }
  }

  // =================================================================
  // Web API 能力矩阵
  // =================================================================

  var API_GROUPS = [
    {
      title: '网络与通信',
      items: [
        ['WebSocket', function () { return globFn('WebSocket'); }, '本程序禁止联网'],
        ['WebSocketStream', function () { return hasGlobal('WebSocketStream'); }, '实验性接口'],
        ['WebTransport', function () { return hasGlobal('WebTransport'); }, '本程序不建立连接'],
        ['RTCPeerConnection', function () { return globFn('RTCPeerConnection'); }, '守卫会强制清空 STUN/TURN'],
        ['RTCDataChannel', function () { return hasGlobal('RTCDataChannel'); }, 'WebRTC 数据通道'],
        ['fetch API', function () { return globFn('fetch'); }, '存在性查询；本程序禁用'],
        ['XMLHttpRequest', function () { return globFn('XMLHttpRequest'); }, '存在性查询；本程序禁止使用'],
        ['EventSource (SSE)', function () { return hasGlobal('EventSource'); }, '存在性查询；本程序禁用']
      ]
    },
    {
      title: '存储与文件',
      items: [
        ['indexedDB', function () { return hasGlobal('indexedDB'); }, '本程序不写入'],
        ['Cache Storage (caches)', function () { return hasGlobal('caches'); }, '本程序不写入'],
        ['navigator.storage', function () { return hasNav('storage'); }, 'StorageManager'],
        ['storage.estimate()', function () { return !!(navigator.storage && typeof navigator.storage.estimate === 'function'); }, '只读配额查询'],
        ['storage.persist()', function () { return !!(navigator.storage && typeof navigator.storage.persist === 'function'); }, '持久化存储申请接口'],
        ['storage.getDirectory()', function () { return !!(navigator.storage && typeof navigator.storage.getDirectory === 'function'); }, 'OPFS 根目录'],
        ['FileSystemFileHandle', function () { return hasGlobal('FileSystemFileHandle'); }, '文件句柄类型'],
        ['FileSystemDirectoryHandle', function () { return hasGlobal('FileSystemDirectoryHandle'); }, '目录句柄类型'],
        ['showOpenFilePicker()', function () { return globFn('showOpenFilePicker'); }, '需用户手势；本程序不调用'],
        ['showSaveFilePicker()', function () { return globFn('showSaveFilePicker'); }, '需用户手势；本程序不调用'],
        ['showDirectoryPicker()', function () { return globFn('showDirectoryPicker'); }, '需用户手势；本程序不调用'],
        ['FileReader', function () { return hasGlobal('FileReader'); }, '本地文件读取接口'],
        ['Blob', function () { return hasGlobal('Blob'); }, '二进制大对象']
      ]
    },
    {
      title: '图形与编解码',
      items: [
        ['WebGL 1', function () { return hasGlobal('WebGLRenderingContext'); }, 'WebGLRenderingContext'],
        ['WebGL 2', function () { return hasGlobal('WebGL2RenderingContext'); }, 'WebGL2RenderingContext'],
        ['WebGPU (navigator.gpu)', function () { return hasNav('gpu'); }, '存在；不请求适配器'],
        ['GPU 接口', function () { return hasGlobal('GPU'); }, 'GPU 类型存在性'],
        ['OffscreenCanvas', function () { return hasGlobal('OffscreenCanvas'); }, '离屏画布'],
        ['ImageBitmap', function () { return hasGlobal('ImageBitmap'); }, '位图对象'],
        ['createImageBitmap()', function () { return globFn('createImageBitmap'); }, '异步位图解码'],
        ['ImageDecoder', function () { return hasGlobal('ImageDecoder'); }, 'WebCodecs 图像解码'],
        ['VideoEncoder', function () { return hasGlobal('VideoEncoder'); }, 'WebCodecs 视频编码'],
        ['VideoDecoder', function () { return hasGlobal('VideoDecoder'); }, 'WebCodecs 视频解码'],
        ['AudioEncoder', function () { return hasGlobal('AudioEncoder'); }, 'WebCodecs 音频编码'],
        ['AudioDecoder', function () { return hasGlobal('AudioDecoder'); }, 'WebCodecs 音频解码'],
        ['VideoFrame', function () { return hasGlobal('VideoFrame'); }, '视频帧对象'],
        ['AudioData', function () { return hasGlobal('AudioData'); }, '音频数据对象'],
        ['transferControlToOffscreen()', function () { return protoFn(HTMLCanvasElement, 'transferControlToOffscreen'); }, '画布转移到 Worker'],
        ['Path2D', function () { return hasGlobal('Path2D'); }, '二维路径'],
        ['DOMMatrix', function () { return hasGlobal('DOMMatrix'); }, '矩阵变换'],
        ['ImageBitmapRenderingContext', function () { return hasGlobal('ImageBitmapRenderingContext'); }, '位图渲染上下文']
      ]
    },
    {
      title: '媒体与音频',
      items: [
        ['navigator.mediaDevices', function () { return hasNav('mediaDevices'); }, '需授权；本程序不打开设备'],
        ['MediaRecorder', function () { return hasGlobal('MediaRecorder'); }, '存在性'],
        ['AudioContext', function () { return hasGlobal('AudioContext'); }, '本程序不创建'],
        ['webkitAudioContext', function () { return hasGlobal('webkitAudioContext'); }, '兼容前缀接口'],
        ['OfflineAudioContext', function () { return hasGlobal('OfflineAudioContext'); }, '离线音频渲染'],
        ['AudioWorkletNode', function () { return hasGlobal('AudioWorkletNode'); }, '音频工作线程'],
        ['speechSynthesis', function () { return hasGlobal('speechSynthesis'); }, '本程序不朗读'],
        ['SpeechRecognition', function () { return hasGlobal('SpeechRecognition'); }, '实验性接口'],
        ['webkitSpeechRecognition', function () { return hasGlobal('webkitSpeechRecognition'); }, '兼容前缀接口'],
        ['画中画 (PiP)', function () { return hasIn(document, 'pictureInPictureEnabled'); }, 'document 属性存在'],
        ['requestPictureInPicture()', function () { return protoFn(HTMLVideoElement, 'requestPictureInPicture'); }, '视频画中画'],
        ['RemotePlayback', function () { return hasGlobal('RemotePlayback'); }, '远程播放'],
        ['MediaSource', function () { return hasGlobal('MediaSource'); }, '媒体源扩展'],
        ['mediaCapabilities', function () { return hasNav('mediaCapabilities'); }, '解码能力查询'],
        ['mediaSession', function () { return hasNav('mediaSession'); }, '系统媒体控制']
      ]
    },
    {
      title: '硬件与传感器',
      items: [
        ['Bluetooth', function () { return hasNav('bluetooth'); }, '需授权；本程序不请求'],
        ['USB', function () { return hasNav('usb'); }, '需授权；本程序不请求'],
        ['Serial', function () { return hasNav('serial'); }, '需授权；本程序不请求端口'],
        ['HID', function () { return hasNav('hid'); }, '需授权；本程序不请求'],
        ['NFC', function () { return hasNav('nfc'); }, '需授权；本程序不扫描'],
        ['Gamepad', function () { return navFn('getGamepads'); }, '手柄查询接口'],
        ['Battery', function () { return navFn('getBattery'); }, '电池状态查询'],
        ['Wake Lock', function () { return hasNav('wakeLock'); }, '屏幕唤醒锁'],
        ['Vibration', function () { return navFn('vibrate'); }, '震动接口'],
        ['DeviceOrientationEvent', function () { return hasGlobal('DeviceOrientationEvent'); }, '方向传感器事件'],
        ['DeviceMotionEvent', function () { return hasGlobal('DeviceMotionEvent'); }, '运动传感器事件'],
        ['Accelerometer', function () { return hasGlobal('Accelerometer'); }, '加速度计接口'],
        ['Gyroscope', function () { return hasGlobal('Gyroscope'); }, '陀螺仪接口'],
        ['Magnetometer', function () { return hasGlobal('Magnetometer'); }, '磁力计接口'],
        ['AbsoluteOrientationSensor', function () { return hasGlobal('AbsoluteOrientationSensor'); }, '绝对方向传感器'],
        ['AmbientLightSensor', function () { return hasGlobal('AmbientLightSensor'); }, '环境光传感器'],
        ['devicePosture', function () { return hasNav('devicePosture'); }, '设备形态（折叠屏）'],
        ['Web MIDI', function () { return navFn('requestMIDIAccess'); }, '需授权；本程序不请求']
      ]
    },
    {
      title: '输入与用户交互',
      items: [
        ['PointerEvent', function () { return hasGlobal('PointerEvent'); }, '指针事件'],
        ['TouchEvent', function () { return hasGlobal('TouchEvent'); }, '触摸事件'],
        ['Keyboard API', function () { return hasNav('keyboard'); }, '本程序不锁定键盘'],
        ['VirtualKeyboard', function () { return hasNav('virtualKeyboard'); }, '虚拟键盘控制'],
        ['EyeDropper', function () { return hasGlobal('EyeDropper'); }, '屏幕取色器'],
        ['Clipboard', function () { return hasNav('clipboard'); }, '需授权；不读取剪贴板'],
        ['Share', function () { return navFn('share'); }, '需用户手势；本程序不调用'],
        ['Contacts', function () { return hasNav('contacts'); }, '需用户手势；本程序不调用'],
        ['showPicker()', function () { return protoFn(HTMLInputElement, 'showPicker'); }, '原生选择器弹层'],
        ['ClipboardItem', function () { return hasGlobal('ClipboardItem'); }, '剪贴板条目类型'],
        ['DragEvent', function () { return hasGlobal('DragEvent'); }, '拖放事件'],
        ['DataTransfer', function () { return hasGlobal('DataTransfer'); }, '拖放数据传输'],
        ['canShare()', function () { return navFn('canShare'); }, '分享能力查询']
      ]
    },
    {
      title: '安全与隔离',
      items: [
        ['crypto.subtle', function () { return !!(window.crypto && crypto.subtle); }, 'Web Crypto 加密接口'],
        ['WebAuthn (PublicKeyCredential)', function () { return hasGlobal('PublicKeyCredential'); }, '需用户手势；本程序不发起认证'],
        ['Credential Management', function () { return hasNav('credentials'); }, '本程序不读取凭据'],
        ['Trusted Types', function () { return hasGlobal('trustedTypes'); }, 'DOM XSS 防护'],
        ['Sanitizer', function () { return hasGlobal('Sanitizer'); }, 'HTML 净化 API'],
        ['isSecureContext', function () { return tryReturn(function () { return window.isSecureContext; }) === true; }, '当前页面是否安全上下文'],
        ['crossOriginIsolated', function () { return tryReturn(function () { return window.crossOriginIsolated; }) === true; }, '当前页面是否跨源隔离'],
        ['Permissions API', function () { return hasNav('permissions'); }, '仅查询状态，不申请'],
        ['crypto.getRandomValues()', function () { return !!(window.crypto && typeof crypto.getRandomValues === 'function'); }, '密码学随机数']
      ]
    },
    {
      title: '后台与并发',
      items: [
        ['Worker', function () { return hasGlobal('Worker'); }, 'Web Worker'],
        ['SharedWorker', function () { return hasGlobal('SharedWorker'); }, '共享 Worker'],
        ['Service Worker', function () { return hasNav('serviceWorker'); }, '存在；本程序不注册'],
        ['BroadcastChannel', function () { return hasGlobal('BroadcastChannel'); }, '跨标签页广播'],
        ['MessageChannel', function () { return hasGlobal('MessageChannel'); }, '消息通道'],
        ['MessagePort', function () { return hasGlobal('MessagePort'); }, '消息端口'],
        ['Notification', function () { return hasGlobal('Notification'); }, '需授权；本程序不申请'],
        ['PushManager', function () { return hasGlobal('PushManager'); }, '推送订阅管理'],
        ['Background Sync', function () { return hasGlobal('SyncManager'); }, '后台同步'],
        ['Periodic Sync', function () { return hasGlobal('PeriodicSyncManager'); }, '周期后台同步'],
        ['Web Locks', function () { return hasNav('locks'); }, '跨标签页锁'],
        ['Background Fetch', function () { return hasGlobal('BackgroundFetchManager'); }, '后台下载'],
        ['Badging (setAppBadge)', function () { return navFn('setAppBadge'); }, '应用角标']
      ]
    },
    {
      title: 'AI / 本地模型',
      items: [
        ['window.ai', function () { return hasGlobal('ai'); }, '实验性 AI 命名空间'],
        ['LanguageModel', function () { return hasGlobal('LanguageModel') || !!(window.ai && window.ai.languageModel); }, '内置语言模型'],
        ['Translator', function () { return hasGlobal('Translator') || !!(window.ai && window.ai.translator); }, '本地翻译模型'],
        ['LanguageDetector', function () { return hasGlobal('LanguageDetector') || !!(window.ai && window.ai.languageDetector); }, '语种检测模型'],
        ['Summarizer', function () { return hasGlobal('Summarizer') || !!(window.ai && window.ai.summarizer); }, '摘要模型'],
        ['Writer', function () { return hasGlobal('Writer') || !!(window.ai && window.ai.writer); }, '写作模型'],
        ['Rewriter', function () { return hasGlobal('Rewriter') || !!(window.ai && window.ai.rewriter); }, '改写模型'],
        ['Proofreader', function () { return hasGlobal('Proofreader') || !!(window.ai && window.ai.proofreader); }, '校对模型']
      ]
    },
    {
      title: '其他平台能力',
      items: [
        ['PaymentRequest', function () { return hasGlobal('PaymentRequest'); }, '需用户手势；本程序不发起支付'],
        ['WebXR (navigator.xr)', function () { return hasNav('xr'); }, '需用户手势；本程序不请求会话'],
        ['Presentation API', function () { return hasGlobal('PresentationRequest') || hasNav('presentation'); }, '需用户手势；本程序不发起演示'],
        ['IdleDetector', function () { return hasGlobal('IdleDetector'); }, '空闲状态检测'],
        ['Navigation API', function () { return hasGlobal('navigation'); }, '现代导航接口'],
        ['View Transitions', function () { return typeof document.startViewTransition === 'function'; }, '页面过渡动画'],
        ['Popover API', function () { return hasIn(HTMLElement.prototype, 'popover') || protoFn(HTMLElement, 'showPopover'); }, '原生弹出层'],
        ['HTMLDialogElement', function () { return hasGlobal('HTMLDialogElement'); }, '原生对话框元素'],
        ['CSS Highlights', function () { return hasGlobal('Highlight') || !!(window.CSS && CSS.highlights); }, '自定义文本高亮'],
        ['Geolocation', function () { return hasNav('geolocation'); }, '需授权；本程序不定位'],
        ['Fullscreen API', function () { return protoFn(Element, 'requestFullscreen'); }, '全屏接口'],
        ['Screen Orientation', function () { return !!(window.screen && screen.orientation); }, '屏幕方向'],
        ['Local Font Access', function () { return globFn('queryLocalFonts'); }, '需授权；本程序不读取字体'],
        ['BarcodeDetector', function () { return hasGlobal('BarcodeDetector'); }, '条形码识别'],
        ['FaceDetector', function () { return hasGlobal('FaceDetector'); }, '人脸检测'],
        ['TextDetector', function () { return hasGlobal('TextDetector'); }, '文字检测'],
        ['CompressionStream', function () { return hasGlobal('CompressionStream'); }, '压缩流'],
        ['DecompressionStream', function () { return hasGlobal('DecompressionStream'); }, '解压流'],
        ['URLPattern', function () { return hasGlobal('URLPattern'); }, 'URL 模式匹配'],
        ['requestVideoFrameCallback()', function () { return protoFn(HTMLVideoElement, 'requestVideoFrameCallback'); }, '视频帧回调']
      ]
    }
  ];

  function evaluateItemList(defs) {
    var evaluated = { entries: [], names: [], total: 0, avail: 0 };
    for (var i = 0; i < defs.length; i++) {
      var dist = false;
      try {
        dist = !!defs[i][1]();
      } catch (e) {
        dist = false;
      }
      evaluated.total++;
      if (dist) {
        evaluated.avail++;
        evaluated.names.push(defs[i][0]);
      }
      evaluated.entries.push({
        name: defs[i][0],
        available: dist,
        note: defs[i][2] || ''
      });
    }
    return evaluated;
  }

  function buildApiMatrices() {
    var all = { total: 0, avail: 0, names: [], matrices: [], categories: [] };
    API_GROUPS.forEach(function (category) {
      var evaluated = evaluateItemList(category.items);
      all.total += evaluated.total;
      all.avail += evaluated.avail;
      all.names = all.names.concat(evaluated.names);
      all.categories.push({
        title: category.title,
        total: evaluated.total,
        available: evaluated.avail,
        entries: evaluated.entries
      });
      all.matrices.push({
        title: category.title + '（' + evaluated.avail + '/' + evaluated.total + ' 可用）',
        headers: ['能力', '结果', '说明'],
        rows: evaluated.entries.map(function (entry) {
          return [entry.name, entry.available ? '可用' : '不可用', entry.note];
        })
      });
    });
    return all;
  }

  // =================================================================
  // CSS 能力矩阵
  // =================================================================

  function parseCssSheet(text) {
    try {
      if (typeof CSSStyleSheet !== 'function' || !CSSStyleSheet.prototype ||
          typeof CSSStyleSheet.prototype.replaceSync !== 'function') {
        return null;
      }
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      return sheet;
    } catch (e) {
      return null;
    }
  }

  function sheetHasTopRules(text) {
    var sheet = parseCssSheet(text);
    if (!sheet) return null;
    try {
      return sheet.cssRules.length > 0;
    } catch (e) {
      return null;
    }
  }

  function sheetHasNestedRules(text) {
    var sheet = parseCssSheet(text);
    if (!sheet) return null;
    try {
      var top = sheet.cssRules[0];
      return !!(top && top.cssRules && top.cssRules.length > 0);
    } catch (e) {
      return null;
    }
  }

  function mediaSupport(query) {
    try {
      var mql = window.matchMedia(query);
      return !!(mql && mql.media !== 'not all');
    } catch (e) {
      return null;
    }
  }

  function cssRowsWithCount(title, entries) {
    var total = 0;
    var avail = 0;
    var names = [];
    var rows = [];
    entries.forEach(function (entry) {
      total++;
      var value = null;
      try {
        value = entry.test();
      } catch (e) {
        value = null;
      }
      var result;
      if (value === null || value === undefined) {
        result = '无法判断';
      } else if (value) {
        result = '可用';
        avail++;
        names.push(entry.name);
      } else {
        result = '不可用';
      }
      rows.push([entry.name, result, entry.note || '']);
    });
    return {
      matrix: {
        title: title + '（' + avail + '/' + total + ' 可用）',
        headers: ['CSS 能力', '结果', '说明'],
        rows: rows
      },
      entries: rows,
      total: total,
      avail: avail,
      names: names
    };
  }

  function buildCssMatrix() {
    var entries = [
      { name: 'Grid 布局', test: function () { return U.cssSupports('display', 'grid'); }, note: 'display: grid' },
      { name: 'Subgrid', test: function () { return U.cssSupports('grid-template-columns', 'subgrid'); }, note: '子网格布局' },
      { name: 'Flex 容器 gap', test: function () { return U.cssSupports('display', 'flex') && U.cssSupports('gap', '1px'); }, note: 'flex 容器间距' },
      { name: 'Container 查询', test: function () { return U.cssSupports('container-type', 'inline-size'); }, note: '@container 容器查询' },
      { name: ':has() 选择器', test: function () { return U.cssSupportsText('selector(:has(*))'); }, note: '父级选择器' },
      { name: 'CSS 嵌套', test: function () { return sheetHasNestedRules('a { & b { color: red } }'); }, note: '构造样式表解析检测' },
      { name: 'color-mix()', test: function () { return U.cssSupports('color', 'color-mix(in srgb, red, blue)'); }, note: '颜色混合' },
      { name: 'oklch()', test: function () { return U.cssSupports('color', 'oklch(0.5 0.1 120)'); }, note: '广色域颜色函数' },
      { name: 'lch()', test: function () { return U.cssSupports('color', 'lch(50% 40 120)'); }, note: 'CIELAB 颜色函数' },
      { name: 'accent-color', test: function () { return U.cssSupports('accent-color', 'red'); }, note: '表单强调色' },
      { name: 'backdrop-filter', test: function () { return U.cssSupports('backdrop-filter', 'blur(1px)'); }, note: '背景模糊' },
      { name: 'clip-path', test: function () { return U.cssSupports('clip-path', 'inset(0)'); }, note: '裁剪路径' },
      { name: 'aspect-ratio', test: function () { return U.cssSupports('aspect-ratio', '1 / 1'); }, note: '固定宽高比' },
      { name: 'scrollbar-gutter', test: function () { return U.cssSupports('scrollbar-gutter', 'stable'); }, note: '滚动条占位' },
      { name: 'overscroll-behavior', test: function () { return U.cssSupports('overscroll-behavior', 'contain'); }, note: '滚动链控制' },
      { name: 'position: sticky', test: function () { return U.cssSupports('position', 'sticky'); }, note: '粘性定位' },
      { name: '@property', test: function () { return typeof CSS !== 'undefined' && typeof CSS.registerProperty === 'function'; }, note: '自定义属性注册' },
      { name: '@layer', test: function () { return sheetHasTopRules('@layer a { @layer b { color: red } }'); }, note: '级联层' },
      { name: 'light-dark()', test: function () { return U.cssSupports('color', 'light-dark(red, blue)'); }, note: '明暗主题颜色' },
      { name: 'Anchor 定位', test: function () { return U.cssSupports('position-anchor', '--x') || U.cssSupports('anchor-name', '--x'); }, note: '锚点定位' },
      { name: 'text-wrap: balance', test: function () { return U.cssSupports('text-wrap', 'balance'); }, note: '标题自动折行平衡' },
      { name: '滚动驱动动画', test: function () { return U.cssSupports('animation-timeline', 'scroll()') || U.cssSupports('scroll-timeline-name', '--x'); }, note: 'scroll() 时间线' },
      { name: 'View Transitions', test: function () { return typeof document.startViewTransition === 'function'; }, note: 'document.startViewTransition' },
      { name: 'Popover API', test: function () { return hasIn(HTMLElement.prototype, 'popover') || protoFn(HTMLElement, 'showPopover'); }, note: '原生弹出层' },
      { name: 'field-sizing', test: function () { return U.cssSupports('field-sizing', 'content'); }, note: '表单控件自适应' },
      { name: 'interpolate-size', test: function () { return U.cssSupports('interpolate-size', 'allow-keywords'); }, note: '尺寸关键字过渡' },
      { name: '@starting-style', test: function () { return sheetHasNestedRules('div { @starting-style { opacity: 0 } }'); }, note: '入场过渡样式' },
      { name: '@scope', test: function () { return sheetHasTopRules('@scope (div) { a { color: red } }'); }, note: '作用域样式' },
      { name: ':user-valid', test: function () { return U.cssSupportsText('selector(:user-valid)'); }, note: '表单校验态' },
      { name: ':focus-visible', test: function () { return U.cssSupportsText('selector(:focus-visible)'); }, note: '键盘焦点态' },
      { name: ':is() / :where()', test: function () { return U.cssSupportsText('selector(:is(a))') && U.cssSupportsText('selector(:where(a))'); }, note: '选择器分组' },
      { name: 'prefers-color-scheme', test: function () { return mediaSupport('(prefers-color-scheme: dark)'); }, note: '深色模式媒体查询' },
      { name: 'prefers-contrast', test: function () { return mediaSupport('(prefers-contrast: more)'); }, note: '对比度偏好查询' },
      { name: 'prefers-reduced-motion', test: function () { return mediaSupport('(prefers-reduced-motion: reduce)'); }, note: '减弱动效偏好查询' },
      { name: 'color-gamut: p3', test: function () { return mediaSupport('(color-gamut: p3)'); }, note: '广色域媒体查询' }
    ];
    return cssRowsWithCount('CSS 能力', entries);
  }

  // =================================================================
  // WebAssembly 能力矩阵
  // =================================================================

  function wasmZeros(count) {
    var out = [];
    for (var i = 0; i < count; i++) out.push('00');
    return out.join(' ');
  }

  function wasmBytes(hex) {
    var parts = String(hex).trim().split(/\s+/);
    var out = new Uint8Array(parts.length);
    for (var i = 0; i < parts.length; i++) out[i] = parseInt(parts[i], 16);
    return out;
  }

  function wasmAvailable() {
    return typeof WebAssembly !== 'undefined' && !!WebAssembly;
  }

  function wasmMember(name) {
    try {
      return wasmAvailable() && typeof WebAssembly[name] !== 'undefined';
    } catch (e) {
      return false;
    }
  }

  function wasmFeatureList() {
    return [
      {
        label: 'MVP 基础模块',
        hex: '00 61 73 6d 01 00 00 00',
        note: '空模块 validate 通过',
        base: true
      },
      {
        label: '符号扩展 (sign-extension)',
        hex: '00 61 73 6d 01 00 00 00 01 05 01 60 00 01 7f 03 02 01 00 0a 07 01 05 00 41 00 c0 0b',
        note: 'i32.extend8_s 指令'
      },
      {
        label: '多值返回 (multi-value)',
        hex: '00 61 73 6d 01 00 00 00 01 06 01 60 00 02 7f 7f 03 02 01 00 0a 08 01 06 00 41 00 41 00 0b',
        note: '函数返回多个值'
      },
      {
        label: '批量内存 (bulk memory)',
        hex: '00 61 73 6d 01 00 00 00 01 04 01 60 00 00 03 02 01 00 05 03 01 00 01 0a 0e 01 0c 00 41 00 41 00 41 00 fc 0a 00 00 0b',
        note: 'memory.copy 指令'
      },
      {
        label: '引用类型 (reference types)',
        hex: '00 61 73 6d 01 00 00 00 01 05 01 60 00 01 6f 03 02 01 00 0a 06 01 04 00 d0 6f 0b',
        note: 'externref + ref.null'
      },
      {
        label: '固定宽度 SIMD',
        hex: '00 61 73 6d 01 00 00 00 01 04 01 60 00 00 03 02 01 00 0a 17 01 15 00 fd 0c ' +
          wasmZeros(16) + ' 1a 0b',
        note: 'v128.const 指令'
      },
      {
        label: '线程 / 共享内存',
        hex: '00 61 73 6d 01 00 00 00 05 04 01 03 01 01',
        note: '共享内存模块校验'
      },
      {
        label: '异常处理 (exceptions)',
        hex: '00 61 73 6d 01 00 00 00 01 04 01 60 00 00 03 02 01 00 0d 03 01 00 00 0a 08 01 06 00 1f 40 00 0b 0b',
        note: 'tag + try_table 指令'
      },
      {
        label: '尾调用 (tail calls)',
        hex: '00 61 73 6d 01 00 00 00 01 04 01 60 00 00 03 02 01 00 0a 06 01 04 00 12 00 0b',
        note: 'return_call 指令'
      },
      {
        label: '扩展常量 (extended-const)',
        hex: '00 61 73 6d 01 00 00 00 06 09 01 7f 00 41 01 41 02 6a 0b',
        note: '常量表达式算术'
      },
      {
        label: '垃圾回收 (GC)',
        hex: '00 61 73 6d 01 00 00 00 01 03 01 5f 00',
        note: 'struct 类型定义'
      },
      {
        label: '内存 64 位 (memory64)',
        hex: '00 61 73 6d 01 00 00 00 05 03 01 04 01',
        note: '64 位内存索引'
      },
      {
        label: '宽松 SIMD (relaxed SIMD)',
        hex: '00 61 73 6d 01 00 00 00 01 04 01 60 00 00 03 02 01 00 0a 3e 01 3c 00 fd 0c ' +
          wasmZeros(16) + ' fd 0c ' + wasmZeros(16) + ' fd 0c ' + wasmZeros(16) +
          ' fd 85 02 1a 0b',
        note: 'f32x4.qfma 指令'
      },
      {
        label: '多内存 (multi-memory)',
        hex: '00 61 73 6d 01 00 00 00 05 05 02 00 01 00 01',
        note: '模块内定义两个 memory'
      },
      {
        label: '宽算术 (wide arithmetic)',
        hex: '00 61 73 6d 01 00 00 00 01 04 01 60 00 00 03 02 01 00 0a 10 01 0e 00 42 00 42 00 42 00 42 00 fc 13 1a 1a 0b',
        note: 'i64.add128 指令',
        uncertain: true
      }
    ];
  }

  function buildWasm(ctx) {
    var available = wasmAvailable();
    var matrixRows = [];
    var objectRows = [];
    var entries = [];
    var names = [];
    var total = 0;
    var avail = 0;
    var featureTotal = 0;
    var featureAvail = 0;
    var objectAvail = 0;

    var baseOk = null;
    if (available && typeof WebAssembly.validate === 'function') {
      baseOk = U.safe(function () {
        return WebAssembly.validate(wasmBytes('00 61 73 6d 01 00 00 00'));
      }, null);
    }

    var features = wasmFeatureList();
    features.forEach(function (feature) {
      featureTotal++;
      total++;
      var supported = null;
      if (feature.base) {
        supported = baseOk === true;
      } else if (baseOk === true && typeof WebAssembly.validate === 'function') {
        var valid = null;
        try {
          valid = WebAssembly.validate(wasmBytes(feature.hex));
        } catch (e) {
          valid = null;
        }
        supported = valid;
      }
      var result;
      if (supported === true) {
        result = '支持';
        avail++;
        featureAvail++;
        names.push('wasm.feature:' + feature.label);
      } else if (supported === false) {
        result = feature.uncertain ? '未验证' : '不支持';
      } else {
        result = '无法判断';
      }
      var note = feature.note || '';
      if (feature.uncertain && supported !== true) {
        note = '引擎未实现或探测模块编码差异';
      }
      if (baseOk !== true && !feature.base) {
        result = '无法判断';
        note = '基础模块校验失败，探测不可靠';
      }
      entries.push({ name: feature.label, result: result, note: note });
      matrixRows.push([feature.label, result, note]);
    });

    var objectDefs = [
      ['WebAssembly 命名空间', function () { return wasmAvailable(); }, '全局对象存在'],
      ['WebAssembly.Module', function () { return wasmMember('Module'); }, '可编译的模块构造器'],
      ['WebAssembly.Instance', function () { return wasmMember('Instance'); }, '模块实例'],
      ['WebAssembly.compile()', function () { return wasmMember('compile'); }, '异步编译'],
      ['WebAssembly.instantiate()', function () { return wasmMember('instantiate'); }, '异步实例化'],
      ['WebAssembly.validate()', function () { return wasmMember('validate'); }, '字节码校验'],
      ['WebAssembly.compileStreaming()', function () { return wasmMember('compileStreaming'); }, '流式编译'],
      ['WebAssembly.instantiateStreaming()', function () { return wasmMember('instantiateStreaming'); }, '流式实例化'],
      ['WebAssembly.Memory', function () { return wasmMember('Memory'); }, '线性内存'],
      ['WebAssembly.Table', function () { return wasmMember('Table'); }, '函数表'],
      ['WebAssembly.Global', function () { return wasmMember('Global'); }, '全局变量'],
      ['WebAssembly.Tag', function () { return wasmMember('Tag'); }, '异常标签'],
      ['WebAssembly.Exception', function () { return wasmMember('Exception'); }, '异常对象'],
      ['WebAssembly.Function', function () { return wasmMember('Function'); }, 'JS 函数包装'],
      ['WebAssembly.RuntimeError', function () { return wasmMember('RuntimeError'); }, '运行时错误类型'],
      ['Memory.prototype.grow()', function () { return protoFn(WebAssembly.Memory, 'grow'); }, '内存扩容接口']
    ];
    objectDefs.forEach(function (def) {
      total++;
      var ok = false;
      try {
        ok = !!def[1]();
      } catch (e) {
        ok = false;
      }
      if (ok) {
        avail++;
        objectAvail++;
        names.push('wasm.object:' + def[0]);
      }
      entries.push({ name: def[0], available: ok, note: def[2] || '' });
      objectRows.push([def[0], ok ? '可用' : '不可用', def[2] || '']);
    });

    // 内存上限：只有用户主动开启深度探测时才创建小内存（2 页 = 128 KiB）
    if (ctx && ctx.deep === true) {
      var probe = U.safe(function () {
        var memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
        var initialBytes = memory.buffer.byteLength;
        var firstGrow = memory.grow(1);
        // 不同引擎对「超过 maximum」的行为不同：有的返回 -1，有的抛出 RangeError
        var overGrow = null;
        var overError = null;
        try {
          overGrow = memory.grow(1);
        } catch (e) {
          overError = e && e.name ? e.name : 'Error';
        }
        return {
          initialBytes: initialBytes,
          firstGrow: firstGrow,
          overGrow: overGrow,
          overError: overError,
          finalBytes: memory.buffer.byteLength
        };
      }, null);
      if (probe) {
        var limitOk = probe.firstGrow === 1 && (probe.overGrow === -1 || probe.overError !== null);
        objectRows.push([
          'Memory 上限验证（深度）',
          limitOk ? '符合预期' : '结果异常',
          '1→2 页成功，越界被拒绝（' + (probe.overError || ('grow=' + probe.overGrow)) + '）'
        ]);
      } else {
        objectRows.push(['Memory 上限验证（深度）', '失败', '创建小内存时发生异常']);
      }
    } else {
      objectRows.push(['Memory 上限验证', '跳过', '开启深度探测后验证（≤128 KiB）']);
    }

    return {
      available: available,
      baseOk: baseOk,
      matrices: [
        {
          title: 'WebAssembly 特性（' + featureAvail + '/' + featureTotal + ' 支持）',
          headers: ['特性', '结果', '说明'],
          rows: matrixRows
        },
        {
          title: 'WebAssembly 对象与内存（' + objectAvail + '/' + objectDefs.length + ' 可用）',
          headers: ['对象/接口', '结果', '说明'],
          rows: objectRows
        }
      ],
      total: total,
      avail: avail,
      names: names,
      entries: entries
    };
  }

  // =================================================================
  // JavaScript 引擎特性矩阵
  // =================================================================

  function buildJsMatrix() {
    var entries = [
      { name: '可选链 ?.', test: function () { var o = { a: { b: 1 } }; return o.a?.b === 1 && o.x?.y === undefined; }, note: '本采集器脚本自身使用该语法' },
      { name: '空值合并 ??', test: function () { var v = null; return (v ?? 2) === 2; }, note: '本采集器脚本自身使用该语法' },
      { name: '逻辑赋值 ??=', test: function () { var v = null; v ??= 3; return v === 3; }, note: 'ES2021 逻辑赋值' },
      { name: 'BigInt', test: function () { return typeof BigInt === 'function' && typeof BigInt(1) === 'bigint'; }, note: '任意精度整数' },
      { name: 'Array.prototype.at', test: function () { return typeof [].at === 'function' && [1, 2, 3].at(-1) === 3; }, note: '负索引取值' },
      { name: 'Array.prototype.findLast', test: function () { return typeof [].findLast === 'function'; }, note: '' },
      { name: 'Array.prototype.toSorted', test: function () { return typeof [].toSorted === 'function'; }, note: '不可变排序' },
      { name: 'Array.prototype.toReversed', test: function () { return typeof [].toReversed === 'function'; }, note: '不可变反转' },
      { name: 'Array.prototype.with', test: function () { return typeof [].with === 'function'; }, note: '不可变替换' },
      { name: 'Array.prototype.flatMap', test: function () { return typeof [].flatMap === 'function'; }, note: '' },
      { name: 'Object.hasOwn', test: function () { return typeof Object.hasOwn === 'function' && Object.hasOwn({ a: 1 }, 'a'); }, note: '替代 hasOwnProperty' },
      { name: 'Object.fromEntries', test: function () { return typeof Object.fromEntries === 'function'; }, note: '' },
      { name: 'Object.groupBy', test: function () { return typeof Object.groupBy === 'function'; }, note: '按 key 分组' },
      { name: 'Map.groupBy', test: function () { return typeof Map.groupBy === 'function'; }, note: '按 key 分组为 Map' },
      { name: 'Promise.withResolvers', test: function () { return typeof Promise.withResolvers === 'function'; }, note: 'ES2024' },
      { name: 'Promise.any', test: function () { return typeof Promise.any === 'function'; }, note: '' },
      { name: 'Promise.try', test: function () { return typeof Promise.try === 'function'; }, note: '同步异常转 Promise' },
      { name: 'structuredClone', test: function () { return typeof structuredClone === 'function'; }, note: '深拷贝' },
      { name: 'Array.fromAsync', test: function () { return typeof Array.fromAsync === 'function'; }, note: '异步转数组' },
      { name: 'String.isWellFormed', test: function () { return typeof ''.isWellFormed === 'function' && ''.isWellFormed(); }, note: 'UTF-16 合法性检查' },
      { name: 'String.toWellFormed', test: function () { return typeof ''.toWellFormed === 'function'; }, note: '修复孤立代理项' },
      { name: 'String.replaceAll', test: function () { return typeof ''.replaceAll === 'function'; }, note: '' },
      { name: 'RegExp v 标志', test: function () { try { new RegExp('a', 'v'); return true; } catch (e) { return false; } }, note: 'Unicode 集合语法' },
      { name: 'RegExp.escape', test: function () { return typeof RegExp.escape === 'function'; }, note: '正则转义' },
      { name: 'Set.prototype.union', test: function () { return typeof Set.prototype.union === 'function'; }, note: 'Set 方法族' },
      { name: 'Iterator 辅助方法', test: function () { return typeof Iterator !== 'undefined' && typeof Iterator.from === 'function'; }, note: '迭代器工具' },
      { name: 'AbortSignal.timeout', test: function () { return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'; }, note: '超时信号' },
      { name: 'AbortSignal.any', test: function () { return typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function'; }, note: '信号合并' },
      { name: 'Error.cause', test: function () { try { var e = new Error('x', { cause: 1 }); return e.cause === 1; } catch (err) { return false; } }, note: '错误因果链' },
      { name: 'Error.isError', test: function () { return typeof Error.isError === 'function'; }, note: '跨 realm 错误判断' },
      { name: 'Intl.Segmenter', test: function () { return typeof Intl.Segmenter === 'function'; }, note: '文本分段' },
      { name: 'Temporal', test: function () { return typeof Temporal !== 'undefined'; }, note: '现代日期时间 API' },
      { name: 'ShadowRealm', test: function () { return typeof ShadowRealm !== 'undefined'; }, note: '隔离执行环境' },
      { name: 'WeakRef', test: function () { return typeof WeakRef !== 'undefined'; }, note: '弱引用' },
      { name: 'FinalizationRegistry', test: function () { return typeof FinalizationRegistry !== 'undefined'; }, note: '终结器注册' },
      { name: 'Float16Array', test: function () { return typeof Float16Array !== 'undefined'; }, note: '半精度数组' },
      { name: 'Uint8Array.fromBase64', test: function () { return typeof Uint8Array.fromBase64 === 'function'; }, note: 'Base64 编解码' },
      { name: 'Math.sumPrecise', test: function () { return typeof Math.sumPrecise === 'function'; }, note: '精确求和' },
      { name: 'Atomics.waitAsync', test: function () { return typeof Atomics !== 'undefined' && typeof Atomics.waitAsync === 'function'; }, note: '异步等待' },
      { name: 'scheduler.isInputPending', test: function () { return typeof window.scheduler !== 'undefined' && !!window.scheduler && typeof window.scheduler.isInputPending === 'function'; }, note: '输入待处理查询' },
      { name: 'queueMicrotask', test: function () { return typeof queueMicrotask === 'function'; }, note: '微任务调度' },
      { name: 'requestIdleCallback', test: function () { return globFn('requestIdleCallback'); }, note: '空闲回调' },
      { name: 'requestAnimationFrame', test: function () { return globFn('requestAnimationFrame'); }, note: '动画帧回调' },
      { name: 'globalThis', test: function () { return typeof globalThis !== 'undefined'; }, note: '全局对象引用' }
    ];

    var total = 0;
    var avail = 0;
    var names = [];
    var rows = [];
    entries.forEach(function (entry) {
      total++;
      var ok = false;
      try {
        ok = !!entry.test();
      } catch (e) {
        ok = false;
      }
      if (ok) {
        avail++;
        names.push(entry.name);
      }
      rows.push([entry.name, ok ? '可用' : '不可用', entry.note || '']);
    });
    return {
      matrix: {
        title: 'JavaScript 引擎特性（' + avail + '/' + total + ' 可用）',
        headers: ['语言/引擎特性', '结果', '说明'],
        rows: rows
      },
      entries: rows,
      total: total,
      avail: avail,
      names: names
    };
  }

  // =================================================================
  // 短散列
  // =================================================================

  async function shortHash(text) {
    var hex = await U.withTimeout(U.sha256Hex(text), 800, null);
    if (hex && typeof hex === 'string') return hex.slice(0, 16);
    return U.fnv1a(text).slice(0, 16);
  }

  // =================================================================
  // 注册采集器
  // =================================================================

  DJT.registerCollector({
    id: 'capabilities',
    tab: 'capability',
    title: '能力探测',
    icon: 'capability',
    order: 80,
    summary: 'Web API、CSS、WebAssembly 与 JS 引擎特性矩阵',

    async run(ctx) {
      try {
        var startedAt = U.now();
        if (ctx && ctx.progress) ctx.progress('正在探测 Web API 能力…');

        var api = buildApiMatrices();
        if (ctx && ctx.progress) ctx.progress('正在探测 CSS 与 WebAssembly 能力…');
        var css = buildCssMatrix();
        var wasm = buildWasm(ctx);
        if (ctx && ctx.progress) ctx.progress('正在探测 JavaScript 引擎特性…');
        var js = buildJsMatrix();

        if (ctx && ctx.progress) ctx.progress('正在计算能力指纹…');

        // capabilities.features：所有可用能力名字排序后拼接的短散列
        var featureNames = []
          .concat(api.names)
          .concat(css.names.map(function (name) { return 'css:' + name; }))
          .concat(wasm.names)
          .concat(js.names.map(function (name) { return 'js:' + name; }));
        featureNames.sort();
        var featuresHash = await shortHash(featureNames.join('\n'));

        var wasmNames = wasm.names.slice().sort();
        var wasmHash = await shortHash(wasmNames.join('\n'));

        var elapsedMs = Math.round(U.now() - startedAt);
        var probeTotal = api.total + css.total + wasm.total + js.total;
        var probeAvail = api.avail + css.avail + wasm.avail + js.avail;

        var matrices = [];
        api.matrices.forEach(function (matrix) { matrices.push(matrix); });
        matrices.push(css.matrix);
        wasm.matrices.forEach(function (matrix) { matrices.push(matrix); });
        matrices.push(js.matrix);

        var groups = [
          U.group('探测概览', [
            U.row('探测方式', '仅接口存在性与语法能力查询'),
            U.row('Web API 能力', api.avail + ' / ' + api.total + ' 可用'),
            U.row('CSS 能力', css.avail + ' / ' + css.total + ' 可用'),
            U.row('WebAssembly', wasm.avail + ' / ' + wasm.total + ' 项可用'),
            U.row('JavaScript 引擎特性', js.avail + ' / ' + js.total + ' 可用'),
            U.row('探测项合计', probeTotal + ' 项，其中 ' + probeAvail + ' 项可用'),
            U.row('探测耗时', U.formatDuration(elapsedMs))
          ]),
          U.group('安全边界', [
            U.row('未实例化敏感组件', '未创建摄像头/麦克风/蓝牙/串口/文件选择器实例'),
            U.row('未申请权限', '未调用任何授权接口，不会弹出权限框'),
            U.row('未联网', '未发起任何网络请求；网络接口只做存在性检查'),
            U.row('未写入存储', '未写入任何客户端存储'),
            U.row('结果含义', '“可用”仅表示接口在当前浏览器存在，不代表已授权或实际可用')
          ])
        ];

        return {
          groups: groups,
          artifacts: {
            badges: [
              {
                title: '能力概览',
                items: [
                  { label: 'Web API', state: 'info', note: api.avail + ' / ' + api.total + ' 可用' },
                  { label: 'CSS', state: 'info', note: css.avail + ' / ' + css.total + ' 可用' },
                  { label: 'WebAssembly', state: wasm.avail > 0 ? 'partial' : 'no', note: wasm.avail + ' / ' + wasm.total + ' 项' },
                  { label: 'JS 特性', state: 'info', note: js.avail + ' / ' + js.total + ' 可用' }
                ]
              }
            ],
            matrices: matrices
          },
          facts: {
            capabilityCount: api.avail
          },
          findings: [
            U.finding(
              'capability.high-surface',
              'medium',
              '大量高能力 Web API 默认可见',
              '即使不申请任何权限，页面也能枚举 WebGPU、WebCodecs、音视频、传感器、WebAssembly 等接口与特性，组合起来足以区分浏览器版本与硬件档位；本程序只做存在性查询，不会实际调用。',
              '按需启用或禁用高级 API（企业环境可用权限策略），或使用配置一致的标准浏览器来降低区分度。'
            ),
            U.finding(
              'capability.hardware-enumeration',
              'low',
              '硬件与传感器接口可被静默枚举',
              '蓝牙、USB、串口、HID、游戏手柄与传感器等接口无需授权即可探测存在性，可据此外推设备形态与外设配置，但实际使用仍需要用户授权。',
              '仅向必要的网站授予硬件权限；浏览器与操作系统通常会按权限策略限制这些接口。'
            )
          ],
          hashSignals: {
            'capabilities.features': featuresHash,
            'capabilities.wasm': wasmHash
          },
          raw: {
            webApis: {
              total: api.total,
              available: api.avail,
              categories: api.categories
            },
            css: {
              total: css.total,
              available: css.avail,
              entries: css.entries
            },
            wasm: {
              available: wasm.available,
              baseOk: wasm.baseOk,
              total: wasm.total,
              availableCount: wasm.avail,
              entries: wasm.entries
            },
            js: {
              total: js.total,
              available: js.avail,
              entries: js.entries
            },
            probeTotal: probeTotal,
            probeAvailable: probeAvail,
            elapsedMs: elapsedMs
          }
        };
      } catch (error) {
        // 异常路径也要返回可渲染的错误组
        return {
          groups: [
            U.group('采集失败', [
              U.row('错误信息', String(error && error.message ? error.message : error)),
              U.row('说明', '能力探测采集器发生异常，请刷新页面重试。')
            ])
          ],
          raw: {
            error: String(error && error.message ? error.message : error)
          }
        };
      }
    }
  });
})();
