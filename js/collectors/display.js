/*
 * 读机术 · 屏幕与窗口
 * 只读取展示参数与显示能力；无网络、无权限申请、无用户交互、无存储写入。
 */
(function () {
  'use strict';

  var U = DJT.util;

  var BAR_PROPS = ['menubar', 'toolbar', 'locationbar', 'personalbar', 'statusbar', 'scrollbars', 'resizable'];

  function isNum(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function numOrNull(value) {
    return isNum(value) ? value : null;
  }

  function text(value) {
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  function dims(width, height) {
    if (!isNum(width) || !isNum(height)) return '—';
    return U.formatNumber(width) + ' × ' + U.formatNumber(height);
  }

  function boolText(value) {
    if (value === null || value === undefined) return '未暴露';
    return value ? '是' : '否';
  }

  // -----------------------------------------------------------------
  // 媒体查询矩阵
  // -----------------------------------------------------------------
  var MEDIA_DEFS = [
    {
      label: '配色方案 prefers-color-scheme',
      note: '系统浅色 / 深色外观',
      tests: [
        ['(prefers-color-scheme: dark)', '深色（dark）'],
        ['(prefers-color-scheme: light)', '浅色（light）']
      ]
    },
    {
      label: '对比度偏好 prefers-contrast',
      note: '系统“提高对比度”设置',
      tests: [
        ['(prefers-contrast: more)', '更高（more）'],
        ['(prefers-contrast: less)', '更低（less）'],
        ['(prefers-contrast: custom)', '自定义（custom）'],
        ['(prefers-contrast: no-preference)', '无偏好（no-preference）']
      ]
    },
    {
      label: '强制颜色 forced-colors',
      note: 'Windows 高对比度 / 强制配色',
      tests: [
        ['(forced-colors: active)', '已启用（active）'],
        ['(forced-colors: none)', '未启用（none）']
      ]
    },
    {
      label: '减少动态效果 prefers-reduced-motion',
      note: '系统动画 / 动效开关',
      tests: [
        ['(prefers-reduced-motion: reduce)', '已开启（reduce）'],
        ['(prefers-reduced-motion: no-preference)', '无偏好（no-preference）']
      ]
    },
    {
      label: '减少透明效果 prefers-reduced-transparency',
      note: '系统“减少透明度”设置',
      tests: [
        ['(prefers-reduced-transparency: reduce)', '已开启（reduce）'],
        ['(prefers-reduced-transparency: no-preference)', '无偏好（no-preference）']
      ]
    },
    {
      label: '减少流量 prefers-reduced-data',
      note: '系统“流量节省”设置',
      tests: [
        ['(prefers-reduced-data: reduce)', '已开启（reduce）'],
        ['(prefers-reduced-data: no-preference)', '无偏好（no-preference）']
      ]
    },
    {
      label: '反转颜色 inverted-colors',
      note: '系统反色设置',
      tests: [
        ['(inverted-colors: inverted)', '已反转（inverted）'],
        ['(inverted-colors: none)', '未反转（none）']
      ]
    },
    {
      label: '单色显示 monochrome',
      note: '0 位表示彩色显示',
      tests: [
        ['(monochrome)', '单色（位深 > 0）'],
        ['(monochrome: 0)', '彩色（0 位）']
      ]
    },
    {
      label: '网格设备 grid',
      note: '点阵 / 网格设备',
      tests: [
        ['(grid)', '网格设备（grid）'],
        ['(grid: 0)', '位图设备（grid: 0）']
      ]
    },
    {
      label: '主指针精度 pointer',
      note: '主输入设备类型',
      tests: [
        ['(pointer: fine)', '精确（fine）'],
        ['(pointer: coarse)', '粗略（coarse）'],
        ['(pointer: none)', '无指针（none）']
      ]
    },
    {
      label: '任意指针精度 any-pointer',
      note: '任一可用输入设备',
      tests: [
        ['(any-pointer: fine)', '精确（fine）'],
        ['(any-pointer: coarse)', '粗略（coarse）'],
        ['(any-pointer: none)', '无指针（none）']
      ]
    },
    {
      label: '悬停能力 hover',
      note: '主输入设备能否悬停',
      tests: [
        ['(hover: hover)', '支持（hover）'],
        ['(hover: none)', '不支持（none）']
      ]
    },
    {
      label: '任意悬停 any-hover',
      note: '任一输入设备能否悬停',
      tests: [
        ['(any-hover: hover)', '支持（hover）'],
        ['(any-hover: none)', '不支持（none）']
      ]
    },
    {
      label: '显示模式 display-mode',
      note: '浏览器标签 / 独立应用 / 全屏等',
      tests: [
        ['(display-mode: browser)', '浏览器标签（browser）'],
        ['(display-mode: standalone)', '独立应用（standalone）'],
        ['(display-mode: minimal-ui)', '精简界面（minimal-ui）'],
        ['(display-mode: fullscreen)', '全屏（fullscreen）'],
        ['(display-mode: window-controls-overlay)', '窗口叠加（window-controls-overlay）']
      ]
    },
    {
      label: '屏幕方向 orientation',
      note: '当前视口方向',
      tests: [
        ['(orientation: portrait)', '竖屏（portrait）'],
        ['(orientation: landscape)', '横屏（landscape）']
      ]
    },
    {
      label: '扫描方式 scan',
      note: '显示设备扫描方式',
      tests: [
        ['(scan: interlace)', '隔行（interlace）'],
        ['(scan: progressive)', '逐行（progressive）']
      ]
    },
    {
      label: '刷新更新频率 update',
      note: 'fast / slow / none，可能随省电模式变化',
      tests: [
        ['(update: fast)', '快速（fast）'],
        ['(update: slow)', '慢速（slow）'],
        ['(update: none)', '从不更新（none）']
      ]
    },
    {
      label: '块方向溢出 overflow-block',
      note: '指定滚动方式（块轴）',
      tests: [
        ['(overflow-block: scroll)', '滚动（scroll）'],
        ['(overflow-block: paged)', '分页（paged）'],
        ['(overflow-block: none)', '不溢出（none）']
      ]
    },
    {
      label: '行内溢出 overflow-inline',
      note: '指定滚动方式（行内轴）',
      tests: [
        ['(overflow-inline: scroll)', '滚动（scroll）'],
        ['(overflow-inline: none)', '不溢出（none）']
      ]
    },
    {
      label: '色域 color-gamut',
      note: '屏幕可显示色域范围',
      tests: [
        ['(color-gamut: rec2020)', 'rec2020'],
        ['(color-gamut: p3)', 'p3'],
        ['(color-gamut: srgb)', 'srgb']
      ],
      format: function (matched) {
        if (matched.indexOf('rec2020') !== -1) return 'rec2020 广色域（同时覆盖 p3 / srgb）';
        if (matched.indexOf('p3') !== -1) return 'Display P3（同时覆盖 srgb）';
        if (matched.indexOf('srgb') !== -1) return 'sRGB';
        return '未知';
      }
    },
    {
      label: '动态范围 dynamic-range',
      note: '标准 / 高动态范围',
      tests: [
        ['(dynamic-range: high)', '高动态范围（high）'],
        ['(dynamic-range: standard)', '标准（standard）']
      ]
    },
    {
      label: '视频动态范围 video-dynamic-range',
      note: '视频内容动态范围',
      tests: [
        ['(video-dynamic-range: high)', '高（high）'],
        ['(video-dynamic-range: standard)', '标准（standard）']
      ]
    }
  ];

  function collectMedia() {
    var raw = {};
    var matchedMap = {};
    var rows = [];

    function mq(query) {
      var value = U.mquery(query);
      raw[query] = value;
      return value === true;
    }

    MEDIA_DEFS.forEach(function (def) {
      var matched = [];
      def.tests.forEach(function (test) {
        if (mq(test[0])) matched.push(test[1]);
      });
      matchedMap[def.label] = matched;
      var value;
      if (typeof def.format === 'function') {
        value = def.format(matched);
      } else {
        value = matched.length ? matched.join(' / ') : '未知（特性可能不受支持）';
      }
      rows.push([def.label, value, def.note || '']);
    });

    // 最小分辨率阶梯：与设备像素比大约一致的档位
    ['1', '2', '3'].forEach(function (scale) {
      var query = '(min-resolution: ' + scale + 'dppx)';
      var hit = mq(query);
      rows.push(['最小分辨率 ' + scale + 'dppx', hit ? '满足（≥ ' + scale + 'x）' : '不满足', '屏幕是否至少达到 ' + scale + ' 倍像素密度']);
    });

    // devicePixelRatio 与 matchMedia 报告的 resolution 是否一致
    var dpr = numOrNull(U.safe(function () { return window.devicePixelRatio; }, null));
    var consistency = null;
    if (dpr !== null) {
      var rounded = Math.round(dpr * 1000) / 1000;
      var lo = Math.round((rounded - 0.02) * 1000) / 1000;
      var hi = Math.round((rounded + 0.02) * 1000) / 1000;
      var exact = mq('(resolution: ' + rounded + 'dppx)');
      var between = mq('(min-resolution: ' + lo + 'dppx)') && mq('(max-resolution: ' + hi + 'dppx)');
      consistency = exact || between;
      rows.push([
        '分辨率一致性 (resolution ↔ dpr)',
        consistency ? '一致' : '不一致（可能存在缩放或隐私扰动）',
        'matchMedia 的 resolution 与 devicePixelRatio=' + rounded + ' 对比'
      ]);
    } else {
      rows.push(['分辨率一致性 (resolution ↔ dpr)', '未知', 'devicePixelRatio 不可读']);
    }

    // 稳定的媒体查询信号（排除全屏、旋转、省电等会变化的项）
    var stableKeys = [
      '配色方案 prefers-color-scheme',
      '对比度偏好 prefers-contrast',
      '强制颜色 forced-colors',
      '减少动态效果 prefers-reduced-motion',
      '减少透明效果 prefers-reduced-transparency',
      '减少流量 prefers-reduced-data',
      '反转颜色 inverted-colors',
      '单色显示 monochrome',
      '网格设备 grid',
      '主指针精度 pointer',
      '任意指针精度 any-pointer',
      '悬停能力 hover',
      '任意悬停 any-hover',
      '扫描方式 scan',
      '块方向溢出 overflow-block',
      '行内溢出 overflow-inline',
      '色域 color-gamut',
      '动态范围 dynamic-range',
      '视频动态范围 video-dynamic-range'
    ];
    var stableString = stableKeys.map(function (key) {
      return key + '=' + (matchedMap[key] || []).join('+');
    }).join(';');

    return {
      rows: rows,
      raw: raw,
      matched: matchedMap,
      stableString: stableString,
      resolutionConsistency: consistency
    };
  }

  // -----------------------------------------------------------------
  // screen / window / visualViewport
  // -----------------------------------------------------------------
  function collectScreen() {
    return U.safe(function () {
      var screenObj = window.screen;
      if (!screenObj) return null;
      var orientation = null;
      var rawOrientation = U.safe(function () { return screenObj.orientation; }, null);
      if (rawOrientation) {
        orientation = {
          type: U.safe(function () { return rawOrientation.type; }, null) || null,
          angle: numOrNull(U.safe(function () { return rawOrientation.angle; }, null))
        };
      }
      var hasAvailLeft = U.safe(function () { return 'availLeft' in screenObj; }, false);
      var hasAvailTop = U.safe(function () { return 'availTop' in screenObj; }, false);
      return {
        width: numOrNull(screenObj.width),
        height: numOrNull(screenObj.height),
        availWidth: numOrNull(screenObj.availWidth),
        availHeight: numOrNull(screenObj.availHeight),
        availLeft: hasAvailLeft ? numOrNull(screenObj.availLeft) : null,
        availTop: hasAvailTop ? numOrNull(screenObj.availTop) : null,
        colorDepth: numOrNull(screenObj.colorDepth),
        pixelDepth: numOrNull(screenObj.pixelDepth),
        orientation: orientation,
        isExtended: typeof screenObj.isExtended === 'boolean' ? screenObj.isExtended : null
      };
    }, null);
  }

  function collectWindow() {
    return {
      screenX: numOrNull(U.safe(function () { return window.screenX; }, null)),
      screenY: numOrNull(U.safe(function () { return window.screenY; }, null)),
      outerWidth: numOrNull(U.safe(function () { return window.outerWidth; }, null)),
      outerHeight: numOrNull(U.safe(function () { return window.outerHeight; }, null)),
      innerWidth: numOrNull(U.safe(function () { return window.innerWidth; }, null)),
      innerHeight: numOrNull(U.safe(function () { return window.innerHeight; }, null)),
      devicePixelRatio: numOrNull(U.safe(function () { return window.devicePixelRatio; }, null))
    };
  }

  function collectVisualViewport() {
    var vv = U.safe(function () { return window.visualViewport || null; }, null);
    if (!vv) return null;
    return {
      width: numOrNull(U.safe(function () { return vv.width; }, null)),
      height: numOrNull(U.safe(function () { return vv.height; }, null)),
      scale: numOrNull(U.safe(function () { return vv.scale; }, null)),
      offsetLeft: numOrNull(U.safe(function () { return vv.offsetLeft; }, null)),
      offsetTop: numOrNull(U.safe(function () { return vv.offsetTop; }, null)),
      pageLeft: numOrNull(U.safe(function () { return vv.pageLeft; }, null)),
      pageTop: numOrNull(U.safe(function () { return vv.pageTop; }, null))
    };
  }

  function collectBars() {
    var out = {};
    BAR_PROPS.forEach(function (name) {
      var exists = U.safe(function () { return name in window; }, false);
      if (!exists) {
        out[name] = { exists: false, visible: null };
        return;
      }
      var visible = U.safe(function () {
        var bar = window[name];
        return bar && typeof bar.visible === 'boolean' ? bar.visible : null;
      }, null);
      out[name] = { exists: true, visible: visible };
    });
    // window.resizable 在部分浏览器里没有 .visible，仅记录存在性
    if (out.resizable && out.resizable.visible === null) {
      out.resizable.exists = U.safe(function () { return 'onresize' in window || 'resizable' in window; }, out.resizable.exists);
    }
    return out;
  }

  function collectContext() {
    return {
      opener: U.safe(function () { return window.opener ? '存在（非 null）' : 'null'; }, '不可读'),
      isTopWindow: U.safe(function () { return window.top === window; }, null),
      frameCount: numOrNull(U.safe(function () { return window.length; }, null)),
      historyLength: numOrNull(U.safe(function () { return window.history.length; }, null)),
      isSecureContext: typeof window.isSecureContext === 'boolean' ? window.isSecureContext : null,
      hasFocus: U.safe(function () { return document.hasFocus(); }, null)
    };
  }

  function collectCapabilities() {
    var orientation = U.safe(function () { return window.screen && window.screen.orientation; }, null);
    var css = {};
    [
      ['display: grid', 'display', 'grid'],
      ['aspect-ratio', 'aspect-ratio', '16 / 9'],
      ['color-scheme: dark', 'color-scheme', 'dark'],
      ['backdrop-filter', 'backdrop-filter', 'blur(2px)'],
      ['height: 100dvh', 'height', '100dvh'],
      ['text-wrap: balance', 'text-wrap', 'balance']
    ].forEach(function (entry) {
      css[entry[0]] = U.cssSupports(entry[1], entry[2]);
    });
    return {
      matchMedia: typeof window.matchMedia === 'function',
      orientationApi: !!orientation,
      orientationLockApi: !!(orientation && typeof orientation.lock === 'function'),
      fullscreenEnabled: typeof document.fullscreenEnabled === 'boolean' ? document.fullscreenEnabled : null,
      fullscreenApi: typeof document.documentElement.requestFullscreen === 'function',
      pictureInPictureEnabled: typeof document.pictureInPictureEnabled === 'boolean' ? document.pictureInPictureEnabled : null,
      pictureInPictureApi: typeof document.exitPictureInPicture === 'function',
      eyeDropper: typeof window.EyeDropper === 'function',
      maxTouchPoints: numOrNull(U.safe(function () { return navigator.maxTouchPoints; }, null)),
      msMaxTouchPoints: numOrNull(U.safe(function () { return navigator.msMaxTouchPoints; }, null)),
      cssSupportsApi: !!(window.CSS && typeof window.CSS.supports === 'function'),
      css: css
    };
  }

  // -----------------------------------------------------------------
  // 几何推断
  // -----------------------------------------------------------------
  function inferGeometry(screenInfo, winInfo, visualViewport) {
    var rows = [];
    var data = {};
    if (!screenInfo) {
      return { rows: [U.row('屏幕信息', '不可读取', { note: '浏览器未暴露 screen 对象' })], data: data };
    }

    var dpr = winInfo.devicePixelRatio;
    var outerW = winInfo.outerWidth;
    var outerH = winInfo.outerHeight;
    var innerW = winInfo.innerWidth;
    var innerH = winInfo.innerHeight;
    var screenX = winInfo.screenX;
    var screenY = winInfo.screenY;
    var availW = screenInfo.availWidth;
    var availH = screenInfo.availHeight;
    var availLeft = isNum(screenInfo.availLeft) ? screenInfo.availLeft : 0;
    var availTop = isNum(screenInfo.availTop) ? screenInfo.availTop : 0;

    var chromeW = (isNum(outerW) && isNum(innerW)) ? Math.max(0, outerW - innerW) : null;
    var chromeH = (isNum(outerH) && isNum(innerH)) ? Math.max(0, outerH - innerH) : null;
    var panelW = (isNum(screenInfo.width) && isNum(availW)) ? Math.max(0, screenInfo.width - availW) : null;
    var panelH = (isNum(screenInfo.height) && isNum(availH)) ? Math.max(0, screenInfo.height - availH) : null;

    data.browserChrome = { width: chromeW, height: chromeH };
    data.panel = { width: panelW, height: panelH };
    data.workArea = { left: availLeft, top: availTop, width: availW, height: availH };

    rows.push(U.row(
      '浏览器外框占用（推断）',
      (chromeW === null || chromeH === null) ? '—' : '宽 +' + U.formatNumber(chromeW) + ' / 高 +' + U.formatNumber(chromeH) + ' px',
      { note: 'outerWidth/Height 与 innerWidth/Height 的差值，含窗口边框、地址栏、书签栏等浏览器界面' }
    ));

    rows.push(U.row(
      '任务栏 / 系统面板高度（推断）',
      (panelH === null && panelW === null) ? '—' :
        '高 ' + (panelH === null ? '—' : U.formatNumber(panelH) + ' px') + '，宽 ' + (panelW === null ? '—' : U.formatNumber(panelW) + ' px'),
      { note: 'screen 与可用工作区的差值；可能对应任务栏、Dock、触控栏，也可能为 0' }
    ));

    rows.push(U.row(
      '屏幕可用工作区（推断）',
      'x ' + U.formatNumber(availLeft) + ' – ' + U.formatNumber(availLeft + (isNum(availW) ? availW : 0)) +
        '，y ' + U.formatNumber(availTop) + ' – ' + U.formatNumber(availTop + (isNum(availH) ? availH : 0)),
      { note: '由 availLeft/availTop/availWidth/availHeight 推算' }
    ));

    rows.push(U.row(
      '最大窗口尺寸（推断）',
      dims(availW, availH),
      { note: '以可用工作区为上界；部分系统的最大化窗口会略大于该值' }
    ));

    if (isNum(screenInfo.width) && isNum(screenInfo.height) && isNum(dpr)) {
      var physicalW = Math.round(screenInfo.width * dpr);
      var physicalH = Math.round(screenInfo.height * dpr);
      data.physicalPixels = { width: physicalW, height: physicalH };
      rows.push(U.row(
        '物理像素估计（推断）',
        U.formatNumber(physicalW) + ' × ' + U.formatNumber(physicalH),
        { note: 'screen.width/height × devicePixelRatio；若浏览器以物理像素报告 screen 尺寸，该估算会偏大' }
      ));
    }

    // 多屏推断
    var multiScreen;
    if (screenInfo.isExtended === true) {
      multiScreen = '系统报告存在多块屏幕（screen.isExtended = true）';
      data.multiScreen = 'yes';
    } else if (screenInfo.isExtended === false) {
      multiScreen = '单屏（screen.isExtended = false）';
      data.multiScreen = 'no';
    } else if (availLeft !== 0 || availTop !== 0) {
      multiScreen = '窗口所在屏幕工作区原点不在 (0, 0)，可能是副屏，或任务栏/Dock 位于左侧、顶部';
      data.multiScreen = 'possible';
    } else {
      multiScreen = '未知（浏览器未暴露 isExtended）';
      data.multiScreen = 'unknown';
    }
    rows.push(U.row('多屏可能性（推断）', multiScreen, { note: '低置信：availLeft/availTop 非 0 也可能只是面板停靠在左侧或顶部' }));

    // 贴边 / 最大化 / 全屏迹象
    var edges = [];
    var maximized = false;
    if (isNum(screenX) && isNum(screenY)) {
      if (screenX <= 8) edges.push('左');
      if (screenY <= 8) edges.push('上');
      if (isNum(outerW) && isNum(availW) && screenX + outerW >= availLeft + availW - 8) edges.push('右');
      if (isNum(outerH) && isNum(availH) && screenY + outerH >= availTop + availH - 8) edges.push('下');
      if (isNum(outerW) && isNum(outerH) && isNum(availW) && isNum(availH)) {
        maximized = screenX <= 8 && screenY <= 8 && outerW >= availW - 40 && outerH >= availH - 40;
      }
    }
    data.edges = edges;
    data.maximizedSign = maximized;

    rows.push(U.row(
      '窗口贴边情况（推断）',
      edges.length ? '贴近' + edges.join('、') + '边缘' : '未贴边或不可判断',
      { note: '基于 screenX/screenY 与 outerWidth/outerHeight，坐标可能被浏览器取整' }
    ));
    rows.push(U.row(
      '最大化迹象（推断）',
      maximized ? '疑似最大化：窗口位于左上角且尺寸接近可用工作区' : '未发现明显最大化迹象',
      { note: '低置信：窗口管理器、系统缩放与浏览器隐私设置都会造成误差' }
    ));

    var fullscreenLike = isNum(innerW) && isNum(innerH) && isNum(screenInfo.width) && isNum(screenInfo.height) &&
      Math.abs(innerW - screenInfo.width) <= 2 && Math.abs(innerH - screenInfo.height) <= 2;
    data.fullscreenSign = fullscreenLike;
    rows.push(U.row(
      '全屏迹象（推断）',
      fullscreenLike ? '疑似全屏 / 无边框窗口' : '未发现',
      { note: '内尺寸达到屏幕尺寸；也可能是 F11 全屏、PWA 全屏或显卡缩放导致' }
    ));

    if (visualViewport && isNum(visualViewport.scale) && Math.abs(visualViewport.scale - 1) > 0.01) {
      rows.push(U.row('页面缩放迹象', '视觉视口 scale = ' + visualViewport.scale, { note: '可能是页面缩放或浏览器缩放，会影响几何推断的精度' }));
    }

    return { rows: rows, data: data };
  }

  // -----------------------------------------------------------------
  // 设备形态推断
  // -----------------------------------------------------------------
  function inferFormFactor(screenInfo, winInfo, media, capabilities, geometry) {
    var ua = U.safe(function () { return navigator.userAgent || ''; }, '');
    var touchPoints = 0;
    if (capabilities.maxTouchPoints !== null) touchPoints = capabilities.maxTouchPoints;
    else if (capabilities.msMaxTouchPoints !== null) touchPoints = capabilities.msMaxTouchPoints;
    var hasTouch = touchPoints > 0;
    var matched = media.matched;
    var fine = (matched['主指针精度 pointer'] || []).join(' ').indexOf('fine') !== -1;
    var coarse = (matched['主指针精度 pointer'] || []).join(' ').indexOf('coarse') !== -1;
    var anyFine = (matched['任意指针精度 any-pointer'] || []).join(' ').indexOf('fine') !== -1;
    var hover = (matched['悬停能力 hover'] || []).indexOf('支持（hover）') !== -1;
    var mobileUa = /Mobi|Android.*Mobile|iPhone|iPod|Windows Phone|IEMobile|BlackBerry/i.test(ua);
    var tabletUa = /iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua);
    var ipadOsHint = /Macintosh/i.test(ua) && touchPoints > 1;
    var screenW = isNum(screenInfo && screenInfo.width) ? screenInfo.width : 0;
    var screenH = isNum(screenInfo && screenInfo.height) ? screenInfo.height : 0;

    var scores = { desktop: 0, phone: 0, tablet: 0 };
    if (fine) scores.desktop += 2;
    if (hover) scores.desktop += 2;
    if (!hasTouch) scores.desktop += 2;
    if (screenW >= 1280) scores.desktop += 2;
    else if (screenW >= 1024) scores.desktop += 1;
    if (!mobileUa && !tabletUa) scores.desktop += 1;

    if (hasTouch) {
      scores.phone += 2;
      scores.tablet += 2;
    }
    if (coarse) {
      scores.phone += 2;
      scores.tablet += 1;
    }
    if (screenW > 0 && screenW < 600) scores.phone += 3;
    if (screenW >= 600 && screenW < 1100 && hasTouch) scores.tablet += 3;
    if (mobileUa) scores.phone += 3;
    if (tabletUa) scores.tablet += 3;
    if (ipadOsHint) scores.tablet += 4;

    var total = scores.desktop + scores.phone + scores.tablet || 1;
    var percent = {
      desktop: Math.round(scores.desktop / total * 100),
      phone: Math.round(scores.phone / total * 100),
      tablet: Math.round(scores.tablet / total * 100)
    };

    var names = ['desktop', 'phone', 'tablet'];
    var sorted = names.slice().sort(function (a, b) { return scores[b] - scores[a]; });
    var margin = scores[sorted[0]] - scores[sorted[1]];
    var confidence;
    if (margin >= 5 && scores[sorted[0]] >= 6) confidence = '高';
    else if (margin >= 2) confidence = '中';
    else confidence = '低';

    var shapeNames = { desktop: '桌面 / 笔记本', phone: '手机', tablet: '平板' };
    var rows = [];
    rows.push(U.row(
      '设备形态（推断）',
      '桌面 / 笔记本 ' + percent.desktop + '% · 手机 ' + percent.phone + '% · 平板 ' + percent.tablet + '%',
      { note: '置信度：' + confidence + '；相对可能性，不代表准确识别' }
    ));
    rows.push(U.row(
      '判断依据',
      '触控点 ' + touchPoints + '；pointer ' + ((matched['主指针精度 pointer'] || []).join('/') || '未知') +
        '；hover ' + ((matched['悬停能力 hover'] || []).join('/') || '未知') +
        '；屏幕 ' + (screenW && screenH ? screenW + '×' + screenH + '（CSS px）' : '未知') +
        '；UA 移动线索 ' + (mobileUa ? '有' : '无') + '；UA 平板线索 ' + (tabletUa ? '有' : '无') +
        (ipadOsHint ? '；疑似 iPadOS（Macintosh UA + 多点触控）' : ''),
      { note: '仅使用被动可读信号' }
    ));
    rows.push(U.row(
      '多屏可能性（推断）',
      geometry && geometry.data && geometry.data.multiScreen === 'yes' ? '可能（系统报告多屏）' :
        geometry && geometry.data && geometry.data.multiScreen === 'no' ? '不太可能（系统报告单屏）' :
          geometry && geometry.data && geometry.data.multiScreen === 'possible' ? '有可能（工作区原点不在 0,0）' : '未知',
      { note: '多屏信息与设备形态相互独立' }
    ));
    rows.push(U.row(
      '说明',
      '以上为启发式评分，低置信结果仅供参考。桌面浏览器连接触摸屏、移动端请求桌面版网站、平板外接键鼠等都会造成误判。'
    ));

    return {
      rows: rows,
      data: {
        scores: scores,
        percent: percent,
        confidence: confidence,
        head: sorted[0],
        touchPoints: touchPoints,
        hasTouch: hasTouch,
        pointerFine: fine,
        pointerCoarse: coarse,
        anyPointerFine: anyFine,
        hover: hover,
        mobileUa: mobileUa,
        tabletUa: tabletUa,
        ipadOsHint: ipadOsHint
      }
    };
  }

  // -----------------------------------------------------------------
  // 注册采集器
  // -----------------------------------------------------------------
  DJT.registerCollector({
    id: 'display',
    tab: 'display',
    title: '屏幕与窗口',
    icon: 'display',
    order: 20,
    summary: '屏幕、窗口几何、媒体查询偏好与显示能力',
    async run(ctx) {
      if (ctx && typeof ctx.progress === 'function') {
        U.safe(function () { ctx.progress('显示：读取屏幕与窗口几何…'); }, null);
      }

      try {
        var screenInfo = collectScreen();
        var winInfo = collectWindow();
        var visualViewport = collectVisualViewport();
        var barProps = collectBars();
        var contextInfo = collectContext();
        var capabilities = collectCapabilities();
        var media = collectMedia();
        var geometry = inferGeometry(screenInfo, winInfo, visualViewport);
        var formFactor = inferFormFactor(screenInfo, winInfo, media, capabilities, geometry);

        // -------------------------------------------------------------
        // groups
        // -------------------------------------------------------------
        var screenRows = [
          U.row('屏幕尺寸（CSS px）', dims(screenInfo && screenInfo.width, screenInfo && screenInfo.height), {
            note: 'screen.width × screen.height' + (isNum(winInfo.devicePixelRatio) && winInfo.devicePixelRatio !== 1 ? '；系统缩放/DPR 可能改变该坐标空间' : ''),
            mono: true
          }),
          U.row('可用屏幕尺寸（CSS px）', dims(screenInfo && screenInfo.availWidth, screenInfo && screenInfo.availHeight), {
            note: 'screen.availWidth × availHeight，已扣除任务栏/Dock 等系统界面',
            mono: true
          }),
          U.row('可用区域原点', screenInfo && isNum(screenInfo.availLeft) && isNum(screenInfo.availTop)
            ? '(' + screenInfo.availLeft + ', ' + screenInfo.availTop + ')'
            : (screenInfo && (isNum(screenInfo.availLeft) || isNum(screenInfo.availTop)) ? '部分暴露' : '未暴露（浏览器不提供 availLeft/availTop）'),
            { note: '副屏或面板停靠位置线索', mono: true }),
          U.row('色深 / 像素深', screenInfo && isNum(screenInfo.colorDepth)
            ? text(screenInfo.colorDepth) + ' bit / ' + (isNum(screenInfo.pixelDepth) ? screenInfo.pixelDepth + ' bit' : '—')
            : '未暴露',
            { note: '常见 LCD/OLED 屏幕为 24 bit（每通道 8 bit）' }),
          U.row('屏幕方向', screenInfo && screenInfo.orientation && screenInfo.orientation.type
            ? screenInfo.orientation.type + (isNum(screenInfo.orientation.angle) ? '（角度 ' + screenInfo.orientation.angle + '°）' : '')
            : '未暴露',
            { note: 'screen.orientation.type / angle' }),
          U.row('多屏扩展（screen.isExtended）', boolText(screenInfo ? screenInfo.isExtended : null), {
            note: 'true 表示系统报告存在多块屏幕；部分浏览器不暴露该属性'
          }),
          U.row('设备像素比 devicePixelRatio', isNum(winInfo.devicePixelRatio) ? winInfo.devicePixelRatio : '未暴露', {
            note: '物理像素与 CSS 像素的比值，受系统缩放、浏览器缩放影响',
            mono: true
          })
        ];

        var windowRows = [
          U.row('窗口位置', isNum(winInfo.screenX) && isNum(winInfo.screenY) ? '(' + winInfo.screenX + ', ' + winInfo.screenY + ')' : '未暴露', {
            note: 'window.screenX / screenY，相对屏幕左上角', mono: true
          }),
          U.row('外窗口尺寸', dims(winInfo.outerWidth, winInfo.outerHeight), {
            note: 'window.outerWidth × outerHeight，含浏览器与系统窗口装饰', mono: true
          }),
          U.row('内窗口 / 视口尺寸', dims(winInfo.innerWidth, winInfo.innerHeight), {
            note: 'window.innerWidth × innerHeight，页面布局视口', mono: true
          })
        ];
        if (visualViewport) {
          windowRows.push(U.row('视觉视口尺寸', dims(visualViewport.width, visualViewport.height), {
            note: 'visualViewport.width × height，移动端缩放/键盘弹出时可能与布局视口不同',
            mono: true
          }));
          windowRows.push(U.row('视觉视口缩放', isNum(visualViewport.scale) ? visualViewport.scale : '未暴露', {
            note: 'visualViewport.scale，1 表示未缩放',
            mono: true
          }));
          windowRows.push(U.row('视觉视口偏移', [
            'offsetLeft = ' + text(visualViewport.offsetLeft),
            'offsetTop = ' + text(visualViewport.offsetTop),
            'pageLeft = ' + text(visualViewport.pageLeft),
            'pageTop = ' + text(visualViewport.pageTop)
          ], { note: 'visualViewport 的偏移量（px）', mono: true }));
        } else {
          windowRows.push(U.row('visualViewport', '未暴露', { note: '浏览器不支持 visualViewport 接口' }));
        }

        var preferenceRows = [
          ['配色方案', media.matched['配色方案 prefers-color-scheme']],
          ['对比度偏好', media.matched['对比度偏好 prefers-contrast']],
          ['强制颜色', media.matched['强制颜色 forced-colors']],
          ['减少动态效果', media.matched['减少动态效果 prefers-reduced-motion']],
          ['色域', media.matched['色域 color-gamut']],
          ['显示模式', media.matched['显示模式 display-mode']]
        ].map(function (entry) {
          var labels = entry[1] || [];
          return U.row(entry[0], labels.length ? labels.join(' / ') : '未知', { note: '来自 matchMedia，可作为系统设置偏好线索' });
        });

        var barRows = BAR_PROPS.map(function (name) {
          var info = barProps[name] || {};
          var visible = info.visible;
          var value;
          if (name === 'resizable') {
            value = info.exists ? '存在（resizable 属性通常不提供 visible）' : '未暴露';
          } else if (!info.exists) {
            value = '未暴露';
          } else if (visible === null) {
            value = '存在，但 visible 不可读';
          } else {
            value = visible ? 'visible = true' : 'visible = false';
          }
          return U.row('window.' + name, value, { note: name === 'resizable' ? '' : '浏览器界面元素可见性；现代浏览器可能统一取固定值' });
        });

        var contextRows = [
          U.row('window.opener', contextInfo.opener, { note: '非 null 表示本页由其它窗口打开，可能受到来源页控制' }),
          U.row('是否顶层窗口', boolText(contextInfo.isTopWindow), { note: 'window.top === window' }),
          U.row('内嵌框架数量', contextInfo.frameCount === null ? '未暴露' : contextInfo.frameCount, { note: 'window.length 即同源/子框架数量（数值）' }),
          U.row('会话历史长度', contextInfo.historyLength === null ? '未暴露' : contextInfo.historyLength, { note: 'history.length，包含跳转次数' }),
          U.row('安全上下文 isSecureContext', boolText(contextInfo.isSecureContext), { note: 'false 表示非 HTTPS 或非受信环境' }),
          U.row('文档是否聚焦', boolText(contextInfo.hasFocus), { note: 'document.hasFocus()，仅代表本页当前是否有焦点' })
        ];

        var cssList = Object.keys(capabilities.css).map(function (key) {
          var supported = capabilities.css[key];
          return key + '：' + (supported === true ? '支持' : supported === false ? '不支持' : '未知');
        });

        var capabilityRows = [
          U.row('屏幕方向锁定 API', capabilities.orientationLockApi ? '存在（本程序不调用）' : '不存在', {
            note: 'screen.orientation.lock()，仅检查存在性'
          }),
          U.row('全屏 API', capabilities.fullscreenEnabled === null ? '未暴露' : (capabilities.fullscreenEnabled ? '可用（document.fullscreenEnabled = true）' : '不可用（document.fullscreenEnabled = false）'), {
            note: capabilities.fullscreenApi ? 'requestFullscreen 存在；本程序不请求全屏' : 'requestFullscreen 不存在'
          }),
          U.row('画中画 API', capabilities.pictureInPictureEnabled === null ? '未暴露' : (capabilities.pictureInPictureEnabled ? '可用' : '不可用'), {
            note: capabilities.pictureInPictureApi ? 'document.exitPictureInPicture 存在' : ''
          }),
          U.row('EyeDropper 取色器', capabilities.eyeDropper ? '存在（本程序不调用）' : '不存在', {
            note: '调用需要用户手势，本程序仅检查存在性'
          }),
          U.row('最大触控点数', capabilities.maxTouchPoints === null ? '未暴露' : capabilities.maxTouchPoints, {
            note: 'navigator.maxTouchPoints，0 表示无触控'
          }),
          U.row('旧版 msMaxTouchPoints', capabilities.msMaxTouchPoints === null ? '未暴露' : capabilities.msMaxTouchPoints, {
            note: 'IE/旧版 Edge 的兼容属性'
          }),
          U.row('matchMedia 支持', boolText(capabilities.matchMedia), { note: '媒体查询结果见下方矩阵' }),
          U.row('CSS.supports 支持', boolText(capabilities.cssSupportsApi), { note: '用于判断显示相关 CSS 特性' }),
          U.row('CSS 显示相关特性', cssList, { note: '逐项用 CSS.supports 检测' })
        ];

        var groups = [
          U.group('屏幕参数', screenRows),
          U.group('窗口与视口', windowRows),
          U.group('屏幕几何推断', geometry.rows, {
            note: '以下数据由公开 API 推算，属于启发式推断；浏览器隐私设置、系统缩放与窗口管理器都可能造成偏差'
          }),
          U.group('显示偏好摘要', preferenceRows, {
            note: '完整媒体查询矩阵见本采集器的“媒体查询矩阵”表格'
          }),
          U.group('Window API 与界面元素', barRows.concat(contextRows)),
          U.group('显示与交互能力', capabilityRows),
          U.group('设备形态推断', formFactor.rows, {
            note: '低置信度的形态判断仅作参考，不代表绝对结论'
          })
        ];

        // -------------------------------------------------------------
        // facts / hashSignals / raw
        // -------------------------------------------------------------
        var facts = {};
        if (screenInfo && isNum(screenInfo.width) && isNum(screenInfo.height)) {
          facts.screen = screenInfo.width + '×' + screenInfo.height;
        }
        if (isNum(winInfo.devicePixelRatio)) facts.dpr = winInfo.devicePixelRatio;
        if (screenInfo && isNum(screenInfo.colorDepth)) facts.colorDepth = screenInfo.colorDepth;
        if (isNum(winInfo.innerWidth) && isNum(winInfo.innerHeight)) {
          facts.windowSize = winInfo.innerWidth + '×' + winInfo.innerHeight;
        }
        if (screenInfo && isNum(screenInfo.availWidth) && isNum(screenInfo.availHeight)) {
          facts.availSize = screenInfo.availWidth + '×' + screenInfo.availHeight;
        }

        var stableTouchSignal = [
          formFactor.data.touchPoints,
          (media.matched['主指针精度 pointer'] || []).join('+'),
          (media.matched['任意指针精度 any-pointer'] || []).join('+'),
          (media.matched['悬停能力 hover'] || []).join('+'),
          (media.matched['任意悬停 any-hover'] || []).join('+')
        ].join('|');

        var hashSignals = {
          'display.screen': [
            text(screenInfo && screenInfo.width),
            text(screenInfo && screenInfo.height),
            text(screenInfo && screenInfo.colorDepth),
            text(screenInfo && screenInfo.pixelDepth),
            text(winInfo.devicePixelRatio)
          ].join('|'),
          'display.media': media.stableString + ';resolution=' + text(media.resolutionConsistency),
          'display.touch': stableTouchSignal
        };

        var raw = {
          screen: screenInfo,
          window: winInfo,
          visualViewport: visualViewport,
          barProps: barProps,
          context: contextInfo,
          capabilities: capabilities,
          mediaQueries: media.raw,
          mediaMatched: media.matched,
          geometry: geometry.data,
          formFactor: formFactor.data,
          hashSignals: hashSignals
        };

        // -------------------------------------------------------------
        // artifacts
        // -------------------------------------------------------------
        var colorGamutMatched = media.matched['色域 color-gamut'] || [];
        var displayModeMatched = media.matched['显示模式 display-mode'] || [];
        var touchState = formFactor.data.hasTouch ? 'yes' : 'no';
        var fullscreenState = capabilities.fullscreenEnabled === true ? 'yes' : capabilities.fullscreenEnabled === false ? 'no' : 'info';
        var pipState = capabilities.pictureInPictureEnabled === true ? 'yes' : capabilities.pictureInPictureEnabled === false ? 'no' : 'info';
        var multiState = screenInfo && screenInfo.isExtended === true ? 'yes' : screenInfo && screenInfo.isExtended === false ? 'no' : 'info';

        var badges = [{
          title: '显示能力',
          items: [
            { label: '色彩空间', state: colorGamutMatched.length ? 'yes' : 'info', note: colorGamutMatched.length ? colorGamutMatched.join(' / ') : '未知' },
            { label: '触控', state: touchState, note: (formFactor.data.touchPoints || 0) + ' 点' },
            { label: '全屏 API', state: fullscreenState, note: capabilities.fullscreenApi ? 'requestFullscreen 存在' : '不存在' },
            { label: '画中画', state: pipState, note: capabilities.pictureInPictureApi ? 'API 存在' : 'API 不存在' },
            { label: '多屏', state: multiState, note: screenInfo && screenInfo.isExtended === true ? 'isExtended = true' : '未报告多屏' },
            { label: '显示模式', state: displayModeMatched.length ? 'info' : 'info', note: displayModeMatched.join(' / ') || '未知' }
          ]
        }];

        var bars = [{
          title: '设备形态可能性（推断）',
          items: [
            { label: '桌面 / 笔记本', value: formFactor.data.percent.desktop, max: 100, text: formFactor.data.percent.desktop + '%', tone: 'info' },
            { label: '手机', value: formFactor.data.percent.phone, max: 100, text: formFactor.data.percent.phone + '%', tone: 'warn' },
            { label: '平板', value: formFactor.data.percent.tablet, max: 100, text: formFactor.data.percent.tablet + '%', tone: 'info' }
          ]
        }];

        var matrices = [{
          title: '媒体查询矩阵',
          headers: ['特性', '结果', '说明'],
          rows: media.rows,
          mono: false
        }];

        var findings = [
          U.finding(
            'fingerprint.display.screen',
            'high',
            '屏幕与窗口参数无需授权即可被读取',
            '任意网页都能读取屏幕分辨率、可用工作区、色深、设备像素比、触控点数与窗口位置等参数。这些值在跨站点访问时通常保持稳定，可与其它信号组合用于设备指纹和跨站关联。',
            '使用抗指纹浏览器（如 Tor Browser）或关闭 JavaScript；浏览器缩放、隐私设置与操作系统缩放可降低部分精度。'
          ),
          U.finding(
            'privacy.display.preferences',
            'low',
            '系统视觉与辅助功能偏好可被网页读取',
            '深色模式、对比度、强制颜色、减少动态效果等媒体查询结果会暴露系统外观与辅助功能设置，也可能间接反映设备类别与使用习惯。',
            '这类读取通常无法单独关闭；关注可识别性时，建议使用统一、常见的浏览器配置。'
          )
        ];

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
            U.row('说明', '屏幕与窗口采集过程中出现异常，部分数据缺失。'),
            U.row('异常信息', error && error.message ? String(error.message) : String(error), { mono: true })
          ])],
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
