/*
 * 读机术 · 公开浏览器漏洞关联库（版本级、非利用）
 * ------------------------------------------------------------------
 * 这是一个人工整理的小型“示例库”，只用于把浏览器版本与公开 CVE 的
 * 修复版本做静态关联，帮助发现明显过期的浏览器。它不是完整 CVE
 * 数据库，也不包含任何漏洞利用代码。
 *
 * 数据不是运行时从网络获取的；页面只读取这个本地文件。
 */
(function () {
  'use strict';

  window.DJT_BROWSER_ADVISORIES = {
    schema: 'dujishu/browser-advisories@1',
    snapshot: '2026-12-05',
    coverage: '人工整理的示例库：只收录部分有公开修复版本信息的高关注 CVE，不完整。参考来源包括 Chrome Releases、Mozilla Security Advisories、Apple Security Releases 与 NVD。',
    disclaimer: '0day 无法通过普通网页被动识别。本库只能做版本级 n-day 关联，不代表设备一定可利用，也不包含任何利用代码。',
    baselines: {
      chromium: {
        major: 148,
        label: 'Chromium 148',
        date: '2026-12-05',
        note: '构建环境参考快照，不等同于实时最新稳定版公告。用于标记明显落后的 Chrome/Edge 主版本。'
      },
      firefox: {
        major: 140,
        label: 'Firefox 140 ESR',
        date: '2026-12-05',
        note: '构建环境 ESR 参考，不保证在所有平台上都是最新版本。'
      },
      safari: null
    },
    families: {
      chromium: 'Chromium 系（Chrome / Edge / 其他 Chromium 浏览器）',
      firefox: 'Firefox',
      safari: 'Safari / WebKit'
    },
    advisories: [
      {
        id: 'CVE-2023-3079',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'V8 类型混淆',
        summary: 'Chromium V8 JavaScript 引擎中的类型混淆，已被观察到在野利用。',
        fixed: { major: 114, version: '114.0.5735.110' },
        fixedLabel: 'Chrome 114.0.5735.110',
        exploited: true
      },
      {
        id: 'CVE-2023-4863',
        family: 'chromium',
        severity: 'critical',
        cvss: '9.8',
        title: 'WebP 图像解码堆缓冲区溢出',
        summary: 'libwebp 的堆缓冲区溢出，可影响 Chromium 的图像解析；已被广泛利用。',
        fixed: { major: 116, version: '116.0.5845.187' },
        fixedLabel: 'Chrome 116.0.5845.187',
        exploited: true
      },
      {
        id: 'CVE-2023-6345',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'Skia 整数溢出',
        summary: 'Chromium Skia 图形库中的整数溢出，已被观察到在野利用。',
        fixed: { major: 119, version: '119.0.6045.199' },
        fixedLabel: 'Chrome 119.0.6045.199',
        exploited: true
      },
      {
        id: 'CVE-2024-0519',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'V8 越界内存访问',
        summary: 'Chromium V8 引擎中的越界内存访问，已被观察到在野利用。',
        fixed: { major: 120, version: '120.0.6099.224' },
        fixedLabel: 'Chrome 120.0.6099.224',
        exploited: true
      },
      {
        id: 'CVE-2024-2887',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'WebAssembly 类型混淆',
        summary: 'Chromium WebAssembly 中的类型混淆，曾作为 Pwn2Own 目标被公开演示。',
        fixed: { major: 123, version: '123.0.6312.86' },
        fixedLabel: 'Chrome 123.0.6312.86',
        exploited: false
      },
      {
        id: 'CVE-2024-5274',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'V8 类型混淆',
        summary: 'Chromium V8 类型混淆，已被观察到在野利用。',
        fixed: { major: 125, version: '125.0.6422.112' },
        fixedLabel: 'Chrome 125.0.6422.112',
        exploited: true
      },
      {
        id: 'CVE-2024-7971',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'V8 类型混淆',
        summary: 'Chromium V8 类型混淆，已被观察到在野利用。',
        fixed: { major: 128, version: '128.0.6613.137' },
        fixedLabel: 'Chrome 128.0.6613.137',
        exploited: true
      },
      {
        id: 'CVE-2025-2783',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'Mojo 沙箱逃逸',
        summary: 'Chromium Mojo 中的沙箱逃逸，曾被公开报告为在野利用链的一部分。',
        fixed: { major: 134, version: '134.0.6998.177' },
        fixedLabel: 'Chrome 134.0.6998.177',
        exploited: true
      },
      {
        id: 'CVE-2025-6554',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'V8 类型混淆',
        summary: 'Chromium V8 类型混淆，已被观察到在野利用。',
        fixed: { major: 138, version: '138.0.7204.157' },
        fixedLabel: 'Chrome 138.0.7204.157',
        exploited: true
      },
      {
        id: 'CVE-2025-10585',
        family: 'chromium',
        severity: 'high',
        cvss: '8.8',
        title: 'V8 类型混淆',
        summary: 'Chromium V8 类型混淆，公开报告称存在在野利用；修复版本以主版本阈值判断。',
        fixed: { major: 140, version: '140.0.7339.185' },
        fixedLabel: 'Chrome 140.0.7339.185',
        exploited: true,
        confidence: '中'
      },
      {
        id: 'CVE-2023-4863',
        family: 'firefox',
        severity: 'critical',
        cvss: '9.8',
        title: 'WebP 图像解码堆缓冲区溢出',
        summary: 'Firefox 内置 libwebp 图像解码堆缓冲区溢出；已在野利用。',
        fixed: { version: '117.0.1' },
        fixedLabel: 'Firefox 117.0.1',
        exploited: true
      },
      {
        id: 'CVE-2024-9680',
        family: 'firefox',
        severity: 'high',
        cvss: '9.8',
        title: '动画时间线释放后使用',
        summary: 'Firefox 动画时间线组件中的释放后使用，已被观察到在野利用。',
        fixed: { version: '131.0.2' },
        fixedLabel: 'Firefox 131.0.2',
        exploited: true
      },
      {
        id: 'CVE-2023-4863',
        family: 'safari',
        severity: 'critical',
        cvss: '9.8',
        title: 'WebP 图像解码堆缓冲区溢出',
        summary: 'Safari / WebKit 图像解码链路中的 WebP 堆溢出；已在野利用。',
        fixed: { version: '16.6.1' },
        fixedLabel: 'Safari 16.6.1',
        exploited: true
      },
      {
        id: 'CVE-2024-23222',
        family: 'safari',
        severity: 'high',
        cvss: '8.8',
        title: 'WebKit 类型混淆',
        summary: 'Safari WebKit 类型混淆，已被观察到在野利用。',
        fixed: { version: '17.3' },
        fixedLabel: 'Safari 17.3',
        exploited: true
      },
      {
        id: 'CVE-2024-44308',
        family: 'safari',
        severity: 'high',
        cvss: '8.8',
        title: 'JavaScriptCore 内存破坏',
        summary: 'Safari JavaScriptCore 内存破坏问题，已被观察到在野利用。',
        fixed: { version: '18.1.1' },
        fixedLabel: 'Safari 18.1.1',
        exploited: true
      },
      {
        id: 'CVE-2025-24201',
        family: 'safari',
        severity: 'high',
        cvss: '8.8',
        title: 'WebKit 越界写',
        summary: 'Safari WebKit 越界写问题，公开信息称存在在野利用。',
        fixed: { version: '18.3.1' },
        fixedLabel: 'Safari 18.3.1',
        exploited: true
      }
    ]
  };
})();
