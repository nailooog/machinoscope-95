#!/usr/bin/env node
/*
 * 读机术 · 设备型号库同步器（由 GitHub Actions 每日调用）
 * ------------------------------------------------------------------
 * 从 npm registry 获取 @devicefarmer/stf-device-db 最新版本，提取：
 *   dist/devices.json  → data/devices.json
 *   dist/LICENSE       → data/devices.LICENSE
 *   NOTICE             → data/devices.NOTICE
 * 然后调用 scripts/build-device-db.mjs 生成 js/data/device-db.js。
 *
 * 这是构建/维护脚本，不会被网页加载。网页运行时只使用本地生成的数据，
 * 不会在浏览器里发起任何同步请求。
 *
 * 用法：
 *   node scripts/sync-device-db.mjs            # 下载并写入
 *   node scripts/sync-device-db.mjs --dry-run  # 只检查，不写文件
 *   node scripts/sync-device-db.mjs --force    # 即使版本未变也重新生成
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildDeviceDb, renderDeviceDbJs, readInputs } from './build-device-db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGE = '@devicefarmer/stf-device-db';
const REGISTRY_URL = 'https://registry.npmjs.org/@devicefarmer%2Fstf-device-db';
const LATEST_URL = REGISTRY_URL + '/latest';
const RAW_PATH = path.join(ROOT, 'data', 'devices.json');
const META_PATH = path.join(ROOT, 'data', 'devices.meta.json');
const OUT_PATH = path.join(ROOT, 'js', 'data', 'device-db.js');
const LICENSE_PATH = path.join(ROOT, 'data', 'devices.LICENSE');
const NOTICE_PATH = path.join(ROOT, 'data', 'devices.NOTICE');

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const FORCE = args.has('--force');

function log(message) {
  console.log('[sync-device-db] ' + message);
}

function atomicWrite(filePath, buffer) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = filePath + '.tmp-' + process.pid;
  fs.writeFileSync(temp, buffer);
  fs.renameSync(temp, filePath);
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sha512Integrity(buffer) {
  return 'sha512-' + crypto.createHash('sha512').update(buffer).digest('base64');
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'dujishu-device-db-sync/1.0', accept: 'application/json' }
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + '：' + url);
  return response.json();
}

async function fetchBuffer(url, limitBytes) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'dujishu-device-db-sync/1.0', accept: 'application/octet-stream' }
  });
  if (!response.ok) throw new Error('HTTP ' + response.status + '：' + url);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (limitBytes && buffer.length > limitBytes) {
    throw new Error('下载文件超过大小上限：' + buffer.length + ' 字节');
  }
  return buffer;
}

function readTarString(header, offset, length) {
  let end = offset + length;
  for (let i = offset; i < offset + length; i++) {
    if (header[i] === 0) { end = i; break; }
  }
  return header.subarray(offset, end).toString('utf8').trim();
}

function extractTar(buffer) {
  const entries = new Map();
  let offset = 0;
  let zeroBlocks = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < header.length; i++) {
      if (header[i] !== 0) { allZero = false; break; }
    }
    if (allZero) {
      zeroBlocks++;
      offset += 512;
      if (zeroBlocks >= 2) break;
      continue;
    }
    zeroBlocks = 0;
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fullName = prefix ? prefix + '/' + name : name;
    const sizeRaw = readTarString(header, 124, 12);
    const size = parseInt(sizeRaw || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    offset += 512;
    if (!Number.isFinite(size) || size < 0) throw new Error('tar 条目大小异常：' + fullName);
    const dataStart = offset;
    const dataEnd = dataStart + size;
    if (type === '0' || type === '\u0000' || type === '7') {
      if (dataEnd <= buffer.length) entries.set(fullName, buffer.subarray(dataStart, dataEnd));
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function findEntry(entries, wanted) {
  for (const [name, data] of entries) {
    if (name === wanted || name.endsWith('/' + wanted.split('/').pop())) return data;
  }
  return null;
}

function readExistingMeta() {
  try {
    return JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  const existingMeta = readExistingMeta();
  log('读取 npm registry 元数据：' + LATEST_URL);
  const latest = await fetchJson(LATEST_URL);
  const version = String(latest.version || '');
  if (!version || !latest.dist || !latest.dist.tarball || !latest.dist.integrity) {
    throw new Error('registry 返回的 latest 元数据缺少 version/dist.tarball/dist.integrity');
  }
  const tarball = String(latest.dist.tarball);
  const integrity = String(latest.dist.integrity);
  log('latest = ' + version + '（' + tarball + '）');

  // 用版本发布时间作为数据快照时间，保证重复运行生成结果稳定。
  let publishedAt = '';
  try {
    const registry = await fetchJson(REGISTRY_URL);
    publishedAt = registry.time && registry.time[version] ? String(registry.time[version]) : '';
  } catch (error) {
    log('提示：无法获取发布时间（' + error.message + '），继续使用空值。');
  }

  if (!FORCE && existingMeta &&
      existingMeta.version === version &&
      existingMeta.integrity === integrity &&
      fs.existsSync(RAW_PATH) &&
      fs.existsSync(OUT_PATH) &&
      sha256(fs.readFileSync(RAW_PATH)) === existingMeta.rawSha256) {
    log('上游版本未变化（' + version + '），无需同步。');
    if (!DRY_RUN) {
      // 如果生成器自身有升级，仍然确保生成文件与当前脚本一致。
      const { raw, meta } = readInputs({ rawPath: RAW_PATH, metaPath: META_PATH });
      const content = renderDeviceDbJs(buildDeviceDb(raw, meta));
      const current = fs.readFileSync(OUT_PATH, 'utf8');
      if (content !== current) {
        log('检测到构建器变化，重新生成 ' + path.relative(ROOT, OUT_PATH));
        atomicWrite(OUT_PATH, content);
      }
    }
    return;
  }

  log('下载 tarball（' + tarball + '）…');
  const gz = await fetchBuffer(tarball, 30 * 1024 * 1024);
  const actualIntegrity = sha512Integrity(gz);
  if (actualIntegrity !== integrity) {
    throw new Error('tarball 完整性校验失败：期望 ' + integrity + '，实际 ' + actualIntegrity);
  }
  log('tarball 完整性校验通过。');

  const tar = zlib.gunzipSync(gz);
  const entries = extractTar(tar);
  const rawData = findEntry(entries, 'package/dist/devices.json');
  const licenseData = findEntry(entries, 'package/dist/LICENSE');
  const noticeData = findEntry(entries, 'package/NOTICE');
  if (!rawData) throw new Error('tarball 中找不到 package/dist/devices.json');
  if (!licenseData || !noticeData) throw new Error('tarball 中找不到许可证或 NOTICE');

  let parsed;
  try {
    parsed = JSON.parse(rawData.toString('utf8'));
  } catch (error) {
    throw new Error('devices.json 不是合法 JSON：' + error.message);
  }
  if (!parsed.models || typeof parsed.models !== 'object' || Object.keys(parsed.models).length < 1000) {
    throw new Error('devices.json 结构异常或设备数量过少');
  }
  log('上游解析成功：' + Object.keys(parsed.models).length + ' 个型号条目。');

  const meta = {
    package: PACKAGE,
    version,
    publishedAt,
    integrity,
    shasum: latest.dist.shasum || '',
    tarball,
    source: 'https://github.com/DeviceFarmer/stf-device-db',
    license: 'CC-BY-SA-4.0',
    dataFile: 'dist/devices.json',
    rawSha256: sha256(rawData),
    rawBytes: rawData.length
  };

  const db = buildDeviceDb(parsed, meta);
  const output = renderDeviceDbJs(db);
  const metaText = JSON.stringify(meta, null, 2) + '\n';

  log('准备更新：' + db.meta.codeCount + ' 个型号代码 / ' +
    db.meta.deviceCount + ' 台设备 / ' + db.meta.brandCount + ' 个品牌。');
  log('原始数据 ' + (rawData.length / 1024 / 1024).toFixed(2) + ' MiB → 浏览器索引 ' +
    (Buffer.byteLength(output) / 1024 / 1024).toFixed(2) + ' MiB。');

  if (DRY_RUN) {
    log('--dry-run：未写入任何文件。');
    return;
  }

  atomicWrite(RAW_PATH, rawData);
  atomicWrite(LICENSE_PATH, licenseData);
  atomicWrite(NOTICE_PATH, noticeData);
  atomicWrite(META_PATH, metaText);
  atomicWrite(OUT_PATH, output);
  log('已写入 data/devices.json、数据许可证、元数据与 ' + path.relative(ROOT, OUT_PATH));
}

main().catch((error) => {
  console.error('[sync-device-db] 失败：' + (error && error.stack ? error.stack : error));
  process.exit(1);
});
