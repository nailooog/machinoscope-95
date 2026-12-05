/*
 * 读机术 · 安全自查
 * ------------------------------------------------------------------
 * 最后运行的采集器（order 90），读取 ctx.results 中已完成的采集结果，
 * 生成安全暴露面、权限状态矩阵、加固建议与零外联审计摘要。
 *
 * 安全边界：
 *   - 只被动读取；不发起任何网络请求；
 *   - 只调用 navigator.permissions.query 查询状态，绝不 request；
 *   - 不调用任何授权/交互 API，不读写用户文件、剪贴板、Cookie 值；
 *   - 不包含、不执行任何漏洞利用代码。
 */
(function () {
  'use strict';

  var U = DJT.util;

  // =================================================================
  // 权限名清单：只查询状态，绝不申请
  // =================================================================
  var PERMISSION_SPECS = [
    ['geolocation', '地理位置', '定位权限状态；本程序不请求位置，只读取状态'],
    ['notifications', '通知', '通知展示权限；授权请求入口已被 guard 拒绝'],
    ['push', '推送', '推送订阅状态；需要后端服务，本程序不连接'],
    ['midi', 'MIDI 设备', 'MIDI 访问；请求入口已被 guard 拒绝'],
    ['camera', '摄像头', '摄像头访问；本程序不申请，只查询状态'],
    ['microphone', '麦克风', '麦克风访问；本程序不申请，只查询状态'],
    ['background-sync', '后台同步', '后台同步注册；本程序不注册'],
    ['ambient-light-sensor', '环境光传感器', '传感器权限；部分浏览器限制或移除'],
    ['accelerometer', '加速度计', '运动传感器；状态本身可反映用户设置'],
    ['gyroscope', '陀螺仪', '运动传感器；状态本身可反映用户设置'],
    ['magnetometer', '磁力计', '传感器权限；多数桌面浏览器不支持'],
    ['clipboard-read', '剪贴板读取', '本程序不读取剪贴板内容'],
    ['clipboard-write', '剪贴板写入', '本程序不写入剪贴板'],
    ['payment-handler', '支付处理', '支付接口；本程序不使用'],
    ['persistent-storage', '持久存储', '持久化存储状态；本程序不写入'],
    ['screen-wake-lock', '屏幕唤醒锁', '保持屏幕常亮的权限'],
    ['window-management', '窗口管理', '多屏窗口管理权限'],
    ['local-fonts', '本地字体', '本地字体枚举权限（Chromium 支持）'],
    ['storage-access', '存储访问', '第三方 Cookie 存储访问权限'],
    ['top-level-storage-access', '顶层存储访问', '顶层站点的存储访问权限'],
    ['idle-detection', '空闲检测', '用户空闲状态检测权限'],
    ['speaker-selection', '扬声器选择', '音频输出设备选择权限'],
    ['keyboard-lock', '键盘锁定', '键盘捕获权限'],
    ['pointer-lock', '指针锁定', '鼠标指针锁定权限'],
    ['display-capture', '屏幕捕获', '屏幕捕获权限；捕获入口已被 guard 拒绝'],
    ['captured-surface-control', '捕获表面控制', '屏幕捕获相关控制权限'],
    ['fullscreen', '全屏', '全屏显示权限'],
    ['nfc', 'NFC', '近场通信；请求入口已被 guard 拒绝'],
    ['bluetooth', '蓝牙', '蓝牙设备访问；请求入口已被 guard 拒绝'],
    ['usb', 'USB 设备', 'USB 设备访问；请求入口已被 guard 拒绝'],
    ['serial', '串口', '串口设备访问；请求入口已被 guard 拒绝'],
    ['hid', 'HID 设备', '人机接口设备访问；请求入口已被 guard 拒绝']
  ];

  var SENSITIVE_PERMISSIONS = {
    geolocation: true,
    notifications: true,
    camera: true,
    microphone: true,
    midi: true,
    'clipboard-read': true,
    'display-capture': true,
    bluetooth: true,
    usb: true,
    serial: true,
    hid: true,
    nfc: true,
    'local-fonts': true,
    'idle-detection': true
  };

  var PERMISSION_LABELS = {};
  PERMISSION_SPECS.forEach(function (spec) { PERMISSION_LABELS[spec[0]] = spec[1]; });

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
    return value !== null && value !== undefined && value !== '' && value !== 'unknown' &&
      value !== '—' && value !== '未暴露' && value !== '未读取' && value !== '不适用';
  }

  function progress(ctx, text) {
    try {
      if (ctx && typeof ctx.progress === 'function') ctx.progress(text);
    } catch (e) { /* ignore */ }
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    var number = Number(value);
    return isFinite(number) ? number : null;
  }

  function boolLabel(value) {
    if (value === true) return '是';
    if (value === false) return '否';
    return '未知';
  }

  function valueOf(facts, keys) {
    for (var i = 0; i < keys.length; i++) {
      var value = facts[keys[i]];
      if (has(value)) return value;
    }
    return null;
  }

  function valueText(facts, keys, fallback) {
    var value = valueOf(facts, keys);
    return has(value) ? txt(value) : (fallback || '未读取');
  }

  function sampleText(value, limit) {
    if (value === null || value === undefined || value === '') return '';
    var list = Array.isArray(value) ? value : txt(value).split(/[,，、;；]\s*/);
    return list.slice(0, limit || 3).map(txt).join('、');
  }

  function listText(value, limit) {
    if (value === null || value === undefined) return '';
    var list = Array.isArray(value) ? value : [value];
    return list.slice(0, limit || 10).map(function (item) { return txt(item); }).join('、');
  }

  // =================================================================
  // 从已完成采集结果中提取数据
  // =================================================================
  function mergeFacts(results) {
    var merged = {};
    var completed = [];
    try {
      Object.keys(results || {}).forEach(function (id) {
        completed.push(id);
        var result = results[id];
        var facts = result && result.facts;
        if (!facts || typeof facts !== 'object') return;
        Object.keys(facts).forEach(function (key) {
          if (!has(merged[key])) merged[key] = facts[key];
        });
      });
    } catch (e) { /* ignore */ }
    return { facts: merged, completed: completed };
  }

  /**
   * 在已完成采集结果中按字段名做有限深度搜索（只读，最多 3 层）。
   * 用于拿不到标准 facts 键、但 raw 中含有的信息（例如 UA 字符串）。
   */
  function deepFind(results, keys, maxDepth) {
    var found = null;
    var targetKeys = keys || [];
    var limit = maxDepth === undefined ? 3 : maxDepth;
    function walk(node, depth) {
      if (found !== null || node === null || node === undefined || depth > limit) return;
      var type = typeof node;
      if (type === 'string' || type === 'number' || type === 'boolean') return;
      if (type !== 'object') return;
      if (Object.prototype.toString.call(node) === '[object Array]') {
        for (var i = 0; i < node.length && i < 30; i++) walk(node[i], depth + 1);
        return;
      }
      for (var key in node) {
        if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
        var value = node[key];
        if (targetKeys.indexOf(key) !== -1 && has(value)) {
          found = value;
          return;
        }
        walk(value, depth + 1);
      }
    }
    try {
      walk(results, 0);
    } catch (e) { /* ignore */ }
    return found;
  }

  function networkInfo(results) {
    var result = results && results.network;
    var facts = result && result.facts ? result.facts : {};
    var raw = result && result.raw ? result.raw : {};
    var webrtc = raw.webrtc || {};
    var codecs = raw.codecs || {};
    var candidates = webrtc.counts && typeof webrtc.counts.total === 'number'
      ? webrtc.counts.total
      : (typeof facts.rtcCandidates === 'number' ? facts.rtcCandidates : null);
    return {
      available: !!result,
      online: has(facts.online) ? txt(facts.online) : null,
      effectiveType: has(facts.effectiveType) ? txt(facts.effectiveType) : null,
      networkType: has(facts.networkType) ? txt(facts.networkType) : null,
      rtcCandidates: candidates,
      rtcMdns: webrtc.counts ? (webrtc.mdns ? '是' : '否') : (has(facts.rtcMdns) ? txt(facts.rtcMdns) : null),
      audioCodecs: Array.isArray(codecs.audio) ? codecs.audio.length : null,
      videoCodecs: Array.isArray(codecs.video) ? codecs.video.length : null
    };
  }

  // =================================================================
  // 权限状态（只查询，不申请）
  // =================================================================
  function emptyPermissions() {
    return {
      entries: [],
      counts: { granted: 0, denied: 0, prompt: 0, unsupported: 0, unknown: 0 },
      supported: [],
      grantedSensitive: [],
      total: 0,
      error: null
    };
  }

  function collectPermissions() {
    return U.safeAsync(async function () {
      var out = emptyPermissions();
      var tasks = PERMISSION_SPECS.map(function (spec) {
        return U.withTimeout(U.permissionQuery(spec[0]), 700, 'unsupported').then(function (state) {
          var value = state || 'unknown';
          return {
            name: spec[0],
            label: spec[1],
            note: spec[2],
            state: value,
            stateLabel: U.PERMISSION_LABELS[value] || value
          };
        });
      });
      var entries = await U.withTimeout(Promise.all(tasks), 2600, null);
      if (!entries) {
        out.error = '权限状态查询整体超时';
        entries = PERMISSION_SPECS.map(function (spec) {
          return {
            name: spec[0],
            label: spec[1],
            note: spec[2],
            state: 'unknown',
            stateLabel: U.PERMISSION_LABELS.unknown
          };
        });
      }
      out.entries = entries;
      out.total = entries.length;
      var supported = [];
      entries.forEach(function (entry) {
        if (out.counts[entry.state] === undefined) {
          out.counts.unknown++;
        } else {
          out.counts[entry.state]++;
        }
        if (entry.state !== 'unsupported') supported.push(entry.name);
        if (entry.state === 'granted' && SENSITIVE_PERMISSIONS[entry.name]) {
          out.grantedSensitive.push(entry.label + '（' + entry.name + '）');
        }
      });
      out.supported = U.sortStrings(U.unique(supported));
      return out;
    }, emptyPermissions());
  }

  // =================================================================
  // 权限策略（Feature / Permissions Policy）
  // =================================================================
  function collectFeaturePolicy() {
    var out = {
      api: null,
      allowedCount: null,
      allowedSample: [],
      geolocation: null,
      camera: null,
      microphone: null,
      error: null
    };
    var policy = null;
    try {
      if (typeof document !== 'undefined' && document.featurePolicy) {
        policy = document.featurePolicy;
        out.api = 'document.featurePolicy';
      }
    } catch (e) { /* ignore */ }
    if (!policy) {
      try {
        if (typeof document !== 'undefined' && document.permissionsPolicy) {
          policy = document.permissionsPolicy;
          out.api = 'document.permissionsPolicy';
        }
      } catch (e) { /* ignore */ }
    }
    if (!policy) {
      out.error = '浏览器不暴露权限策略对象';
      return out;
    }
    try {
      if (typeof policy.allowedFeatures === 'function') {
        var allowed = policy.allowedFeatures();
        if (Array.isArray(allowed)) {
          out.allowedCount = allowed.length;
          out.allowedSample = allowed.slice(0, 15);
        }
      }
    } catch (e) {
      out.error = 'allowedFeatures() 不可用';
    }
    ['geolocation', 'camera', 'microphone'].forEach(function (feature) {
      try {
        if (typeof policy.getAllowlistForFeature === 'function') {
          var allowlist = policy.getAllowlistForFeature(feature);
          out[feature] = Array.isArray(allowlist) ? allowlist : null;
        }
      } catch (e) {
        out[feature] = null;
      }
    });
    return out;
  }

  // =================================================================
  // 零外联审计（只读 guard 记录，不制造请求）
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

  function collectAudit(ctx) {
    var guard = null;
    // 优先取 guard 的最新快照，确保包含扫描期间发生的所有拦截；失败再退回 ctx.guard。
    try {
      if (DJT.guard && typeof DJT.guard.snapshot === 'function') guard = DJT.guard.snapshot();
    } catch (e) { /* ignore */ }
    if (!guard && ctx && ctx.guard && typeof ctx.guard === 'object') guard = ctx.guard;
    guard = guard || {};
    var attempts = Array.isArray(guard.attempts) ? guard.attempts : [];
    var permissionAttempts = Array.isArray(guard.permissionAttempts) ? guard.permissionAttempts : [];
    var rawResources = Array.isArray(guard.resources) ? guard.resources : [];
    var resources = rawResources.map(function (item) {
      if (!item || item.local === false) return item;
      var copy = {};
      Object.keys(item).forEach(function (key) { copy[key] = item[key]; });
      copy.name = displayResourceName(item.name);
      return copy;
    });
    var externalResources = Array.isArray(guard.externalResources) ? guard.externalResources : rawResources.filter(function (item) {
      return item && item.local === false;
    });
    var violations = Array.isArray(guard.violations) ? guard.violations : [];
    var kinds = {};
    attempts.forEach(function (item) {
      var kind = txt(item && item.kind) || 'unknown';
      kinds[kind] = (kinds[kind] || 0) + 1;
    });
    return {
      installedAt: guard.installedAt || null,
      attempts: attempts,
      permissionAttempts: permissionAttempts,
      resources: resources,
      externalResources: externalResources,
      localCount: resources.length - externalResources.length,
      violations: violations,
      iceStripped: Number(guard.iceStripped) || 0,
      kinds: kinds,
      clean: attempts.length === 0 &&
        permissionAttempts.length === 0 &&
        externalResources.length === 0 &&
        violations.length === 0
    };
  }

  // =================================================================
  // 已暴露信息清单
  // =================================================================
  function addExposure(rows, counts, category, readable, what, sensitivity, note) {
    rows.push({
      category: category,
      readable: !!readable,
      what: what,
      sensitivity: sensitivity,
      note: note
    });
    if (!readable) return;
    if (sensitivity === '高') counts.high++;
    else if (sensitivity === '中') counts.medium++;
    else if (sensitivity === '低') counts.low++;
  }

  function buildExposure(facts, net, permissions, results) {
    var rows = [];
    var counts = { high: 0, medium: 0, low: 0 };

    var canvasHash = valueOf(facts, ['canvasHash']);
    addExposure(rows, counts, 'Canvas 渲染指纹',
      !!canvasHash,
      canvasHash ? '已读取（散列 ' + U.hashPreview(txt(canvasHash), 2) + '）' : '未读取（对应采集器未返回散列）',
      '高',
      '无需授权；不同 GPU/字体/驱动的渲染像素存在细微差异');

    var webglHash = valueOf(facts, ['webglHash']);
    addExposure(rows, counts, 'WebGL / GPU 渲染指纹',
      !!webglHash,
      webglHash ? '已读取（散列 ' + U.hashPreview(txt(webglHash), 2) + '）' : '未读取（对应采集器未返回散列）',
      '高',
      '无需授权；WebGL 参数与渲染结果组合稳定，可区分设备与驱动');

    var audioHash = valueOf(facts, ['audioHash']);
    addExposure(rows, counts, '音频栈指纹',
      !!audioHash,
      audioHash ? '已读取（散列 ' + U.hashPreview(txt(audioHash), 2) + '）' : '未读取（对应采集器未返回散列）',
      '高',
      '离屏音频处理无需授权；混音/重采样实现差异可区分浏览器环境');

    var fontCount = valueOf(facts, ['fontCount']);
    var fontSamples = valueOf(facts, ['fontSamples']);
    var fontWhat = '未读取（对应采集器未返回）';
    if (has(fontCount)) {
      fontWhat = '已发现 ' + txt(fontCount) + ' 个字体';
      var sample = sampleText(fontSamples, 3);
      if (sample) fontWhat += '，如 ' + sample;
    }
    addExposure(rows, counts, '系统字体列表', has(fontCount), fontWhat, '高',
      '字体组合是稳定指纹；仅测量系统字体，不加载外部字体');

    var mediaCount = valueOf(facts, ['mediaDeviceCount']);
    addExposure(rows, counts, '媒体设备数量/标签',
      has(mediaCount),
      has(mediaCount) ? '已读取 ' + txt(mediaCount) + ' 个摄像头/麦克风/扬声器设备' : '未读取（对应采集器未返回）',
      '高',
      '无需授权即可读数量；设备名称标签通常为空，授权后才可能完整暴露');

    var voiceCount = valueOf(facts, ['voiceCount']);
    addExposure(rows, counts, 'TTS 语音列表',
      has(voiceCount),
      has(voiceCount) ? '已读取 ' + txt(voiceCount) + ' 个系统语音' : '未读取（对应采集器未返回）',
      '高',
      '语音数量与名称因操作系统、语言包不同，可缩小设备范围');

    var uaChParts = [];
    var arch = valueOf(facts, ['arch']);
    var bitness = valueOf(facts, ['bitness']);
    var model = valueOf(facts, ['model']);
    var osVersion = valueOf(facts, ['osVersion']);
    if (has(arch)) uaChParts.push('架构 ' + txt(arch));
    if (has(bitness)) uaChParts.push('位数 ' + txt(bitness));
    if (has(model)) uaChParts.push('机型 ' + txt(model));
    if (has(osVersion)) uaChParts.push('系统版本 ' + txt(osVersion));
    addExposure(rows, counts, 'UA-CH 高熵字段', uaChParts.length > 0,
      uaChParts.length ? '已读取：' + uaChParts.join('，') : '未读取（浏览器不支持或采集器未返回）',
      '高',
      'Chromium 的高熵 UA-CH 需要站点主动请求，但无需用户授权');

    var gpuApi = txt(valueOf(facts, ['gpuApi']) || '');
    var webgpu = /webgpu/i.test(gpuApi);
    addExposure(rows, counts, 'WebGPU 适配器信息', webgpu,
      webgpu ? '已检测到 WebGPU（' + U.truncate(gpuApi, 60) + '）' : (gpuApi ? '未检测到 WebGPU（' + U.truncate(gpuApi, 60) + '）' : '未读取（对应采集器未返回）'),
      '高',
      '支持 WebGPU 时，适配器厂商/架构/描述等信息可被页面读取');

    var storageQuota = valueOf(facts, ['storageQuota']);
    var diskGuess = valueOf(facts, ['diskGuess']);
    var storageParts = [];
    if (has(storageQuota)) storageParts.push('存储配额 ' + txt(storageQuota));
    if (has(diskGuess)) storageParts.push('磁盘估计 ' + txt(diskGuess));
    addExposure(rows, counts, '磁盘/存储容量估计', storageParts.length > 0,
      storageParts.length ? '已读取：' + storageParts.join('；') : '未读取（对应采集器未返回）',
      '高',
      '配额与容量档位可辅助指纹；本程序不写磁盘、不做大内存分配');

    var battery = valueOf(facts, ['battery']);
    addExposure(rows, counts, '电池状态', has(battery),
      has(battery) ? '已读取：' + U.truncate(txt(battery), 80) : '不可读（Battery API 已在多数浏览器移除或限制）',
      '高',
      '若可读，电量/充电变化曾被用于跨站关联；当前多数浏览器已移除该 API');

    var gpuVendor = valueOf(facts, ['gpuVendor']);
    var gpuRenderer = valueOf(facts, ['gpuRenderer']);
    addExposure(rows, counts, 'GPU 型号/渲染器', has(gpuVendor) || has(gpuRenderer),
      has(gpuVendor) || has(gpuRenderer)
        ? '已读取：' + U.truncate([txt(gpuVendor), txt(gpuRenderer)].filter(Boolean).join(' / '), 100)
        : '未读取（对应采集器未返回）',
      '中',
      'GPU 型号重复度较高，指纹价值弱于渲染结果本身');

    var screen = valueOf(facts, ['screen']);
    var dpr = valueOf(facts, ['dpr']);
    var colorDepth = valueOf(facts, ['colorDepth']);
    var screenParts = [];
    if (has(screen)) screenParts.push('分辨率 ' + txt(screen));
    if (has(dpr)) screenParts.push('像素比 ' + txt(dpr));
    if (has(colorDepth)) screenParts.push('色深 ' + txt(colorDepth));
    addExposure(rows, counts, '屏幕尺寸/缩放/色深', screenParts.length > 0,
      screenParts.length ? '已读取：' + screenParts.join('，') : '未读取（对应采集器未返回）',
      '中',
      '屏幕参数配合窗口尺寸可辅助识别设备类别');

    var timezone = valueOf(facts, ['timezone']);
    var locale = valueOf(facts, ['locale']);
    var languages = valueOf(facts, ['languages']);
    var localeParts = [];
    if (has(timezone)) localeParts.push('时区 ' + txt(timezone));
    if (has(locale)) localeParts.push('区域 ' + txt(locale));
    if (has(languages)) localeParts.push('语言 ' + U.truncate(listText(languages, 4), 60));
    addExposure(rows, counts, '时区/语言/Intl', localeParts.length > 0,
      localeParts.length ? '已读取：' + localeParts.join('，') : '未读取（对应采集器未返回）',
      '中',
      'Intl 与时间格式差异可缩小地区/系统范围');

    var rtcWhat = '未读取（network 采集器未返回）';
    if (net.rtcCandidates !== null) {
      rtcWhat = '已读取 ' + net.rtcCandidates + ' 个本机候选';
      if (net.rtcCandidates > 0) {
        if (net.rtcMdns === '是') rtcWhat += '（已用 mDNS 混淆）';
        else if (net.rtcMdns === '否') rtcWhat += '（未使用 mDNS，见“网络与连接”）';
      }
    }
    addExposure(rows, counts, 'WebRTC 本机候选', net.rtcCandidates !== null, rtcWhat, '中',
      '空 iceServers 下的本机候选；现代浏览器通常用 mDNS 隐藏私有 IP');

    var permissionWhat = '未读取（权限查询失败）';
    if (permissions.total > 0) {
      permissionWhat = '已暴露 ' + permissions.supported.length + ' 项权限状态（已授权 ' +
        permissions.counts.granted + ' / 已拒绝 ' + permissions.counts.denied +
        ' / 未决定 ' + permissions.counts.prompt + '）';
    }
    addExposure(rows, counts, '权限状态（Permissions API）', permissions.total > 0, permissionWhat, '中',
      '无需授权即可逐项查询；prompt 不代表已授权，只表示用户尚未决定');

    var deviceParts = [];
    var deviceClass = valueOf(facts, ['deviceClass']);
    var deviceMemory = valueOf(facts, ['deviceMemoryGB']);
    var cpuThreads = valueOf(facts, ['cpuThreads']);
    if (has(deviceClass)) deviceParts.push('类型 ' + txt(deviceClass));
    if (has(deviceMemory)) deviceParts.push('内存档 ' + txt(deviceMemory));
    if (has(cpuThreads)) deviceParts.push('线程 ' + txt(cpuThreads));
    addExposure(rows, counts, '设备类型/内存/核心数', deviceParts.length > 0,
      deviceParts.length ? '已读取：' + deviceParts.join('，') : '未读取（对应采集器未返回）',
      '中',
      '弱指纹，常与 UA-CH、GPU 信息组合使用');

    var userAgent = valueOf(facts, ['ua', 'userAgent']);
    if (!has(userAgent)) userAgent = deepFind(results, ['ua', 'userAgent', 'userAgentString'], 3);
    addExposure(rows, counts, 'User-Agent 字符串', has(userAgent),
      has(userAgent) ? '已读取：' + U.truncate(txt(userAgent), 80) : '未读取（对应采集器未返回 UA）',
      '低',
      '传统浏览器标识；Chromium 正逐步以 UA-CH 替代');

    var netParts = [];
    if (net.online) netParts.push('在线状态 ' + net.online);
    if (net.networkType) netParts.push('连接类型 ' + net.networkType);
    if (net.effectiveType) netParts.push('有效类型 ' + net.effectiveType);
    addExposure(rows, counts, '在线状态/连接类型', netParts.length > 0,
      netParts.length ? '已读取：' + netParts.join('，') : '未读取（network 采集器未返回）',
      '低',
      '数值由浏览器粗化，易变，不宜作为稳定指纹');

    var codecParts = [];
    if (net.audioCodecs !== null) codecParts.push('音频 ' + net.audioCodecs + ' 项');
    if (net.videoCodecs !== null) codecParts.push('视频 ' + net.videoCodecs + ' 项');
    addExposure(rows, counts, '音视频编解码能力', codecParts.length > 0,
      codecParts.length ? '已读取：' + codecParts.join('，') : '未读取（network 采集器未返回）',
      '低',
      '静态能力列表，可反映系统媒体栈');

    return { rows: rows, counts: counts };
  }

  // =================================================================
  // 无法读取 / 需要许可的信息
  // =================================================================
  function buildUnreadable() {
    return [
      ['精确地理位置', '需要定位权限并由用户确认，无权限时无法读取经纬度', '用户授权定位后可能获取', '只查询权限状态，不请求定位'],
      ['摄像头画面 / 麦克风声音', '需要媒体权限与用户手势，打开设备必然弹窗', '授权后可读取画面与声音', '不申请；授权入口已被 guard 拒绝'],
      ['屏幕内容 / 窗口捕获', '必须由用户手动选择捕获源', '用户选择后可录制屏幕内容', '不申请'],
      ['剪贴板内容', '读取剪贴板需要权限或用户手势', '授权后可能读到文本/图片', '不读取'],
      ['本地文件内容 / 目录列表', '文件选择器需要用户手势，浏览器不提供静默目录枚举', '用户选择文件/目录后可读其内容', '不申请、不读取'],
      ['通讯录 / 日历', 'Web 没有通用的静默读取 API', '授权或安装原生程序后可能读取', '不申请'],
      ['公网 IP / ISP / 网络定位', '只能由服务端或 STUN/TURN 服务告知页面', '连接外部服务或安装原生程序后可能获取', '本程序禁止任何外部连接'],
      ['Wi-Fi SSID / BSSID', '浏览器不向页面暴露；移动系统还需定位权限', '原生程序配合位置权限可能读取', '无法读取，不申请'],
      ['MAC 地址 / 硬件序列号', '浏览器沙箱不暴露硬件标识', '原生程序可读取', '无法读取'],
      ['已安装应用列表', '浏览器沙箱不暴露', '原生程序可枚举', '无法读取'],
      ['操作系统用户名 / 主机名', '浏览器不暴露；WebRTC 的 mDNS 也会隐藏主机名', '原生程序可读取', '无法读取'],
      ['进程列表', '浏览器沙箱不暴露', '系统工具或原生程序可读取', '无法读取'],
      ['局域网设备扫描', '浏览器不能主动扫描内网；本程序也不访问 WebRTC 候选地址', '原生扫描工具可枚举内网设备', '不扫描、不访问任何地址'],
      ['浏览器保存的密码 / Cookie 内容', 'httpOnly Cookie 不可读，密码库不暴露给页面', '浏览器设置或原生程序可访问', '不读取 Cookie（连条目数也不读）'],
      ['其他站点的数据', '同源策略隔离，绕过需要漏洞利用', '正常网页通常无法读取', '只读本页面数据'],
      ['系统通知内容', '页面只能显示通知，不能读取其他应用的通知', '原生程序可读取通知', '不申请'],
      ['蓝牙 / USB / 串口设备数据', '需要设备选择手势与权限', '用户授权后可访问所选设备', '请求入口已被 guard 拒绝，不申请'],
      ['运动传感器精确数据', '需要权限策略与用户授权（部分平台）', '授权后可读取加速度/陀螺仪数据', '不申请']
    ];
  }

  // =================================================================
  // 加固建议
  // =================================================================
  function buildAdvice() {
    return [
      ['高', '保持浏览器与系统更新', '修复已知漏洞的最直接方式；长期不更新的内核本身也更容易被指纹识别并利用'],
      ['高', '使用抗指纹浏览器或加固配置', 'Firefox 严格增强追踪保护（RFP）、Brave、Tor Browser 等可统一或随机化部分指纹；取舍：RFP 可能破坏部分网站样式/功能，Tor 速度较慢且部分服务限制访问，Brave 仍是 Chromium 内核'],
      ['高', '按站点限制不必要的 JavaScript', 'uBlock Origin、uMatrix、NoScript 等可显著减少被动采集面；取舍：彻底禁用 JS 会让大量站点不可用，建议按站点放行'],
      ['中', '定期检查并撤销站点权限', '在浏览器设置中逐项检查摄像头、麦克风、定位、通知、剪贴板等授权；权限状态本身也会泄露使用痕迹'],
      ['中', '物理遮挡或系统级禁用摄像头/麦克风', '遮挡盖成本低且可靠；系统级禁用可防误触。本程序不会取流，因此不影响本次扫描'],
      ['中', '定期清理站点数据', '清理 Cookie/缓存可减少跨站关联，但不会改变硬件与渲染指纹，不能当作反追踪的万能解'],
      ['中', '按用途隔离浏览身份', '日常、工作、敏感浏览分别使用不同浏览器 Profile 或容器；注意同一设备的硬件指纹仍然相似'],
      ['中', '谨慎授权传感器、剪贴板与通知', '按需授权、用完即撤销；传感器与通知可用于识别行为与设备状态'],
      ['低', '按需限制 WebRTC 本机候选', '没有视频会议需求时，可在浏览器设置或 about:config 中限制 WebRTC 本机候选；取舍：会影响网页会议与部分实时通信功能'],
      ['低', '按需关闭 WebGPU 等高级图形特性', '可减少 GPU 适配器信息暴露；取舍：影响浏览器内 3D、游戏和部分可视化应用'],
      ['低', '使用隐私 DNS（DoH/DoT）', '可减少 DNS 明文泄漏，但不会隐藏公网 IP 或 ISP，也不能阻止浏览器指纹'],
      ['低', '限制 UA-CH 高熵信息', '部分浏览器允许限制高熵 UA-CH 请求；取舍：可能导致站点功能降级或兼容性问题']
    ];
  }

  // =================================================================
  // 历史上被公开讨论的被动泄漏面（只枚举，不含任何漏洞利用）
  // =================================================================
  function buildHistorical() {
    return [
      ['WebRTC 本地/公网 IP 候选', '无授权即可收集本机网络接口信息；历史上配合 STUN 还能得到公网 IP', '仍然存在；现代浏览器多用 mDNS 混淆 host 候选，行为因浏览器/平台而异', '只创建空 iceServers 连接，不访问任何 STUN/TURN'],
      ['Battery Status API', '电量与充电状态曾被用于跨站关联', 'Chrome 已限制/移除，Firefox 已移除；其他浏览器不一致', '只做存在性与公开状态检测，不请求权限'],
      ['Canvas / WebGL / AudioContext 指纹', '渲染与音频处理的细微差异可稳定区分设备与浏览器', '仍然存在；部分浏览器提供随机化或提示', '只在本机计算散列用于自查，不上传、不存储'],
      ['系统字体枚举', '通过元素测量可枚举已安装字体', '仍然存在；新增的 local-fonts 权限只限制新的字体枚举 API', '只测量内置字体清单，不加载外部字体'],
      ['UA-CH 高熵值', '架构、位数、机型、系统版本等可区分设备', 'Chromium 支持且无需用户授权；其他浏览器不支持', '只做能力检测与字段读取'],
      ['WebGPU 适配器信息', '适配器厂商、架构、描述可区分 GPU 与驱动', '在支持 WebGPU 的浏览器中可读', '只做静态能力查询，不渲染不可信内容'],
      ['TTS 语音列表', '系统语音数量与名称可区分操作系统和语言包', '仍然存在；部分浏览器需要等待 voiceschanged 事件后列表才完整', '只读列表，不播放语音'],
      ['媒体设备枚举', '设备数量无需授权可读，名称标签通常为空', 'Chrome 数量可读、标签需授权；Safari/Firefox 行为不同', '只枚举，不打开设备'],
      ['Permissions API', '逐项权限状态可被查询，泄露用户是否曾拒绝过某权限', '仍然存在；支持的权限名随浏览器版本变化', '只查询状态，不申请授权'],
      ['ClientRects / 元素测量', '可推断字体、缩放与部分渲染特征', '仍然存在', '仅在字体测量中被动使用'],
      ['高精度计时器 / 跨源隔离', '跨域隔离页面可启用高精度计时与 SharedArrayBuffer，扩大计时侧信道面', '取决于响应头与浏览器实现', '只读取 crossOriginIsolated 布尔值']
    ];
  }

  // =================================================================
  // 环境一致性推断
  // =================================================================
  function parseScreenSize(screen) {
    var match = txt(screen).match(/(\d{2,5})\s*[x×*]\s*(\d{2,5})/);
    if (!match) return null;
    return { width: Number(match[1]), height: Number(match[2]) };
  }

  function inferEnvironment(facts) {
    var gpuVendor = txt(valueOf(facts, ['gpuVendor']) || '');
    var gpuRenderer = txt(valueOf(facts, ['gpuRenderer']) || '');
    var gpuText = (gpuVendor + ' ' + gpuRenderer).toLowerCase();
    var signals = [];
    var software = /swiftshader|llvmpipe|softpipe|software rasterizer|software rendering/.test(gpuText);
    var virtualized = /vmware|virtualbox|virtual box|qemu|kvm|parallels|xen|bochs|hyper-v|virtual machine|microsoft basic/.test(gpuText);
    var threads = toNumber(valueOf(facts, ['cpuThreads']));
    var memory = toNumber(valueOf(facts, ['deviceMemoryGB']));
    var media = toNumber(valueOf(facts, ['mediaDeviceCount']));
    var screen = txt(valueOf(facts, ['screen']) || '');

    if (software) signals.push('GPU 渲染器为软件实现（' + U.truncate(gpuRenderer || gpuVendor, 60) + '）');
    if (virtualized) signals.push('GPU 名称包含虚拟化厂商特征');
    if (threads !== null && threads <= 2) signals.push('CPU 线程数很少（' + threads + '）');
    if (memory !== null && memory <= 2) signals.push('设备内存档位较低（' + memory + ' GB）');
    if (media === 0) signals.push('未枚举到摄像头/麦克风等媒体设备');
    var screenSize = parseScreenSize(screen);
    if (screenSize && (screenSize.width <= 1024 || screenSize.height <= 600)) {
      signals.push('屏幕分辨率偏小或为默认值（' + screen + '）');
    }
    if (!gpuText.trim()) signals.push('未能读取 GPU 渲染器信息');

    var conclusion;
    var confidence;
    var normalEvidence;
    if (software || virtualized) {
      conclusion = '可能处于虚拟机、无头浏览器或远程桌面环境';
      confidence = '中';
    } else if (signals.length >= 3) {
      conclusion = '存在多个与典型个人设备不一致的信号，可能属于受限或虚拟化环境';
      confidence = '中低';
    } else if (gpuText.trim() && signals.length === 0) {
      conclusion = '更像普通个人设备（未发现明显虚拟化/无头特征）';
      confidence = '中';
    } else if (signals.length > 0) {
      conclusion = '更像普通个人设备，但存在个别异常项';
      confidence = '低';
    } else {
      conclusion = '数据不足，无法判断';
      confidence = '低';
    }
    normalEvidence = '仅依据页面可被动读取的字段判断；虚拟化环境可以伪装或省略部分硬件信息，因此不能据此断言。';
    return {
      conclusion: conclusion,
      confidence: confidence,
      signals: signals,
      note: normalEvidence
    };
  }

  // =================================================================
  // findings
  // =================================================================
  var SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

  function buildFindings(data) {
    var findings = [];
    var exposureCounts = data.exposure.counts;
    var net = data.network;
    var permissions = data.permissions;

    function readable(category) {
      for (var i = 0; i < data.exposure.rows.length; i++) {
        if (data.exposure.rows[i].category === category) return data.exposure.rows[i].readable;
      }
      return false;
    }

    if (exposureCounts.high >= 4) {
      findings.push(U.finding(
        'security.fingerprint-composite',
        'high',
        '多项稳定信号组合可识别浏览器与设备',
        '本次自查成功读取了 ' + exposureCounts.high + ' 类高敏感信息（如 Canvas/WebGL/音频/字体/UA-CH 等）。单个信号可被随机化，但组合后能显著提高跨站点关联能力。',
        '使用抗指纹浏览器或加固配置，按站点限制 JavaScript，并为不同用途隔离浏览身份。'
      ));
    }
    if (readable('Canvas 渲染指纹')) {
      findings.push(U.finding(
        'security.canvas-fingerprint',
        'high',
        'Canvas 渲染指纹可稳定读取',
        '任意网页无需授权即可用 Canvas 绘制并散列像素，GPU/字体/驱动的细微差异会形成较稳定的设备标识。',
        '使用抗指纹浏览器（如启用 RFP 的 Firefox）或按站点禁用 JavaScript。'
      ));
    }
    if (readable('WebGL / GPU 渲染指纹')) {
      findings.push(U.finding(
        'security.webgl-fingerprint',
        'high',
        'WebGL/GPU 指纹可稳定读取',
        'WebGL 参数与渲染结果无需授权即可读取，结合 GPU 型号与驱动信息可提高设备区分度。',
        '考虑限制 WebGL 或使用统一图形指纹的浏览器配置。'
      ));
    }
    if (readable('音频栈指纹')) {
      findings.push(U.finding(
        'security.audio-fingerprint',
        'high',
        '音频栈指纹可被动读取',
        '离屏音频处理无需麦克风权限，不同系统的重采样/混音实现会形成可区分信号。',
        '抗指纹浏览器通常会统一或随机化音频指纹；也可按站点限制 JavaScript。'
      ));
    }
    if (readable('系统字体列表')) {
      findings.push(U.finding(
        'security.font-enumeration',
        'medium',
        '系统字体列表可被枚举',
        '字体组合可用于缩小操作系统与软件环境范围，且测量过程无需任何授权。',
        '减少安装非必要字体只能降低部分区分度；更有效的是抗指纹浏览器或限制 JavaScript。'
      ));
    }
    if (readable('媒体设备数量/标签')) {
      findings.push(U.finding(
        'security.media-devices',
        'medium',
        '媒体设备数量与（授权后）标签可被读取',
        '设备枚举无需授权即可读到摄像头/麦克风数量，授权后设备名称可能进一步暴露型号信息，构成稳定指纹。',
        '撤销不必要的摄像头/麦克风权限；考虑物理遮挡或系统级禁用。'
      ));
    }
    if (readable('TTS 语音列表')) {
      findings.push(U.finding(
        'security.tts-voices',
        'medium',
        '系统语音列表可被读取',
        '语音合成列表反映操作系统与语言包，跨设备差异较大，可作为中等权重的被动指纹。',
        '抗指纹浏览器会对该列表做限制；一般用户可通过浏览器隐私设置降低暴露。'
      ));
    }
    if (readable('UA-CH 高熵字段')) {
      findings.push(U.finding(
        'security.ua-ch-high-entropy',
        'medium',
        'UA-CH 高熵信息可被页面对比读取',
        '浏览器可提供架构、位数、机型、系统版本等高熵字段，无需用户授权即可请求，显著提高设备区分度。',
        '在支持该设置的浏览器中限制高熵 UA-CH，或使用不提供这些字段的浏览器。'
      ));
    }
    if (readable('WebGPU 适配器信息')) {
      findings.push(U.finding(
        'security.webgpu-adapter',
        'medium',
        'WebGPU 适配器信息可被读取',
        '支持 WebGPU 的浏览器会向页面暴露适配器厂商/架构等描述信息，可辅助识别 GPU 与驱动环境。',
        '如无 WebGPU 需求可在浏览器标志中禁用；注意这可能影响部分图形应用。'
      ));
    }
    if (readable('磁盘/存储容量估计')) {
      findings.push(U.finding(
        'security.storage-quota',
        'low',
        '存储/磁盘容量估计可被读取',
        '存储配额与磁盘容量估计可用于推断设备档位，是低权重但稳定的指纹补充。',
        '一般无需单独处理；结合抗指纹浏览器配置更有效。'
      ));
    }
    if (net.rtcCandidates !== null && net.rtcCandidates > 0) {
      var mdnsKnown = net.rtcMdns === '是';
      findings.push(U.finding(
        'security.webrtc-candidates',
        mdnsKnown ? 'low' : 'medium',
        mdnsKnown ? 'WebRTC 本机候选可枚举（已 mDNS 混淆）' : 'WebRTC 本机候选可枚举且未使用 mDNS',
        '空 iceServers 配置下仍可收集到 ' + net.rtcCandidates + ' 个本机候选' +
          (mdnsKnown ? '，私有地址已被 .local 名称替代，但候选数量与协议仍是信号。' : '，可能包含本机私有 IP 地址，站点无需授权即可读取。'),
        '如不使用视频会议，可在浏览器中限制或关闭 WebRTC 本机候选。'
      ));
    }
    if (permissions.grantedSensitive.length > 0) {
      findings.push(U.finding(
        'security.sensitive-permission-granted',
        'medium',
        '部分敏感权限已获授权',
        '检测到已授权权限：' + permissions.grantedSensitive.slice(0, 6).join('、') + '。这些权限状态下任何站点均可查询，可能暴露你的使用习惯与曾授予过的权限。',
        '在浏览器设置中撤销不再需要的权限，并对站点采用“使用时临时授权”。'
      ));
    }
    if (permissions.total > 0) {
      findings.push(U.finding(
        'security.permissions-readable',
        'low',
        '权限状态可被逐项读取',
        '页面无需授权即可查询 ' + permissions.supported.length + ' 项权限的当前状态（已授权 ' + permissions.counts.granted +
          '、已拒绝 ' + permissions.counts.denied + '、未决定 ' + permissions.counts.prompt + '）。注意：未决定（prompt）不代表已授权。',
        '定期检查并撤销不必要权限；隐私浏览器通常会限制可查询的权限集合。'
      ));
    }
    if (data.audit.clean) {
      findings.push(U.finding(
        'security.zero-egress',
        'info',
        '零外联审计通过',
        '本次扫描没有向任何后端发起请求：网络拦截尝试 0 次、权限调用 0 次、外部资源 0 个、CSP 违规 0 次，所有计算都在本地完成。',
        '可导出 JSON 核对 guard 记录；该结论仅代表本页面运行时，不能覆盖浏览器自身的后台连接。'
      ));
    } else {
      findings.push(U.finding(
        'security.egress-detected',
        'high',
        '零外联审计发现异常记录',
        '检测到网络拦截 ' + data.audit.attempts.length + ' 次、权限调用 ' + data.audit.permissionAttempts.length +
          ' 次、外部资源 ' + data.audit.externalResources.length + ' 个、CSP 违规 ' + data.audit.violations.length + ' 次。',
        '检查页面脚本与依赖来源，确保只加载本地资源；导出 JSON 查看完整明细。'
      ));
    }
    if (!data.featurePolicy.api) {
      findings.push(U.finding(
        'security.permission-policy-hidden',
        'info',
        '浏览器未向脚本暴露权限策略对象',
        '页面无法读取自身的 Permissions Policy 允许列表，但策略仍可能由响应头生效；这限制了自查能看到的策略范围。',
        '如需审计策略，可在服务器响应头或开发者工具中检查 Permissions-Policy。'
      ));
    }
    if (data.environment && (data.environment.conclusion.indexOf('虚拟机') !== -1 || data.environment.conclusion.indexOf('虚拟化') !== -1)) {
      findings.push(U.finding(
        'security.virtualized-environment',
        'info',
        '环境特征提示可能处于虚拟机/无头环境',
        '检测到：' + (data.environment.signals.slice(0, 4).join('；') || '若干异常信号') + '。置信度 ' + data.environment.confidence + '，不能据此断言。',
        '无需处理；若在真实设备上出现这些特征，可能说明浏览器被远程桌面、容器或虚拟化环境代理。'
      ));
    }
    findings.push(U.finding(
      'security.js-surface',
      'low',
      '网页 JavaScript 可被动读取大量环境信息',
      '即使不申请权限，现代浏览器也允许页面读取屏幕、GPU、字体、媒体设备数量、存储容量等大量信息；这些信息是浏览器指纹与设备画像的基础。',
      '按站点限制 JavaScript，使用抗指纹浏览器，并对不同用途隔离浏览身份。'
    ));

    // 保证 findings 数量在 8–14 条：优先保留高危项，不足时补充低风险常驻项
    var reserves = [
      U.finding(
        'security.cookie-surface',
        'low',
        '站点 Cookie 与本地存储能力存在',
        '浏览器允许站点写入 Cookie、localStorage/IndexedDB 与 Cache Storage；这些数据可在同源内跨会话保留，用于追踪或持久化。',
        '定期清理站点数据；敏感站点可使用临时容器或隐私窗口。'
      ),
      U.finding(
        'security.feature-policy-limits',
        'info',
        '页面能力受权限策略约束',
        '即使权限已授权，相机/麦克风/定位等能力仍可能被 Permissions Policy 禁用；这是限制暴露面的有效机制。',
        '部署时在响应头中显式禁用不需要的能力（例如 camera=()、microphone=()）。'
      ),
      U.finding(
        'security.ua-exposure',
        'low',
        'User-Agent 与基础环境信息暴露',
        '页面可读取 UA、语言、平台等基础信息；虽然单条信息价值有限，但可与其它信号组合。',
        '使用 UA 精简/抗指纹浏览器配置，避免在 UA 中保留过多版本细节。'
      ),
      U.finding(
        'security.page-origin',
        'info',
        '页面来源与传输方式',
        '当前页面来源为 ' + U.safe(function () {
          var protocol = String(location.protocol);
          var host = String(location.host || '');
          return host ? protocol + '//' + host : protocol + '（本地文件，无主机名）';
        }, '未知') +
          '；以 file:// 或 localhost 打开时不会经由网络传输，但也意味着没有服务器侧安全策略可供参考。',
        '长期使用建议通过可信的 HTTPS 部署或继续以本地文件方式离线打开。'
      ),
      U.finding(
        'security.browser-background',
        'info',
        '浏览器自身的后台连接不在页面审计范围内',
        '零外联审计只能覆盖本页面脚本发起的请求与资源加载，浏览器更新、安全浏览、扩展等后台连接不受页面控制。',
        '如需完整网络审计，可在系统防火墙或浏览器开发者工具中观察；本程序的结论仅限页面运行时。'
      ),
      U.finding(
        'security.js-enabled',
        'low',
        'JavaScript 已启用，被动采集面完整',
        '本程序依赖 JavaScript 运行；同一页面上的任意脚本也因此具备读取环境信息的能力。',
        '对不受信任的站点使用按站点禁用 JavaScript 的扩展或浏览器配置。'
      )
    ];
    var index = 0;
    while (findings.length < 8 && index < reserves.length) {
      findings.push(reserves[index]);
      index++;
    }
    findings.sort(function (a, b) {
      return (SEVERITY_RANK[a.severity] === undefined ? 5 : SEVERITY_RANK[a.severity]) -
        (SEVERITY_RANK[b.severity] === undefined ? 5 : SEVERITY_RANK[b.severity]);
    });
    return findings.slice(0, 14);
  }

  // =================================================================
  // 注册采集器
  // =================================================================
  DJT.registerCollector({
    id: 'security',
    tab: 'security',
    title: '安全自查',
    icon: 'shield',
    order: 90,
    summary: '权限状态、信息暴露面、加固建议与零外联审计',
    run: async function (ctx) {
      try {
        var results = (ctx && ctx.results && typeof ctx.results === 'object') ? ctx.results : {};

        progress(ctx, '安全：查询权限状态');
        var permissions = await collectPermissions();

        progress(ctx, '安全：读取权限策略');
        var featurePolicy = U.safe(collectFeaturePolicy, {
          api: null,
          allowedCount: null,
          allowedSample: [],
          geolocation: null,
          camera: null,
          microphone: null,
          error: '读取失败'
        });

        progress(ctx, '安全：汇总已暴露信息');
        var merged = mergeFacts(results);
        var facts = merged.facts;
        var network = networkInfo(results);
        var exposure = buildExposure(facts, network, permissions, results);
        var unreadable = buildUnreadable();
        var advice = buildAdvice();
        var historical = buildHistorical();
        var environment = inferEnvironment(facts);

        progress(ctx, '安全：核对零外联审计');
        var audit = collectAudit(ctx);

        var data = {
          permissions: permissions,
          featurePolicy: featurePolicy,
          facts: facts,
          network: network,
          exposure: exposure,
          environment: environment,
          audit: audit
        };

        var sensitiveGranted = permissions.grantedSensitive.slice();

        // ---------- 分组 1：权限状态矩阵 ----------
        var permissionRows = [
          U.row('已探测权限名', String(permissions.total) + ' 项'),
          U.row('浏览器暴露状态的权限', String(permissions.supported.length) + ' 项', {
            badge: U.badge('可读', 'info'),
            note: '不支持/未暴露的权限名不代表浏览器没有该能力，只是状态不可查询'
          }),
          U.row('已授权', String(permissions.counts.granted) + ' 项', {
            badge: permissions.counts.granted > 0 ? U.badge('存在授权', 'warn') : U.badge('无', 'ok')
          }),
          U.row('已拒绝', String(permissions.counts.denied) + ' 项'),
          U.row('未决定（prompt）', String(permissions.counts.prompt) + ' 项', {
            note: '未决定不代表已授权，只是用户尚未做出选择'
          }),
          U.row('不支持 / 未暴露', String(permissions.counts.unsupported) + ' 项'),
          U.row('已授权的敏感权限', permissions.grantedSensitive.length ? permissions.grantedSensitive.slice(0, 8) : '无', {
            badge: permissions.grantedSensitive.length ? U.badge('建议复查', 'warn') : U.badge('无授权', 'ok')
          })
        ];
        if (permissions.error) {
          permissionRows.push(U.row('查询异常', permissions.error, { badge: U.badge('部分失败', 'warn') }));
        }
        permissionRows.push(U.row('说明', '权限状态本身可被任意站点读取，是隐私情报之一：它能暴露用户是否曾授权或拒绝过某项能力。prompt 不代表已授权。'));

        // ---------- 分组 2：权限策略 ----------
        var policyRows = [
          U.row('Permissions Policy API', featurePolicy.api ? '可用（' + featurePolicy.api + '）' : '浏览器不暴露', {
            badge: featurePolicy.api ? U.badge('可读', 'info') : U.badge('不暴露', 'info')
          })
        ];
        if (featurePolicy.allowedCount !== null) {
          policyRows.push(U.row('allowedFeatures 数量', String(featurePolicy.allowedCount) + ' 项'));
          policyRows.push(U.row('allowedFeatures 摘录', featurePolicy.allowedSample.length ? featurePolicy.allowedSample : '（空）', {
            mono: true
          }));
        }
        [['geolocation', '定位'], ['camera', '摄像头'], ['microphone', '麦克风']].forEach(function (entry) {
          var allowlist = featurePolicy[entry[0]];
          var text;
          if (allowlist === null || allowlist === undefined) {
            text = featurePolicy.api ? '未查询到 / 未声明' : '浏览器不暴露策略对象';
          } else if (allowlist.length === 0) {
            text = '空 allowlist（当前文档不被允许使用）';
          } else {
            text = allowlist.map(function (item) { return U.truncate(txt(item), 60); });
          }
          policyRows.push(U.row(entry[1] + ' 允许来源', text, {
            mono: Array.isArray(text),
            note: '读取自当前文档的权限策略，不改变任何策略'
          }));
        });
        policyRows.push(U.row('说明', featurePolicy.api ? '权限策略决定页面是否被允许使用某能力，即使权限已授权也可能被策略禁用。' : '浏览器不向脚本暴露权限策略对象，无法自查 allowlist；策略仍可能由响应头生效。'));

        // ---------- 分组 3：信息暴露面 ----------
        var exposureRows = [
          U.row('高敏感类别（已读取）', String(exposure.counts.high) + ' 类', {
            badge: exposure.counts.high > 0 ? U.badge('高暴露', 'danger') : U.badge('无', 'ok')
          }),
          U.row('中敏感类别（已读取）', String(exposure.counts.medium) + ' 类', {
            badge: exposure.counts.medium > 0 ? U.badge('可读', 'warn') : U.badge('无', 'ok')
          }),
          U.row('低敏感类别（已读取）', String(exposure.counts.low) + ' 类'),
          U.row('已完成采集器', merged.completed.length ? merged.completed : '（无）', {
            mono: true,
            note: '安全采集器最后运行，读取以上采集结果进行对照'
          }),
          U.row('组合可识别度', exposure.counts.high + exposure.counts.medium >= 4
            ? '多个稳定信号组合后，站点可在无授权下较稳定地区分设备/浏览器配置'
            : '可读信号较少或组合度有限，仍建议按站点限制脚本', {
            badge: U.badge('推断', 'info')
          }),
          U.row('漏洞利用', '本程序不包含、也不执行任何漏洞利用；历史被动泄漏特性只作枚举与现状说明。', {
            badge: U.badge('零利用', 'ok')
          }),
          U.row('说明', '敏感度分级：高 = 稳定且可区分设备；中 = 可缩小环境范围；低 = 易变或弱指纹。详细矩阵见下方“已暴露信息清单”。')
        ];

        // ---------- 分组 4：无法读取的信息 ----------
        var unreadableRows = [
          U.row('无法被动读取的项目', String(unreadable.length) + ' 类', {
            badge: U.badge('已核对', 'info')
          }),
          U.row('典型限制', [
            '需要用户授权或手势：定位、摄像头、麦克风、屏幕捕获、剪贴板、文件选择',
            '浏览器沙箱不暴露：MAC 地址、硬件序列号、已安装应用、进程列表、主机名',
            '只能由外部服务得知：公网 IP、ISP、网络侧定位',
            '同源策略隔离：其他站点的 Cookie 与数据'
          ]),
          U.row('本程序的态度', '以上内容本程序均不读取、不申请权限、不安装原生程序绕过；详细原因见下方“无法读取 / 需要许可”矩阵。')
        ];

        // ---------- 分组 5：加固建议 ----------
        var adviceRows = [
          U.row('建议条数', String(advice.length) + ' 条'),
          U.row('高优先级', advice.filter(function (item) { return item[0] === '高'; }).map(function (item) { return item[1]; })),
          U.row('中优先级', advice.filter(function (item) { return item[0] === '中'; }).map(function (item) { return item[1]; })),
          U.row('说明', '建议按收益与可执行性排序；抗指纹、限制脚本、隔离身份三者组合效果最好，单项措施都有取舍。完整说明见下方矩阵。')
        ];

        // ---------- 分组 6：环境一致性推断 ----------
        var environmentRows = [
          U.row('推断', environment.conclusion, { badge: U.badge('推断', 'info') }),
          U.row('置信度', environment.confidence, {
            badge: U.badge(environment.confidence === '中' ? '中等' : '低', 'info')
          }),
          U.row('依据', environment.signals.length ? environment.signals : '未发现明显的虚拟化/无头特征'),
          U.row('说明', environment.note)
        ];

        // ---------- 分组 7：零外联审计摘要 ----------
        var auditRows = [
          U.row('网络请求拦截尝试', audit.attempts.length + ' 次', {
            badge: audit.attempts.length === 0 ? U.badge('0 次', 'ok') : U.badge('发现尝试', 'danger'),
            note: 'guard 覆盖 fetch / XHR / WebSocket / EventSource / sendBeacon / Service Worker 注册'
          }),
          U.row('敏感权限调用拦截', audit.permissionAttempts.length + ' 次', {
            badge: audit.permissionAttempts.length === 0 ? U.badge('0 次', 'ok') : U.badge('发现调用', 'danger'),
            note: 'guard 对定位/摄像头/麦克风/通知/蓝牙/USB/串口/剪贴板等授权入口一律拒绝并记录'
          }),
          U.row('页面资源', audit.resources.length + ' 个（本地 ' + audit.localCount + ' / 外部 ' + audit.externalResources.length + '）', {
            badge: audit.externalResources.length === 0 ? U.badge('全部本地', 'ok') : U.badge('存在外部资源', 'danger')
          }),
          U.row('CSP 违规', audit.violations.length + ' 次', {
            badge: audit.violations.length === 0 ? U.badge('0 次', 'ok') : U.badge('发现违规', 'warn')
          }),
          U.row('WebRTC iceServers 强制清空', audit.iceStripped + ' 次', {
            note: 'guard 会清空任何非空 iceServers，确保不会连接 STUN/TURN'
          }),
          U.row('结论', audit.clean
            ? '本次扫描没有向任何后端发起请求；所有计算在本地完成。'
            : '发现异常记录，请核对下方说明与导出 JSON 明细。', {
            badge: audit.clean ? U.badge('零外联', 'ok') : U.badge('需核查', 'danger')
          }),
          U.row('guard 拦截范围', '网络原语（fetch/XHR/WebSocket/EventSource/sendBeacon/Service Worker 注册）、敏感授权入口、WebRTC iceServers 清空，以及资源时间线中的外部资源审计。'),
          U.row('局限', 'guard 是页面内的 JavaScript 钩子：无法控制浏览器自身或扩展发起的后台连接，也无法阻止 DNS 预解析等不产生资源时间线条目的行为。本程序不加载任何外部 URL，因此预期审计结果为 0。'),
          U.row('完整明细', '页面资源完整列表与拦截明细保存在导出 JSON 的 raw 数据中，本页只展示摘要。')
        ];

        var groups = [
          U.group('权限状态矩阵', permissionRows, {
            note: '只调用权限状态查询，不申请任何权限；权限名是否可查询由浏览器决定。'
          }),
          U.group('权限策略', policyRows, {
            note: '权限策略（Permissions Policy）通过响应头声明，页面可读取时属于公开信息。'
          }),
          U.group('信息暴露面', exposureRows, {
            note: '数据来自本次扫描中前面采集器的真实结果；对应采集器未返回数据时标记为“未读取”。'
          }),
          U.group('无法读取的信息', unreadableRows, {
            note: '这些内容无法通过普通网页被动读取；本程序不会申请权限或用原生程序绕过。'
          }),
          U.group('加固建议', adviceRows, {
            note: '中性与取舍导向：没有零成本的完全防护，按威胁模型选择组合。'
          }),
          U.group('环境一致性推断', environmentRows, {
            note: '硬件事先无法被网页可靠验证；以下只是基于被动字段的概率性推断。'
          }),
          U.group('零外联审计摘要', auditRows, {
            note: '全部记录来自 guard 的拦截与资源审计，本采集器不制造任何请求。'
          })
        ];

        // ---------- artifacts ----------
        var permissionMatrixRows = permissions.entries.map(function (entry) {
          return [entry.label + '（' + entry.name + '）', entry.stateLabel, entry.note];
        });
        if (!permissionMatrixRows.length) {
          permissionMatrixRows.push(['—', '未获取', '权限状态查询不可用或超时']);
        }

        var exposureMatrixRows = exposure.rows.map(function (row) {
          return [row.category, row.what, row.sensitivity, row.note];
        });

        var unreadableMatrixRows = unreadable.map(function (row) {
          return [row[0], row[1], row[2], row[3]];
        });

        var adviceMatrixRows = advice.map(function (row) {
          return [row[1], row[0], row[2]];
        });

        var historicalMatrixRows = historical.map(function (row) {
          return [row[0], row[1], row[2], row[3]];
        });

        var matrices = [
          {
            title: '权限状态矩阵（只查询，不申请）',
            headers: ['权限', '状态', '说明'],
            rows: permissionMatrixRows
          },
          {
            title: '已暴露信息清单',
            headers: ['类别', '网站现在能读到什么', '敏感度', '备注'],
            rows: exposureMatrixRows
          },
          {
            title: '无法读取 / 需要许可的信息',
            headers: ['项目', '原因', '若授权 / 安装原生程序可能获取', '本程序处置'],
            rows: unreadableMatrixRows
          },
          {
            title: '加固建议（按优先级）',
            headers: ['建议', '优先级', '说明与取舍'],
            rows: adviceMatrixRows
          },
          {
            title: '历史被动泄漏面与当前状态（只枚举，不含漏洞利用）',
            headers: ['特性 / API', '历史上被关注的被动信息', '当前状态', '本程序的处置'],
            rows: historicalMatrixRows
          }
        ];

        var badges = [
          {
            title: '安全审计',
            items: [
              {
                label: '零外联审计',
                state: audit.clean ? 'yes' : 'no',
                note: audit.clean ? '0 次外联尝试 / 0 个外部资源' : '发现异常记录'
              },
              {
                label: '权限状态可读',
                state: permissions.supported.length > 0 ? 'yes' : 'partial',
                note: permissions.supported.length + ' / ' + permissions.total + ' 项可查询'
              },
              {
                label: '权限策略对象',
                state: featurePolicy.api ? 'yes' : 'no',
                note: featurePolicy.api || '浏览器不暴露'
              },
              {
                label: '高敏感暴露',
                state: exposure.counts.high > 0 ? 'no' : 'yes',
                note: exposure.counts.high + ' 类高敏感信息可读'
              }
            ]
          }
        ];

        // ---------- findings ----------
        var findings = buildFindings(data);

        // ---------- hashSignals（只放稳定信号，不含权限状态与实时网络值） ----------
        var hashSignals = {
          'security.permissionSupport': U.fnv1a(permissions.supported.length ? permissions.supported.join('|') : 'none')
        };

        var exposureRaw = exposure.rows.map(function (row) {
          return {
            category: row.category,
            readable: row.readable,
            what: row.what,
            sensitivity: row.sensitivity,
            note: row.note
          };
        });

        return {
          groups: groups,
          artifacts: {
            badges: badges,
            matrices: matrices
          },
          findings: findings,
          hashSignals: hashSignals,
          raw: {
            permissions: {
              total: permissions.total,
              supported: permissions.supported,
              counts: permissions.counts,
              grantedSensitive: permissions.grantedSensitive,
              entries: permissions.entries,
              error: permissions.error
            },
            featurePolicy: {
              api: featurePolicy.api,
              allowedCount: featurePolicy.allowedCount,
              allowedSample: featurePolicy.allowedSample,
              geolocation: featurePolicy.geolocation,
              camera: featurePolicy.camera,
              microphone: featurePolicy.microphone,
              error: featurePolicy.error
            },
            guard: {
              installedAt: audit.installedAt,
              attempts: audit.attempts,
              permissionAttempts: audit.permissionAttempts,
              violations: audit.violations,
              iceStripped: audit.iceStripped,
              resourceCount: audit.resources.length,
              localCount: audit.localCount,
              externalCount: audit.externalResources.length,
              resources: audit.resources,
              externalResources: audit.externalResources,
              kinds: audit.kinds,
              clean: audit.clean
            },
            exposure: {
              rows: exposureRaw,
              counts: exposure.counts
            },
            unreadable: unreadable.map(function (row) {
              return {
                item: row[0],
                reason: row[1],
                ifAuthorized: row[2],
                handling: row[3]
              };
            }),
            advice: advice.map(function (row) {
              return { priority: row[0], advice: row[1], note: row[2] };
            }),
            historical: historical.map(function (row) {
              return {
                feature: row[0],
                historicalLeak: row[1],
                currentStatus: row[2],
                handling: row[3]
              };
            }),
            environment: environment,
            resultsSummary: {
              completedCollectors: merged.completed
            }
          }
        };
      } catch (error) {
        return {
          groups: [
            U.group('安全自查 · 采集异常', [
              U.row('错误', U.truncate(txt(error && error.message ? error.message : error), 180), {
                badge: U.badge('异常', 'danger')
              }),
              U.row('说明', '安全采集器在异常路径返回；未发起任何网络请求，未申请任何权限。')
            ])
          ],
          findings: [
            U.finding(
              'security.collector-error',
              'info',
              '安全自查采集器未完成',
              '采集过程中出现异常，部分安全评分数据缺失。',
              '重新扫描；若持续失败请导出 JSON 查看错误详情。'
            )
          ],
          hashSignals: {
            'security.permissionSupport': U.fnv1a('error')
          },
          raw: { error: txt(error && error.message ? error.message : error) }
        };
      }
    }
  });
})();
