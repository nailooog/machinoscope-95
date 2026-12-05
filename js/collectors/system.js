/*
 * 读机术 · 系统与浏览器
 * ------------------------------------------------------------------
 * 采集 navigator 公开字段、User-Agent Client Hints、浏览器与操作系统
 * 推断、文档/窗口环境、Intl 区域情报、插件与 MIME 列表。
 *
 * 只读采集：无网络请求、无权限申请、无弹窗、无存储写入，
 * 不修改任何全局对象或原型；所有推断结论均标注置信度。
 */
(function () {
  'use strict';

  var U = DJT.util;

  // =================================================================
  // 基础小工具
  // =================================================================

  function safeValue(fn, fallback) {
    return U.safe(fn, fallback === undefined ? null : fallback);
  }

  function na(value) {
    if (value === null || value === undefined || value === '') return '—';
    return String(value);
  }

  function ynValue(value) {
    if (value === true) return '是';
    if (value === false) return '否';
    return '未暴露';
  }

  function row(label, value, opts) {
    return U.row(label, value, opts);
  }

  function group(title, rows, note) {
    var g = U.group(title, rows);
    if (note) g.note = note;
    return g;
  }

  function versionFrom(ua, re) {
    var m = re.exec(String(ua || ''));
    return m ? m[1] : null;
  }

  function hasText(value) {
    return typeof value === 'string' && value.length > 0;
  }

  // =================================================================
  // navigator 字段
  // =================================================================

  var NAV_FIELDS = [
    { key: 'userAgent', label: 'User-Agent', opts: { mono: true, copy: true, note: '浏览器主动上报的完整标识' } },
    { key: 'appVersion', label: 'appVersion', opts: { mono: true } },
    { key: 'appName', label: 'appName' },
    { key: 'appCodeName', label: 'appCodeName' },
    { key: 'product', label: 'product' },
    { key: 'productSub', label: 'productSub' },
    { key: 'vendor', label: '厂商 (vendor)', opts: { note: '浏览器厂商声明，可被定制内核改写' } },
    { key: 'vendorSub', label: 'vendorSub' },
    { key: 'platform', label: 'navigator.platform', opts: { mono: true, note: '旧式平台标识；iOS 等会返回兼容值' } },
    { key: 'oscpu', label: 'oscpu', opts: { note: '仅 Firefox 系暴露' } },
    { key: 'buildID', label: 'buildID', opts: { note: '仅 Firefox 系暴露' } },
    { key: 'language', label: '首选语言 (language)' },
    { key: 'languages', label: '语言偏好列表 (languages)', opts: { note: '按用户偏好排序' } },
    { key: 'doNotTrack', label: 'Do Not Track', opts: { note: '浏览器偏好声明，网站不一定遵守' } },
    { key: 'globalPrivacyControl', label: 'Global Privacy Control', opts: { note: '隐私偏好信号，尚未普遍实现' } },
    { key: 'cookieEnabled', label: 'Cookie 启用' },
    { key: 'pdfViewerEnabled', label: '内置 PDF 查看器' },
    { key: 'webdriver', label: 'WebDriver 标志', opts: { note: '自动化工具控制时通常为 true' } },
    { key: 'hardwareConcurrency', label: '逻辑 CPU 线程数', opts: { note: '浏览器可能取整或裁剪后上报' } },
    { key: 'deviceMemory', label: '设备内存档位 (GiB)' }
  ];

  function collectNavigator() {
    var out = {};
    NAV_FIELDS.forEach(function (field) {
      out[field.key] = safeValue(function () {
        var v = navigator[field.key];
        if (v === undefined || v === null) return null;
        if (Array.isArray(v)) return v.slice();
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
        return String(v);
      });
    });
    return out;
  }

  function navigatorRows(nav) {
    return NAV_FIELDS.map(function (field) {
      var v = nav[field.key];
      var value;
      if (v === null || v === undefined) value = '未暴露';
      else if (Array.isArray(v)) value = v.length ? v.slice() : ['（空列表）'];
      else if (typeof v === 'boolean') value = v ? '是' : '否';
      else if (v === '') value = '（空字符串）';
      else value = v;
      return row(field.label, value, field.opts);
    });
  }

  // =================================================================
  // User-Agent Client Hints
  // =================================================================

  var HIGH_ENTROPY_KEYS = [
    'architecture', 'bitness', 'formFactors', 'fullVersionList',
    'model', 'platformVersion', 'uaFullVersion', 'wow64'
  ];

  function normalizeBrands(brands) {
    var out = [];
    if (!brands || typeof brands.length !== 'number') return out;
    for (var i = 0; i < brands.length; i++) {
      var b = brands[i];
      if (!b) continue;
      out.push({ brand: String(b.brand || ''), version: String(b.version || '') });
    }
    return out;
  }

  function normalizeHighHints(values) {
    if (!values || typeof values !== 'object') return null;
    function str(key) {
      return values[key] === undefined || values[key] === null ? null : String(values[key]);
    }
    return {
      architecture: str('architecture'),
      bitness: str('bitness'),
      formFactors: Array.isArray(values.formFactors) ? values.formFactors.map(String) : null,
      fullVersionList: normalizeBrands(values.fullVersionList),
      model: str('model'),
      platformVersion: str('platformVersion'),
      uaFullVersion: str('uaFullVersion'),
      wow64: typeof values.wow64 === 'boolean' ? values.wow64 : null
    };
  }

  function collectLowHints() {
    return safeValue(function () {
      var data = navigator.userAgentData;
      if (!data) return null;
      return {
        brands: normalizeBrands(data.brands),
        mobile: typeof data.mobile === 'boolean' ? data.mobile : null,
        platform: typeof data.platform === 'string' ? data.platform : null
      };
    });
  }

  function requestHighEntropyHints() {
    return U.safeAsync(async function () {
      var data = navigator.userAgentData;
      if (!data || typeof data.getHighEntropyValues !== 'function') return null;
      var request = data.getHighEntropyValues(HIGH_ENTROPY_KEYS);
      var values = await U.withTimeout(request, 2000, null);
      return normalizeHighHints(values);
    }, null);
  }

  function requestBraveFlag() {
    return U.safeAsync(async function () {
      var brave = navigator.brave;
      if (!brave || typeof brave.isBrave !== 'function') return null;
      var result = await U.withTimeout(brave.isBrave(), 400, null);
      return result === true;
    }, null);
  }

  function formatBrands(brands) {
    if (!brands || !brands.length) return '—';
    return brands.map(function (b) {
      return b.brand + ' ' + b.version;
    });
  }

  // =================================================================
  // 识别线索（只读、不执行）
  // =================================================================

  function collectClues() {
    var chromeObj = safeValue(function () { return window.chrome || null; });
    var processObj = safeValue(function () { return window.process || null; });
    return {
      chromeObject: !!chromeObj,
      chromeRuntime: !!(chromeObj && chromeObj.runtime),
      chromeApp: !!(chromeObj && chromeObj.app),
      brave: null,
      safariObject: safeValue(function () { return typeof window.safari !== 'undefined'; }, false),
      documentMode: safeValue(function () {
        return document.documentMode === undefined ? null : document.documentMode;
      }),
      processObject: !!processObj,
      processVersions: safeValue(function () {
        if (!processObj || !processObj.versions) return null;
        var v = processObj.versions;
        return {
          electron: v.electron ? String(v.electron) : null,
          node: v.node ? String(v.node) : null,
          chrome: v.chrome ? String(v.chrome) : null,
          v8: v.v8 ? String(v.v8) : null
        };
      }),
      mozInnerScreenX: safeValue(function () {
        return typeof window.mozInnerScreenX !== 'undefined';
      }, false),
      headlessToken: /HeadlessChrome/i.test(String(safeValue(function () { return navigator.userAgent; }, '')))
    };
  }

  // =================================================================
  // 浏览器识别（启发式）
  // =================================================================

  function detectBrowser(ua, clues) {
    ua = String(ua || '');
    clues = clues || {};

    var info = {
      name: '未知浏览器',
      version: null,
      engine: '未知',
      engineVersion: null,
      confidence: '低',
      evidence: []
    };

    function finish(name, version, engine, engineVersion, confidence, evidence) {
      info.name = name;
      info.version = version || null;
      info.engine = engine;
      info.engineVersion = engineVersion || null;
      info.confidence = confidence;
      if (evidence) info.evidence = info.evidence.concat(evidence);
      return info;
    }

    var m;
    var chromeVersion = versionFrom(ua, /(?:Chrome|CriOS)\/([\d.]+)/);
    var chromiumVersion = versionFrom(ua, /Chromium\/([\d.]+)/);
    var webkitVersion = versionFrom(ua, /AppleWebKit\/([\d.]+)/);
    var safariVersion = versionFrom(ua, /Version\/([\d.]+)/);
    var firefoxVersion = versionFrom(ua, /(?:Firefox|FxiOS)\/([\d.]+)/);
    var isIOS = /iPhone|iPad|iPod/.test(ua);

    // 1. 无头模式
    m = /HeadlessChrome\/([\d.]+)/.exec(ua);
    if (m) {
      return finish('Chrome Headless（无头自动化）', m[1], 'Blink', m[1], '高',
        ['UA 含 HeadlessChrome/' + m[1] + ' 令牌']);
    }

    // 2. Electron 应用
    var electronVersion = versionFrom(ua, /Electron\/([\d.]+)/) ||
      (clues.processVersions && clues.processVersions.electron) || null;
    if (electronVersion || /Electron\//.test(ua)) {
      return finish('Electron 应用', electronVersion, 'Blink（Chromium 内嵌）', chromeVersion, '高',
        ['UA 或 window.process 暴露 Electron 版本']);
    }

    // 3. 国内 App 内置浏览器（UA 特征令牌）
    var domesticApps = [
      { name: '企业微信内置浏览器', re: /wxwork\/([\d.]+)/i, token: 'wxwork/' },
      { name: '微信内置浏览器', re: /MicroMessenger\/([\d.]+)/i, token: 'MicroMessenger/' },
      { name: '钉钉内置浏览器', re: /DingTalk\/([\d.]+)/i, token: 'DingTalk/' },
      { name: '飞书内置浏览器', re: /(?:Lark|Feishu)\/([\d.]+)/i, token: 'Lark/ 或 Feishu/' },
      { name: '支付宝内置浏览器', re: /AlipayClient\/([\d.]+)/i, token: 'AlipayClient/' },
      { name: '百度 App 内置浏览器', re: /(?:baiduboxapp|BaiduHD)[\/ ]?([\d.]+)/i, token: 'baiduboxapp' },
      { name: 'UC 浏览器', re: /UCBrowser\/([\d.]+)/i, token: 'UCBrowser/' },
      { name: '夸克浏览器', re: /Quark\/([\d.]+)/i, token: 'Quark/' },
      { name: 'QQ 浏览器', re: /(?:M?QQBrowser)\/([\d.]+)/i, token: 'QQBrowser/' },
      { name: '微博内置浏览器', re: /Weibo\/([\d.]+)/i, token: 'Weibo/' }
    ];
    for (var i = 0; i < domesticApps.length; i++) {
      var app = domesticApps[i];
      m = app.re.exec(ua);
      if (!m) continue;
      var appEngine = isIOS ? 'WebKit（iOS 强制）' : (chromeVersion ? 'Blink' : '未知');
      var appEngineVersion = isIOS ? (webkitVersion || safariVersion) : chromeVersion;
      return finish(app.name, m[1], appEngine, appEngineVersion, '高',
        ['UA 含 ' + app.token + ' 特征令牌']);
    }

    // 4. Brave：UA 与 Chrome 相同，需要 isBrave() 异步线索
    if (clues.brave === true) {
      var braveVersion = versionFrom(ua, /Brave\/([\d.]+)/) || chromeVersion;
      return finish(isIOS ? 'Brave（iOS）' : 'Brave', braveVersion,
        isIOS ? 'WebKit（iOS 强制）' : 'Blink',
        isIOS ? (webkitVersion || safariVersion) : chromeVersion,
        '高', ['navigator.brave.isBrave() 返回 true']);
    }

    // 5. iOS 上的第三方浏览器（全部受 WebKit 限制）
    if (isIOS) {
      var iosBrowsers = [
        { name: 'Chrome（iOS）', re: /CriOS\/([\d.]+)/ },
        { name: 'Firefox（iOS）', re: /FxiOS\/([\d.]+)/ },
        { name: 'Microsoft Edge（iOS）', re: /EdgiOS\/([\d.]+)/ },
        { name: 'Opera（iOS）', re: /OPiOS\/([\d.]+)/ }
      ];
      for (var j = 0; j < iosBrowsers.length; j++) {
        m = iosBrowsers[j].re.exec(ua);
        if (!m) continue;
        return finish(iosBrowsers[j].name, m[1], 'WebKit（iOS 强制）',
          webkitVersion || safariVersion, '高',
          ['UA 含 ' + iosBrowsers[j].name + ' 特征令牌；iOS 上所有浏览器内核均为 WebKit']);
      }
      if (/Safari\//.test(ua)) {
        return finish('Safari（iOS）', safariVersion, 'WebKit（iOS 强制）',
          webkitVersion || safariVersion, '高', ['UA 为 iOS Safari 结构']);
      }
    }

    // 6. 常见 Chromium 内核浏览器
    m = /SamsungBrowser\/([\d.]+)/.exec(ua);
    if (m) {
      return finish('Samsung Internet', m[1], 'Blink', chromeVersion, '高',
        ['UA 含 SamsungBrowser/ 令牌']);
    }
    m = /Vivaldi\/([\d.]+)/.exec(ua);
    if (m) {
      return finish('Vivaldi', m[1], 'Blink', chromeVersion, '高',
        ['UA 含 Vivaldi/ 令牌']);
    }
    m = /OPR\/([\d.]+)/.exec(ua);
    if (m) {
      return finish('Opera', m[1], 'Blink', chromeVersion, '高',
        ['UA 含 OPR/ 令牌']);
    }
    m = /(?:Edg|EdgA|EdgiOS)\/([\d.]+)/.exec(ua);
    if (m) {
      return finish('Microsoft Edge', m[1], 'Blink', chromeVersion, '高',
        ['UA 含 Edg/ 品牌令牌']);
    }

    // 7. Firefox 系
    if (firefoxVersion) {
      return finish(isIOS ? 'Firefox（iOS）' : 'Firefox', firefoxVersion,
        isIOS ? 'WebKit（iOS 强制）' : 'Gecko', firefoxVersion, '高',
        ['UA 含 Firefox/ 或 FxiOS/ 令牌']);
    }

    // 8. Android WebView
    if (/;\s*wv\)/.test(ua) || /\bwv\b/.test(ua)) {
      return finish('Android WebView', chromeVersion, 'Blink', chromeVersion, '高',
        ['UA 含 wv 标识，说明是 App 内嵌 WebView']);
    }

    // 9. 旧版 IE / Edge（UA 中同样含 Chrome 令牌的旧 Edge 需先于 Chrome 判断）
    m = /MSIE ([\d.]+)/.exec(ua) || /Trident\/[\d.]+.*rv:([\d.]+)/.exec(ua);
    if (m) {
      return finish('Internet Explorer', m[1], 'Trident', m[1], '高',
        ['UA 含 MSIE 或 Trident 令牌']);
    }
    m = /Edge\/([\d.]+)/.exec(ua);
    if (m) {
      return finish('Microsoft Edge（旧版 EdgeHTML）', m[1], 'EdgeHTML', m[1], '高',
        ['UA 含 Edge/ 旧令牌']);
    }

    // 10. Chromium / Chrome
    if (chromiumVersion) {
      return finish('Chromium 系浏览器（无品牌令牌）', chromiumVersion, 'Blink', chromiumVersion, '中',
        ['UA 含 Chromium/ 令牌']);
    }
    if (chromeVersion) {
      return finish('Chrome', chromeVersion, 'Blink', chromeVersion, '高',
        ['UA 含 Chrome/ 令牌']);
    }

    // 11. Safari（桌面）
    if (/Safari\//.test(ua) && safariVersion) {
      return finish('Safari', safariVersion, 'WebKit', webkitVersion || safariVersion, '高',
        ['UA 含 Safari/ 与 Version/ 令牌']);
    }

    // 12. 凭运行环境线索兜底
    if (clues.documentMode) {
      return finish('Internet Explorer', String(clues.documentMode), 'Trident',
        String(clues.documentMode), '中', ['document.documentMode = ' + clues.documentMode]);
    }
    if (clues.chromeObject) {
      return finish('Chromium 系浏览器（凭 window.chrome 推测）', chromeVersion, 'Blink（推测）',
        chromeVersion, '低', ['UA 无品牌令牌，但存在 window.chrome']);
    }
    if (clues.mozInnerScreenX) {
      return finish('Firefox 系浏览器（凭内部字段推测）', firefoxVersion, 'Gecko（推测）',
        firefoxVersion, '低', ['存在 Firefox 私有字段 mozInnerScreenX']);
    }
    if (clues.safariObject) {
      return finish('Safari 系浏览器（凭 window.safari 推测）', safariVersion, 'WebKit（推测）',
        webkitVersion, '低', ['存在 window.safari']);
    }
    return finish('未能识别', null, '未知', null, '低', ['UA 不含可识别的品牌令牌']);
  }

  // =================================================================
  // 操作系统与设备识别（启发式）
  // =================================================================

  var MACOS_NAMES = {
    10: 'Catalina 或更早',
    11: 'Big Sur',
    12: 'Monterey',
    13: 'Ventura',
    14: 'Sonoma',
    15: 'Sequoia',
    26: 'Tahoe'
  };

  function extractAndroidModel(ua) {
    var m = /Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/|\))/.exec(ua);
    if (!m) return null;
    var model = m[1].trim();
    if (!model || /^(wv|mobile|tablet)$/i.test(model)) return null;
    return model;
  }

  function detectOS(ua, lowHints, highHints, navPlatform, maxTouchPoints) {
    ua = String(ua || '');
    navPlatform = String(navPlatform || '');

    var platformToken = lowHints && lowHints.platform ? lowHints.platform : null;
    var platformVersion = highHints && highHints.platformVersion ? highHints.platformVersion : null;
    var model = (highHints && highHints.model) || null;

    var info = {
      family: '未知',
      name: '未知操作系统',
      version: null,
      versionDetail: null,
      confidence: '低',
      evidence: [],
      isIOS: false,
      isIPadOS: false,
      isAndroid: false,
      isWindows: false,
      isMac: false,
      model: model
    };

    var iPadDesktopUA = /Macintosh/.test(ua) && maxTouchPoints > 1;

    // iPadOS / iOS
    if (/iPhone|iPad|iPod/.test(ua) || iPadDesktopUA) {
      var isIPad = /iPad/.test(ua) || iPadDesktopUA;
      info.isIOS = true;
      info.isIPadOS = isIPad;
      info.family = isIPad ? 'iPadOS' : 'iOS';
      info.name = isIPad ? 'iPadOS' : 'iOS';
      var iosVersion = versionFrom(ua, /(?:CPU (?:iPhone )?OS|iPhone OS) ([\d_]+)/);
      if (iosVersion) {
        info.version = iosVersion.replace(/_/g, '.');
        info.versionDetail = '来自 UA 的 iPhone OS 版本令牌';
      }
      if (iPadDesktopUA) {
        info.confidence = '中';
        info.versionDetail = '桌面版 UA 不暴露系统版本；由「Macintosh UA + 多点触控」推断为 iPadOS';
        info.evidence.push('UA 为 Macintosh 桌面模式，但 maxTouchPoints > 1');
      } else {
        info.confidence = '高';
        info.evidence.push('UA 含 iPhone/iPad/iPod 令牌');
      }
      return info;
    }

    // Android
    if (/Android/.test(ua) || platformToken === 'Android') {
      info.isAndroid = true;
      info.family = 'Android';
      info.name = 'Android';
      var androidVersion = platformVersion ? String(platformVersion).split('.')[0] : null;
      if (!androidVersion) androidVersion = versionFrom(ua, /Android ([\d.]+)/);
      info.version = androidVersion;
      if (platformVersion) {
        info.confidence = '高';
        info.versionDetail = '来自 UA-CH platformVersion ' + platformVersion;
        info.evidence.push('UA-CH platform=' + platformToken + ', platformVersion=' + platformVersion);
      } else {
        info.confidence = '中';
        info.versionDetail = '来自 UA 的 Android 版本，部分版本会被冻结';
        info.evidence.push('UA 含 Android 令牌');
      }
      if (!info.model) {
        info.model = extractAndroidModel(ua);
        if (info.model) info.evidence.push('UA 中解析到机型');
      }
      return info;
    }

    // Windows
    if (/Windows/.test(ua) || platformToken === 'Windows') {
      info.isWindows = true;
      info.family = 'Windows';
      info.name = 'Windows';
      if (platformVersion) {
        var winMajor = parseInt(platformVersion, 10);
        if (!isNaN(winMajor) && winMajor >= 13) {
          info.name = 'Windows 11';
          info.version = '11';
          info.versionDetail = 'UA-CH platformVersion ' + platformVersion + '（13+ 通常视为 Windows 11）';
          info.evidence.push('UA-CH platformVersion=' + platformVersion);
        } else {
          info.name = 'Windows 10';
          info.version = '10';
          info.versionDetail = 'UA-CH platformVersion ' + platformVersion + '（<13 通常视为 Windows 10）';
          info.evidence.push('UA-CH platformVersion=' + platformVersion);
        }
        info.confidence = '中';
      } else {
        var ntVersion = versionFrom(ua, /Windows NT ([\d.]+)/);
        var ntNames = {
          '10.0': 'Windows 10 或 11（UA 无法区分）',
          '6.3': 'Windows 8.1',
          '6.2': 'Windows 8',
          '6.1': 'Windows 7',
          '6.0': 'Windows Vista',
          '5.1': 'Windows XP'
        };
        if (ntVersion && ntNames[ntVersion]) {
          info.name = ntNames[ntVersion];
          info.version = ntVersion;
          info.versionDetail = 'UA 为 Windows NT ' + ntVersion + '；缺少 UA-CH 时无法区分 Win10/Win11';
          info.evidence.push('UA 含 Windows NT ' + ntVersion);
          info.confidence = '低';
        } else {
          info.name = 'Windows（版本未知）';
          info.evidence.push('UA 含 Windows 令牌');
          info.confidence = '低';
        }
      }
      return info;
    }

    // macOS
    if (/Macintosh|Mac OS X/.test(ua) || platformToken === 'macOS') {
      info.isMac = true;
      info.family = 'macOS';
      info.name = 'macOS';
      if (platformVersion) {
        var macMajor = parseInt(platformVersion, 10);
        var macName = MACOS_NAMES[macMajor];
        if (macName) info.name = 'macOS ' + macName;
        info.version = platformVersion;
        info.versionDetail = '来自 UA-CH platformVersion ' + platformVersion;
        info.confidence = '高';
        info.evidence.push('UA-CH platform=macOS, platformVersion=' + platformVersion);
      } else {
        var frozenVersion = versionFrom(ua, /Mac OS X ([\d_]+)/);
        info.name = 'macOS（版本被 UA 冻结）';
        info.version = frozenVersion ? frozenVersion.replace(/_/g, '.') : null;
        info.versionDetail = '缺少 UA-CH 时 macOS 会把 UA 版本冻结为 10.15.7，实际版本可能更高';
        info.confidence = '中';
        info.evidence.push('UA 含 Macintosh / Mac OS X 令牌');
      }
      return info;
    }

    // ChromeOS
    if (platformToken === 'Chrome OS' || /CrOS/.test(ua)) {
      info.family = 'ChromeOS';
      info.name = 'ChromeOS';
      info.version = versionFrom(ua, /CrOS \S+ ([\d.]+)/);
      info.versionDetail = info.version ? '来自 UA 的 CrOS 平台版本' : null;
      info.confidence = platformToken === 'Chrome OS' ? '高' : '中';
      info.evidence.push('UA-CH platform=Chrome OS 或 UA 含 CrOS 令牌');
      return info;
    }

    // Linux 发行版线索（UA 通常不暴露发行版）
    if (/Linux/.test(ua) || /X11/.test(ua) || platformToken === 'Linux') {
      var distros = [
        { name: 'Ubuntu', re: /Ubuntu/i },
        { name: 'Fedora', re: /Fedora/i },
        { name: 'Debian', re: /Debian/i },
        { name: 'Arch Linux', re: /Arch Linux|Arch\//i },
        { name: 'Manjaro', re: /Manjaro/i },
        { name: 'Linux Mint', re: /Linux Mint|Mint\//i },
        { name: 'openSUSE', re: /openSUSE|SUSE/i },
        { name: 'Gentoo', re: /Gentoo/i },
        { name: 'Kali Linux', re: /Kali/i }
      ];
      var distro = null;
      for (var d = 0; d < distros.length; d++) {
        if (distros[d].re.test(ua)) { distro = distros[d].name; break; }
      }
      info.family = 'Linux';
      info.name = distro ? 'Linux（' + distro + '）' : 'Linux';
      info.versionDetail = distro ? 'UA 中出现了发行版特征令牌' : 'UA 通常不含发行版信息，发行版无法确定';
      info.confidence = platformToken === 'Linux' ? '高' : '中';
      info.evidence.push('UA 含 Linux/X11 令牌');
      return info;
    }

    // 其他类 Unix
    if (/FreeBSD/.test(ua) || /OpenBSD/.test(ua) || /NetBSD/.test(ua)) {
      info.family = 'BSD';
      info.name = 'BSD 系系统';
      info.confidence = '中';
      info.evidence.push('UA 含 BSD 令牌');
      return info;
    }

    info.evidence.push('未能从 UA 与 UA-CH 中识别操作系统');
    return info;
  }

  function detectArch(ua, hints, navPlatform, osInfo) {
    var out = { arch: null, bitness: null, wow64: null, evidence: [], note: null };
    ua = String(ua || '');
    navPlatform = String(navPlatform || '');

    if (hints && hints.architecture) {
      var rawArch = String(hints.architecture).toLowerCase();
      var rawBits = hints.bitness ? String(hints.bitness) : null;
      if (rawArch === 'x86') {
        out.arch = rawBits === '64' ? 'x86_64' : 'x86';
        out.bitness = rawBits;
      } else if (rawArch === 'arm') {
        out.arch = rawBits === '64' ? 'arm64' : 'arm';
        out.bitness = rawBits;
      } else {
        out.arch = rawArch;
        out.bitness = rawBits;
      }
      out.evidence.push('UA-CH architecture=' + hints.architecture + (rawBits ? ', bitness=' + rawBits : ''));
    }

    if (hints && typeof hints.wow64 === 'boolean') {
      out.wow64 = hints.wow64;
      if (hints.wow64) out.evidence.push('UA-CH wow64=true，32 位进程运行在 64 位 Windows 上');
    }

    if (!out.arch) {
      if (/WOW64/i.test(ua)) {
        out.arch = 'x86';
        out.bitness = '32';
        out.wow64 = true;
        out.evidence.push('UA 含 WOW64 令牌');
      } else if (/Win64;\s*x64|x86_64|amd64|X11;\s*Linux x86_64/i.test(ua)) {
        out.arch = 'x86_64';
        out.bitness = '64';
        out.evidence.push('UA 含 64 位 x86 令牌');
      } else if (/aarch64|arm64|armv8/i.test(ua)) {
        out.arch = 'arm64';
        out.bitness = '64';
        out.evidence.push('UA 含 arm64 令牌');
      } else if (/Win32|i[3-6]86/i.test(ua)) {
        out.arch = 'x86';
        out.bitness = '32';
        out.evidence.push('UA 含 32 位 x86 令牌');
      } else if (/armv7/i.test(ua)) {
        out.arch = 'arm';
        out.bitness = '32';
        out.evidence.push('UA 含 armv7 令牌');
      }
    }

    if (!out.arch) {
      if (osInfo.isIOS) {
        out.arch = 'arm64';
        out.bitness = '64';
        out.evidence.push('iOS/iPadOS 设备均为 arm64');
      } else if (navPlatform === 'MacIntel') {
        out.bitness = '64';
        out.note = 'macOS 上 Intel 与 Apple Silicon 都会报告 MacIntel，无法区分（需要 UA-CH）';
      } else if (navPlatform === 'Win64') {
        out.arch = 'x86_64';
        out.bitness = '64';
        out.evidence.push('navigator.platform=Win64');
      } else if (navPlatform === 'Win32') {
        out.arch = 'x86';
        out.bitness = '32';
        out.evidence.push('navigator.platform=Win32');
      } else if (/Linux x86_64/.test(navPlatform)) {
        out.arch = 'x86_64';
        out.bitness = '64';
        out.evidence.push('navigator.platform=Linux x86_64');
      } else if (/Linux aarch64|Linux arm/.test(navPlatform)) {
        out.arch = 'arm64';
        out.bitness = '64';
        out.evidence.push('navigator.platform=' + navPlatform);
      } else if (osInfo.isAndroid) {
        out.note = 'Android 设备的 UA 通常不含 CPU 架构，需 UA-CH architecture 才能确定';
      }
    }

    if (!out.bitness && out.arch) {
      if (out.arch === 'x86_64' || out.arch === 'arm64') out.bitness = '64';
      else if (out.arch === 'x86' || out.arch === 'arm') out.bitness = '32';
    }

    return out;
  }

  function classifyDevice(ua, lowHints, highHints, osInfo, maxTouchPoints) {
    ua = String(ua || '');
    var out = { className: '未知设备', shortClass: '未知', evidence: [] };
    var formFactors = (highHints && highHints.formFactors) || [];

    if (osInfo.isIPadOS) {
      out.className = '平板（iPadOS）';
      out.shortClass = '平板';
      out.evidence.push('iPadOS 桌面模式推断');
      return out;
    }
    if (osInfo.isIOS) {
      out.className = '手机（iPhone）';
      out.shortClass = '手机';
      out.evidence.push('iOS 设备');
      return out;
    }

    var ffNames = {
      Desktop: '桌面/笔记本',
      Mobile: '手机',
      Tablet: '平板',
      XR: 'XR 头显',
      EInk: '电子墨水设备',
      Watch: '智能手表'
    };
    for (var i = 0; i < formFactors.length; i++) {
      var ff = String(formFactors[i]);
      if (ffNames[ff]) {
        out.className = ffNames[ff];
        out.shortClass = ff === 'Desktop' ? '桌面' : (ff === 'Mobile' ? '手机' : (ff === 'Tablet' ? '平板' : ff));
        out.evidence.push('UA-CH formFactors=' + ff);
        return out;
      }
    }

    if (/iPad|Tablet/i.test(ua) || (/Android/.test(ua) && !/Mobile/i.test(ua))) {
      out.className = '平板';
      out.shortClass = '平板';
      out.evidence.push('UA 含平板特征令牌或 Android 缺省 Mobile 标记');
      return out;
    }
    if (/iPhone|iPod/i.test(ua) || /Mobile/i.test(ua) || (lowHints && lowHints.mobile === true)) {
      out.className = '手机';
      out.shortClass = '手机';
      out.evidence.push(lowHints && lowHints.mobile ? 'UA-CH mobile=true' : 'UA 含 Mobile 令牌');
      return out;
    }
    if (osInfo.family === 'Windows' || osInfo.family === 'macOS' ||
        osInfo.family === 'Linux' || osInfo.family === 'ChromeOS') {
      out.className = '桌面（笔记本/台式无法区分）';
      out.shortClass = '桌面';
      out.evidence.push('桌面操作系统，且无移动端 UA 标记');
      return out;
    }
    if (maxTouchPoints > 0) {
      out.className = '触屏设备（类别未知）';
      out.shortClass = '未知';
      out.evidence.push('maxTouchPoints > 0');
      return out;
    }
    out.evidence.push('移动端与桌面端特征均不明确');
    return out;
  }

  // =================================================================
  // 文档 / 窗口环境
  // =================================================================

  function collectDocumentInfo() {
    return {
      characterSet: safeValue(function () { return document.characterSet; }),
      contentType: safeValue(function () { return document.contentType; }),
      compatMode: safeValue(function () { return document.compatMode; }),
      readyState: safeValue(function () { return document.readyState; }),
      title: safeValue(function () { return document.title; }),
      referrer: safeValue(function () { return document.referrer; }),
      visibilityState: safeValue(function () { return document.visibilityState; }),
      hidden: safeValue(function () { return document.hidden; }),
      hasFocus: safeValue(function () { return document.hasFocus(); }),
      designMode: safeValue(function () { return document.designMode; }),
      protocol: safeValue(function () { return location.protocol; }),
      origin: safeValue(function () { return location.origin; }),
      host: safeValue(function () { return location.host; }),
      historyLength: safeValue(function () { return history.length; }),
      windowName: safeValue(function () { return window.name; }),
      openerIsNull: safeValue(function () { return window.opener === null; }),
      isTopWindow: safeValue(function () { return window.top === window; }),
      isSecureContext: safeValue(function () { return window.isSecureContext; }),
      userActivation: safeValue(function () {
        var activation = navigator.userActivation;
        if (!activation) return null;
        return {
          isActive: !!activation.isActive,
          hasBeenActive: !!activation.hasBeenActive
        };
      })
    };
  }

  function documentRows(doc) {
    var rows = [];
    rows.push(row('文档字符集', na(doc.characterSet)));
    rows.push(row('内容类型 (contentType)', na(doc.contentType)));
    rows.push(row('兼容模式 (compatMode)', na(doc.compatMode), { note: 'BackCompat 表示按怪异模式渲染' }));
    rows.push(row('文档就绪状态', na(doc.readyState)));
    rows.push(row('页面标题', doc.title === '' ? '（空）' : na(doc.title), { mono: true }));
    rows.push(row('来源页面 (referrer)', doc.referrer ? doc.referrer : '（无来源）', { mono: true }));
    rows.push(row('页面可见性', na(doc.visibilityState)));
    rows.push(row('页面是否隐藏', ynValue(doc.hidden)));
    rows.push(row('窗口是否聚焦', ynValue(doc.hasFocus)));
    rows.push(row('designMode', na(doc.designMode)));
    rows.push(row('协议 (protocol)', na(doc.protocol), { note: '仅本机展示，本程序不会向任何地址发送数据' }));
    rows.push(row('源 (origin)', na(doc.origin), { note: '仅本机展示，本程序不会向任何地址发送数据' }));
    rows.push(row('主机 (host)', doc.host === '' ? '（空，本地文件）' : na(doc.host), { note: '仅本机展示，本程序不会向任何地址发送数据' }));
    rows.push(row('history 条目数', doc.historyLength === null ? '未暴露' : doc.historyLength));
    if (hasText(doc.windowName)) {
      rows.push(row('window.name', U.truncate(doc.windowName, 200), { mono: true, note: '非空时展示（可能被用来跨页传值）' }));
    }
    rows.push(row('window.opener 是否为 null', doc.openerIsNull === null ? '未暴露' :
      (doc.openerIsNull ? '是（无打开者）' : '否（由其他窗口打开）')));
    rows.push(row('是否顶层窗口', doc.isTopWindow === null ? '未暴露' :
      (doc.isTopWindow ? '是' : '否（位于 iframe 中）')));
    rows.push(row('安全上下文 (isSecureContext)', ynValue(doc.isSecureContext)));
    if (doc.userActivation) {
      rows.push(row('用户激活状态 (userActivation)', [
        'isActive: ' + ynValue(doc.userActivation.isActive),
        'hasBeenActive: ' + ynValue(doc.userActivation.hasBeenActive)
      ], { note: '与页面是否有过真实用户交互有关' }));
    } else {
      rows.push(row('用户激活状态 (userActivation)', '未暴露'));
    }
    return rows;
  }

  // =================================================================
  // Intl 区域情报
  // =================================================================

  function intlResolved(factory) {
    return U.safe(function () {
      var instance = factory();
      if (!instance || typeof instance.resolvedOptions !== 'function') return null;
      return U.toPlain(instance.resolvedOptions());
    }, null);
  }

  function collectIntl() {
    var out = {
      available: typeof Intl !== 'undefined',
      dateTimeFormat: null,
      numberFormat: null,
      collator: null,
      relativeTimeFormat: null,
      listFormat: null,
      displayNames: null,
      pluralRules: null,
      segmenter: null,
      supportedValues: null,
      examples: null,
      consistency: null
    };
    if (!out.available) return out;

    var browserLocale = safeValue(function () { return navigator.language; }) || 'en-US';

    out.dateTimeFormat = intlResolved(function () { return new Intl.DateTimeFormat(); });
    var hourCycle = U.safe(function () {
      return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle;
    }, null);
    if (out.dateTimeFormat && hourCycle) out.dateTimeFormat.hourCycle = hourCycle;
    out.numberFormat = intlResolved(function () { return new Intl.NumberFormat(); });
    out.collator = intlResolved(function () { return new Intl.Collator(); });
    out.relativeTimeFormat = intlResolved(function () { return new Intl.RelativeTimeFormat(); });
    out.listFormat = intlResolved(function () { return new Intl.ListFormat(); });
    out.displayNames = intlResolved(function () {
      return new Intl.DisplayNames([browserLocale], { type: 'language' });
    });
    out.pluralRules = intlResolved(function () { return new Intl.PluralRules(); });
    out.segmenter = intlResolved(function () { return new Intl.Segmenter(); });

    out.supportedValues = U.safe(function () {
      if (typeof Intl.supportedValuesOf !== 'function') return null;
      var counts = {};
      ['calendar', 'timeZone', 'currency', 'unit', 'numberingSystem', 'collation'].forEach(function (key) {
        var values = U.safe(function () { return Intl.supportedValuesOf(key); }, null);
        if (values && typeof values.length === 'number') counts[key] = values.length;
      });
      return counts;
    }, null);

    var now = new Date();
    out.examples = {
      dateFull: U.safe(function () {
        return new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(now);
      }, null),
      dateTime: U.safe(function () {
        return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' }).format(now);
      }, null),
      number: U.safe(function () {
        return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(1234567.89);
      }, null),
      percent: U.safe(function () {
        return new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 }).format(0.256);
      }, null),
      currency: U.safe(function () {
        return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(1234.5);
      }, null),
      compact: U.safe(function () {
        return new Intl.NumberFormat(undefined, { notation: 'compact' }).format(1234567);
      }, null),
      relative: U.safe(function () {
        return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-1, 'day');
      }, null),
      list: U.safe(function () {
        return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(['甲', '乙', '丙']);
      }, null)
    };

    out.consistency = U.safe(function () {
      var browserLang = safeValue(function () { return navigator.language; });
      var intlLocale = out.dateTimeFormat && out.dateTimeFormat.locale ? out.dateTimeFormat.locale : null;
      if (!browserLang || !intlLocale) return null;
      function primary(value) {
        return String(value || '').toLowerCase().split('-')[0];
      }
      return {
        browserLanguage: browserLang,
        intlLocale: intlLocale,
        same: primary(browserLang) === primary(intlLocale)
      };
    }, null);

    return out;
  }

  function formatOffset(minutes) {
    if (minutes === null || minutes === undefined || isNaN(Number(minutes))) return '—';
    var m = Number(minutes);
    var sign = m <= 0 ? '+' : '-';
    var abs = Math.abs(m);
    var hours = Math.floor(abs / 60);
    var mins = abs % 60;
    return 'UTC' + sign + hours + (mins ? ':' + (mins < 10 ? '0' + mins : mins) : '');
  }

  function collectTimeInfo(intl) {
    var now = new Date();
    var year = now.getFullYear();
    var currentOffset = safeValue(function () { return now.getTimezoneOffset(); });
    var januaryOffset = safeValue(function () { return new Date(year, 0, 1).getTimezoneOffset(); });
    var julyOffset = safeValue(function () { return new Date(year, 6, 1).getTimezoneOffset(); });
    var timeZone = intl && intl.dateTimeFormat && intl.dateTimeFormat.timeZone
      ? intl.dateTimeFormat.timeZone : null;

    var observesDST = null;
    if (januaryOffset !== null && julyOffset !== null) {
      observesDST = januaryOffset !== julyOffset;
    }

    return {
      timeZone: timeZone,
      currentOffsetMinutes: currentOffset,
      currentOffsetText: formatOffset(currentOffset),
      januaryOffsetMinutes: januaryOffset,
      januaryOffsetText: formatOffset(januaryOffset),
      julyOffsetMinutes: julyOffset,
      julyOffsetText: formatOffset(julyOffset),
      observesDST: observesDST,
      localTime: U.formatTime(now.getTime()),
      utcTime: safeValue(function () { return now.toISOString(); }),
      year: year
    };
  }

  // =================================================================
  // 插件与 MIME
  // =================================================================

  function collectPlugins() {
    var plugins = [];
    var mimeTypes = [];

    U.safe(function () {
      var list = navigator.plugins;
      if (!list || typeof list.length !== 'number') return;
      for (var i = 0; i < list.length; i++) {
        var plugin = list[i];
        if (!plugin) continue;
        var pluginMimes = [];
        var mimeCount = typeof plugin.length === 'number' ? plugin.length : 0;
        for (var j = 0; j < mimeCount; j++) {
          var mime = plugin[j];
          if (!mime || !mime.type) continue;
          pluginMimes.push({
            type: String(mime.type),
            suffixes: String(mime.suffixes || ''),
            description: String(mime.description || '')
          });
        }
        plugins.push({
          name: String(plugin.name || ''),
          filename: String(plugin.filename || ''),
          description: String(plugin.description || ''),
          mimeTypes: pluginMimes
        });
      }
    });

    U.safe(function () {
      var list = navigator.mimeTypes;
      if (!list || typeof list.length !== 'number') return;
      for (var i = 0; i < list.length; i++) {
        var mime = list[i];
        if (!mime || !mime.type) continue;
        mimeTypes.push({
          type: String(mime.type),
          suffixes: String(mime.suffixes || ''),
          description: String(mime.description || ''),
          plugin: mime.enabledPlugin ? String(mime.enabledPlugin.name || '') : null
        });
      }
    });

    return { plugins: plugins, mimeTypes: mimeTypes };
  }

  // =================================================================
  // 各分组构造
  // =================================================================

  function navigatorGroup(nav) {
    return group(
      '浏览器标识',
      navigatorRows(nav),
      'navigator 的公开字段，任何网页都可直接读取，不需要授权。'
    );
  }

  function clientHintsGroup(lowHints, highHints) {
    var rows = [];
    rows.push(row('navigator.userAgentData',
      lowHints ? '可用' : '未暴露',
      { badge: lowHints ? U.badge('可用', 'ok') : U.badge('未暴露', 'info') }));

    if (lowHints) {
      rows.push(row('品牌列表 (brands)', formatBrands(lowHints.brands), { mono: true }));
      rows.push(row('移动端标记 (mobile)', ynValue(lowHints.mobile)));
      rows.push(row('平台 (platform)', lowHints.platform || '未暴露'));
    } else {
      rows.push(row('低熵字段', '浏览器未提供 UA-CH 接口'));
    }

    if (highHints) {
      rows.push(row('架构 (architecture)', highHints.architecture || '未返回'));
      rows.push(row('位宽 (bitness)', highHints.bitness || '未返回'));
      rows.push(row('设备形态 (formFactors)', highHints.formFactors && highHints.formFactors.length
        ? highHints.formFactors.slice() : '未返回'));
      rows.push(row('完整版本列表 (fullVersionList)', highHints.fullVersionList && highHints.fullVersionList.length
        ? formatBrands(highHints.fullVersionList) : '未返回', { mono: true }));
      rows.push(row('机型 (model)', highHints.model || '未返回'));
      rows.push(row('平台版本 (platformVersion)', highHints.platformVersion || '未返回'));
      rows.push(row('完整 UA 版本 (uaFullVersion)', highHints.uaFullVersion || '未返回', { mono: true }));
      rows.push(row('WoW64', ynValue(highHints.wow64)));
    } else if (lowHints) {
      rows.push(row('高熵值 (High Entropy)',
        '未返回',
        { note: '浏览器未支持或请求超时（上限 2 秒）；不同浏览器返回字段不同' }));
    }

    return group(
      'User-Agent Client Hints',
      rows,
      '高熵值需页面主动请求，但不会弹出授权框；不同浏览器（尤其 Safari/Firefox）不提供该接口。'
    );
  }

  function conclusionGroup(browser) {
    var tone = browser.confidence === '高' ? 'ok' : (browser.confidence === '中' ? 'info' : 'warn');
    var rows = [
      row('浏览器（推断）', browser.name, { badge: U.badge('推断 · ' + browser.confidence, tone) }),
      row('浏览器版本（推断）', browser.version || '未知'),
      row('渲染内核（推断）', browser.engine, {
        note: browser.engineVersion ? '内核/版本线索：' + browser.engineVersion : undefined
      }),
      row('识别置信度', browser.confidence, { badge: U.badge(browser.confidence, tone) }),
      row('判定依据', browser.evidence.length ? browser.evidence.slice() : ['无可用依据'])
    ];
    return group(
      '识别结论',
      rows,
      '基于 UA 令牌与运行环境线索的启发式推断，可能被浏览器伪装或定制内核改写，不代表绝对事实。'
    );
  }

  function osGroup(osInfo, archInfo, device) {
    var tone = osInfo.confidence === '高' ? 'ok' : (osInfo.confidence === '中' ? 'info' : 'warn');
    var rows = [
      row('操作系统（推断）', osInfo.name, { badge: U.badge('推断 · ' + osInfo.confidence, tone) }),
      row('系统版本（推断）', osInfo.version || '未知', {
        note: osInfo.versionDetail || undefined
      }),
      row('系统识别置信度', osInfo.confidence, { badge: U.badge(osInfo.confidence, tone) }),
      row('CPU 架构（推断）', archInfo.arch || '未知', { note: archInfo.note || undefined }),
      row('位宽（推断）', archInfo.bitness || '未知'),
      row('WoW64（32 位进程运行在 64 位 Windows）', ynValue(archInfo.wow64)),
      row('设备类别（推断）', device.className),
      row('UA-CH 设备形态 (formFactors)',
        archInfo.formFactors && archInfo.formFactors.length ? archInfo.formFactors.slice() : '未暴露'),
      row('机型 (model，推断)', osInfo.model || '未暴露'),
      row('最大触控点数', archInfo.maxTouchPoints === undefined ? '未暴露' : archInfo.maxTouchPoints),
      row('推断依据', osInfo.evidence.concat(archInfo.evidence, device.evidence))
    ];
    return group(
      '操作系统与设备',
      rows,
      '操作系统与设备类别均为启发式推断；浏览器可能伪装 UA，UA-CH 字段也可能被裁剪。'
    );
  }

  function cluesGroup(clues) {
    return group('识别线索', [
      row('window.chrome 对象', ynValue(clues.chromeObject), { note: 'Chromium 系常见，但不代表一定是 Chrome' }),
      row('chrome.runtime（扩展环境）', ynValue(clues.chromeRuntime)),
      row('chrome.app（打包应用）', ynValue(clues.chromeApp)),
      row('navigator.brave.isBrave()',
        clues.brave === null ? '未暴露' : ynValue(clues.brave),
        { note: '异步、无授权；UA 与 Chrome 相同，只能靠该接口区分 Brave' }),
      row('window.safari 对象', ynValue(clues.safariObject)),
      row('document.documentMode', clues.documentMode === null ? '未暴露' : clues.documentMode, { note: '仅 IE 系存在' }),
      row('window.process（Electron/Node 注入）', ynValue(clues.processObject)),
      row('process.versions.electron', clues.processVersions && clues.processVersions.electron
        ? clues.processVersions.electron : '未暴露'),
      row('process.versions.node', clues.processVersions && clues.processVersions.node
        ? clues.processVersions.node : '未暴露'),
      row('UA 中的 HeadlessChrome 令牌', ynValue(clues.headlessToken)),
      row('Firefox 私有字段 mozInnerScreenX', ynValue(clues.mozInnerScreenX))
    ], '以下线索均为只读属性检查，不会执行任何注入代码。');
  }

  function languageGroup(nav, intl, timeInfo) {
    var rows = [
      row('首选语言 (navigator.language)', na(nav.language)),
      row('语言偏好列表', Array.isArray(nav.languages) && nav.languages.length ? nav.languages.slice() : '未暴露'),
      row('Intl 默认区域 (locale)', intl.dateTimeFormat && intl.dateTimeFormat.locale
        ? intl.dateTimeFormat.locale : '未暴露'),
      row('浏览器语言与 Intl 区域是否一致', intl.consistency
        ? ynValue(intl.consistency.same)
        : '无法比较',
        { note: intl.consistency
          ? '浏览器 ' + intl.consistency.browserLanguage + ' / Intl ' + intl.consistency.intlLocale
          : undefined }),
      row('时区（Intl 报告）', timeInfo.timeZone || '未暴露'),
      row('当前时区偏移', timeInfo.currentOffsetText, { note: 'getTimezoneOffset() = ' + na(timeInfo.currentOffsetMinutes) + ' 分钟' }),
      row('1 月时区偏移', timeInfo.januaryOffsetText),
      row('7 月时区偏移', timeInfo.julyOffsetText),
      row('是否观察到夏令时', timeInfo.observesDST === null ? '无法判断' : ynValue(timeInfo.observesDST),
        { note: timeInfo.observesDST ? '1 月与 7 月偏移不同，可能存在夏令时或时区数据变更' : '1 月与 7 月偏移相同' }),
      row('当前本地时间', timeInfo.localTime, { mono: true, note: '随扫描时刻变化，不参与机器指纹' }),
      row('当前 UTC 时间', timeInfo.utcTime || '未暴露', { mono: true, note: '随扫描时刻变化，不参与机器指纹' }),
      row('日期格式示例', intl.examples && intl.examples.dateFull ? intl.examples.dateFull : '未暴露',
        { note: '由 Intl.DateTimeFormat 按本机区域格式化' })
    ];
    return group(
      '语言与区域',
      rows,
      '语言、时区与区域设置会直接暴露用户所在地区，是高区分度的被动信号。'
    );
  }

  function intlValue(obj, key) {
    if (!obj || obj[key] === undefined || obj[key] === null) return '未暴露';
    return obj[key];
  }

  function intlGroup(intl) {
    if (!intl.available) {
      return group('Intl 能力', [row('Intl 对象', '不可用', { note: '当前环境没有 ECMA-402 国际化支持' })]);
    }
    var rows = [];
    rows.push(row('Intl 对象', '可用', { badge: U.badge('可用', 'ok') }));
    rows.push(row('DateTimeFormat.locale', intlValue(intl.dateTimeFormat, 'locale')));
    rows.push(row('DateTimeFormat.calendar', intlValue(intl.dateTimeFormat, 'calendar')));
    rows.push(row('DateTimeFormat.numberingSystem', intlValue(intl.dateTimeFormat, 'numberingSystem')));
    rows.push(row('DateTimeFormat.timeZone', intlValue(intl.dateTimeFormat, 'timeZone')));
    rows.push(row('DateTimeFormat.hourCycle', intlValue(intl.dateTimeFormat, 'hourCycle')));
    rows.push(row('NumberFormat.locale', intlValue(intl.numberFormat, 'locale')));
    rows.push(row('NumberFormat.numberingSystem', intlValue(intl.numberFormat, 'numberingSystem')));
    rows.push(row('Collator.locale', intlValue(intl.collator, 'locale')));
    rows.push(row('Collator.collation', intlValue(intl.collator, 'collation')));
    rows.push(row('Collator.numeric', ynValue(intl.collator ? intl.collator.numeric : null)));
    rows.push(row('Collator.sensitivity', intlValue(intl.collator, 'sensitivity')));
    rows.push(row('Collator.usage', intlValue(intl.collator, 'usage')));
    rows.push(row('RelativeTimeFormat.locale', intlValue(intl.relativeTimeFormat, 'locale')));
    rows.push(row('RelativeTimeFormat.style', intlValue(intl.relativeTimeFormat, 'style')));
    rows.push(row('RelativeTimeFormat.numeric', intlValue(intl.relativeTimeFormat, 'numeric')));
    rows.push(row('ListFormat.locale', intlValue(intl.listFormat, 'locale')));
    rows.push(row('ListFormat.type', intlValue(intl.listFormat, 'type')));
    rows.push(row('ListFormat.style', intlValue(intl.listFormat, 'style')));
    rows.push(row('DisplayNames.locale', intlValue(intl.displayNames, 'locale')));
    rows.push(row('DisplayNames.type', intlValue(intl.displayNames, 'type')));
    rows.push(row('DisplayNames.fallback', intlValue(intl.displayNames, 'fallback')));
    rows.push(row('PluralRules.locale', intlValue(intl.pluralRules, 'locale')));
    rows.push(row('PluralRules.type', intlValue(intl.pluralRules, 'type')));
    rows.push(row('PluralRules.pluralCategories',
      intl.pluralRules && intl.pluralRules.pluralCategories
        ? intl.pluralRules.pluralCategories.slice()
        : '未暴露'));
    rows.push(row('Segmenter.locale', intlValue(intl.segmenter, 'locale')));
    rows.push(row('Segmenter.granularity', intlValue(intl.segmenter, 'granularity')));

    if (intl.supportedValues) {
      var supported = intl.supportedValues;
      rows.push(row('Intl.supportedValuesOf · 日历数量',
        supported.calendar === undefined ? '不可用' : supported.calendar));
      rows.push(row('Intl.supportedValuesOf · 时区数量',
        supported.timeZone === undefined ? '不可用' : supported.timeZone));
      rows.push(row('Intl.supportedValuesOf · 货币数量',
        supported.currency === undefined ? '不可用' : supported.currency));
      rows.push(row('Intl.supportedValuesOf · 单位数量',
        supported.unit === undefined ? '不可用' : supported.unit));
    } else {
      rows.push(row('Intl.supportedValuesOf', '未暴露', { note: '部分旧浏览器没有该接口' }));
    }

    var examples = intl.examples || {};
    rows.push(row('示例 · 数字千分位', examples.number || '未暴露', { mono: true }));
    rows.push(row('示例 · 紧凑数字', examples.compact || '未暴露', { mono: true }));
    rows.push(row('示例 · 货币', examples.currency || '未暴露', { mono: true }));
    rows.push(row('示例 · 百分比', examples.percent || '未暴露', { mono: true }));
    rows.push(row('示例 · 相对时间', examples.relative || '未暴露'));
    rows.push(row('示例 · 列表连接', examples.list || '未暴露'));
    rows.push(row('示例 · 日期时间', examples.dateTime || '未暴露'));

    return group(
      'Intl 能力',
      rows,
      'Intl 的实现细节（日历、数字系统、时区、排序规则）由浏览器与系统区域数据决定，可作为弱指纹信号。'
    );
  }

  function pluginsGroup(pluginData) {
    var rows = [];
    rows.push(row('插件数量', pluginData.plugins.length));
    rows.push(row('MIME 类型数量', pluginData.mimeTypes.length));
    rows.push(row('说明', '现代浏览器默认只暴露 PDF 等内置条目', {
      note: '插件列表本身区分度较低；Chrome 通常只剩 PDF 相关内置插件'
    }));

    if (!pluginData.plugins.length) {
      rows.push(row('插件列表', '无（未暴露或为空）'));
    }
    pluginData.plugins.forEach(function (plugin) {
      rows.push(row('插件 · ' + (plugin.name || '（未命名）'), [
        '文件名: ' + (plugin.filename || '—'),
        '描述: ' + (plugin.description || '—'),
        'MIME: ' + (plugin.mimeTypes.length
          ? plugin.mimeTypes.map(function (mime) { return mime.type; }).join(', ')
          : '无')
      ], { mono: true }));
    });

    if (!pluginData.mimeTypes.length) {
      rows.push(row('MIME 类型列表', '无（未暴露或为空）'));
    }
    pluginData.mimeTypes.forEach(function (mime) {
      rows.push(row('MIME · ' + mime.type, [
        '后缀: ' + (mime.suffixes || '—'),
        '描述: ' + (mime.description || '—')
      ], {
        mono: true,
        note: mime.plugin ? '关联插件: ' + mime.plugin : undefined
      }));
    });

    return group(
      '插件与 MIME',
      rows,
      '插件信息为只读枚举，不会加载或调用任何插件。'
    );
  }

  // =================================================================
  // 注册采集器
  // =================================================================

  DJT.registerCollector({
    id: 'system',
    tab: 'system',
    title: '系统与浏览器',
    icon: 'computer',
    order: 10,
    summary: '操作系统、浏览器内核、语言区域与 UA 客户端提示',

    async run(ctx) {
      try {
        var startedAt = U.now();
        if (ctx && ctx.progress) ctx.progress('正在读取系统与浏览器信息…');

        // 两个异步线索先并行发出，避免串行等待
        var highHintsPromise = requestHighEntropyHints();
        var bravePromise = requestBraveFlag();

        var nav = collectNavigator();
        var clues = collectClues();
        var lowHints = collectLowHints();
        var navPlatform = safeValue(function () { return navigator.platform; }, '');
        var maxTouchPoints = safeValue(function () { return navigator.maxTouchPoints; }, 0);

        if (ctx && ctx.progress) ctx.progress('正在解析 User-Agent 客户端提示…');
        var asyncPair = await U.withTimeout(
          Promise.all([highHintsPromise, bravePromise]),
          2300,
          [null, null]
        );
        var highHints = asyncPair && asyncPair[0] ? asyncPair[0] : null;
        var braveResult = asyncPair ? asyncPair[1] : null;
        clues.brave = braveResult === true ? true : (braveResult === false ? false : null);

        var ua = String(nav.userAgent || '');

        if (ctx && ctx.progress) ctx.progress('正在推断浏览器与操作系统…');
        var browser = detectBrowser(ua, clues);
        // UA 中的 Chrome 主版本通常已被简化，UA-CH 的 uaFullVersion 更准确
        if (highHints && highHints.uaFullVersion &&
            (browser.name === 'Chrome' || browser.name.indexOf('Chromium') === 0 ||
              browser.name.indexOf('Chrome Headless') === 0)) {
          browser.version = highHints.uaFullVersion;
          browser.evidence.push('版本来自 UA-CH uaFullVersion（UA 中的版本号已被简化）');
        }
        var osInfo = detectOS(ua, lowHints, highHints, navPlatform, maxTouchPoints);
        var archInfo = detectArch(ua, highHints, navPlatform, osInfo);
        archInfo.formFactors = highHints && highHints.formFactors ? highHints.formFactors.slice() : null;
        archInfo.maxTouchPoints = maxTouchPoints;
        var device = classifyDevice(ua, lowHints, highHints, osInfo, maxTouchPoints);

        var intl = collectIntl();
        var timeInfo = collectTimeInfo(intl);
        var pluginData = collectPlugins();
        var docInfo = collectDocumentInfo();

        // facts：只填标准键
        var facts = {};
        function putFact(key, value) {
          if (value === null || value === undefined || value === '' || value === '未知') return;
          if (typeof value === 'number' && (!isFinite(value) || isNaN(value))) return;
          facts[key] = value;
        }
        putFact('os', osInfo.family);
        putFact('osVersion', osInfo.version);
        putFact('browser', String(browser.name || '').replace(/（[^）]*）/g, '').trim());
        putFact('browserVersion', browser.version);
        putFact('engine', browser.engine);
        putFact('arch', archInfo.arch);
        putFact('bitness', archInfo.bitness);
        putFact('deviceClass', device.shortClass);
        putFact('model', osInfo.model);
        putFact('cpuThreads', nav.hardwareConcurrency);
        putFact('deviceMemoryGB', nav.deviceMemory);
        putFact('timezone', timeInfo.timeZone);
        putFact('locale', intl.dateTimeFormat && intl.dateTimeFormat.locale);
        putFact('languages', Array.isArray(nav.languages) && nav.languages.length
          ? nav.languages.join(',')
          : nav.language);

        // hashSignals：稳定、非实时信号
        var intlSignal = intl.dateTimeFormat
          ? [intl.dateTimeFormat.locale, intl.dateTimeFormat.calendar, intl.dateTimeFormat.numberingSystem]
            .map(function (v) { return v ? String(v) : ''; }).join('|')
          : '';

        var groups = [
          navigatorGroup(nav),
          clientHintsGroup(lowHints, highHints),
          conclusionGroup(browser),
          osGroup(osInfo, archInfo, device),
          cluesGroup(clues),
          group('文档与窗口环境', documentRows(docInfo),
            '来自当前文档与窗口的公开属性；location 只展示协议/源/主机，不展示完整地址。'),
          languageGroup(nav, intl, timeInfo),
          intlGroup(intl),
          pluginsGroup(pluginData)
        ];

        return {
          groups: groups,
          facts: facts,
          findings: [
            U.finding(
              'system.client-hints',
              'low',
              'User-Agent Client Hints 可在无授权下读取高熵信息',
              '同源页面无需任何授权即可请求架构、位宽、平台版本、设备型号等高熵字段，组合后可显著提高设备可区分度。本程序只在本机读取并展示，不会外发。',
              '如在意隐私，可在浏览器设置中减少版本/平台信息的暴露，或使用抗指纹浏览器。'
            )
          ],
          hashSignals: {
            'system.ua': String(nav.userAgent || ''),
            'system.platform': String(nav.platform || ''),
            'system.arch': String(archInfo.arch || ''),
            'system.languages': Array.isArray(nav.languages) && nav.languages.length
              ? nav.languages.join(',')
              : String(nav.language || ''),
            'system.timezone': String(timeInfo.timeZone || ''),
            'system.intl': intlSignal
          },
          raw: {
            navigator: nav,
            clientHints: {
              low: lowHints,
              high: highHints
            },
            clues: clues,
            browser: browser,
            os: osInfo,
            arch: {
              arch: archInfo.arch,
              bitness: archInfo.bitness,
              wow64: archInfo.wow64,
              note: archInfo.note,
              evidence: archInfo.evidence
            },
            device: device,
            document: docInfo,
            intl: intl,
            time: timeInfo,
            plugins: pluginData.plugins,
            mimeTypes: pluginData.mimeTypes,
            maxTouchPoints: maxTouchPoints,
            elapsedMs: Math.round(U.now() - startedAt)
          }
        };
      } catch (error) {
        // 异常路径也要返回可渲染的错误组
        return {
          groups: [
            group('采集失败', [
              row('错误信息', String(error && error.message ? error.message : error)),
              row('说明', '系统与浏览器信息采集器发生异常，请刷新页面重试。')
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
