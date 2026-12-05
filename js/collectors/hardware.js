/*
 * 读机术 · 硬件、存储与媒体
 * 只读采集 CPU、内存、存储、电池、媒体设备、音频、语音与传感器能力；
 * 无网络、无权限申请、无用户交互、不写入存储、不播放声音。
 */
(function () {
  'use strict';

  var U = DJT.util;

  var MIB = 1024 * 1024;
  var GIB = 1024 * MIB;

  var CPU_OP_WEIGHT = 10;              // 每轮基准循环折算的大致运算次数
  var CPU_BASELINE_OPS_PER_MS = 1e6;   // 归一化常量：约 100 表示与标定参考机相当
  var MEMORY_STEP = 64 * MIB;
  var MEMORY_MAX = 512 * MIB;

  // -----------------------------------------------------------------
  // 基础工具
  // -----------------------------------------------------------------
  function isNum(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function numOrNull(value) {
    return isNum(value) ? value : null;
  }

  function text(value) {
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  function truncate(value, limit) {
    var s = text(value);
    return s.length > limit ? s.slice(0, limit - 1) + '…' : s;
  }

  function yesNo(value) {
    if (value === true) return '是';
    if (value === false) return '否';
    return '未暴露';
  }

  // -----------------------------------------------------------------
  // CPU / 内存
  // -----------------------------------------------------------------
  function benchRound(iterations) {
    var a = 1.000001;
    var b = 0;
    var s = 0;
    var str = '';
    for (var i = 0; i < iterations; i++) {
      a = a * 1.0000003 + 0.000001;
      b = (b + i) % 1000003;
      if (a % 7 > 3) {
        s += 1;
      } else {
        s -= 1;
      }
      if ((i & 2047) === 0) {
        str += 'x';
      }
    }
    return a + b + s + str.length;
  }

  function timedBench(iterations) {
    var begin = U.now();
    benchRound(iterations);
    var elapsed = U.now() - begin;
    return { iterations: iterations, elapsed: Math.max(elapsed, 0.01) };
  }

  // 分块累计运行，直到累计耗时达到目标（约 150–300 ms），避免 JIT 预热导致的计时偏差
  function runUntil(targetMs, maxIterations) {
    var chunk = 200000;
    var totalElapsed = 0;
    var totalIterations = 0;
    var rounds = 0;
    while (totalElapsed < targetMs && totalIterations < maxIterations) {
      var timed = timedBench(chunk);
      totalElapsed += timed.elapsed;
      totalIterations += timed.iterations;
      rounds += 1;
      if (timed.elapsed < 2) {
        chunk = Math.min(chunk * 3, 4000000);
      } else if (timed.elapsed > 120) {
        chunk = Math.max(Math.floor(chunk / 2), 50000);
      }
    }
    return {
      iterations: totalIterations,
      elapsed: totalElapsed,
      rounds: rounds,
      opsPerMs: (totalIterations * CPU_OP_WEIGHT) / Math.max(totalElapsed, 0.01)
    };
  }

  function collectCPU(deep) {
    var info = {
      cores: null,
      deviceMemory: null,
      heap: null,
      benchmark: null,
      deepRound: null,
      error: null
    };
    info.cores = numOrNull(U.safe(function () { return navigator.hardwareConcurrency; }, null));
    info.deviceMemory = numOrNull(U.safe(function () { return navigator.deviceMemory; }, null));
    var memory = U.safe(function () { return performance.memory || null; }, null);
    if (memory) {
      info.heap = {
        limit: numOrNull(memory.jsHeapSizeLimit),
        total: numOrNull(memory.totalJSHeapSize),
        used: numOrNull(memory.usedJSHeapSize)
      };
    }

    try {
      // 预热：让 JIT 先完成优化，否则首次校准会严重低估性能
      benchRound(120000);
      benchRound(120000);
      var primary = runUntil(160, 60000000);
      info.benchmark = {
        iterations: primary.iterations,
        elapsed: primary.elapsed,
        rounds: primary.rounds,
        opsPerMs: primary.opsPerMs,
        index: Math.round(primary.opsPerMs / (CPU_BASELINE_OPS_PER_MS / 100))
      };
      if (deep) {
        // deep 模式再延长一轮约 300 ms 的复测
        var deepTimed = runUntil(300, 80000000);
        info.deepRound = {
          iterations: deepTimed.iterations,
          elapsed: deepTimed.elapsed,
          rounds: deepTimed.rounds,
          opsPerMs: deepTimed.opsPerMs,
          index: Math.round(deepTimed.opsPerMs / (CPU_BASELINE_OPS_PER_MS / 100))
        };
      }
    } catch (error) {
      info.error = error && error.message ? String(error.message) : '基准测试失败';
    }
    return info;
  }

  function probeMemory(deep) {
    if (!deep) {
      return {
        enabled: false,
        note: '深度探测可测：普通模式不分配大内存；点击“深度探测”后以 64 MiB 为步长尝试，最多 512 MiB'
      };
    }
    var result = {
      enabled: true,
      stepMiB: MEMORY_STEP / MIB,
      maxMiB: MEMORY_MAX / MIB,
      attempts: [],
      lastSuccessMiB: 0,
      failedAtMiB: null,
      exhausted: false,
      note: '粗测：ArrayBuffer 可能延迟提交物理内存，结果受浏览器内存限制、系统压力与其它标签页影响，不代表实际可用内存'
    };
    for (var size = MEMORY_STEP; size <= MEMORY_MAX; size += MEMORY_STEP) {
      var ok = false;
      var errorName = null;
      try {
        var buffer = new ArrayBuffer(size);
        ok = buffer.byteLength === size;
        buffer = null; // 每次尝试后立即释放引用
      } catch (error) {
        errorName = error && error.name ? String(error.name) : 'Error';
      }
      result.attempts.push({ sizeMiB: size / MIB, ok: ok, error: errorName });
      if (!ok) {
        result.failedAtMiB = size / MIB;
        break;
      }
      result.lastSuccessMiB = size / MIB;
    }
    result.exhausted = result.failedAtMiB === null;
    return result;
  }

  // -----------------------------------------------------------------
  // 存储配额 / 存储能力 / Cookie
  // -----------------------------------------------------------------
  async function collectStorage() {
    var out = {
      supported: false,
      reason: '',
      estimate: null,
      persisted: null,
      getDirectory: false
    };
    var storage = U.safe(function () { return navigator.storage || null; }, null);
    if (!storage) {
      out.reason = '浏览器未暴露 navigator.storage';
      return out;
    }
    out.supported = true;
    out.getDirectory = U.safe(function () { return typeof storage.getDirectory === 'function'; }, false);

    var estimate = await U.withTimeout(
      U.safeAsync(function () { return storage.estimate(); }, null),
      2500,
      null
    );
    if (estimate) {
      out.estimate = {
        usage: numOrNull(estimate.usage),
        quota: numOrNull(estimate.quota),
        usageDetails: null
      };
      var details = estimate.usageDetails;
      if (details && typeof details === 'object') {
        var copied = {};
        Object.keys(details).slice(0, 20).forEach(function (key) {
          if (isNum(details[key])) copied[key] = details[key];
        });
        out.estimate.usageDetails = copied;
      }
    } else {
      out.reason = 'navigator.storage.estimate() 超时或失败';
    }

    if (typeof storage.persisted === 'function') {
      var persisted = await U.withTimeout(
        U.safeAsync(function () { return storage.persisted(); }, null),
        2000,
        null
      );
      out.persisted = typeof persisted === 'boolean' ? persisted : null;
    }
    return out;
  }

  function inspectWebStorage(kind) {
    var out = { exists: false, length: null, error: null };
    try {
      var store = window[kind];
      if (!store) return out;
      out.exists = true;
      out.length = U.safe(function () { return store.length; }, null);
    } catch (error) {
      out.error = error && error.name ? String(error.name) : 'Error';
    }
    return out;
  }

  async function collectStorageCapabilities() {
    var out = {
      indexedDB: { exists: false, databaseCount: null, databaseNames: [], error: null },
      caches: { exists: false, cacheCount: null, cacheNames: [], error: null }
    };

    out.indexedDB.exists = U.safe(function () { return !!window.indexedDB; }, false);
    if (out.indexedDB.exists) {
      var databases = await U.withTimeout(
        U.safeAsync(function () {
          if (typeof window.indexedDB.databases !== 'function') return null;
          return window.indexedDB.databases();
        }, null),
        1500,
        null
      );
      if (Array.isArray(databases)) {
        out.indexedDB.databaseCount = databases.length;
        out.indexedDB.databaseNames = databases.slice(0, 20).map(function (database) {
          return truncate(database && database.name ? database.name : '(无名)', 60);
        });
      } else {
        out.indexedDB.error = 'indexedDB.databases() 不可用、超时或抛出异常';
      }
    }

    out.caches.exists = U.safe(function () {
      return !!(window.caches && typeof window.caches.keys === 'function');
    }, false);
    if (out.caches.exists) {
      var cacheKeys = await U.withTimeout(
        U.safeAsync(function () { return window.caches.keys(); }, null),
        1200,
        null
      );
      if (Array.isArray(cacheKeys)) {
        out.caches.cacheCount = cacheKeys.length;
        out.caches.cacheNames = cacheKeys.slice(0, 10).map(function (name) {
          return truncate(name, 60);
        });
      } else {
        out.caches.error = 'caches.keys() 不可用、超时或抛出异常';
      }
    }
    return out;
  }

  function collectCookieInfo() {
    // 仅查询 Cookie 是否启用；本程序不读取 document.cookie（连条目数也不读）。
    var info = {
      cookieEnabled: null,
      readableCount: null,
      note: '为遵守“不读取 Cookie”原则，本程序不访问 document.cookie；只查询 navigator.cookieEnabled'
    };
    info.cookieEnabled = U.safe(function () {
      return typeof navigator.cookieEnabled === 'boolean' ? navigator.cookieEnabled : null;
    }, null);
    return info;
  }

  function guessDiskSize(quota, ua, isFileOrigin) {
    var out = {
      text: '无法推断',
      basis: null,
      browser: null,
      note: '缺少存储配额数据，或浏览器未提供 quota'
    };
    if (!isNum(quota) || quota <= 0) return out;

    var browser = null;
    if (/Firefox\//i.test(ua)) browser = 'firefox';
    else if (/Edg\/|OPR\/|Chrome\/|Chromium\//i.test(ua)) browser = 'chromium';
    else if (/Safari\//i.test(ua)) browser = 'safari';
    out.browser = browser;

    if (browser === 'chromium') {
      var chromiumEstimate = quota / 0.6;
      out.text = '约 ' + U.formatBytes(chromiumEstimate, 0) + ' 量级';
      out.basis = 'Chromium 常见配额约为磁盘容量的 60%，反推磁盘 ≈ quota ÷ 0.6';
      out.note = '仅数量级估算：配额策略、企业策略、磁盘剩余空间与配额上限都会造成大幅偏差，不可靠。';
    } else if (browser === 'firefox') {
      var firefoxEstimate = quota / 0.1;
      if (quota >= 9.5 * GIB) {
        out.text = '至少 ' + U.formatBytes(firefoxEstimate, 0) + ' 量级（可能更大）';
        out.basis = 'Firefox 配额约为磁盘 10%，且存在组配额上限；配额接近上限时只能推断磁盘下限';
      } else {
        out.text = '约 ' + U.formatBytes(firefoxEstimate, 0) + ' 量级';
        out.basis = 'Firefox 常见配额约为磁盘容量的 10%，反推磁盘 ≈ quota ÷ 0.1';
      }
      out.note = '仅数量级估算：配额上限、隐私设置与磁盘剩余空间都会造成大幅偏差，不可靠。';
    } else if (browser === 'safari') {
      out.text = '无法可靠推断';
      out.basis = 'Safari 的存储配额策略未公开且随版本、持久化状态变化';
      out.note = 'WebKit 的配额没有稳定的磁盘比例关系，无法据此估算磁盘容量。';
    } else {
      out.basis = '未知浏览器内核的配额策略';
    }
    if (isFileOrigin) {
      out.note = (out.note || '') + ' 当前页面以 file:// 打开，浏览器给出的配额可能只是固定默认值，磁盘估算尤其不可靠。';
    }
    return out;
  }

  // -----------------------------------------------------------------
  // 电池
  // -----------------------------------------------------------------
  function formatBatteryTime(seconds) {
    if (!isNum(seconds)) return '未知';
    if (seconds === 0) return '即将完成';
    if (seconds < 60) return Math.round(seconds) + ' 秒';
    return U.formatDuration(seconds * 1000);
  }

  async function collectBattery() {
    var out = {
      supported: false,
      reason: '',
      charging: null,
      level: null,
      chargingTime: null,
      dischargingTime: null
    };
    var getBattery = U.safe(function () { return navigator.getBattery; }, null);
    if (typeof getBattery !== 'function') {
      out.reason = '浏览器未提供 Battery Status API（部分浏览器已限制或移除）';
      return out;
    }
    out.supported = true;
    var manager = await U.withTimeout(
      U.safeAsync(function () { return navigator.getBattery(); }, null),
      2000,
      null
    );
    if (!manager) {
      out.reason = '读取电池状态超时或失败';
      return out;
    }
    out.charging = U.safe(function () {
      return typeof manager.charging === 'boolean' ? manager.charging : null;
    }, null);
    out.level = numOrNull(U.safe(function () { return manager.level; }, null));
    out.chargingTime = numOrNull(U.safe(function () { return manager.chargingTime; }, null));
    out.dischargingTime = numOrNull(U.safe(function () { return manager.dischargingTime; }, null));
    return out;
  }

  // -----------------------------------------------------------------
  // 媒体设备（只枚举，不申请权限）
  // -----------------------------------------------------------------
  async function collectMediaDevices() {
    var out = {
      supported: false,
      reason: '',
      total: 0,
      labeledCount: 0,
      groupIdCount: 0,
      groups: {
        audioinput: { count: 0, labeled: 0, groupIds: 0, labels: [] },
        audiooutput: { count: 0, labeled: 0, groupIds: 0, labels: [] },
        videoinput: { count: 0, labeled: 0, groupIds: 0, labels: [] },
        unknown: { count: 0, labeled: 0, groupIds: 0, labels: [] }
      },
      devices: []
    };
    var mediaDevices = U.safe(function () { return navigator.mediaDevices || null; }, null);
    if (!mediaDevices || typeof mediaDevices.enumerateDevices !== 'function') {
      out.reason = '浏览器未暴露 mediaDevices.enumerateDevices';
      return out;
    }
    out.supported = true;
    var devices = await U.withTimeout(
      U.safeAsync(function () { return mediaDevices.enumerateDevices(); }, null),
      2500,
      null
    );
    if (!devices) {
      out.reason = 'enumerateDevices() 超时或失败';
      return out;
    }

    devices.slice(0, 100).forEach(function (device) {
      if (!device) return;
      var kind = (device.kind === 'audioinput' || device.kind === 'audiooutput' || device.kind === 'videoinput')
        ? device.kind
        : 'unknown';
      var label = typeof device.label === 'string' ? device.label.trim() : '';
      var hasLabel = label.length > 0;
      var hasGroupId = typeof device.groupId === 'string' && device.groupId.length > 0;
      var hasDeviceId = typeof device.deviceId === 'string' && device.deviceId.length > 0;

      out.total += 1;
      out.groups[kind].count += 1;
      if (hasLabel) {
        out.labeledCount += 1;
        out.groups[kind].labeled += 1;
        if (out.groups[kind].labels.length < 10) {
          out.groups[kind].labels.push(truncate(label, 60));
        }
      }
      if (hasGroupId) {
        out.groupIdCount += 1;
        out.groups[kind].groupIds += 1;
      }

      out.devices.push({
        kind: kind,
        hasLabel: hasLabel,
        label: hasLabel ? truncate(label, 80) : null,
        hasGroupId: hasGroupId,
        hasDeviceId: hasDeviceId
      });
    });
    if (devices.length > 100) out.truncated = true;
    return out;
  }

  // -----------------------------------------------------------------
  // 音频能力（创建后立即关闭，不播放声音）
  // -----------------------------------------------------------------
  function collectAudio() {
    var out = {
      supported: false,
      contextCreated: false,
      contextCloseRequested: false,
      sampleRate: null,
      baseLatency: null,
      outputLatency: null,
      state: null,
      destinationChannels: null,
      maxChannelCount: null,
      audioWorklet: null,
      prototypeAudioWorklet: null,
      nodes: { checked: 0, available: [] },
      offline: { supported: false, channels: null, length: null, sampleRate: null },
      error: null
    };
    var AudioCtor = U.safe(function () {
      return window.AudioContext || window.webkitAudioContext || null;
    }, null);
    out.supported = typeof AudioCtor === 'function';
    if (!out.supported) {
      out.error = '浏览器不支持 Web Audio API';
      return out;
    }

    var context = U.safe(function () { return new AudioCtor(); }, null);
    if (context) {
      out.contextCreated = true;
      out.sampleRate = numOrNull(U.safe(function () { return context.sampleRate; }, null));
      out.baseLatency = numOrNull(U.safe(function () { return context.baseLatency; }, null));
      out.outputLatency = numOrNull(U.safe(function () { return context.outputLatency; }, null));
      out.state = U.safe(function () { return context.state; }, null);
      out.destinationChannels = numOrNull(U.safe(function () { return context.destination.channelCount; }, null));
      out.maxChannelCount = numOrNull(U.safe(function () { return context.destination.maxChannelCount; }, null));
      out.audioWorklet = U.safe(function () { return !!context.audioWorklet; }, false);
      U.safe(function () {
        var closed = context.close();
        if (closed && typeof closed.catch === 'function') closed.catch(function () {});
      }, null);
      out.contextCloseRequested = true;
    } else {
      out.error = '创建 AudioContext 失败（可能缺少音频设备或被策略阻止）';
    }

    out.prototypeAudioWorklet = U.safe(function () {
      return !!(AudioCtor.prototype && 'audioWorklet' in AudioCtor.prototype);
    }, null);

    var nodeNames = [
      'ChannelSplitterNode', 'ChannelMergerNode', 'AnalyserNode', 'GainNode',
      'ConvolverNode', 'DynamicsCompressorNode', 'DelayNode', 'PannerNode',
      'StereoPannerNode', 'ConstantSourceNode', 'AudioWorkletNode',
      'MediaStreamAudioSourceNode', 'MediaElementAudioSourceNode', 'ScriptProcessorNode'
    ];
    nodeNames.forEach(function (name) {
      if (typeof window[name] === 'function') out.nodes.available.push(name);
    });
    out.nodes.checked = nodeNames.length;

    var OfflineCtor = U.safe(function () {
      return window.OfflineAudioContext || window.webkitOfflineAudioContext || null;
    }, null);
    out.offline.supported = typeof OfflineCtor === 'function';
    if (out.offline.supported) {
      // 1 秒、2 声道：只验证可创建，不调用 startRendering、不播放
      var offline = U.safe(function () { return new OfflineCtor(2, 44100, 44100); }, null);
      if (offline) {
        out.offline.channels = numOrNull(U.safe(function () { return offline.destination.channelCount; }, null));
        out.offline.length = numOrNull(U.safe(function () { return offline.length; }, null));
        out.offline.sampleRate = numOrNull(U.safe(function () { return offline.sampleRate; }, null));
      }
    }
    return out;
  }

  // -----------------------------------------------------------------
  // 语音合成（getVoices，等待最多 1.5 秒）
  // -----------------------------------------------------------------
  function readVoices(synth) {
    return U.safe(function () {
      var list = synth.getVoices();
      return Array.isArray(list) ? list : [];
    }, []);
  }

  async function collectVoices() {
    var out = {
      supported: false,
      count: 0,
      localServiceCount: 0,
      defaultCount: 0,
      languages: [],
      names: [],
      error: null
    };
    var synth = U.safe(function () { return window.speechSynthesis || null; }, null);
    if (!synth || typeof synth.getVoices !== 'function') {
      out.error = '浏览器未提供 speechSynthesis';
      return out;
    }
    out.supported = true;

    var voices = readVoices(synth);
    if (!voices.length) {
      // 首次 getVoices() 可能为空，等待 voiceschanged；用轻量轮询最多 1.5 秒
      voices = await new Promise(function (resolve) {
        var attempts = 0;
        function check() {
          var list = readVoices(synth);
          if (list.length || attempts >= 10) {
            resolve(list);
            return;
          }
          attempts += 1;
          setTimeout(check, 150);
        }
        check();
      });
    }

    out.count = voices.length;
    var languages = [];
    voices.forEach(function (voice) {
      if (!voice) return;
      var language = voice.lang ? String(voice.lang) : '';
      if (language) languages.push(language);
      if (voice.localService === true) out.localServiceCount += 1;
      if (voice.default === true) out.defaultCount += 1;
      if (voice.name && out.names.length < 200) {
        out.names.push({
          name: truncate(String(voice.name), 80),
          lang: language || null,
          localService: !!voice.localService,
          default: !!voice.default
        });
      }
    });
    out.languages = U.unique(languages).sort(function (a, b) { return a.localeCompare(b); });
    return out;
  }

  // -----------------------------------------------------------------
  // 游戏手柄
  // -----------------------------------------------------------------
  function collectGamepads() {
    var out = { supported: false, count: 0 };
    out.supported = typeof U.safe(function () { return navigator.getGamepads; }, null) === 'function';
    if (!out.supported) return out;
    var pads = U.safe(function () { return navigator.getGamepads(); }, null);
    if (pads) {
      for (var i = 0; i < pads.length; i++) {
        if (pads[i]) out.count += 1;
      }
    }
    return out;
  }

  // -----------------------------------------------------------------
  // 媒体编解码能力
  // -----------------------------------------------------------------
  function normalizeCanPlayType(value) {
    if (value === 'probably') return '支持';
    if (value === 'maybe') return '可能支持';
    if (value === '') return '不支持';
    return '未知';
  }

  function normalizeTypeSupport(value) {
    if (value === true) return '支持';
    if (value === false) return '不支持';
    return '—';
  }

  function collectCodecs() {
    var video = U.safe(function () { return document.createElement('video'); }, null);
    var audio = U.safe(function () { return document.createElement('audio'); }, null);
    var mediaSource = U.safe(function () { return window.MediaSource || null; }, null);
    var mediaRecorder = U.safe(function () { return window.MediaRecorder || null; }, null);
    var hasMediaSource = !!(mediaSource && typeof mediaSource.isTypeSupported === 'function');
    var hasMediaRecorder = !!(mediaRecorder && typeof mediaRecorder.isTypeSupported === 'function');

    var tests = [
      { type: 'video/mp4; codecs="avc1.42E01E"', kind: 'video', label: 'H.264 (MP4)' },
      { type: 'video/mp4; codecs="hvc1.1.6.L93.B0"', kind: 'video', label: 'HEVC / H.265 (MP4)' },
      { type: 'video/mp4; codecs="av01.0.05M.08"', kind: 'video', label: 'AV1 (MP4)' },
      { type: 'video/mp4; codecs="vp09.00.10.08"', kind: 'video', label: 'VP9 (MP4)' },
      { type: 'video/webm; codecs="vp8"', kind: 'video', label: 'VP8 (WebM)' },
      { type: 'video/webm; codecs="vp9"', kind: 'video', label: 'VP9 (WebM)' },
      { type: 'video/webm; codecs="av01.0.05M.08"', kind: 'video', label: 'AV1 (WebM)' },
      { type: 'audio/mp4; codecs="mp4a.40.2"', kind: 'audio', label: 'AAC-LC (MP4)' },
      { type: 'audio/webm; codecs="opus"', kind: 'audio', label: 'Opus (WebM)' },
      { type: 'audio/ogg; codecs="opus"', kind: 'audio', label: 'Opus (Ogg)' },
      { type: 'audio/mpeg', kind: 'audio', label: 'MP3' },
      { type: 'video/mp4', kind: 'video', label: 'MP4 容器' },
      { type: 'video/webm', kind: 'video', label: 'WebM 容器' }
    ];

    var items = tests.map(function (test) {
      var element = test.kind === 'audio' ? audio : video;
      var canPlayType = element ? normalizeCanPlayType(U.safe(function () { return element.canPlayType(test.type); }, null)) : '未知';
      var mediaSourceSupport = '—';
      var mediaRecorderSupport = '—';
      if (hasMediaSource) {
        mediaSourceSupport = normalizeTypeSupport(U.safe(function () { return mediaSource.isTypeSupported(test.type); }, null));
      }
      if (hasMediaRecorder) {
        mediaRecorderSupport = normalizeTypeSupport(U.safe(function () { return mediaRecorder.isTypeSupported(test.type); }, null));
      }
      return {
        label: test.label,
        type: test.type,
        kind: test.kind,
        canPlayType: canPlayType,
        mediaSource: mediaSourceSupport,
        mediaRecorder: mediaRecorderSupport
      };
    });

    var counts = { videoSupported: 0, videoMaybe: 0, audioSupported: 0, audioMaybe: 0, total: items.length };
    items.forEach(function (item) {
      if (item.canPlayType === '支持') {
        if (item.kind === 'video') counts.videoSupported += 1;
        else counts.audioSupported += 1;
      } else if (item.canPlayType === '可能支持') {
        if (item.kind === 'video') counts.videoMaybe += 1;
        else counts.audioMaybe += 1;
      }
    });

    return {
      items: items,
      counts: counts,
      mediaSourceSupported: hasMediaSource,
      mediaRecorderSupported: hasMediaRecorder
    };
  }

  // -----------------------------------------------------------------
  // 其他硬件 / 传感器能力（仅存在性）
  // -----------------------------------------------------------------
  function collectSensors() {
    var checks = [
      ['Bluetooth', U.safe(function () { return !!navigator.bluetooth; }, false)],
      ['USB', U.safe(function () { return !!navigator.usb; }, false)],
      ['串口 Serial', U.safe(function () { return !!navigator.serial; }, false)],
      ['HID', U.safe(function () { return !!navigator.hid; }, false)],
      ['NFC', U.safe(function () { return !!navigator.nfc; }, false)],
      ['屏幕唤醒锁 Wake Lock', U.safe(function () { return !!navigator.wakeLock; }, false)],
      ['振动 Vibration', U.safe(function () { return typeof navigator.vibrate === 'function'; }, false)],
      ['设备方向 DeviceOrientationEvent', typeof DeviceOrientationEvent !== 'undefined'],
      ['设备运动 DeviceMotionEvent', typeof DeviceMotionEvent !== 'undefined'],
      ['陀螺仪 Gyroscope', typeof Gyroscope !== 'undefined'],
      ['加速度计 Accelerometer', typeof Accelerometer !== 'undefined'],
      ['磁力计 Magnetometer', typeof Magnetometer !== 'undefined'],
      ['环境光 AmbientLightSensor', typeof AmbientLightSensor !== 'undefined'],
      ['游戏手柄 Gamepad', U.safe(function () { return typeof navigator.getGamepads === 'function'; }, false)],
      ['WebXR', U.safe(function () { return !!navigator.xr; }, false)]
    ];
    return checks.map(function (entry) {
      return { name: entry[0], available: !!entry[1] };
    });
  }

  // -----------------------------------------------------------------
  // 采集器注册
  // -----------------------------------------------------------------
  DJT.registerCollector({
    id: 'hardware',
    tab: 'hardware',
    title: '硬件、存储与媒体',
    icon: 'chip',
    order: 40,
    summary: 'CPU、内存、存储、电池、媒体设备与音视频能力',
    async run(ctx) {
      var startedAt = U.now();
      var deep = !!(ctx && ctx.deep === true);
      if (ctx && typeof ctx.progress === 'function') {
        U.safe(function () { ctx.progress('硬件：采集 CPU、存储、电池与媒体设备…'); }, null);
      }

      try {
        var ua = U.safe(function () { return navigator.userAgent || ''; }, '');

        // 异步探测先启动，与同步 CPU 基准并行等待
        var storagePromise = collectStorage();
        var capabilitiesPromise = collectStorageCapabilities();
        var batteryPromise = collectBattery();
        var mediaDevicesPromise = collectMediaDevices();
        var voicesPromise = collectVoices();

        // 同步采集
        var cpu = collectCPU(deep);
        var memoryProbe = probeMemory(deep);
        var audio = collectAudio();
        var gamepads = collectGamepads();
        var codecs = collectCodecs();
        var sensors = collectSensors();
        var localStorageInfo = inspectWebStorage('localStorage');
        var sessionStorageInfo = inspectWebStorage('sessionStorage');
        var cookieInfo = collectCookieInfo();

        // 等待异步探测（各自内部已带超时，这里再做总超时保护）
        var storage = await U.withTimeout(storagePromise, 3000, null);
        if (!storage) storage = { supported: false, reason: '存储配额读取超时或失败', estimate: null, persisted: null, getDirectory: false };
        var storageCapabilities = await U.withTimeout(capabilitiesPromise, 2500, null);
        if (!storageCapabilities) {
          storageCapabilities = {
            indexedDB: { exists: false, databaseCount: null, databaseNames: [], error: '读取超时或失败' },
            caches: { exists: false, cacheCount: null, cacheNames: [], error: '读取超时或失败' }
          };
        }
        var battery = await U.withTimeout(batteryPromise, 2200, null);
        if (!battery) battery = { supported: false, reason: '电池状态读取超时或失败', charging: null, level: null, chargingTime: null, dischargingTime: null };
        var mediaDevices = await U.withTimeout(mediaDevicesPromise, 2800, null);
        if (!mediaDevices) {
          mediaDevices = {
            supported: false, reason: '媒体设备枚举超时或失败', total: 0, labeledCount: 0, groupIdCount: 0,
            groups: {
              audioinput: { count: 0, labeled: 0, groupIds: 0, labels: [] },
              audiooutput: { count: 0, labeled: 0, groupIds: 0, labels: [] },
              videoinput: { count: 0, labeled: 0, groupIds: 0, labels: [] },
              unknown: { count: 0, labeled: 0, groupIds: 0, labels: [] }
            },
            devices: []
          };
        }
        var voices = await U.withTimeout(voicesPromise, 1800, null);
        if (!voices) voices = { supported: false, count: 0, localServiceCount: 0, defaultCount: 0, languages: [], names: [], error: '语音列表读取超时' };

        var estimate = storage.estimate || null;
        var quota = estimate ? estimate.quota : null;
        var usage = estimate ? estimate.usage : null;
        var isFileOrigin = U.safe(function () { return location.protocol === 'file:'; }, false);
        var diskGuess = guessDiskSize(quota, ua, isFileOrigin);

        var batteryText = '未知';
        if (battery.supported) {
          var levelText = battery.level === null ? '电量未知' : U.formatPercent(battery.level * 100, 0);
          batteryText = (battery.charging === true ? '充电中 ' : battery.charging === false ? '放电中 ' : '') + levelText;
        }

        // -------------------------------------------------------------
        // groups
        // -------------------------------------------------------------
        var cpuRows = [
          U.row('逻辑处理器（hardwareConcurrency）', cpu.cores === null ? '未暴露' : cpu.cores, {
            note: '浏览器上报的逻辑核心数；隐私浏览器或省电模式可能取整/限制为 2、4、8'
          }),
          U.row('设备内存档位（deviceMemory）', cpu.deviceMemory === null ? '未暴露' : cpu.deviceMemory + ' GiB（近似）', {
            note: 'Chromium 系四舍五入到常见档位（如 0.25 / 0.5 / 1 / 2 / 4 / 8 / 16 / 32 GiB），不是精确容量'
          }),
          U.row('JS 堆上限', cpu.heap && cpu.heap.limit !== null ? U.formatBytes(cpu.heap.limit) : '未暴露', {
            note: 'performance.memory.jsHeapSizeLimit，仅 Chromium 系提供'
          }),
          U.row('JS 堆已用 / 总量', cpu.heap && cpu.heap.used !== null && cpu.heap.total !== null
            ? U.formatBytes(cpu.heap.used) + ' / ' + U.formatBytes(cpu.heap.total)
            : '未暴露', { note: '进程级近似值，随 GC 实时变化，不作为指纹信号' }),
          U.row('内存分配探测', memoryProbe.enabled ? '已执行（见“内存深度探测”分组）' : '未启用', {
            note: memoryProbe.enabled ? '' : memoryProbe.note
          })
        ];

        var bench = cpu.benchmark;
        var benchRows = [
          U.row('相对性能指数', bench ? bench.index : '未测出', {
            note: '以本程序标定常量归一化，约 100 表示与参考基线相当；只适合与本程序的其它结果横向比较',
            mono: true
          }),
          U.row('基准计算量', bench ? U.formatNumber(bench.iterations) + ' 次循环 × 约 ' + CPU_OP_WEIGHT + ' 次运算' : '—', {
            note: bench ? '分 ' + bench.rounds + ' 块累计计时，避免 JIT 预热误差；整数取模、浮点乘加、分支与字符串拼接混合' : '',
            mono: true
          }),
          U.row('计时耗时', bench ? U.formatDuration(bench.elapsed) : '—', {
            note: '分块累计到 150 ms 以上（约 150–300 ms 区间）；普通模式只做一轮',
            mono: true
          }),
          U.row('深度复测', cpu.deepRound ? '指数 ' + cpu.deepRound.index + '，耗时 ' + U.formatDuration(cpu.deepRound.elapsed) : '未启用（深度探测可测）', {
            note: 'deep 模式额外执行一轮约 300 ms 的复测',
            mono: true
          }),
          U.row('说明', '该指数不是专业跑分：浏览器 JIT、后台负载、省电模式、虚拟机都会显著影响结果，仅用于同一程序内的粗略横向参考。')
        ];
        if (cpu.error) {
          benchRows.push(U.row('基准异常', cpu.error, { mono: true }));
        }

        var storageRows = [
          U.row('StorageManager 支持', storage.supported ? '支持' : '不支持', { note: storage.reason || '' }),
          U.row('已用存储（usage）', usage === null ? '未暴露' : U.formatBytes(usage), {
            note: 'navigator.storage.estimate().usage'
          }),
          U.row('存储配额（quota）', quota === null ? '未暴露' : U.formatBytes(quota), {
            note: '浏览器允许本页使用的存储上限，不代表磁盘总容量'
          }),
          U.row('使用构成（usageDetails）',
            estimate && estimate.usageDetails && Object.keys(estimate.usageDetails).length
              ? Object.keys(estimate.usageDetails).map(function (key) {
                  return key + '：' + U.formatBytes(estimate.usageDetails[key]);
                })
              : '未提供',
            { note: '浏览器可能不提供该细分数据' }),
          U.row('持久化状态（persisted）',
            storage.persisted === true ? '已允许（persistent）' : storage.persisted === false ? '未允许（best-effort）' : '未暴露/不支持查询',
            { note: '本程序只查询，不申请持久化权限' }),
          U.row('getDirectory 存在性', storage.getDirectory ? '存在（本程序不调用）' : '不存在', {
            note: 'File System Access 目录访问能力；本程序不申请、不调用'
          }),
          U.row('磁盘容量估计（数量级）', diskGuess.text, {
            note: (diskGuess.basis ? diskGuess.basis + '。' : '') + diskGuess.note
          })
        ];

        var indexInfo = storageCapabilities.indexedDB;
        var cacheInfo = storageCapabilities.caches;
        var storageCapabilityRows = [
          U.row('localStorage', localStorageInfo.exists
            ? '存在，条目数 ' + (localStorageInfo.length === null ? '未知' : localStorageInfo.length)
            : '不可用或被阻止', {
            note: localStorageInfo.error ? '访问异常：' + localStorageInfo.error : '只读取 length，不读取键值'
          }),
          U.row('sessionStorage', sessionStorageInfo.exists
            ? '存在，条目数 ' + (sessionStorageInfo.length === null ? '未知' : sessionStorageInfo.length)
            : '不可用或被阻止', {
            note: sessionStorageInfo.error ? '访问异常：' + sessionStorageInfo.error : '只读取 length，不读取键值'
          }),
          U.row('IndexedDB', indexInfo.exists
            ? (indexInfo.databaseCount === null ? '存在（无法枚举数据库）' : '存在，数据库 ' + indexInfo.databaseCount + ' 个')
            : '不可用', {
            note: indexInfo.databaseNames && indexInfo.databaseNames.length ? '名称：' + indexInfo.databaseNames.join('、') : (indexInfo.error || '')
          }),
          U.row('Cache Storage', cacheInfo.exists
            ? (cacheInfo.cacheCount === null ? '存在（无法枚举缓存）' : '存在，缓存 ' + cacheInfo.cacheCount + ' 个')
            : '不可用', {
            note: cacheInfo.cacheNames && cacheInfo.cacheNames.length ? '名称：' + cacheInfo.cacheNames.join('、') : (cacheInfo.error || '')
          }),
          U.row('Cookie 启用', yesNo(cookieInfo.cookieEnabled), {
            note: 'navigator.cookieEnabled；本程序不读取 document.cookie（条目数与值均不读取）'
          }),
          U.row('说明', '本程序只做只读查询，不写入、不删除任何存储或 Cookie。')
        ];

        var batteryRows = [
          U.row('Battery Status API', battery.supported ? '支持' : '不支持', { note: battery.reason || '' })
        ];
        if (battery.supported) {
          batteryRows.push(U.row('充电状态', battery.charging === null ? '未知' : (battery.charging ? '充电中' : '放电中')));
          batteryRows.push(U.row('电量', battery.level === null ? '未知' : U.formatPercent(battery.level * 100, 0)));
          batteryRows.push(U.row('充电完成预计时间', formatBatteryTime(battery.chargingTime)));
          batteryRows.push(U.row('放电预计时间', formatBatteryTime(battery.dischargingTime)));
          batteryRows.push(U.row('备注', '该 API 在部分浏览器已被限制或移除；数值可能被粗化（例如只保留整数百分比），且不放入指纹信号。'));
        }

        var mediaRows = [
          U.row('设备枚举 API', mediaDevices.supported ? '支持（enumerateDevices）' : '不支持', { note: mediaDevices.reason || '' })
        ];
        if (mediaDevices.supported) {
          mediaRows.push(U.row('设备总数', mediaDevices.total));
          mediaRows.push(U.row('音频输入（麦克风）', mediaDevices.groups.audioinput.count));
          mediaRows.push(U.row('音频输出（扬声器）', mediaDevices.groups.audiooutput.count));
          mediaRows.push(U.row('视频输入（摄像头）', mediaDevices.groups.videoinput.count));
          mediaRows.push(U.row('标签可见性', mediaDevices.total ? mediaDevices.labeledCount + ' / ' + mediaDevices.total + ' 个设备有标签' : '无设备', {
            note: mediaDevices.labeledCount === 0 && mediaDevices.total > 0 ? '未授权，标签不可见' : ''
          }));
          var visibleLabels = [];
          ['audioinput', 'audiooutput', 'videoinput', 'unknown'].forEach(function (kind) {
            mediaDevices.groups[kind].labels.forEach(function (label) { visibleLabels.push(label); });
          });
          mediaRows.push(U.row('可见设备标签', visibleLabels.length ? visibleLabels : '未授权或没有可用标签', {
            note: visibleLabels.length ? '设备标签通常需要授权后才可见' : '标签通常需要授权才可见；本程序不申请权限'
          }));
          mediaRows.push(U.row('group 标识', mediaDevices.groupIdCount ? mediaDevices.groupIdCount + ' 个设备带 groupId' : '无（未授权时通常为空）', {
            note: 'groupId 为空说明浏览器在未授权时隐藏了设备分组信息'
          }));
          mediaRows.push(U.row('说明', '本程序不调用摄像头/麦克风采集接口，不申请相关权限。'));
        }

        var audioRows = [
          U.row('Web Audio API', audio.supported ? '支持' : '不支持', { note: audio.error || '' })
        ];
        if (audio.supported) {
          audioRows.push(U.row('输出采样率', audio.sampleRate === null ? '未暴露' : audio.sampleRate + ' Hz', {
            note: 'AudioContext.sampleRate，常见 44100 / 48000 Hz'
          }));
          audioRows.push(U.row('基础输出延迟（baseLatency）', audio.baseLatency === null ? '未暴露' : (Math.round(audio.baseLatency * 100000) / 100) + ' ms', {
            note: 'AudioContext.baseLatency，设备与驱动相关'
          }));
          audioRows.push(U.row('输出延迟（outputLatency）', audio.outputLatency === null ? '未暴露（浏览器不支持）' : (Math.round(audio.outputLatency * 100000) / 100) + ' ms'));
          audioRows.push(U.row('最大输出声道数', audio.maxChannelCount === null ? '未暴露' : audio.maxChannelCount));
          audioRows.push(U.row('AudioWorklet', audio.audioWorklet === true || audio.prototypeAudioWorklet === true ? '存在（未加载模块）' : '不存在', {
            note: '本程序只检查接口存在性，不注册处理器'
          }));
          audioRows.push(U.row('OfflineAudioContext（1 秒 2 声道）', audio.offline.supported
            ? (audio.offline.channels !== null ? '可用：' + audio.offline.channels + ' 声道 / ' + U.formatNumber(audio.offline.length) + ' 帧 / ' + audio.offline.sampleRate + ' Hz' : '可用')
            : '不可用', { note: '只创建验证，不调用 startRendering、不播放' }));
          audioRows.push(U.row('音频节点支持', audio.nodes.available.length + ' / ' + audio.nodes.checked, {
            note: audio.nodes.available.length ? audio.nodes.available.join('、') : '未发现常见音频节点构造函数'
          }));
          audioRows.push(U.row('说明', '创建的 AudioContext 已立即 close()，全程未播放任何声音。'));
        }

        var voiceRows = [
          U.row('speechSynthesis 支持', voices.supported ? '支持' : '不支持', { note: voices.error || '' })
        ];
        if (voices.supported) {
          voiceRows.push(U.row('语音数量', voices.count, {
            note: voices.count === 0 ? '等待 1.5 秒后仍为空（系统可能未安装语音引擎）' : ''
          }));
          voiceRows.push(U.row('本地语音数量', voices.localServiceCount, { note: 'localService = true，本地合成不联网' }));
          voiceRows.push(U.row('默认语音标记数', voices.defaultCount));
          voiceRows.push(U.row('语言列表', voices.languages.length ? voices.languages.slice(0, 20) : ['（无）'], {
            mono: true,
            note: voices.languages.length > 20 ? '共 ' + voices.languages.length + ' 种，仅显示前 20 种' : ''
          }));
          var nameSamples = voices.names.slice(0, 8).map(function (voice) { return voice.name + (voice.lang ? '（' + voice.lang + '）' : ''); });
          voiceRows.push(U.row('语音名称摘要', nameSamples.length ? nameSamples : ['（无）'], {
            mono: true,
            note: voices.names.length > 8 ? '共 ' + voices.names.length + ' 条，仅显示前 8 条' : ''
          }));
          voiceRows.push(U.row('说明', '语音名称与语言会暴露系统 TTS 引擎与语言包，属于被动可读信息。'));
        }

        var gamepadRows = [
          U.row('Gamepad API', gamepads.supported ? '支持' : '不支持'),
          U.row('当前已连接数量', gamepads.supported ? gamepads.count : '—', {
            note: '瞬时读取，不包括“等待连接事件”'
          })
        ];

        var codecRows = [
          U.row('Web 视频解码（canPlayType 支持/可能支持）', codecs.counts.videoSupported + ' / ' + (codecs.counts.videoSupported + codecs.counts.videoMaybe) + ' 项支持或可能支持', {
            note: '共测试 ' + codecs.items.filter(function (item) { return item.kind === 'video'; }).length + ' 项视频能力'
          }),
          U.row('Web 音频解码（canPlayType 支持/可能支持）', codecs.counts.audioSupported + ' / ' + (codecs.counts.audioSupported + codecs.counts.audioMaybe) + ' 项支持或可能支持', {
            note: '共测试 ' + codecs.items.filter(function (item) { return item.kind === 'audio'; }).length + ' 项音频能力'
          }),
          U.row('MediaSource 扩展', codecs.mediaSourceSupported ? '支持 isTypeSupported 查询' : '不支持'),
          U.row('MediaRecorder 支持查询', codecs.mediaRecorderSupported ? '支持 isTypeSupported 查询' : '不支持'),
          U.row('说明', 'canPlayType 返回的“可能支持”只是格式启发式判断，不代表本机一定能实际解码或播放。')
        ];

        var sensorCount = sensors.filter(function (item) { return item.available; }).length;
        var sensorRows = [
          U.row('支持的硬件 / 传感器能力', sensorCount + ' / ' + sensors.length, {
            note: '仅检查接口存在性，不申请任何设备或传感器权限'
          }),
          U.row('能力列表', sensors.map(function (item) {
            return item.name + '：' + (item.available ? '存在' : '不存在');
          }), { mono: true }),
          U.row('说明', '部分能力（蓝牙、USB、串口、NFC、传感器）需要用户授权或安全上下文；本程序只观察接口是否存在，不发起请求。')
        ];

        var groups = [
          U.group('CPU 与内存', cpuRows),
          U.group('CPU 相对性能（推断）', benchRows, {
            note: '轻量基准测试，仅供横向参考，不是专业跑分'
          }),
          U.group('存储配额', storageRows),
          U.group('存储与缓存（只读）', storageCapabilityRows, {
            note: '只读查询；不写入、不删除任何数据'
          }),
          U.group('电池', batteryRows),
          U.group('媒体设备', mediaRows),
          U.group('音频能力', audioRows),
          U.group('语音合成', voiceRows),
          U.group('游戏手柄', gamepadRows),
          U.group('媒体编解码能力', codecRows),
          U.group('其他硬件与传感器能力', sensorRows)
        ];

        if (deep) {
          var memoryRows = [];
          if (memoryProbe.enabled) {
            memoryRows.push(U.row('可分配上限估计',
              memoryProbe.lastSuccessMiB + ' MiB' + (memoryProbe.failedAtMiB !== null
                ? '（' + memoryProbe.failedAtMiB + ' MiB 分配失败）'
                : '（512 MiB 全部成功，实际可分配空间可能更大）'),
              { note: '以 64 MiB 为步长逐级尝试 new ArrayBuffer，成功即释放' }));
            memoryRows.push(U.row('探测参数', '步长 64 MiB，上限 512 MiB，每次尝试后立即释放引用'));
            memoryRows.push(U.row('尝试明细', memoryProbe.attempts.map(function (attempt) {
              return attempt.sizeMiB + ' MiB：' + (attempt.ok ? '成功' : '失败' + (attempt.error ? '（' + attempt.error + '）' : ''));
            }), { mono: true }));
            memoryRows.push(U.row('说明', memoryProbe.note));
          }
          groups.push(U.group('内存深度探测', memoryRows, {
            note: '仅深度模式执行；普通模式不做大内存分配'
          }));
        }

        // -------------------------------------------------------------
        // facts
        // -------------------------------------------------------------
        var facts = {};
        if (cpu.cores !== null) facts.cpuThreads = cpu.cores;
        if (cpu.deviceMemory !== null) facts.deviceMemoryGB = cpu.deviceMemory;
        if (quota !== null) facts.storageQuota = U.formatBytes(quota);
        if (usage !== null) facts.storageUsage = U.formatBytes(usage);
        if (diskGuess.text && diskGuess.text !== '无法推断') facts.diskGuess = diskGuess.text;
        if (battery.supported) facts.battery = batteryText;
        if (mediaDevices.supported) facts.mediaDeviceCount = mediaDevices.total;
        if (voices.supported) facts.voiceCount = voices.count;
        if (audio.sampleRate !== null) facts.audioSampleRate = audio.sampleRate;

        // -------------------------------------------------------------
        // hashSignals（稳定、非实时）
        // -------------------------------------------------------------
        var codecSummary = codecs.items.map(function (item) {
          return item.type + '=' + item.canPlayType + '/' + item.mediaSource + '/' + item.mediaRecorder;
        }).join(',');
        var deviceSummary = ['audioinput', 'audiooutput', 'videoinput', 'unknown'].map(function (kind) {
          return kind + ':' + mediaDevices.groups[kind].count;
        }).join(',');
        var hardwareCpuHash = await U.sha256Hex([
          text(cpu.cores),
          text(cpu.deviceMemory),
          text(cpu.heap && cpu.heap.limit)
        ].join('|'));
        var hardwareAudioHash = await U.sha256Hex([
          text(audio.sampleRate),
          text(audio.maxChannelCount),
          text(audio.offline && audio.offline.channels),
          voices.languages.join(',')
        ].join('|'));
        var hardwareMediaHash = await U.sha256Hex(deviceSummary + '|' + codecSummary);
        var hashSignals = {
          'hardware.cpu': hardwareCpuHash,
          'hardware.audio': hardwareAudioHash,
          'hardware.media': hardwareMediaHash
        };

        // -------------------------------------------------------------
        // artifacts
        // -------------------------------------------------------------
        var badges = [{
          title: '硬件与媒体',
          items: [
            { label: '电池 API', state: battery.supported ? 'yes' : 'no', note: battery.supported ? batteryText : '未暴露' },
            { label: '音频输出', state: audio.supported ? (audio.sampleRate === null ? 'partial' : 'yes') : 'no', note: audio.sampleRate === null ? '' : audio.sampleRate + ' Hz' },
            { label: '媒体设备', state: mediaDevices.supported ? (mediaDevices.total > 0 ? 'yes' : 'info') : 'no', note: mediaDevices.total + ' 个' },
            { label: '语音合成', state: voices.supported ? (voices.count > 0 ? 'yes' : 'partial') : 'no', note: voices.count + ' 个语音' },
            { label: '游戏手柄', state: gamepads.count > 0 ? 'yes' : 'no', note: gamepads.count + ' 个' }
          ]
        }];

        var bars = [];
        if (bench && isNum(bench.index)) {
          var indexValue = Math.max(0, Math.min(bench.index, 400));
          bars.push({
            title: 'CPU 相对性能指数（标定归一化）',
            items: [{
              label: '本机指数',
              value: indexValue,
              max: 400,
              text: '指数 ' + bench.index,
              tone: bench.index < 50 ? 'warn' : (bench.index > 180 ? 'ok' : 'info')
            }]
          });
        }
        if (quota !== null && quota > 0 && usage !== null) {
          var usagePercent = Math.round(usage / quota * 10000) / 100;
          bars.push({
            title: '存储配额占用',
            items: [{
              label: '已用 / 配额',
              value: Math.min(usagePercent, 100),
              max: 100,
              text: usagePercent + '% · ' + U.formatBytes(usage) + ' / ' + U.formatBytes(quota),
              tone: usagePercent > 80 ? 'warn' : 'info'
            }]
          });
        }

        var matrices = [{
          title: '媒体设备',
          headers: ['设备类型', '数量', '可见标签数', 'group 标识数'],
          rows: [
            ['音频输入', String(mediaDevices.groups.audioinput.count), String(mediaDevices.groups.audioinput.labeled), String(mediaDevices.groups.audioinput.groupIds)],
            ['音频输出', String(mediaDevices.groups.audiooutput.count), String(mediaDevices.groups.audiooutput.labeled), String(mediaDevices.groups.audiooutput.groupIds)],
            ['视频输入', String(mediaDevices.groups.videoinput.count), String(mediaDevices.groups.videoinput.labeled), String(mediaDevices.groups.videoinput.groupIds)],
            ['其他', String(mediaDevices.groups.unknown.count), String(mediaDevices.groups.unknown.labeled), String(mediaDevices.groups.unknown.groupIds)],
            ['合计', String(mediaDevices.total), String(mediaDevices.labeledCount), String(mediaDevices.groupIdCount)]
          ],
          mono: false
        }, {
          title: '媒体编解码能力',
          headers: ['能力', 'canPlayType', 'MediaSource', 'MediaRecorder'],
          rows: codecs.items.map(function (item) {
            return [item.label + '（' + item.type + '）', item.canPlayType, item.mediaSource, item.mediaRecorder];
          }),
          mono: false
        }, {
          title: '硬件 / 传感器能力',
          headers: ['能力', '状态'],
          rows: sensors.map(function (item) {
            return [item.name, item.available ? '存在' : '不存在'];
          }),
          mono: false
        }];

        // -------------------------------------------------------------
        // findings
        // -------------------------------------------------------------
        var findings = [];
        if (voices.supported) {
          findings.push(U.finding(
            'fingerprint.voices',
            'medium',
            '系统语音列表可被网页读取',
            'speechSynthesis.getVoices() 无需授权即可读取系统已安装的语音名称、语言与本地/远程属性。语音包与语言组合通常与地区、系统版本和辅助功能设置相关，是稳定的被动指纹来源。',
            '这类读取通常无法单独关闭；关注可识别性时，建议使用统一的浏览器与系统语音配置，或使用限制该 API 的隐私浏览器。'
          ));
        }
        if (mediaDevices.supported) {
          findings.push(U.finding(
            'fingerprint.media-devices',
            'medium',
            '媒体设备枚举暴露外设种类与数量',
            'enumerateDevices() 无需授权即可获取麦克风、扬声器、摄像头的数量与种类；授权后还可读取设备标签。外设组合可与其他信号结合用于设备识别。',
            '在浏览器站点权限中限制摄像头/麦克风权限；对特别关注的环境，可使用不暴露媒体设备的隐私浏览器配置。'
          ));
        }
        if (quota !== null) {
          findings.push(U.finding(
            'privacy.storage-quota',
            'low',
            '存储配额可被用于粗估磁盘容量',
            'navigator.storage.estimate() 返回的配额与浏览器实现的磁盘比例策略结合，可粗略推断设备磁盘容量的数量级，从而帮助区分设备档位。',
            '这类接口通常无法关闭；浏览器可通过隐私预算、配额上限与随机化削弱推断精度。'
          ));
        }
        if (battery.supported) {
          findings.push(U.finding(
            'privacy.battery',
            'low',
            '电池状态接口可能被用于跨站关联',
            'Battery Status API 的电量与充放电状态曾被用于跨站关联与能耗分析。现代浏览器已限制该接口或粗化数值，但它仍然存在。',
            '该接口在多数浏览器中已不可关闭；可优先使用移除了该 API 的浏览器版本。'
          ));
        }

        // -------------------------------------------------------------
        // raw
        // -------------------------------------------------------------
        var raw = {
          cpu: cpu,
          memoryProbe: memoryProbe,
          storage: storage,
          storageCapabilities: storageCapabilities,
          webStorage: { localStorage: localStorageInfo, sessionStorage: sessionStorageInfo },
          cookie: cookieInfo,
          diskGuess: diskGuess,
          battery: battery,
          mediaDevices: mediaDevices,
          audio: audio,
          voices: voices,
          gamepads: gamepads,
          codecs: codecs,
          sensors: sensors,
          hashSignals: hashSignals,
          deep: deep,
          timingMs: Math.round((U.now() - startedAt) * 10) / 10
        };

        return {
          groups: groups,
          artifacts: {
            badges: badges,
            bars: bars,
            matrices: matrices
          },
          facts: facts,
          findings: findings,
          hashSignals: hashSignals,
          raw: raw
        };
      } catch (error) {
        // 异常路径也返回结构完整的结果
        return {
          groups: [U.group('采集异常', [
            U.row('说明', '硬件与媒体采集过程中出现异常，部分数据缺失。'),
            U.row('异常信息', error && error.message ? String(error.message) : String(error), { mono: true })
          ])],
          artifacts: {
            badges: [{ title: '硬件与媒体', items: [{ label: '状态', state: 'info', note: '采集异常' }] }]
          },
          facts: {},
          findings: [],
          hashSignals: {},
          raw: {
            error: error && error.message ? String(error.message) : String(error)
          }
        };
      }
    }
  });
})();
