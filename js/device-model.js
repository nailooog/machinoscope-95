/*
 * 读机术 · 移动设备型号识别
 * ------------------------------------------------------------------
 * 从 User-Agent / User-Agent Client Hints 中提取 Android 设备型号代码，
 * 再按需加载本地的 stf-device-db 紧凑索引，映射到市场名称并翻译常见品牌。
 *
 * 数据库文件位于 js/data/device-db.js。
 * @devicefarmer/stf-device-db 后生成。只有检测到手机/平板且 UA 中确有
 * 型号线索时才会动态加载它，桌面环境不会加载约 1.4 MiB 的数据库。
 */
(function () {
  'use strict';

  var DJT = (window.DJT = window.DJT || {});
  var dbState = { loading: null, loaded: null };
  var DB_URL = 'js/data/device-db.js';
  var DB_TIMEOUT = 6000;

  function text(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function cleanSpaces(value) {
    return text(value).replace(/\s+/g, ' ').trim();
  }

  function normalizeCode(value) {
    return text(value)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
  }

  function withTimeout(promise, ms, fallback) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve(fallback); }
      }, ms);
      Promise.resolve(promise).then(function (value) {
        if (!done) { done = true; clearTimeout(timer); resolve(value); }
      }, function () {
        if (!done) { done = true; clearTimeout(timer); resolve(fallback); }
      });
    });
  }

  // 用于 UA 中没有可映射型号时的品牌猜测。
  // 型号名自身携带的子品牌，避免出现“小米Redmi...”这样的重复前缀。
  var SUB_BRAND_ZH = [
    ['redmi', '红米'], ['poco', 'POCO'], ['honor', '荣耀'], ['oneplus', '一加'],
    ['realme', '真我'], ['iqoo', 'iQOO'], ['black shark', '黑鲨'], ['blackshark', '黑鲨'],
    ['redmagic', '红魔'], ['red magic', '红魔']
  ];

  var BRAND_HINTS = [
    [/huawei/i, '华为'], [/honor/i, '荣耀'], [/redmi/i, '红米'], [/xiaomi|mi\s+\d|poco/i, '小米'],
    [/samsung|sm-/i, '三星'], [/oneplus/i, '一加'], [/realme/i, '真我'], [/oppo|cph\d/i, 'OPPO'],
    [/vivo|v\d{4}/i, 'vivo'], [/motorola|moto\s/i, '摩托罗拉'], [/nokia/i, '诺基亚'],
    [/sony|xperia/i, '索尼'], [/lg[e]?-|lge/i, 'LG'], [/google|pixel/i, '谷歌'],
    [/asus|zenfone|rog phone/i, '华硕'], [/lenovo/i, '联想'], [/zte/i, '中兴'], [/nubia/i, '努比亚'],
    [/meizu/i, '魅族'], [/tcl/i, 'TCL'], [/alcatel/i, '阿尔卡特'], [/htc/i, 'HTC'],
    [/sharp/i, '夏普'], [/hisense/i, '海信'], [/coolpad/i, '酷派'], [/gionee/i, '金立'],
    [/blackberry/i, '黑莓'], [/nothing/i, 'Nothing'], [/fairphone/i, 'Fairphone']
  ];

  function guessBrand(ua) {
    var source = String(ua || '');
    for (var i = 0; i < BRAND_HINTS.length; i++) {
      if (BRAND_HINTS[i][0].test(source)) return BRAND_HINTS[i][1];
    }
    return '';
  }

  function isIosUA(ua) {
    return /iPhone|iPad|iPod/i.test(ua) ||
      (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  }

  function classifyDevice(ua, facts) {
    var source = String(ua || '');
    var factClass = text(facts && facts.deviceClass);
    var uaDataMobile = !!(navigator.userAgentData && navigator.userAgentData.mobile);
    var isTabletUA = /iPad|Tablet/i.test(source) || /Android/i.test(source) && !/Mobile/i.test(source);
    var isPhoneUA = /iPhone|iPod|Windows Phone/i.test(source) ||
      (/Android/i.test(source) && /Mobile/i.test(source)) ||
      (/Mobile/i.test(source) && !/iPad|Tablet/i.test(source));
    if (/Macintosh/i.test(source) && navigator.maxTouchPoints > 1) isTabletUA = true;
    var isTablet = isTabletUA || /平板/.test(factClass);
    var isPhone = isPhoneUA || uaDataMobile || /手机/.test(factClass);
    if (isTablet) isPhone = false;
    var mobile = isPhone || isTablet || uaDataMobile || /手机|平板|移动/.test(factClass) ||
      (/Android|iPhone|iPad|iPod|Mobile/i.test(source));
    var kind = isTablet ? 'tablet' : (isPhone || mobile ? 'phone' : 'desktop');
    return {
      mobile: mobile,
      kind: kind,
      label: kind === 'tablet' ? '平板' : (kind === 'phone' ? '手机' : '桌面设备'),
      ios: isIosUA(source)
    };
  }

  function looksLikeModel(segment) {
    if (!segment) return false;
    var s = cleanSpaces(segment);
    if (s.length < 2 || s.length > 64) return false;
    if (!/^[A-Za-z0-9]/.test(s)) return false;
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._+\-()/]*$/.test(s)) return false;
    if (/^(linux|android|windows|macintosh|iphone|ipad|ipod|mobile|tablet|wv|k|u|unknown)$/i.test(s)) return false;
    if (/^[a-z]{2}[-_][A-Za-z]{2}$/.test(s)) return false;
    if (/^\d{3,4}x\d{3,4}$/.test(s)) return false;
    if (/^(build|applewebkit|chrome|chromium|safari|version|gecko|firefox|edg|opr|crios|samsungbrowser|miuibrowser|ucbrowser|qqbrowser|baiduboxapp)\b/i.test(s)) return false;
    if (/^[A-Z]{1,2}$/.test(s)) return false;
    return true;
  }

  function extractCandidates(ua, uaChModel) {
    var source = String(ua || '');
    var candidates = [];
    var sources = [];
    function add(value, sourceLabel) {
      var v = cleanSpaces(value)
        .replace(/\s+Build\/.*$/i, '')
        .replace(/^[;\s]+|[;\s]+$/g, '')
        .replace(/^(wv|mobile|tablet)\s*[; ]+/i, '');
      if (!v) return;
      var lower = v.toLowerCase();
      for (var i = 0; i < candidates.length; i++) {
        if (candidates[i].toLowerCase() === lower) return;
      }
      if (!looksLikeModel(v)) return;
      candidates.push(v);
      sources.push(sourceLabel);
    }

    // Android UA 中 "型号 Build/..." 是最稳定的来源。
    var buildPattern = /[;\s]([^;()]+?)\s+Build\//gi;
    var match;
    while ((match = buildPattern.exec(source)) !== null) {
      add(match[1], 'UA 型号代码');
    }

    // 兜底：逐段检查 Android 之后的片段，适配没有 Build 标记的 UA、
    // 或来自国内 WebView 的变体。
    var segments = source.split(/[;()]/);
    segments.forEach(function (raw, index) {
      if (index === 0) return;
      var segment = cleanSpaces(raw);
      if (!segment) return;
      if (/^Android\s+[\d.]+/i.test(segment) || /^Linux$/i.test(segment)) return;
      if (/Build$/i.test(segment)) segment = segment.replace(/\s*Build$/i, '');
      add(segment, 'UA 片段');
    });

    // UA-CH model 作为补充来源：Chrome 在 UA 精简后仍可能通过高熵提示提供型号。
    if (uaChModel) add(uaChModel, 'UA-CH model');

    return candidates.map(function (value, index) {
      return { value: value, source: sources[index] || 'UA' };
    });
  }

  function loadDb(timeoutMs) {
    if (dbState.loaded) return Promise.resolve(dbState.loaded);
    if (dbState.loading) return withTimeout(dbState.loading, timeoutMs || DB_TIMEOUT, null);
    dbState.loading = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      var url;
      try {
        url = new URL(DB_URL, document.baseURI).href;
      } catch (e) {
        reject(new Error('无法解析设备型号库地址'));
        return;
      }
      script.src = url;
      script.async = true;
      script.onload = function () {
        var db = window.DJT_DEVICE_DB;
        if (!db || !db.codes || !db.devices || !db.brands) {
          dbState.loading = null;
          reject(new Error('设备型号库格式不正确'));
          return;
        }
        dbState.loaded = db;
        resolve(db);
      };
      script.onerror = function () {
        dbState.loading = null;
        reject(new Error('设备型号库加载失败（js/data/device-db.js）'));
      };
      document.head.appendChild(script);
    });
    return withTimeout(dbState.loading, timeoutMs || DB_TIMEOUT, null);
  }

  function joinBrandName(brandZh, tail) {
    var b = cleanSpaces(brandZh);
    var t = cleanSpaces(tail);
    if (!t) return b;
    if (/[\u3400-\u9fff]$/.test(b) && /^[A-Za-z0-9]/.test(t)) return b + t;
    return b + ' ' + t;
  }

  function formatDisplayName(brand, modelName) {
    if (!brand) return cleanSpaces(modelName);
    var brandZh = cleanSpaces(brand[0]) || cleanSpaces(modelName);
    var aliases = Array.isArray(brand[1]) ? brand[1] : [];
    var name = cleanSpaces(modelName);
    if (!name) return brandZh;
    var lower = name.toLowerCase();
    if (brandZh && lower.indexOf(brandZh.toLowerCase()) === 0) return name;
    for (var s = 0; s < SUB_BRAND_ZH.length; s++) {
      var sub = SUB_BRAND_ZH[s];
      if (lower.indexOf(sub[0]) !== 0) continue;
      var subRest = name.slice(sub[0].length);
      if (subRest && !/^[\s\-_.]/.test(subRest)) continue;
      return joinBrandName(sub[1], subRest.replace(/^[\s\-_.]+/, ''));
    }
    for (var i = 0; i < aliases.length; i++) {
      var alias = aliases[i];
      if (!alias || alias.length < 2) continue;
      if (lower.indexOf(alias) !== 0) continue;
      var rest = name.slice(alias.length);
      if (rest && !/^[\s\-_.+)]/.test(rest)) continue;
      var tail = rest.replace(/^[\s\-_.+)]+/, '');
      return joinBrandName(brandZh, tail || name.slice(alias.length));
    }
    return joinBrandName(brandZh, name);
  }

  function deviceAt(db, index) {
    if (!db || !Number.isInteger(index) || !db.devices[index] || !db.brands) return null;
    var device = db.devices[index];
    if (!Array.isArray(device)) return null;
    var brand = db.brands[device[0]] || ['未知品牌', []];
    var name = cleanSpaces(device[1]);
    if (!name) return null;
    return {
      brand: brand[0],
      brandAliases: brand[1] || [],
      modelName: name,
      displayName: formatDisplayName(brand, name)
    };
  }

  function lookup(db, code) {
    if (!db || !db.codes) return null;
    var key = normalizeCode(code);
    if (!key || !Object.prototype.hasOwnProperty.call(db.codes, key)) return null;
    var value = db.codes[key];
    var list = Array.isArray(value) ? value : [value];
    var devices = [];
    for (var i = 0; i < list.length; i++) {
      var device = deviceAt(db, list[i]);
      if (device) devices.push(device);
    }
    if (!devices.length) return null;
    return { key: key, devices: devices, ambiguous: devices.length > 1 };
  }

  async function resolve(options) {
    var opts = options || {};
    var facts = opts.facts || {};
    var ua = navigator.userAgent || '';
    var device = classifyDevice(ua, facts);
    var result = {
      mobile: device.mobile,
      kind: device.kind,
      kindLabel: device.label,
      ios: device.ios,
      identified: false,
      code: '',
      candidateSource: '',
      brand: '',
      modelName: '',
      displayName: '',
      alternatives: [],
      ambiguous: false,
      db: null,
      dbError: '',
      reason: ''
    };

    if (!device.mobile) {
      result.reason = '当前设备未被识别为手机/平板。';
      return result;
    }

    var candidates = extractCandidates(ua, facts.model);
    if (!candidates.length) {
      result.reason = device.ios
        ? 'iOS / iPadOS 的 User-Agent 不包含硬件型号（例如 iPhone14,2），因此无法从 UA 映射到市场名称。'
        : 'UA 中没有可识别的 Android 设备型号代码；部分浏览器会启用 UA 精简。';
      result.brand = device.ios ? '苹果' : guessBrand(ua);
      if (device.ios) result.displayName = 'iPhone / iPad（型号未暴露）';
      return result;
    }

    if (device.ios) {
      result.reason = 'iOS / iPadOS 不通过 User-Agent 暴露硬件型号，无法映射到具体市场名称。';
      result.brand = '苹果';
      result.displayName = 'iPhone / iPad（型号未暴露）';
      return result;
    }

    var db = await loadDb(opts.timeout || DB_TIMEOUT);
    if (!db) {
      result.code = candidates[0].value;
      result.candidateSource = candidates[0].source;
      result.brand = guessBrand(ua);
      result.displayName = candidates[0].value;
      result.dbError = '设备型号库未能加载或已超时；以下仅为 UA 原始型号。';
      result.reason = result.dbError;
      return result;
    }
    result.db = db.meta || null;

    for (var i = 0; i < candidates.length; i++) {
      var hit = lookup(db, candidates[i].value);
      if (!hit) continue;
      var first = hit.devices[0];
      result.identified = true;
      result.code = candidates[i].value;
      result.candidateSource = candidates[i].source;
      result.brand = first.brand;
      result.modelName = first.modelName;
      result.displayName = first.displayName;
      result.alternatives = hit.devices.slice(1, 5).map(function (d) { return d.displayName; });
      result.ambiguous = hit.ambiguous;
      result.reason = hit.ambiguous
        ? '该型号代码在库中对应多个设备，已显示首个候选；请结合品牌信息判断。'
        : '';
      return result;
    }

    // 库中没有命中：保留 UA 型号原文，并给出品牌猜测。
    result.code = candidates[0].value;
    result.candidateSource = candidates[0].source;
    result.brand = guessBrand(ua);
    result.displayName = candidates[0].value;
    result.reason = '型号代码不在当前设备库中（或浏览器提供了非标准型号），已显示 UA 原始型号。';
    return result;
  }

  function getDb() {
    return dbState.loaded || window.DJT_DEVICE_DB || null;
  }

  DJT.deviceModel = {
    resolve: resolve,
    loadDb: loadDb,
    classifyDevice: classifyDevice,
    extractCandidates: extractCandidates,
    normalizeCode: normalizeCode,
    lookup: lookup,
    formatDisplayName: formatDisplayName,
    guessBrand: guessBrand,
    getDb: getDb
  };
})();
