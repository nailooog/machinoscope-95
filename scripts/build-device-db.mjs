#!/usr/bin/env node
/*
 * 读机术 · 设备型号库构建器
 * ------------------------------------------------------------------
 * 输入：data/devices.json（@devicefarmer/stf-device-db 上游原始映射表）
 *       data/devices.meta.json（上游版本/来源/许可信息）
 * 输出：js/data/device-db.js（浏览器可直接加载的紧凑索引）
 *
 * 该脚本只做数据变换，不发起网络请求；网络同步由
 * scripts/sync-device-db.mjs 在 GitHub Actions 中完成。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_RAW = path.join(ROOT, 'data', 'devices.json');
const DEFAULT_META = path.join(ROOT, 'data', 'devices.meta.json');
const DEFAULT_OUT = path.join(ROOT, 'js', 'data', 'device-db.js');

// 常见品牌中文名。未命中的品牌保留上游原始名称。
const BRAND_ZH = {
  'huawei': '华为',
  'huawei device': '华为',
  'huawei technologies': '华为',
  'honor': '荣耀',
  'honor device': '荣耀',
  'xiaomi': '小米',
  'xiaomi communications': '小米',
  'beijing xiaomi': '小米',
  'redmi': '红米',
  'poco': 'POCO',
  'blackshark': '黑鲨',
  'black shark': '黑鲨',
  'samsung': '三星',
  'samsung electronics': '三星',
  'lge': 'LG',
  'lg': 'LG',
  'lg electronics': 'LG',
  'oppo': 'OPPO',
  'oppo mobile': 'OPPO',
  'vivo': 'vivo',
  'vivo mobile': 'vivo',
  'iqoo': 'iQOO',
  'oneplus': '一加',
  'one plus': '一加',
  'realme': '真我',
  'zte': '中兴',
  'nubia': '努比亚',
  'redmagic': '红魔',
  'red magic': '红魔',
  'lenovo': '联想',
  'motorola': '摩托罗拉',
  'motorola mobility': '摩托罗拉',
  'alcatel': '阿尔卡特',
  'alcatel mobile': '阿尔卡特',
  'tct': 'TCL',
  'tct (alcatel)': '阿尔卡特',
  'tct mobile': 'TCL',
  'tcl': 'TCL',
  'tcl communication': 'TCL',
  'nokia': '诺基亚',
  'hmd': '诺基亚',
  'hmd global': '诺基亚',
  'sony': '索尼',
  'sony mobile': '索尼',
  'sony ericsson': '索尼爱立信',
  'sony corporation': '索尼',
  'asus': '华硕',
  'asustek': '华硕',
  'acer': '宏碁',
  'htc': 'HTC',
  'google': '谷歌',
  'google llc': '谷歌',
  'apple': '苹果',
  'blackberry': '黑莓',
  'sharp': '夏普',
  'sharp corporation': '夏普',
  'panasonic': '松下',
  'panasonic mobile': '松下',
  'toshiba': '东芝',
  'fujitsu': '富士通',
  'fujitsu mobile': '富士通',
  'kyocera': '京瓷',
  'nec': 'NEC',
  'casio': '卡西欧',
  'philips': '飞利浦',
  'haier': '海尔',
  'hisense': '海信',
  'hisense electric': '海信',
  'konka': '康佳',
  'skyworth': '创维',
  'changhong': '长虹',
  'meizu': '魅族',
  'meizu technology': '魅族',
  'smartisan': '锤子',
  'gionee': '金立',
  'coolpad': '酷派',
  'coolpad group': '酷派',
  'leeco': '乐视',
  'letv': '乐视',
  'meitu': '美图',
  'tecno': '传音',
  'infinix': 'Infinix',
  'itel': 'itel',
  'wiko': 'Wiko',
  'archos': '爱可视',
  'blu': 'BLU',
  'micromax': 'Micromax',
  'lava': 'Lava',
  'lava international': 'Lava',
  'nothing': 'Nothing',
  'nothing technology': 'Nothing',
  'fairphone': 'Fairphone',
  'cat': 'CAT',
  'energizer': '劲量',
  'prestigio': 'Prestigio',
  'teclast': '台电',
  'chuwi': '驰为',
  'jumper': '中柏',
  'cube': '酷比魔方',
  'onda': '昂达',
  'pipo': '品铂',
  'ramos': '蓝魔',
  'doogee': '道格',
  'ulefone': 'Ulefone',
  'oukitel': '欧奇',
  'cubot': 'Cubot',
  'umidigi': 'UMIDIGI',
  'blackview': 'Blackview',
  'agm': 'AGM',
  '360': '360',
  'zuk': 'ZUK',
  'sky devices': 'Sky',
  'amazon': '亚马逊',
  'onn': 'onn',
  'walmart': '沃尔玛',
  'vodafone': 'Vodafone',
  'orange': 'Orange',
  't-mobile': 'T-Mobile',
  'verizon': 'Verizon',
  'at&t': 'AT&T',
  'sprint': 'Sprint',
  'boost mobile': 'Boost Mobile',
  'cricket': 'Cricket',
  'metropcs': 'MetroPCS',
  'straight talk': 'Straight Talk',
  'tracfone': 'TracFone',
  'microsoft': '微软',
  'nvidia': '英伟达',
  'razer': '雷蛇',
  'essential': 'Essential',
  'vertu': '纬图',
  'fly': 'Fly',
  'explay': 'Explay',
  'texet': 'teXet',
  'digma': 'Digma',
  'irbis': 'Irbis',
  'dns': 'DNS',
  'megafon': 'MegaFon',
  'mts': 'MTS',
  'beeline': 'Beeline',
  'highscreen': 'Highscreen',
  'dexp': 'DEXP',
  'bq': 'BQ',
  'bqru': 'BQ',
  'allview': 'Allview',
  'logicom': 'Logicom',
  'cherry mobile': 'Cherry Mobile',
  'walton': 'Walton',
  'hyundai': '现代',
  'bmobile': 'BMobile',
  'advance': 'Advance',
  'advan': 'Advan',
  'evercoss': 'Evercoss',
  'polytron': 'Polytron',
  'smartfren': 'Smartfren',
  'axioo': 'Axioo',
  'mito': 'Mito',
  'oppo electronics': 'OPPO',
  'oneplus technology': '一加',
  'vsmart': 'Vsmart',
  'vinSmart': 'Vsmart',
  'itel mobile': 'itel',
  'infinix mobility': 'Infinix',
  'tecno mobile': '传音',
  'f150': 'F150',
  'gionee communication': '金立',
  'koobee': '酷比',
  'doov': '朵唯',
  'disney': 'Disney',
  'karbonn': 'Karbonn',
  'spice': 'Spice',
  'intel': '英特尔',
  'qualcomm': '高通',
  'mediatek': '联发科',
  'unisoc': '紫光展锐',
  'spreadtrum': '展讯'
};

const CORPORATE_WORDS = new Set([
  'inc', 'ltd', 'llc', 'corp', 'corporation', 'company', 'co', 'gmbh', 'ag',
  'electronics', 'electronic', 'communications', 'communication', 'mobile',
  'technology', 'technologies', 'group', 'international', 'holdings', 'holding',
  'device', 'devices', 'limited', 'plc'
]);

function cleanSpaces(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function stripParenthetical(value) {
  return cleanSpaces(String(value || '').replace(/\s*\([^)]*\)\s*/g, ' '));
}

function translateBrand(raw) {
  const original = cleanSpaces(raw) || '未知品牌';
  if (/[\u3400-\u9fff]/.test(original)) return original;
  const lower = original.toLowerCase();
  if (BRAND_ZH[lower]) return BRAND_ZH[lower];

  const core = stripParenthetical(lower)
    .split(' ')
    .filter((token) => token && !CORPORATE_WORDS.has(token))
    .join(' ');
  if (BRAND_ZH[core]) return BRAND_ZH[core];

  // 按词匹配：选择匹配到的最长品牌词，避免 "TCT (Alcatel)" 落到 TCT。
  let best = '';
  let bestZh = '';
  Object.keys(BRAND_ZH).forEach((key) => {
    if (key.length < best.length) return;
    const pattern = new RegExp('(^|[^a-z0-9])' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])', 'i');
    if (pattern.test(lower) && key.length > best.length) {
      best = key;
      bestZh = BRAND_ZH[key];
    }
  });
  if (bestZh) return bestZh;

  // 去掉常见公司后缀后仍未知，保留原始品牌。
  return stripParenthetical(original) || original;
}

function brandAliases(raw) {
  const original = cleanSpaces(raw).toLowerCase();
  const aliases = [];
  const add = (value) => {
    const v = cleanSpaces(value).toLowerCase();
    if (v && v.length >= 2 && !aliases.includes(v)) aliases.push(v);
  };
  add(original);
  add(stripParenthetical(original));
  // 括号里的品牌别名，例如 TCT (Alcatel) → alcatel
  const parenthetical = String(raw || '').match(/\(([^)]+)\)/g) || [];
  parenthetical.forEach((part) => add(part.replace(/[()]/g, ' ')));
  const core = stripParenthetical(original)
    .split(' ')
    .filter((token) => token && !CORPORATE_WORDS.has(token))
    .join(' ');
  add(core);
  add(core.split(' ')[0]);
  // 中文品牌本身也参与去重判断；优先长别名
  return aliases.sort((a, b) => b.length - a.length).slice(0, 8);
}

export function normalizeModelCode(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function buildDeviceDb(raw, meta) {
  if (!raw || typeof raw !== 'object' || !raw.models || typeof raw.models !== 'object') {
    throw new Error('devices.json 结构异常：缺少 models 对象');
  }
  const models = raw.models;
  const brands = [];
  const brandIndexByRaw = new Map();
  const devices = [];
  const deviceIndexByKey = new Map();
  const codes = Object.create(null);
  const ambiguous = [];

  function getBrandInfo(rawBrand) {
    const key = cleanSpaces(rawBrand) || '未知品牌';
    if (brandIndexByRaw.has(key)) return brandIndexByRaw.get(key);
    const index = brands.length;
    const zh = translateBrand(key);
    const aliases = brandAliases(key);
    // 英文品牌名本身也用于避免重复前缀
    if (!/[\u3400-\u9fff]/.test(zh) && !aliases.includes(zh.toLowerCase())) {
      aliases.push(zh.toLowerCase());
      aliases.sort((a, b) => b.length - a.length);
    }
    brands.push([zh, aliases.slice(0, 8)]);
    brandIndexByRaw.set(key, index);
    return index;
  }

  function getDeviceIndex(brandRaw, modelName) {
    const name = cleanSpaces(modelName);
    const dedupe = brandRaw + '\u001f' + name;
    if (deviceIndexByKey.has(dedupe)) return deviceIndexByKey.get(dedupe);
    const brandIndex = getBrandInfo(brandRaw);
    const index = devices.length;
    devices.push([brandIndex, name]);
    deviceIndexByKey.set(dedupe, index);
    return index;
  }

  Object.keys(models).forEach((code) => {
    if (/^\d+$/.test(code)) return; // STF 数字 ID 不是手机型号
    const entry = models[code];
    if (!entry || !entry.m) return;
    const normalized = normalizeModelCode(code);
    if (normalized.length < 2) return;
    const deviceIndex = getDeviceIndex(entry.b || '', entry.m);
    if (!(normalized in codes)) {
      codes[normalized] = deviceIndex;
    } else {
      const existing = codes[normalized];
      const list = Array.isArray(existing) ? existing : [existing];
      if (!list.includes(deviceIndex)) {
        list.push(deviceIndex);
        codes[normalized] = list;
        const names = list.map((idx) => {
          const d = devices[idx];
          return brands[d[0]][0] + ' ' + d[1];
        });
        if (ambiguous.length < 12) ambiguous.push({ code: normalized, candidates: names.slice(0, 6) });
      }
    }
  });

  // 保守处理：仅保留可索引、非空、主版本合理的模型代码。
  let valueCount = 0;
  let ambiguousCount = 0;
  Object.keys(codes).forEach((key) => {
    const value = codes[key];
    if (Array.isArray(value)) {
      const unique = [...new Set(value)].filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < devices.length);
      if (!unique.length) {
        delete codes[key];
        return;
      }
      ambiguousCount++;
      codes[key] = unique.length === 1 ? unique[0] : unique;
      valueCount++;
    } else if (Number.isInteger(value) && value >= 0 && value < devices.length) {
      valueCount++;
    } else {
      delete codes[key];
    }
  });

  const upstreamVersion = meta && meta.version ? String(meta.version) : 'unknown';
  const publishedAt = meta && meta.publishedAt ? String(meta.publishedAt) : '';
  const metaOut = {
    source: '@devicefarmer/stf-device-db',
    sourceUrl: 'https://github.com/DeviceFarmer/stf-device-db',
    version: upstreamVersion,
    publishedAt,
    license: 'CC-BY-SA-4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    upstreamRawCount: Object.keys(models).length,
    codeCount: Object.keys(codes).length,
    deviceCount: devices.length,
    brandCount: brands.length,
    ambiguousCodeCount: ambiguousCount,
    builtFrom: 'data/devices.json',
    note: '由构建脚本自动生成；型号-市场名映射来自上游数据库，可能存在变体/别名与个别错误。'
  };

  return { meta: metaOut, brands, devices, codes, ambiguous };
}

export function renderDeviceDbJs(db) {
  const json = JSON.stringify({ meta: db.meta, brands: db.brands, devices: db.devices, codes: db.codes });
  return '/* 读机术设备型号库 · 自动生成，请勿手工修改。\n' +
    ' * 数据来源：@devicefarmer/stf-device-db（CC-BY-SA-4.0），由 scripts/build-device-db.mjs 生成。\n' +
    ' * 上游/许可说明见 data/devices.NOTICE 与 data/devices.LICENSE。\n' +
    ' * 品牌与型号名称是各自权利人的商标，仅用于识别设备。\n' +
    ' */\n' +
    'window.DJT_DEVICE_DB = ' + json + ';\n';
}

export function readInputs(options = {}) {
  const rawPath = options.rawPath || DEFAULT_RAW;
  const metaPath = options.metaPath || DEFAULT_META;
  if (!fs.existsSync(rawPath)) throw new Error('缺少 ' + path.relative(ROOT, rawPath) + '，请先运行同步脚本');
  const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
  const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
  return { raw, meta, rawPath, metaPath };
}

function atomicWrite(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = filePath + '.tmp-' + process.pid;
  fs.writeFileSync(temp, content);
  fs.renameSync(temp, filePath);
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  let outPath = DEFAULT_OUT;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) outPath = path.resolve(args[++i]);
    if (args[i] === '--raw' && args[i + 1]) {
      const rawPath = path.resolve(args[++i]);
      void rawPath;
    }
  }
  const { raw, meta } = readInputs();
  const db = buildDeviceDb(raw, meta);
  const content = renderDeviceDbJs(db);
  if (check) {
    const current = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
    if (current !== content) {
      console.error('[device-db] 生成文件与当前文件不一致：' + path.relative(ROOT, outPath));
      process.exit(1);
    }
    console.log('[device-db] OK：' + db.meta.codeCount + ' 个型号代码 / ' +
      db.meta.deviceCount + ' 台设备 / ' + db.meta.brandCount + ' 个品牌 / ' +
      db.meta.ambiguousCodeCount + ' 个歧义代码');
    return;
  }
  atomicWrite(outPath, content);
  console.log('[device-db] 已生成 ' + path.relative(ROOT, outPath) + '（' +
    (Buffer.byteLength(content) / 1024 / 1024).toFixed(2) + ' MiB，' +
    db.meta.codeCount + ' 个型号代码 / ' + db.meta.deviceCount + ' 台设备 / ' +
    db.meta.brandCount + ' 个品牌 / ' + db.meta.ambiguousCodeCount + ' 个歧义代码）');
  if (db.ambiguous.length) {
    console.log('[device-db] 歧义示例：');
    db.ambiguous.forEach((item) => console.log('  ' + item.code + ' → ' + item.candidates.join(' | ')));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
