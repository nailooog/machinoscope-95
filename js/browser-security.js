/*
 * 读机术 · 浏览器版本与公开 n-day 关联
 * ------------------------------------------------------------------
 * 只根据浏览器/内核版本与本地内置的公开修复版本信息做静态关联：
 *   - 不做任何网络请求，不请求权限；
 *   - 不包含、不执行漏洞利用代码；
 *   - 无法检测未知 0day，只能帮助发现“版本明显过期/命中公开示例库”的情况。
 */
(function () {
  'use strict';

  var DJT = (window.DJT = window.DJT || {});
  var SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 };
  var SEV_LABEL = { critical: '严重', high: '高', medium: '中', low: '低' };
  var FAMILY_LABEL = {
    chromium: 'Chromium 系',
    firefox: 'Firefox',
    safari: 'Safari / WebKit'
  };

  function text(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function parseVersion(value) {
    var raw = text(value);
    var m = raw.match(/\d+(?:\.\d+){0,3}/);
    if (!m) return null;
    var parts = m[0].split('.').map(function (n) { return parseInt(n, 10) || 0; });
    return {
      raw: m[0],
      major: parts[0] || 0,
      minor: parts[1] || 0,
      patch: parts[2] || 0,
      build: parts[3] || 0,
      parts: parts
    };
  }

  function compareVersions(a, b) {
    if (!a || !b) return null;
    for (var i = 0; i < 4; i++) {
      var av = a.parts[i] || 0;
      var bv = b.parts[i] || 0;
      if (av !== bv) return av < bv ? -1 : 1;
    }
    return 0;
  }

  function inferFromUA() {
    var ua = navigator.userAgent || '';
    var browser = '未知浏览器';
    var version = '';
    var engine = '未知内核';
    var m;
    if ((m = /Edg\/([\d.]+)/.exec(ua))) { browser = 'Microsoft Edge'; version = m[1]; engine = 'Chromium'; }
    else if ((m = /OPR\/([\d.]+)/.exec(ua))) { browser = 'Opera'; version = m[1]; engine = 'Chromium'; }
    else if ((m = /Vivaldi\/([\d.]+)/.exec(ua))) { browser = 'Vivaldi'; version = m[1]; engine = 'Chromium'; }
    else if ((m = /SamsungBrowser\/([\d.]+)/.exec(ua))) { browser = 'Samsung Internet'; version = m[1]; engine = 'Chromium'; }
    else if ((m = /Firefox\/([\d.]+)/.exec(ua))) { browser = 'Firefox'; version = m[1]; engine = 'Gecko'; }
    else if ((m = /CriOS\/([\d.]+)/.exec(ua))) { browser = 'Chrome (iOS)'; version = m[1]; engine = 'WebKit'; }
    else if ((m = /Chrome\/([\d.]+)/.exec(ua))) { browser = 'Chrome'; version = m[1]; engine = 'Chromium'; }
    else if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) { browser = 'Safari'; version = m[1]; engine = 'WebKit'; }
    else if (/Safari\//.test(ua)) { browser = 'Safari'; engine = 'WebKit'; }
    return { browser: browser, version: version, engine: engine, ua: ua };
  }

  function chromiumKernelMajor(ua, browser, parsedBrowser) {
    var m = /(?:Chrome|Chromium)\/(\d+)/.exec(ua || '');
    var uaMajor = m ? parseInt(m[1], 10) : null;
    if (/chrome|chromium|edge|edg/i.test(browser) && parsedBrowser) {
      return { major: parsedBrowser.major, source: 'browserVersion' };
    }
    if (uaMajor) return { major: uaMajor, source: 'UA Chrome/Chromium 标记' };
    return { major: null, source: '' };
  }

  function classify(facts) {
    var f = facts || {};
    var fallback = inferFromUA();
    var ua = text(f.userAgent) || fallback.ua;
    var browser = text(f.browser) || fallback.browser;
    var engine = text(f.engine) || fallback.engine;
    var version = text(f.browserVersion) || fallback.version;
    var parsed = parseVersion(version);
    var lower = (browser + ' ' + engine).toLowerCase();
    var family = null;
    var comparable = false;
    var baselineEligible = false;
    var kernel = null;
    var reason = '';

    if (/ios|crios|iphone|ipad/.test(lower)) {
      family = 'webkit-ios';
      comparable = false;
      reason = 'iOS 上所有浏览器都使用 WebKit，但浏览器版本号不能直接映射到 Safari 的修复版本。';
    } else if (/chrome|chromium|edge|edg|opera|opr|brave|vivaldi|samsung/.test(lower)) {
      family = 'chromium';
      kernel = chromiumKernelMajor(ua, browser, parsed);
      comparable = !!(kernel && kernel.major);
      baselineEligible = /chrome|chromium|edge|edg/i.test(browser) && !/opera|opr|brave|vivaldi|samsung/i.test(browser);
      if (/opera|opr|brave|vivaldi|samsung/.test(lower) && kernel && kernel.major) {
        reason = '该浏览器不是 Chrome/Edge，版本号与 Chromium 版本不同；这里使用 UA 中可见的 Chromium 主版本做近似关联，不套用 Chrome 的版本基线。';
      }
    } else if (/firefox|gecko/.test(lower)) {
      family = 'firefox';
      comparable = !!(parsed && parsed.major);
      baselineEligible = true;
    } else if (/safari|webkit/.test(lower) && !/blink/.test(lower)) {
      family = 'safari';
      comparable = !!(parsed && parsed.major);
    } else if (/blink/i.test(engine) || /(?:Chrome|Chromium)\/\d/i.test(ua)) {
      // Android WebView、国内 App 内置浏览器等：UA 或内核标记表明是 Chromium 系。
      family = 'chromium';
      kernel = chromiumKernelMajor(ua, browser, parsed);
      comparable = !!(kernel && kernel.major);
      baselineEligible = false;
      if (comparable) {
        reason = '浏览器名称不是标准 Chrome/Edge，但 UA/内核标记显示为 Chromium 系；这里使用 UA 中可见的 Chromium 主版本做近似关联，不套用 Chrome 的版本基线。';
      }
    } else {
      family = 'unknown';
      reason = '未能确定浏览器内核家族，无法做版本级关联。';
    }

    return {
      browser: browser,
      version: version,
      parsed: parsed,
      engine: engine,
      family: family,
      familyLabel: FAMILY_LABEL[family] || '未知内核',
      comparable: comparable,
      baselineEligible: baselineEligible,
      kernelMajor: kernel && kernel.major ? kernel.major : null,
      kernelMajorSource: kernel ? kernel.source : '',
      reason: reason
    };
  }

  function advisoryApplies(adv, info) {
    if (!adv || !adv.fixed) return false;
    if (adv.family !== info.family) return false;
    if (info.family === 'chromium') {
      if (!info.kernelMajor) return false;
      return info.kernelMajor < (adv.fixed.major || 0);
    }
    if (!info.parsed) return false;
    var fixed = parseVersion(adv.fixed.version);
    var cmp = compareVersions(info.parsed, fixed);
    return cmp === null ? false : cmp < 0;
  }

  function analyze(facts) {
    var data = window.DJT_BROWSER_ADVISORIES || null;
    var info = classify(facts);
    var result = {
      available: !!data,
      browser: info.browser,
      version: info.version,
      engine: info.engine,
      family: info.family,
      familyLabel: info.familyLabel,
      comparable: info.comparable,
      kernelMajor: info.kernelMajor,
      kernelMajorSource: info.kernelMajorSource,
      reason: info.reason,
      baseline: null,
      referenceGap: null,
      advisories: [],
      advisoryCount: 0,
      worstSeverity: null,
      status: 'unknown',
      statusLabel: '无法静态判断',
      summary: '',
      note: data ? data.coverage : '未加载浏览器漏洞关联库。',
      disclaimer: data ? data.disclaimer : '',
      snapshot: data ? data.snapshot : '',
      databaseVersion: data && data.schema ? data.schema : ''
    };
    if (!data) {
      result.summary = '未加载本地公开漏洞关联库，无法进行版本关联。';
      return result;
    }
    if (!info.parsed && !info.kernelMajor) {
      result.summary = '未能从浏览器标识中解析出版本号，因此无法进行公开漏洞关联。';
      return result;
    }

    var applicable = (data.advisories || []).filter(function (adv) {
      return advisoryApplies(adv, info);
    }).sort(function (a, b) {
      var ra = SEV_RANK[a.severity] === undefined ? 9 : SEV_RANK[a.severity];
      var rb = SEV_RANK[b.severity] === undefined ? 9 : SEV_RANK[b.severity];
      return ra - rb;
    });

    var baseline = data.baselines && info.baselineEligible ? data.baselines[info.family] : null;
    if (baseline) {
      result.baseline = baseline;
      var detectedMajor = info.family === 'chromium' ? info.kernelMajor : (info.parsed ? info.parsed.major : null);
      if (detectedMajor && Number(baseline.major)) {
        result.referenceGap = Math.max(0, Number(baseline.major) - detectedMajor);
      }
    }

    result.advisories = applicable.map(function (adv) {
      return {
        id: adv.id,
        title: adv.title,
        summary: adv.summary,
        severity: adv.severity,
        severityLabel: SEV_LABEL[adv.severity] || adv.severity || '未知',
        cvss: adv.cvss || '',
        fixedLabel: adv.fixedLabel || (adv.fixed && adv.fixed.version) || '',
        exploited: !!adv.exploited,
        confidence: adv.confidence || '高',
        family: adv.family
      };
    });
    result.advisoryCount = result.advisories.length;
    result.worstSeverity = result.advisories.length ? result.advisories[0].severity : null;

    if (result.advisoryCount) {
      result.status = 'at-risk';
      result.statusLabel = '命中公开 n-day 示例';
      result.summary = '按版本阈值关联到 ' + result.advisoryCount + ' 个公开漏洞示例，其中' +
        (result.worstSeverity ? '最高等级为「' + (SEV_LABEL[result.worstSeverity] || result.worstSeverity) + '」' : '包含不同等级') +
        '。这只代表版本关联，不代表当前页面已被利用。';
    } else if (result.referenceGap !== null && result.referenceGap > 0) {
      result.status = 'outdated';
      result.statusLabel = '低于参考基线';
      result.summary = '当前版本比内置参考基线低 ' + result.referenceGap + ' 个主版本；即使没有命中内置示例库，也可能缺少较新的安全修复。';
    } else if (info.comparable) {
      result.status = 'ok';
      result.statusLabel = result.baseline ? '参考基线内' : '未命中示例库';
      result.summary = result.baseline
        ? '当前版本不低于内置参考基线，且不在内置公开漏洞示例的影响范围内。'
        : '未命中内置公开漏洞示例；但没有内置该浏览器的版本基线，无法判断是否最新。';
    } else {
      result.status = 'unknown';
      result.statusLabel = '无法静态判断';
      result.summary = info.reason || '缺少可比较的版本信息。';
    }

    if (result.referenceGap !== null && result.referenceGap > 0 && result.status !== 'at-risk') {
      result.status = result.referenceGap >= 3 ? 'outdated-high' : 'outdated';
      result.statusLabel = result.referenceGap >= 3 ? '明显落后于参考基线' : '低于参考基线';
    }
    return result;
  }

  function toFindings(info) {
    if (!info || info.status === 'ok' || info.status === 'unknown') return [];
    var findings = [];
    if (info.status === 'at-risk') {
      var ids = info.advisories.map(function (a) { return a.id + '（' + a.fixedLabel + ' 修复）'; });
      findings.push({
        id: 'browser.known-nday',
        severity: info.worstSeverity === 'critical' || info.worstSeverity === 'high' ? 'high' : 'medium',
        title: '浏览器版本关联到 ' + info.advisoryCount + ' 个公开漏洞示例',
        detail: '当前浏览器 ' + info.browser + ' ' + (info.version || '') +
          '（' + info.familyLabel + '）低于以下公开修复版本：' + ids.join('；') +
          '。这是静态版本关联，不包含也不执行任何利用。',
        advice: '尽快更新浏览器和操作系统到最新版本；若无法更新，减少用该浏览器访问敏感账户，并留意厂商安全公告。',
        evidence: '内置示例库（' + (info.snapshot || '') + '），非完整 CVE 数据库'
      });
    } else if (info.status === 'outdated' || info.status === 'outdated-high') {
      var gap = info.referenceGap || 0;
      findings.push({
        id: 'browser.outdated',
        severity: gap >= 3 ? 'high' : 'medium',
        title: '浏览器版本落后参考基线 ' + gap + ' 个主版本',
        detail: '当前 ' + info.browser + ' ' + (info.version || '') + '，内置参考基线为 ' +
          (info.baseline ? info.baseline.label : '未知') + '。明显落后的浏览器可能缺少已修复的安全补丁，也更容易受到公开 n-day 影响。',
        advice: '更新到浏览器最新稳定版；如果受组织策略限制，至少升级到厂商仍支持的安全分支。',
        evidence: '参考基线来自本地构建快照，不等同于实时最新版本公告'
      });
    }
    return findings;
  }

  DJT.browserSecurity = {
    analyze: analyze,
    toFindings: toFindings,
    parseVersion: parseVersion,
    classify: classify,
    getData: function () { return window.DJT_BROWSER_ADVISORIES || null; },
    severityLabel: function (severity) { return SEV_LABEL[severity] || severity; }
  };
})();
