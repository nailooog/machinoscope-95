/*
 * 读机术 · 系统字体
 * ------------------------------------------------------------------
 * 用离屏 Canvas 2D 的 measureText 做宽度对比，推断浏览器当前可检测到的
 * 系统字体。不加载任何外部字体（不产生字体网络请求），不修改页面样式，
 * 不读取用户文件，不写存储。
 *
 * 判定原理：把候选字体与通用的 monospace / sans-serif / serif 回退字体
 * 放进同一个 font 字符串里测量同一段文本；如果候选字体不存在，浏览器会
 * 逐字回退到通用字体，宽度与只用通用字体时完全一致；如果存在，通常会在
 * 宽度上产生差异。
 *
 * 注意：这是“测量推断”，不是权威字体枚举。字体别名、系统替换字体、
 * 缺字逐字回退都可能造成误判，所以宁可漏报也不轻易报命中。
 */
(function () {
  'use strict';

  var U = DJT.util;

  // 72px 下测量；中文/数字/标点混排以提高不同字体之间的宽度区分度
  var TEST_TEXT = 'mmmmmmmmmmlliWWQ@中文测试字体0123456789';
  // 符号/emoji 字体对普通拉丁字符可能没有明显差异，补充一段符号文本
  var TEST_SYMBOL = '\uD83D\uDE00\u263A\u2605\u2665\u2713\u2708\u265E\u265F\u2318\u2325\u23CE\u25AE\u25CF\u2603';
  var FALLBACKS = ['monospace', 'sans-serif', 'serif'];
  var FONT_SIZE = 72;
  var DIFF_MIN = 0.1;    // 至少 0.1px 宽度差才可能命中
  var DIFF_STRONG = 0.5; // 超过 0.5px 直接判命中；0.1~0.5px 需要加粗复测

  // -----------------------------------------------------------------
  // 候选字体清单（分组仅用于展示；同名条目只测量一次）
  // -----------------------------------------------------------------
  function c(measure, display) {
    return { m: measure, d: display || measure };
  }

  var GROUPS = [
    {
      id: 'zh-cn',
      title: '简体中文',
      fonts: [
        c('SimSun', '宋体 SimSun'),
        c('NSimSun', '新宋体 NSimSun'),
        c('Microsoft YaHei', '微软雅黑 Microsoft YaHei'),
        c('Microsoft YaHei Light', '微软雅黑 Light'),
        c('SimHei', '黑体 SimHei'),
        c('KaiTi', '楷体 KaiTi'),
        c('FangSong', '仿宋 FangSong'),
        c('DengXian', '等线 DengXian'),
        c('Source Han Sans SC', '思源黑体 SC'),
        c('Source Han Serif SC', '思源宋体 SC'),
        c('Noto Sans CJK SC', 'Noto Sans CJK SC'),
        c('Noto Serif CJK SC', 'Noto Serif CJK SC'),
        c('WenQuanYi Micro Hei', '文泉驿微米黑'),
        c('WenQuanYi Zen Hei', '文泉驿正黑'),
        c('FZShuTi', '方正舒体'),
        c('FZYaoTi', '方正姚体'),
        c('STXihei', '华文细黑'),
        c('STHeiti', '华文黑体'),
        c('STKaiti', '华文楷体'),
        c('STSong', '华文宋体'),
        c('STFangsong', '华文仿宋'),
        c('PingFang SC', '苹方 SC PingFang'),
        c('Hiragino Sans GB', '冬青黑体简体中文'),
        c('Songti SC', '宋体-简 Songti SC'),
        c('Heiti SC', '黑体-简 Heiti SC')
      ]
    },
    {
      id: 'zh-tw',
      title: '繁体中文',
      fonts: [
        c('MingLiU', '细明体 MingLiU'),
        c('PMingLiU', '新细明体 PMingLiU'),
        c('Microsoft JhengHei', '微软正黑体'),
        c('Microsoft JhengHei UI', '微软正黑体 UI'),
        c('DFKai-SB', '标楷体 DFKai-SB'),
        c('PingFang TC', '苹方 TC PingFang'),
        c('Songti TC', '宋体-繁 Songti TC'),
        c('Heiti TC', '黑体-繁 Heiti TC')
      ]
    },
    {
      id: 'ja',
      title: '日文',
      fonts: [
        c('MS Gothic', 'MS Gothic'),
        c('MS PGothic', 'MS PGothic'),
        c('MS UI Gothic', 'MS UI Gothic'),
        c('Yu Gothic', 'Yu Gothic'),
        c('Yu Gothic UI', 'Yu Gothic UI'),
        c('Yu Mincho', 'Yu Mincho'),
        c('Meiryo', 'Meiryo'),
        c('Meiryo UI', 'Meiryo UI'),
        c('MS Mincho', 'MS Mincho'),
        c('Hiragino Kaku Gothic ProN', 'Hiragino 角黑 ProN'),
        c('Hiragino Mincho ProN', 'Hiragino 明朝 ProN'),
        c('Noto Sans JP', 'Noto Sans JP'),
        c('Noto Serif JP', 'Noto Serif JP')
      ]
    },
    {
      id: 'ko',
      title: '韩文',
      fonts: [
        c('Malgun Gothic', 'Malgun Gothic'),
        c('Gulim', 'Gulim'),
        c('Dotum', 'Dotum'),
        c('Batang', 'Batang'),
        c('Gungsuh', 'Gungsuh'),
        c('Apple SD Gothic Neo', 'Apple SD Gothic Neo'),
        c('Noto Sans KR', 'Noto Sans KR'),
        c('Noto Serif KR', 'Noto Serif KR'),
        c('Nanum Gothic', 'Nanum Gothic')
      ]
    },
    {
      id: 'latin',
      title: '拉丁 / 西文',
      fonts: [
        c('Arial'), c('Arial Black'), c('Arial Narrow'), c('Arial Rounded MT Bold'),
        c('Calibri'), c('Cambria'), c('Candara'), c('Comic Sans MS'), c('Consolas'),
        c('Constantia'), c('Corbel'), c('Courier New'), c('Georgia'), c('Impact'),
        c('Lucida Console'), c('Lucida Sans Unicode'), c('Palatino Linotype'),
        c('Segoe UI'), c('Segoe UI Symbol'), c('Tahoma'), c('Times New Roman'),
        c('Trebuchet MS'), c('Verdana'), c('Webdings'), c('Wingdings'), c('Marlett'),
        c('MS Sans Serif'), c('Microsoft Sans Serif'), c('Helvetica'), c('Helvetica Neue'),
        c('Menlo'), c('Monaco'), c('SF Pro'), c('.AppleSystemUIFont'),
        c('Optima'), c('Futura'), c('Gill Sans'), c('Baskerville'), c('Didot'),
        c('Avenir'), c('Avenir Next'), c('Rockwell'), c('Copperplate'), c('Papyrus'),
        c('Chalkboard'), c('Brush Script MT')
      ]
    },
    {
      id: 'mono',
      title: '等宽 / 编程',
      fonts: [
        c('Courier'), c('Courier New'), c('Consolas'), c('Monaco'), c('Menlo'),
        c('Fira Code'), c('JetBrains Mono'), c('Cascadia Code'), c('Cascadia Mono'),
        c('Source Code Pro'), c('Noto Sans Mono'), c('DejaVu Sans Mono'),
        c('Ubuntu Mono'), c('Liberation Mono')
      ]
    },
    {
      id: 'linux',
      title: 'Linux / Android / 开源',
      fonts: [
        c('DejaVu Sans'), c('DejaVu Serif'), c('DejaVu Sans Mono'),
        c('Liberation Sans'), c('Liberation Serif'), c('Liberation Mono'),
        c('Ubuntu'), c('Ubuntu Mono'), c('Cantarell'), c('Noto Sans'), c('Noto Serif'),
        c('Noto Color Emoji'), c('Droid Sans'), c('Roboto'), c('FreeSans'),
        c('Nimbus Sans'), c('WenQuanYi Zen Hei', '文泉驿正黑'), c('WenQuanYi Micro Hei', '文泉驿微米黑')
      ]
    },
    {
      id: 'symbol',
      title: '图标 / 符号',
      fonts: [
        c('Segoe UI Emoji'), c('Apple Color Emoji'), c('Noto Color Emoji'), c('Symbol'),
        c('Webdings'), c('Wingdings'), c('Font Awesome'), c('Material Icons'),
        c('Segoe MDL2 Assets'), c('Segoe Fluent Icons')
      ]
    }
  ];

  // -----------------------------------------------------------------
  // 平台特征字体（用于“字体推断平台”，只做启发式统计）
  // -----------------------------------------------------------------
  var PLATFORM_SIGNALS = [
    {
      id: 'windows',
      label: 'Windows',
      note: '微软雅黑 / Segoe UI / 宋体 / MS Gothic 等 Windows 预装字体',
      list: [
        'Microsoft YaHei', 'Microsoft YaHei Light', 'SimSun', 'NSimSun', 'SimHei',
        'KaiTi', 'FangSong', 'DengXian', 'Segoe UI', 'Segoe UI Symbol',
        'Segoe MDL2 Assets', 'Segoe Fluent Icons', 'Marlett', 'MS Sans Serif',
        'Microsoft Sans Serif', 'MS Gothic', 'MS UI Gothic', 'Gulim', 'Batang',
        'Microsoft JhengHei', 'MingLiU', 'PMingLiU'
      ]
    },
    {
      id: 'macos',
      label: 'macOS',
      note: 'PingFang / Hiragino / Helvetica Neue / Menlo / 苹方等 Apple 预装字体',
      list: [
        'PingFang SC', 'PingFang TC', 'Hiragino Kaku Gothic ProN',
        'Hiragino Mincho ProN', 'Hiragino Sans GB', 'Helvetica Neue',
        '.AppleSystemUIFont', 'SF Pro', 'Menlo', 'Monaco', 'Apple SD Gothic Neo',
        'Apple Color Emoji', 'Songti SC', 'Heiti SC', 'Songti TC', 'Heiti TC',
        'STHeiti', 'STKaiti', 'STSong', 'STXihei', 'STFangsong', 'Baskerville',
        'Avenir', 'Avenir Next', 'Optima', 'Futura', 'Gill Sans', 'Didot',
        'Rockwell', 'Copperplate', 'Papyrus', 'Chalkboard', 'Brush Script MT'
      ]
    },
    {
      id: 'linux',
      label: 'Linux',
      note: 'DejaVu / Liberation / Ubuntu / 文泉驿，亦覆盖 Android、ChromeOS 常见字体',
      list: [
        'DejaVu Sans', 'DejaVu Serif', 'DejaVu Sans Mono', 'Liberation Sans',
        'Liberation Serif', 'Liberation Mono', 'Ubuntu', 'Ubuntu Mono', 'Cantarell',
        'WenQuanYi Micro Hei', 'WenQuanYi Zen Hei', 'FreeSans', 'Nimbus Sans',
        'Droid Sans', 'Noto Sans', 'Noto Serif', 'Noto Sans Mono', 'Roboto'
      ]
    }
  ];

  // -----------------------------------------------------------------
  // 测量器
  // -----------------------------------------------------------------
  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function createDetector() {
    var canvas = null;
    var ctx = null;
    try {
      canvas = document.createElement('canvas');
      canvas.width = 8;
      canvas.height = 8;
      ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.textBaseline = 'alphabetic';
    } catch (e) {
      return null;
    }

    var baseCache = Object.create(null);
    var calls = 0;

    function textOf(key) {
      return key === 'symbol' ? TEST_SYMBOL : TEST_TEXT;
    }

    function baseWidth(variant, fallback, textKey) {
      var key = variant + '|' + fallback + '|' + textKey;
      if (baseCache[key] === undefined) {
        var w = 0;
        try {
          ctx.font = (variant === 'bold' ? 'bold ' : '') + FONT_SIZE + 'px ' + fallback;
          w = ctx.measureText(textOf(textKey)).width;
          calls++;
        } catch (e) {
          w = 0;
        }
        baseCache[key] = (isFinite(w) && w > 0) ? w : 0;
      }
      return baseCache[key];
    }

    function candidateWidth(variant, name, fallback, textKey) {
      try {
        ctx.font = (variant === 'bold' ? 'bold ' : '') + FONT_SIZE + 'px "' + name + '", ' + fallback;
        var w = ctx.measureText(textOf(textKey)).width;
        calls++;
        return (isFinite(w) && w > 0) ? w : 0;
      } catch (e) {
        return 0;
      }
    }

    function textDiffs(name, variant, textKey) {
      var out = [];
      for (var f = 0; f < FALLBACKS.length; f++) {
        var fb = FALLBACKS[f];
        var d = Math.abs(candidateWidth(variant, name, fb, textKey) - baseWidth(variant, fb, textKey));
        out.push({ fb: fb, diff: d });
      }
      return out;
    }

    // 只做“普通字形”的宽度对比。注意不能把加粗和 emoji/符号文本放在一起比：
    // Chromium 在「加粗 + 未知字体名 + serif 回退 + emoji」时存在回退度量差异，
    // 会让所有不存在的字体都出现约 2.7px 的假差异。
    function detect(name, withSymbol) {
      var mainDiffs = textDiffs(name, 'normal', 'main');
      var normal = 0;
      var i;
      for (i = 0; i < mainDiffs.length; i++) {
        if (mainDiffs[i].diff > normal) normal = mainDiffs[i].diff;
      }
      if (withSymbol) {
        var symbolDiffs = textDiffs(name, 'normal', 'symbol');
        for (i = 0; i < symbolDiffs.length; i++) {
          if (symbolDiffs[i].diff > normal) normal = symbolDiffs[i].diff;
        }
      }
      var result = {
        present: false,
        method: 'absent',
        normalDiff: round2(normal),
        boldDiff: 0,
        // 普通字形在三种回退下的宽度差，用于识别“别名/系统替换字体”
        signature: mainDiffs.map(function (d) { return round2(d.diff); }).join(',')
      };
      if (normal > DIFF_STRONG) {
        result.present = true;
        result.method = 'normal';
        return result;
      }
      // 普通宽度完全一致 → 基本可以确定不存在，跳过加粗复测以节省时间
      if (normal < 0.01) return result;
      // 0.1~0.5px 的边缘差异用加粗变体复测，避免把回退噪声当成命中
      var bold = 0;
      var boldDiffs = textDiffs(name, 'bold', 'main');
      for (i = 0; i < boldDiffs.length; i++) {
        if (boldDiffs[i].diff > bold) bold = boldDiffs[i].diff;
      }
      result.boldDiff = round2(bold);
      if (bold > DIFF_MIN) {
        result.present = true;
        result.method = 'bold-confirm';
        return result;
      }
      result.method = 'weak-rejected';
      return result;
    }

    function dispose() {
      try {
        canvas.width = 0;
        canvas.height = 0;
      } catch (e) { /* ignore */ }
      canvas = null;
      ctx = null;
    }

    return {
      detect: detect,
      dispose: dispose,
      measureCount: function () { return calls; }
    };
  }

  // -----------------------------------------------------------------
  // 汇总
  // -----------------------------------------------------------------
  function uniqueCandidates() {
    var names = [];
    var seen = Object.create(null);
    GROUPS.forEach(function (g) {
      g.fonts.forEach(function (item) {
        if (!seen[item.m]) {
          seen[item.m] = true;
          names.push(item.m);
        }
      });
    });
    return names;
  }

  function displayNameMap() {
    var map = Object.create(null);
    GROUPS.forEach(function (g) {
      g.fonts.forEach(function (item) {
        if (!map[item.m]) map[item.m] = item.d;
      });
    });
    return map;
  }

  function symbolCandidateSet() {
    var set = Object.create(null);
    GROUPS.forEach(function (g) {
      if (g.id !== 'symbol') return;
      g.fonts.forEach(function (item) { set[item.m] = true; });
    });
    return set;
  }

  function buildGroupStats(results) {
    return GROUPS.map(function (g) {
      var fonts = g.fonts.map(function (item) {
        var r = results[item.m];
        return {
          name: item.d,
          present: !!(r && r.present)
        };
      });
      var presentCount = fonts.filter(function (f) { return f.present; }).length;
      return {
        id: g.id,
        title: g.title,
        fonts: fonts,
        presentCount: presentCount,
        total: fonts.length
      };
    });
  }

  // 同一套宽度特征说明两个字体名很可能解析到同一个真实字体（别名/系统替换），
  // 例如部分 Linux 发行版把 SimSun 映射到 Noto Serif CJK，把 Arial 映射到 Liberation Sans。
  function markAliases(presentNames, results, displayMap) {
    var bySignature = Object.create(null);
    presentNames.forEach(function (name) {
      var sig = results[name] && results[name].signature;
      if (!sig || sig === '0,0,0') return;
      if (!bySignature[sig]) bySignature[sig] = [];
      bySignature[sig].push(name);
    });
    var groups = [];
    Object.keys(bySignature).forEach(function (sig) {
      var list = bySignature[sig];
      if (list.length < 2) return;
      groups.push(list.slice());
      list.forEach(function (name) {
        results[name].aliasOf = list.filter(function (n) { return n !== name; }).map(function (n) {
          return displayMap[n] || n;
        });
      });
    });
    return groups;
  }

  function inferPlatform(results, displayMap) {
    var scored = PLATFORM_SIGNALS.map(function (p) {
      var hits = [];
      var weighted = 0;
      p.list.forEach(function (name) {
        var r = results[name];
        if (!r || !r.present) return;
        var ambiguous = !!(r.aliasOf && r.aliasOf.length);
        // 无法区分“真实安装”还是“别名/替换”的命中只算一半权重
        weighted += ambiguous ? 0.5 : 1;
        hits.push({
          name: displayMap[name] || name,
          ambiguous: ambiguous,
          sameAs: ambiguous ? r.aliasOf : []
        });
      });
      var score = p.list.length ? weighted / p.list.length : 0;
      var confidence = score >= 0.5 ? '高' : score >= 0.28 ? '中' : score >= 0.12 ? '低' : '很弱';
      return {
        id: p.id,
        label: p.label,
        note: p.note,
        total: p.list.length,
        hits: hits,
        weighted: Math.round(weighted * 100) / 100,
        ambiguousCount: hits.filter(function (h) { return h.ambiguous; }).length,
        score: Math.round(score * 1000) / 1000,
        confidence: confidence
      };
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored;
  }

  function hitsText(platform, limit) {
    if (!platform || !platform.hits.length) return '无';
    return platform.hits.slice(0, limit).map(function (h) {
      return h.name + (h.ambiguous ? '（疑似别名）' : '');
    }).join('、');
  }

  function failureResult(message) {
    return {
      groups: [U.group('字体检测', [
        U.row('状态', '未完成'),
        U.row('原因', String(message)),
        U.row('说明', '本采集器只做本机只读测量，无网络、无存储、无权限申请，不影响其他采集项。')
      ])],
      facts: {},
      raw: { error: true, message: String(message) }
    };
  }

  // -----------------------------------------------------------------
  // 注册
  // -----------------------------------------------------------------
  DJT.registerCollector({
    id: 'fonts',
    tab: 'fingerprint',
    title: '系统字体',
    icon: 'font',
    order: 65,
    summary: 'Canvas 宽度测量推断浏览器可检测到的系统字体集合',

    async run(ctx) {
      function progress(text) {
        try {
          if (ctx && typeof ctx.progress === 'function') ctx.progress(text);
        } catch (e) { /* ignore */ }
      }

      progress('测量系统字体…');

      try {
        var detector = createDetector();
        if (!detector) {
          return failureResult('无法创建 Canvas 2D 上下文，字体测量不可用');
        }

        var names = uniqueCandidates();
        var symbolSet = symbolCandidateSet();
        var results = Object.create(null);
        var presentNames = [];
        var absentNames = [];
        var i;

        for (i = 0; i < names.length; i++) {
          var name = names[i];
          var r;
          try {
            r = detector.detect(name, !!symbolSet[name]);
          } catch (e) {
            r = { present: false, method: 'error', normalDiff: 0, boldDiff: 0 };
          }
          results[name] = r;
          if (r.present) presentNames.push(name);
          else absentNames.push(name);
        }

        var measureCount = detector.measureCount();
        detector.dispose();
        detector = null;

        progress('整理字体指纹…');

        presentNames.sort();
        absentNames.sort();

        var displayMap = displayNameMap();
        var groupStats = buildGroupStats(results);
        var presentCount = presentNames.length;
        var aliasGroups = markAliases(presentNames, results, displayMap);
        var ambiguousPresent = presentNames.filter(function (name) {
          return results[name].aliasOf && results[name].aliasOf.length > 0;
        });
        var platformResults = inferPlatform(results, displayMap);
        var topPlatform = platformResults[0];
        var secondPlatform = platformResults[1];

        // 综合判断文案
        var platformGuess;
        if (!topPlatform || topPlatform.hits.length === 0) {
          platformGuess = '无法仅凭字体判断平台（未命中平台特征字体）';
        } else if (topPlatform.score < 0.12) {
          platformGuess = '平台特征不明显（最佳匹配 ' + topPlatform.label + '，置信度 很弱）';
        } else if (secondPlatform && (topPlatform.score - secondPlatform.score) < 0.12 && secondPlatform.hits.length > 0) {
          platformGuess = '字体特征混合（' + topPlatform.label + ' / ' + secondPlatform.label + '），难以单一判断';
        } else {
          platformGuess = '更接近 ' + topPlatform.label + ' 环境（置信度 ' + topPlatform.confidence + '）';
        }

        // 字体集合散列（排序后的已检测字体名）
        var fontsHash = await U.withTimeout(
          U.sha256Hex(presentNames.join('\n')),
          2500,
          U.fnv1a(presentNames.join('\n'))
        );

        // 典型字体名（用于概览卡片）；别名/替换命中不列入样例
        var sampleNames = [];
        var cjkIds = { 'zh-cn': 1, 'zh-tw': 1, 'ja': 1, 'ko': 1 };
        function collectSamples(cjkOnly) {
          GROUPS.forEach(function (g) {
            var isCjk = !!cjkIds[g.id];
            if (isCjk !== cjkOnly) return;
            g.fonts.forEach(function (item) {
              var r = results[item.m];
              if (!r || !r.present) return;
              if (r.aliasOf && r.aliasOf.length) return;
              sampleNames.push(item.d);
            });
          });
        }
        collectSamples(true);
        collectSamples(false);
        if (!sampleNames.length) {
          groupStats.forEach(function (g) {
            g.fonts.forEach(function (f) { if (f.present) sampleNames.push(f.name); });
          });
        }
        sampleNames = U.unique(sampleNames).slice(0, 6);

        function platformRow(id, label) {
          var p = platformResults.filter(function (x) { return x.id === id; })[0];
          if (!p) return U.row(label, '—');
          var value = '命中 ' + p.hits.length + '/' + p.total + ' · 加权 ' + p.weighted + ' · 置信度 ' + p.confidence;
          var note = p.hits.length
            ? '证据：' + hitsText(p, 6) + (p.ambiguousCount ? '（带“疑似别名”标记的命中权重减半）' : '')
            : '未命中该平台特征字体';
          return U.row(label, value, { note: note });
        }

        // ---------------- groups ----------------
        var groupList = [
          U.group('字体枚举概览', [
            U.row('候选字体', names.length + ' 种（' + GROUPS.length + ' 组）'),
            U.row('已检测到', presentCount + ' 种', {
              badge: U.badge(presentCount > 0 ? '测量推断' : '未命中', 'info')
            }),
            U.row('分类命中', groupStats.map(function (g) {
              return g.title + ' ' + g.presentCount + '/' + g.total;
            }).join(' · ')),
            U.row('检测方法', 'Canvas 2D measureText 宽度对比 · 72px · monospace / sans-serif / serif 三种回退 · 加粗复测'),
            U.row('判定口径', '普通字形宽度差 > 0.5px 直接判命中；0.01–0.5px 的边缘差异用加粗复测确认；符号/emoji 文本只参与普通字形判定'),
            U.row('别名/替换提示', ambiguousPresent.length
              ? ambiguousPresent.length + ' 个命中与其它字体名的宽度特征完全一致，可能是字体别名或系统替换（如 Linux 上 SimSun→Noto CJK、Arial→Liberation），平台推断中按半权重计算。'
              : '未发现明显的字体别名/替换迹象。'),
            U.row('字体集合散列', U.hashPreview(fontsHash, 8), {
              mono: true,
              copy: true,
              note: '已检测字体名排序后 SHA-256（前 32 位）'
            }),
            U.row('范围说明', '仅表示当前浏览器可检测到的系统字体，不代表系统中全部已安装字体；同名替换、字体别名可能造成漏报或误报；未加载任何外部字体。')
          ]),
          U.group('平台字体特征推断', [
            U.row('综合判断', platformGuess, {
              badge: U.badge(topPlatform && topPlatform.hits.length > 0 ? topPlatform.confidence : '无法判断', 'info')
            }),
            platformRow('windows', 'Windows 倾向'),
            platformRow('macos', 'macOS 倾向'),
            platformRow('linux', 'Linux 倾向'),
            U.row('判别说明', '按平台特征字体的命中比例做启发式推断，别名/替换命中权重减半；安装 Office、跨平台字体或系统字体替换时可能误判，置信度不是概率。')
          ])
        ];

        // ---------------- artifacts ----------------
        var badges = [{
          title: '平台字体特征（字体推断）',
          items: platformResults.map(function (p) {
            var state = 'no';
            if (topPlatform && p.id === topPlatform.id && p.hits.length > 0) state = 'yes';
            else if (p.hits.length > 0) state = 'partial';
            return {
              label: p.label,
              state: state,
              note: '置信度 ' + p.confidence + ' · 命中 ' + p.hits.length + '/' + p.total
            };
          })
        }];

        var bars = [{
          title: '各类字体命中数（测量推断）',
          items: groupStats.map(function (g) {
            return {
              label: g.title,
              value: g.presentCount,
              max: g.total,
              text: g.presentCount + ' / ' + g.total,
              tone: g.presentCount > 0 ? 'ok' : 'info'
            };
          })
        }];

        var fontGroups = groupStats.map(function (g) {
          return { title: g.title, fonts: g.fonts };
        });

        // ---------------- raw ----------------
        var rawGroups = GROUPS.map(function (g) {
          return {
            title: g.title,
            fonts: g.fonts.map(function (item) {
              var r = results[item.m];
              return {
                name: item.d,
                family: item.m,
                present: !!(r && r.present),
                method: r ? r.method : 'error',
                normalDiff: r ? r.normalDiff : 0,
                boldDiff: r ? r.boldDiff : 0,
                signature: r ? r.signature : '',
                aliasOf: (r && r.aliasOf) ? r.aliasOf : []
              };
            })
          };
        });

        var supplement = { available: false, note: 'document.fonts.check 对系统字体不可靠，仅作补充记录' };
        try {
          if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.check === 'function') {
            supplement.available = true;
            supplement.checkInstalledSample = U.safe(function () {
              return document.fonts.check('12px "Arial"');
            }, null);
            supplement.checkMissingSample = U.safe(function () {
              return document.fonts.check('12px "__djt_probe_missing_font__"');
            }, null);
            supplement.conclusion = supplement.checkMissingSample === true
              ? '对不存在的字体名也会返回 true，因此不用于判定系统字体'
              : '返回值不足以区分系统字体，只作旁证';
          }
        } catch (e) { /* ignore */ }

        var raw = {
          method: {
            approach: 'Canvas 2D measureText width comparison',
            testText: TEST_TEXT,
            testSymbolText: TEST_SYMBOL,
            fontSize: FONT_SIZE,
            fallbacks: FALLBACKS.slice(),
            rule: '普通字形在三种通用回退下的宽度差 > 0.5px 直接判命中；0.01–0.5px 的边缘差异用加粗变体复测（>0.1px 才确认）；符号/emoji 文本只参与普通字形判定，不与加粗组合比较，避免浏览器回退度量产生伪差异',
            note: '测量推断；别名/替换/逐字回退可能造成误判。只表示浏览器可检测到的字体，不代表全部已安装字体。'
          },
          counts: {
            uniqueCandidates: names.length,
            groupEntries: GROUPS.reduce(function (n, g) { return n + g.fonts.length; }, 0),
            detected: presentCount,
            ambiguousDetected: ambiguousPresent.length,
            measureCalls: measureCount
          },
          detected: presentNames,
          absent: absentNames,
          aliasGroups: aliasGroups.map(function (group) {
            return group.map(function (n) { return displayMap[n] || n; });
          }),
          groups: rawGroups,
          platform: platformResults.map(function (p) {
            return {
              id: p.id,
              label: p.label,
              score: p.score,
              weighted: p.weighted,
              confidence: p.confidence,
              ambiguousCount: p.ambiguousCount,
              hits: p.hits.map(function (h) {
                return h.name + (h.ambiguous ? '（疑似别名，与 ' + h.sameAs.join('、') + ' 宽度一致）' : '');
              }),
              total: p.total
            };
          }),
          platformGuess: platformGuess,
          supplement: supplement
        };

        progress('字体测量完成');

        return {
          groups: groupList,
          artifacts: {
            badges: badges,
            bars: bars,
            fontGroups: fontGroups
          },
          facts: {
            fontCount: presentCount,
            fontSamples: U.truncate(sampleNames.join('、'), 96)
          },
          findings: [
            U.finding(
              'fingerprint.fonts',
              'medium',
              '字体列表是稳定的高熵指纹',
              '网页不需要任何授权，就能用 Canvas 测量文本宽度或排版尺寸，推断系统里装了哪些字体。字体集合与操作系统、安装过的软件高度相关，通常能提供约 6–9 bit 的粗略熵，和其他信号组合后可明显提高区分度。',
              '使用抗指纹浏览器（如 Tor Browser），或在浏览器设置中限制网站访问本机字体；仅清除 Cookie 不能阻止这类被动测量。'
            )
          ],
          hashSignals: {
            'fonts.list': presentNames.join('|')
          },
          raw: raw
        };
      } catch (err) {
        return failureResult('字体检测异常：' + String((err && err.message) || err));
      }
    }
  });
})();
