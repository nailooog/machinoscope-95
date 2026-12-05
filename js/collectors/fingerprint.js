/*
 * 读机术 · 指纹采集
 * ------------------------------------------------------------------
 * 被动读取本机的渲染 / 音频 / 引擎特征并生成散列：
 *   - Canvas 2D：像素、PNG dataURL、文本宽度，以及两次独立渲染一致性
 *   - WebGL：时间无关着色器的渲染像素，以及同/新上下文一致性
 *   - 离线音频：OfflineAudioContext 处理链的浮点采样（不发声、不需要麦克风）
 *   - Math：固定输入下数学函数的末位差异
 *   - ClientRects：临时隐藏元素的排版 / 亚像素尺寸
 *
 * 全部在本机完成：无网络请求、无权限申请、不写存储、不播放声音、不修改
 * 全局对象或全局样式。所有临时 Canvas / DOM / GL 上下文用完即释放。
 */

(function () {
  'use strict';

  var U = DJT.util;

  var CANVAS_W = 480;
  var CANVAS_H = 160;
  var WEBGL_W = 256;
  var WEBGL_H = 128;
  var HASH_TIMEOUT = 2500;
  var AUDIO_TIMEOUT = 3000;
  var HASH_TIMEOUT_SENTINEL = '__djt_hash_timeout__';

  // -----------------------------------------------------------------
  // 小工具
  // -----------------------------------------------------------------
  function makeCanvas(w, h) {
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  function releaseCanvas(canvas) {
    try {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    } catch (e) { /* ignore */ }
  }

  function round(value, digits) {
    var n = Number(value);
    if (!isFinite(n)) return null;
    var p = Math.pow(10, digits === undefined ? 3 : digits);
    return Math.round(n * p) / p;
  }

  function shortHash(hash, length) {
    if (!hash) return '不可用';
    return String(hash).slice(0, length || 16);
  }

  // 所有散列计算都套 U.withTimeout；超时才退化为 FNV 短散列
  async function hashText(text, timeoutMs) {
    var s = String(text == null ? '' : text);
    var result = await U.withTimeout(
      U.sha256Hex(s),
      timeoutMs || HASH_TIMEOUT,
      HASH_TIMEOUT_SENTINEL
    );
    if (result === HASH_TIMEOUT_SENTINEL) return U.fnv1a(s);
    return result;
  }

  function isImageDataUrl(url) {
    return typeof url === 'string' &&
      /^data:image\/(png|jpeg)/.test(url) &&
      url.length > 64;
  }

  function bytesToHex(bytes) {
    var table = '0123456789abcdef';
    var parts = [];
    var chunk = '';
    for (var i = 0; i < bytes.length; i++) {
      chunk += table[(bytes[i] >> 4) & 15] + table[bytes[i] & 15];
      if (chunk.length >= 8192) {
        parts.push(chunk);
        chunk = '';
      }
    }
    if (chunk) parts.push(chunk);
    return parts.join('');
  }

  function sampleImageRgbHex(imageData, stride) {
    var data = imageData.data;
    var step = 4 * (stride || 1);
    var table = '0123456789abcdef';
    var parts = [];
    var chunk = '';
    for (var i = 0; i < data.length; i += step) {
      chunk += table[(data[i] >> 4) & 15] + table[data[i] & 15] +
        table[(data[i + 1] >> 4) & 15] + table[data[i + 1] & 15] +
        table[(data[i + 2] >> 4) & 15] + table[data[i + 2] & 15];
      if (chunk.length >= 8192) {
        parts.push(chunk);
        chunk = '';
      }
    }
    if (chunk) parts.push(chunk);
    return parts.join('');
  }

  function opaqueRatio(imageData, stride) {
    var data = imageData.data;
    var step = 4 * (stride || 1);
    var total = 0;
    var opaque = 0;
    for (var i = 0; i < data.length; i += step) {
      total++;
      if (data[i + 3] > 250) opaque++;
    }
    return total ? round(opaque / total, 3) : 0;
  }

  // -----------------------------------------------------------------
  // Canvas 2D
  // -----------------------------------------------------------------
  function drawCanvasScene(g) {
    var w = CANVAS_W;
    var h = CANVAS_H;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.shadowBlur = 0;
    g.shadowColor = 'rgba(0,0,0,0)';
    g.lineCap = 'butt';
    g.lineJoin = 'miter';

    var bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#070d1a');
    bg.addColorStop(0.55, '#0d2233');
    bg.addColorStop(1, '#0a1826');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    var glow = g.createRadialGradient(w * 0.83, h * 0.2, 2, w * 0.83, h * 0.2, 150);
    glow.addColorStop(0, 'rgba(56,189,248,0.5)');
    glow.addColorStop(1, 'rgba(56,189,248,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);

    // 圆弧
    g.lineWidth = 2.3;
    g.strokeStyle = 'rgba(94,234,212,0.8)';
    g.beginPath();
    g.arc(w * 0.25, h * 0.52, 45, 0.35, 3.55);
    g.stroke();

    g.lineWidth = 1.15;
    g.strokeStyle = 'rgba(251,191,36,0.55)';
    g.beginPath();
    g.arc(w * 0.25, h * 0.52, 59.5, 1.05, 4.85);
    g.stroke();

    // 贝塞尔曲线
    g.beginPath();
    g.moveTo(3, h * 0.87);
    g.bezierCurveTo(w * 0.26, h * 0.53, w * 0.5, h * 0.99, w * 0.79, h * 0.44);
    g.strokeStyle = 'rgba(167,139,250,0.75)';
    g.lineWidth = 2.9;
    g.stroke();

    // multiply 混合模式
    g.globalCompositeOperation = 'multiply';
    var mix = g.createLinearGradient(w * 0.56, 0, w * 0.94, 0);
    mix.addColorStop(0, 'rgba(56,189,248,0.95)');
    mix.addColorStop(1, 'rgba(250,204,21,0.9)');
    g.fillStyle = mix;
    g.beginPath();
    g.arc(w * 0.735, h * 0.45, 33.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(244,114,182,0.85)';
    g.beginPath();
    g.arc(w * 0.795, h * 0.51, 25.5, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';

    // screen 混合模式（部分浏览器/驱动可能不支持，差异本身也进入指纹）
    g.globalCompositeOperation = 'screen';
    g.globalAlpha = 0.85;
    g.fillStyle = 'rgba(45,212,191,0.3)';
    g.beginPath();
    g.arc(w * 0.3, h * 0.22, 38, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 0.8;
    g.fillStyle = 'rgba(147,197,253,0.5)';
    g.fillRect(w * 0.16, h * 0.12, 86.6, 22.4);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    // 旋转 + 圆角矩形
    g.save();
    g.translate(w * 0.62, h * 0.25);
    g.rotate(-0.145);
    g.fillStyle = 'rgba(255,255,255,0.07)';
    if (typeof g.roundRect === 'function') {
      g.beginPath();
      g.roundRect(-69.5, -15.5, 139, 31, 6.5);
      g.fill();
    } else {
      g.fillRect(-69.5, -15.5, 139, 31);
    }
    g.restore();

    // 带阴影的标题
    g.shadowColor = 'rgba(56,189,248,0.8)';
    g.shadowBlur = 7;
    g.fillStyle = '#eaf6ff';
    g.font = '600 22px "Times New Roman", Georgia, serif';
    g.fillText('Canvas 2D · 指纹', 21.5, 37.5);
    g.shadowBlur = 0;

    g.fillStyle = '#7dd3fc';
    g.font = 'bold 14.5px Consolas, "Courier New", monospace';
    g.fillText('RGBA pixel hash / 亚像素 0.37', 21, 60.5);

    // 亚像素坐标矩形
    g.fillStyle = 'rgba(94,234,212,0.9)';
    g.fillRect(w * 0.37, h * 0.61, 61.37, 3.7);

    // 中文 + emoji/符号混排
    g.fillStyle = 'rgba(248,250,252,0.94)';
    g.font = '16px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.fillText('读机术 · 浏览器指纹 0123456789', 21, h - 55);

    g.fillStyle = 'rgba(203,213,225,0.85)';
    g.font = '15px serif';
    g.fillText('The quick brown fox ★ \uD83C\uDFA8\uD83D\uDEE0\uFE0F\uD83D\uDD12', 21, h - 30);

    // 半透明叠加
    g.globalAlpha = 0.62;
    g.fillStyle = '#f472b6';
    g.fillRect(w * 0.52, h * 0.8, w * 0.3, 9.5);
    g.globalAlpha = 1;
  }

  function measureCanvasText(g) {
    var texts = [
      'mmmmmmmmmmlliWWQ@0123456789',
      '中文测试字体渲染',
      'The quick brown fox jumps over the lazy dog',
      '\uD83C\uDFA8\uD83D\uDEE0\uFE0F\uD83D\uDD12\u2605\u2713'
    ];
    var fonts = [
      '16px Arial',
      '16px "Times New Roman", serif',
      'bold 16px "Courier New", monospace',
      '16px "Microsoft YaHei", "PingFang SC", sans-serif',
      '17px sans-serif',
      '14px serif'
    ];
    var values = [];
    var plain = [];
    for (var i = 0; i < fonts.length; i++) {
      for (var j = 0; j < texts.length; j++) {
        var width = 0;
        try {
          g.font = fonts[i];
          width = g.measureText(texts[j]).width;
        } catch (e) {
          width = 0;
        }
        var rounded = isFinite(width) ? round(width, 3) : -1;
        values.push({ font: fonts[i], text: texts[j], width: rounded });
        plain.push(rounded.toFixed(3));
      }
    }
    return { values: values, text: plain.join('|') };
  }

  function probe2DCapabilities(g) {
    var rows = [];

    function prop(name, value, note) {
      var exists = false;
      try {
        exists = (name in g) ||
          (typeof CanvasRenderingContext2D !== 'undefined' && name in CanvasRenderingContext2D.prototype);
      } catch (e) { exists = false; }
      var supported = false;
      if (exists) {
        try {
          var before = g[name];
          g[name] = value;
          supported = String(g[name]) === String(value);
          g[name] = before;
        } catch (e) { supported = false; }
      }
      rows.push({ name: name, result: supported ? '支持' : (exists ? '部分' : '不支持'), note: note || '' });
    }

    prop('filter', 'blur(1px)', '合成滤镜');
    prop('letterSpacing', '2px', 'Canvas 文本字距');
    prop('fontKerning', 'none', '字距调整控制');
    prop('fontStretch', 'condensed', '字体拉伸');

    rows.push({ name: 'roundRect()', result: typeof g.roundRect === 'function' ? '支持' : '不支持', note: '圆角矩形路径' });

    var path2d = typeof Path2D === 'function';
    var path2dCommand = false;
    try {
      if (path2d) path2dCommand = !!new Path2D('M0 0 L10 10');
    } catch (e) { path2dCommand = false; }
    rows.push({ name: 'Path2D', result: path2d ? (path2dCommand ? '支持' : '部分') : '不支持', note: '路径对象' });

    var offscreen = typeof OffscreenCanvas === 'function';
    var offscreen2d = false;
    try {
      if (offscreen) {
        var oc = new OffscreenCanvas(2, 2);
        offscreen2d = !!oc.getContext('2d');
        oc = null;
      }
    } catch (e) { offscreen2d = false; }
    rows.push({ name: 'OffscreenCanvas', result: offscreen ? (offscreen2d ? '支持' : '部分') : '不支持', note: '离屏画布 2D' });

    var willRead = false;
    var willReadFlag = null;
    try {
      var test = makeCanvas(2, 2);
      var tctx = test.getContext('2d', { willReadFrequently: true });
      if (tctx) {
        willRead = true;
        try {
          var attrs = tctx.getContextAttributes ? tctx.getContextAttributes() : null;
          willReadFlag = attrs && typeof attrs.willReadFrequently === 'boolean' ? attrs.willReadFrequently : null;
        } catch (e) { willReadFlag = null; }
      }
      releaseCanvas(test);
    } catch (e) { willRead = false; }
    rows.push({
      name: 'willReadFrequently',
      result: willRead ? '支持' : '不支持',
      note: willReadFlag === true ? '已生效' : willReadFlag === false ? '选项被忽略' : '选项未知'
    });

    var imageDataOk = false;
    try {
      imageDataOk = typeof ImageData === 'function' && !!new ImageData(2, 2);
    } catch (e) { imageDataOk = false; }
    rows.push({ name: 'ImageData', result: imageDataOk ? '支持' : '不支持', note: '像素读写对象' });

    rows.push({ name: 'getImageData()', result: typeof g.getImageData === 'function' ? '支持' : '不支持', note: '读取像素' });
    rows.push({
      name: 'toDataURL()',
      result: (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype &&
        typeof HTMLCanvasElement.prototype.toDataURL === 'function') ? '支持' : '不支持',
      note: '导出 PNG dataURL'
    });

    return rows;
  }

  async function probeCanvas2D() {
    var out = {
      supported: false,
      error: '',
      toDataUrlOk: false,
      toDataUrlError: '',
      dataUrlLength: 0,
      dataUrlHash: '',
      pixelHash: '',
      hash: '',
      previewDataUrl: '',
      previewFallback: false,
      opaqueRatio: null,
      consistency: null,
      consistent: null,
      measurementText: '',
      measurements: [],
      capabilities: []
    };

    var canvas = null;
    var canvas2 = null;
    try {
      canvas = makeCanvas(CANVAS_W, CANVAS_H);
      var g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) {
        out.error = '无法创建 Canvas 2D 上下文';
        return out;
      }
      out.supported = true;
      out.capabilities = probe2DCapabilities(g);

      // 预热：首次渲染可能触发字体/emoji 字形缓存初始化，先画一张丢弃，
      // 避免把“第一次绘制的缓存冷启动”误判成抗指纹随机化。
      var warm = makeCanvas(CANVAS_W, CANVAS_H);
      var warmCtx = warm.getContext('2d');
      if (warmCtx) drawCanvasScene(warmCtx);
      releaseCanvas(warm);
      warm = null;
      warmCtx = null;

      drawCanvasScene(g);

      var dataUrl = '';
      try {
        dataUrl = canvas.toDataURL('image/png');
      } catch (e) {
        out.toDataUrlError = String((e && e.message) || e);
      }
      out.toDataUrlOk = isImageDataUrl(dataUrl);
      out.dataUrlLength = dataUrl ? dataUrl.length : 0;

      var imageData = null;
      try {
        imageData = g.getImageData(0, 0, CANVAS_W, CANVAS_H);
      } catch (e) { imageData = null; }

      var sampleStride = 2;
      var pixelHex = '';
      if (imageData) {
        pixelHex = sampleImageRgbHex(imageData, sampleStride);
        out.opaqueRatio = opaqueRatio(imageData, sampleStride);
      }

      var measures = measureCanvasText(g);
      out.measurements = measures.values;
      out.measurementText = measures.text;

      if (out.toDataUrlOk) {
        out.dataUrlHash = await hashText('canvas-dataurl|' + dataUrl);
      }
      if (pixelHex) {
        out.pixelHash = await hashText('canvas-pixels|' + pixelHex);
      }
      out.hash = await hashText('canvas2d|' + out.pixelHash + '|' + measures.text);

      // 预览：优先使用本机生成的 PNG；若 toDataURL 被限制则尝试用像素重建
      if (out.toDataUrlOk) {
        out.previewDataUrl = dataUrl;
      } else if (imageData) {
        try {
          var pc = makeCanvas(CANVAS_W, CANVAS_H);
          var pg = pc.getContext('2d');
          if (pg) {
            pg.putImageData(imageData, 0, 0);
            var rebuilt = pc.toDataURL('image/png');
            if (isImageDataUrl(rebuilt)) {
              out.previewDataUrl = rebuilt;
              out.previewFallback = true;
            }
          }
          releaseCanvas(pc);
        } catch (e) { /* ignore */ }
      }

      // 两次独立渲染一致性：新的干净画布重画同一位图
      canvas2 = makeCanvas(CANVAS_W, CANVAS_H);
      var g2 = canvas2.getContext('2d', { willReadFrequently: true });
      if (g2) {
        drawCanvasScene(g2);
        var dataUrl2 = '';
        try { dataUrl2 = canvas2.toDataURL('image/png'); } catch (e) { dataUrl2 = ''; }
        var imageData2 = null;
        try { imageData2 = g2.getImageData(0, 0, CANVAS_W, CANVAS_H); } catch (e) { imageData2 = null; }

        var dataUrl2Ok = isImageDataUrl(dataUrl2);
        var dataUrlEqual = !!(out.toDataUrlOk && dataUrl2Ok) ? (dataUrl === dataUrl2) : null;
        var pixelsEqual = (imageData && imageData2)
          ? (pixelHex === sampleImageRgbHex(imageData2, sampleStride))
          : null;

        if (dataUrlEqual === null && pixelsEqual === null) {
          out.consistency = { method: '不可用', equal: null, dataUrlEqual: null, pixelsEqual: null };
        } else if (pixelsEqual !== null) {
          // 像素一致才是关键；dataURL 差异只作为辅助信息（避免编码噪声误报）
          out.consistency = {
            method: dataUrlEqual === null ? '像素采样' : 'dataURL + 像素采样',
            equal: pixelsEqual,
            dataUrlEqual: dataUrlEqual,
            pixelsEqual: pixelsEqual
          };
        } else {
          out.consistency = {
            method: 'dataURL',
            equal: dataUrlEqual,
            dataUrlEqual: dataUrlEqual,
            pixelsEqual: null
          };
        }
        out.consistent = out.consistency ? out.consistency.equal : null;
      } else {
        out.consistency = { method: '不可用', equal: null, dataUrlEqual: null, pixelsEqual: null };
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    } finally {
      releaseCanvas(canvas2);
      releaseCanvas(canvas);
      canvas = null;
      canvas2 = null;
    }
    return out;
  }

  // -----------------------------------------------------------------
  // WebGL
  // -----------------------------------------------------------------
  var WEBGL_VERTEX_SHADER = [
    'attribute vec2 aPos;',
    'void main() {',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  // 时间无关的渐变 + 噪点着色器：结果只取决于 GPU / 驱动的浮点实现
  var WEBGL_FRAGMENT_SHADER = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / vec2(256.0, 128.0);',
    '  float a = sin(uv.x * 17.0 + uv.y * 5.0) * 0.5 + 0.5;',
    '  float b = cos((uv.x - uv.y) * 23.0) * 0.5 + 0.5;',
    '  float c = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);',
    '  vec3 color = vec3(a * 0.62 + 0.16, b * 0.46 + 0.2, c * 0.7 + 0.12);',
    '  gl_FragColor = vec4(color, 1.0);',
    '}'
  ].join('\n');

  function getGLContext(canvas) {
    var options = {
      alpha: true,
      depth: true,
      stencil: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false
    };
    try {
      var gl2 = canvas.getContext('webgl2', options);
      if (gl2) return gl2;
    } catch (e) { /* ignore */ }
    try {
      var gl1 = canvas.getContext('webgl', options);
      if (gl1) return gl1;
    } catch (e) { /* ignore */ }
    try {
      var gle = canvas.getContext('experimental-webgl', options);
      if (gle) return gle;
    } catch (e) { /* ignore */ }
    return null;
  }

  function glContextName(gl) {
    try {
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) return 'webgl2';
      if (typeof WebGLRenderingContext !== 'undefined' && gl instanceof WebGLRenderingContext) return 'webgl';
    } catch (e) { /* ignore */ }
    return 'webgl';
  }

  function loseGLContext(gl) {
    try {
      var ext = gl.getExtension('WEBGL_lose_context');
      if (ext && typeof ext.loseContext === 'function') ext.loseContext();
    } catch (e) { /* ignore */ }
  }

  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return { shader: null, log: '无法创建 shader' };
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var log = String(gl.getShaderInfoLog(shader) || 'shader 编译失败').slice(0, 300);
      gl.deleteShader(shader);
      return { shader: null, log: log };
    }
    return { shader: shader, log: '' };
  }

  function buildWebGLScene(gl) {
    var vs = compileShader(gl, gl.VERTEX_SHADER, WEBGL_VERTEX_SHADER);
    if (!vs.shader) return { ok: false, log: vs.log };
    var fs = compileShader(gl, gl.FRAGMENT_SHADER, WEBGL_FRAGMENT_SHADER);
    if (!fs.shader) {
      try { gl.deleteShader(vs.shader); } catch (e) { /* ignore */ }
      return { ok: false, log: fs.log };
    }
    var program = gl.createProgram();
    gl.attachShader(program, vs.shader);
    gl.attachShader(program, fs.shader);
    gl.linkProgram(program);
    try {
      gl.deleteShader(vs.shader);
      gl.deleteShader(fs.shader);
    } catch (e) { /* ignore */ }
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      var log = String(gl.getProgramInfoLog(program) || 'program 链接失败').slice(0, 300);
      try { gl.deleteProgram(program); } catch (e) { /* ignore */ }
      return { ok: false, log: log };
    }

    var buffer = gl.createBuffer();
    var loc = gl.getAttribLocation(program, 'aPos');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    function render() {
      gl.viewport(0, 0, WEBGL_W, WEBGL_H);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      var pixels = new Uint8Array(WEBGL_W * WEBGL_H * 4);
      gl.readPixels(0, 0, WEBGL_W, WEBGL_H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    }

    function dispose() {
      try { gl.deleteBuffer(buffer); } catch (e) { /* ignore */ }
      try { gl.deleteProgram(program); } catch (e) { /* ignore */ }
    }

    return { ok: true, log: '', render: render, dispose: dispose };
  }

  function webglPixelsToDataUrl(pixels) {
    var preview = null;
    try {
      var small = makeCanvas(WEBGL_W, WEBGL_H);
      var sg = small.getContext('2d');
      if (!sg) {
        releaseCanvas(small);
        return '';
      }
      var image = sg.createImageData(WEBGL_W, WEBGL_H);
      var rowBytes = WEBGL_W * 4;
      for (var y = 0; y < WEBGL_H; y++) {
        var src = (WEBGL_H - 1 - y) * rowBytes;
        var dst = y * rowBytes;
        for (var x = 0; x < rowBytes; x++) image.data[dst + x] = pixels[src + x];
      }
      sg.putImageData(image, 0, 0);

      preview = makeCanvas(320, 160);
      var pg = preview.getContext('2d');
      if (!pg) {
        releaseCanvas(small);
        releaseCanvas(preview);
        return '';
      }
      pg.imageSmoothingEnabled = true;
      pg.drawImage(small, 0, 0, 320, 160);
      var url = preview.toDataURL('image/png');
      releaseCanvas(small);
      var result = isImageDataUrl(url) ? url : '';
      releaseCanvas(preview);
      return result;
    } catch (e) {
      releaseCanvas(preview);
      return '';
    }
  }

  function collectGLParams(gl, out) {
    var keys = [
      'VERSION', 'SHADING_LANGUAGE_VERSION', 'VENDOR', 'RENDERER',
      'MAX_TEXTURE_SIZE', 'MAX_VIEWPORT_DIMS', 'RED_BITS', 'GREEN_BITS',
      'BLUE_BITS', 'ALPHA_BITS', 'DEPTH_BITS', 'STENCIL_BITS',
      'MAX_VERTEX_ATTRIBS', 'MAX_TEXTURE_IMAGE_UNITS', 'MAX_VARYING_VECTORS',
      'MAX_FRAGMENT_UNIFORM_VECTORS'
    ];
    keys.forEach(function (key) {
      try {
        var value = gl.getParameter(gl[key]);
        if (value === null || value === undefined) return;
        if (typeof value === 'number' || typeof value === 'string') {
          out.params[key] = value;
        } else if (typeof value.length === 'number') {
          out.params[key] = Array.prototype.slice.call(value, 0, 4);
        }
      } catch (e) { /* ignore */ }
    });

    out.vendor = U.truncate(String(out.params.VENDOR || '未暴露'), 120);
    out.renderer = U.truncate(String(out.params.RENDERER || '未暴露'), 160);

    out.debugInfoAvailable = false;
    try {
      var debug = gl.getExtension('WEBGL_debug_renderer_info');
      if (debug) {
        out.debugInfoAvailable = true;
        out.unmaskedVendor = U.truncate(String(gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) || '未暴露'), 120);
        out.unmaskedRenderer = U.truncate(String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) || '未暴露'), 160);
      }
    } catch (e) { /* ignore */ }

    try {
      var extensions = gl.getSupportedExtensions() || [];
      out.extensionCount = extensions.length;
      out.extensionSamples = extensions.slice(0, 6);
    } catch (e) { /* ignore */ }
  }

  async function probeWebGL(deadline) {
    var out = {
      supported: false,
      error: '',
      context: '',
      shaderOk: false,
      shaderLog: '',
      pixelHash: '',
      hash: '',
      consistentSameContext: null,
      consistentNewContext: null,
      previewDataUrl: '',
      params: {},
      vendor: '',
      renderer: '',
      unmaskedVendor: '',
      unmaskedRenderer: '',
      debugInfoAvailable: false,
      extensionCount: 0,
      extensionSamples: [],
      errorMessage: ''
    };

    var canvas1 = null;
    var canvas2 = null;
    var gl1 = null;
    var gl2 = null;
    var scene1 = null;
    var scene2 = null;
    try {
      canvas1 = makeCanvas(WEBGL_W, WEBGL_H);
      gl1 = getGLContext(canvas1);
      if (!gl1) {
        out.error = 'WebGL 不可用（或上下文数量已达上限）';
        return out;
      }
      out.supported = true;
      out.context = glContextName(gl1);
      collectGLParams(gl1, out);

      scene1 = buildWebGLScene(gl1);
      if (!scene1.ok) {
        out.shaderLog = scene1.log;
        out.error = 'GLSL 着色器不可用';
        return out;
      }
      out.shaderOk = true;

      // 预热一次：首帧可能触发驱动 / 着色器缓存初始化，先丢弃
      try { scene1.render(); } catch (e) { /* ignore */ }

      var pixels1 = scene1.render();
      var hex1 = bytesToHex(pixels1);
      var pixels2 = scene1.render();
      var hex2 = bytesToHex(pixels2);
      out.consistentSameContext = hex1 === hex2;
      out.previewDataUrl = webglPixelsToDataUrl(pixels1);
      out.pixelHash = await hashText('webgl-pixels|' + out.context + '|' + hex1);
      out.hash = await hashText('webgl|' + out.context + '|' + hex1 + '|' + out.params.VERSION + '|' + out.params.SHADING_LANGUAGE_VERSION);

      // 第二个全新上下文：检测按上下文随机化的隐私浏览器
      if (U.now() + 250 < deadline) {
        canvas2 = makeCanvas(WEBGL_W, WEBGL_H);
        gl2 = getGLContext(canvas2);
        if (gl2) {
          scene2 = buildWebGLScene(gl2);
          if (scene2.ok) {
            var hex3 = bytesToHex(scene2.render());
            out.consistentNewContext = hex1 === hex3;
          } else {
            out.errorMessage = '第二个上下文着色器不可用：' + scene2.log;
          }
        } else {
          out.errorMessage = '第二个 WebGL 上下文创建失败';
        }
      } else {
        out.errorMessage = '时间预算不足，未做新上下文一致性对比';
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    } finally {
      try { if (scene1) scene1.dispose(); } catch (e) { /* ignore */ }
      try { if (scene2) scene2.dispose(); } catch (e) { /* ignore */ }
      try { if (gl1) loseGLContext(gl1); } catch (e) { /* ignore */ }
      try { if (gl2) loseGLContext(gl2); } catch (e) { /* ignore */ }
      releaseCanvas(canvas1);
      releaseCanvas(canvas2);
      canvas1 = null;
      canvas2 = null;
      gl1 = null;
      gl2 = null;
      scene1 = null;
      scene2 = null;
    }
    return out;
  }

  // -----------------------------------------------------------------
  // 离线音频
  // -----------------------------------------------------------------
  function renderAudioGraph(oc) {
    return new Promise(function (resolve) {
      var settled = false;
      function done(buffer) {
        if (settled) return;
        settled = true;
        resolve(buffer || null);
      }
      try {
        var osc1 = oc.createOscillator();
        osc1.type = 'sine';
        osc1.frequency.value = 1000;

        var osc2 = oc.createOscillator();
        osc2.type = 'triangle';
        osc2.frequency.value = 3200;

        var gain1 = oc.createGain();
        gain1.gain.value = 0.12;
        var gain2 = oc.createGain();
        gain2.gain.value = 0.06;

        var compressor = oc.createDynamicsCompressor();
        try {
          compressor.threshold.value = -22;
          compressor.knee.value = 18;
          compressor.ratio.value = 13;
          compressor.attack.value = 0.002;
          compressor.release.value = 0.24;
        } catch (e) { /* ignore */ }

        var filter = oc.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 5200;
        filter.Q.value = 0.72;

        osc1.connect(gain1);
        osc2.connect(gain2);
        gain1.connect(compressor);
        gain2.connect(compressor);
        compressor.connect(filter);
        filter.connect(oc.destination);

        osc1.start(0);
        osc2.start(0);
        osc1.stop(1);
        osc2.stop(1);

        try {
          oc.oncomplete = function (ev) {
            done(ev && ev.renderedBuffer ? ev.renderedBuffer : null);
          };
        } catch (e) { /* ignore */ }

        var ret = oc.startRendering();
        if (ret && typeof ret.then === 'function') {
          ret.then(done, function () { done(null); });
        }
      } catch (e) {
        done(null);
      }
    });
  }

  function analyseAudioBuffer(buffer, config) {
    var data = null;
    try { data = buffer.getChannelData(0); } catch (e) { data = null; }
    var quantized = '';
    var firstSamples = [];
    var energy = 0;
    var mean = 0;
    var peak = 0;
    var sum = 0;
    if (data && data.length) {
      var parts = new Array(data.length);
      for (var i = 0; i < data.length; i++) {
        var value = data[i];
        if (!isFinite(value)) value = 0;
        parts[i] = value.toFixed(4);
        sum += value;
        energy += value * value;
        var abs = value < 0 ? -value : value;
        if (abs > peak) peak = abs;
        if (i < 20) firstSamples.push(Number(value.toFixed(6)));
      }
      quantized = parts.join(',');
      energy = energy / data.length;
      mean = sum / data.length;
    }
    return {
      quantized: quantized,
      firstSamples: firstSamples,
      energy: round(energy, 8),
      mean: round(mean, 8),
      peak: round(peak, 8),
      sampleCount: data ? data.length : 0,
      config: config
    };
  }

  async function probeAudio(deadline) {
    var out = {
      supported: false,
      error: '',
      configLabel: '',
      sampleRate: 0,
      channels: 0,
      length: 0,
      hash: '',
      consistent: null,
      consistency: '',
      firstSamples: [],
      energy: null,
      mean: null,
      peak: null,
      sampleCount: 0
    };

    var Offline = null;
    try {
      Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    } catch (e) { Offline = null; }
    if (typeof Offline !== 'function') {
      out.error = 'OfflineAudioContext 不可用';
      return out;
    }

    var configs = [
      [1, 44100, 44100],
      [1, 48000, 48000],
      [2, 44100, 44100]
    ];
    var oc = null;
    var config = null;
    for (var i = 0; i < configs.length; i++) {
      try {
        oc = new Offline(configs[i][0], configs[i][1], configs[i][2]);
        if (oc) {
          config = configs[i];
          break;
        }
      } catch (e) {
        oc = null;
      }
    }
    if (!oc || !config) {
      out.error = '无法创建离线音频上下文';
      return out;
    }

    out.supported = true;
    out.channels = config[0];
    out.sampleRate = config[2];
    out.length = config[1];
    out.configLabel = config[0] + ' 声道 · ' + config[2] + ' Hz · ' +
      (config[1] / config[2]).toFixed(1) + ' 秒';

    try {
      var buffer = await U.withTimeout(renderAudioGraph(oc), AUDIO_TIMEOUT, null);
      if (!buffer) {
        out.error = '离线音频渲染超时或失败（最多等待 3 秒）';
        return out;
      }
      var analysis = analyseAudioBuffer(buffer, config);
      out.firstSamples = analysis.firstSamples;
      out.energy = analysis.energy;
      out.mean = analysis.mean;
      out.peak = analysis.peak;
      out.sampleCount = analysis.sampleCount;
      out.hash = await hashText('audio|' + config.join(',') + '|' + analysis.quantized);

      // 第二次独立渲染：检测音频随机化 / 隐私浏览器干扰
      var remaining = deadline - U.now();
      if (remaining > 900) {
        var oc2 = null;
        try {
          oc2 = new Offline(config[0], config[1], config[2]);
        } catch (e) { oc2 = null; }
        if (oc2) {
          var buffer2 = await U.withTimeout(
            renderAudioGraph(oc2),
            Math.min(2200, Math.max(800, remaining - 200)),
            null
          );
          if (buffer2) {
            var analysis2 = analyseAudioBuffer(buffer2, config);
            var hash2 = await hashText('audio|' + config.join(',') + '|' + analysis2.quantized);
            out.consistent = hash2 === out.hash;
            out.consistency = '第二次独立渲染';
          } else {
            out.consistency = '第二次渲染超时';
          }
        } else {
          out.consistency = '第二个上下文创建失败';
        }
      } else {
        out.consistency = '时间预算不足，跳过第二次渲染';
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    return out;
  }

  // -----------------------------------------------------------------
  // Math / JS 引擎
  // -----------------------------------------------------------------
  async function probeMath() {
    var items = [];
    var values = {};

    function add(label, value) {
      var n = Number(value);
      var text = isFinite(n) ? n.toPrecision(15) : String(value);
      items.push(label + '=' + text);
      values[label] = text;
    }

    try {
      add('Math.sin(1)', Math.sin(1));
      add('Math.cos(1)', Math.cos(1));
      add('Math.tan(1)', Math.tan(1));
      add('Math.asin(0.5)', Math.asin(0.5));
      add('Math.acos(0.5)', Math.acos(0.5));
      add('Math.atan(1)', Math.atan(1));
      add('Math.atan2(1,3)', Math.atan2(1, 3));
      add('Math.exp(1)', Math.exp(1));
      add('Math.log(2)', Math.log(2));
      add('Math.log10(7)', Math.log10(7));
      add('Math.log2(3)', Math.log2(3));
      add('Math.pow(2,0.5)', Math.pow(2, 0.5));
      add('Math.pow(10,0.3)', Math.pow(10, 0.3));
      add('Math.sqrt(2)', Math.sqrt(2));
      add('Math.cbrt(2)', Math.cbrt(2));
      add('Math.fround(1.337)', Math.fround(1.337));
      add('Math.hypot(3,4,5)', Math.hypot(3, 4, 5));
      add('Math.sinh(1)', Math.sinh(1));
      add('Math.tanh(1)', Math.tanh(1));
      add('Math.expm1(1e-5)', Math.expm1(1e-5));
      add('Math.log1p(1e-5)', Math.log1p(1e-5));
      add('Math.sin(1e21)', Math.sin(1e21));
    } catch (e) {
      items.push('error=' + String((e && e.message) || e));
    }

    var text = items.join(';');
    var hash = await hashText('math|' + text);
    return {
      hash: hash,
      items: items,
      values: values,
      sampleText: items.slice(0, 5).join(' · ')
    };
  }

  // -----------------------------------------------------------------
  // ClientRects / 排版
  // -----------------------------------------------------------------
  function probeRects() {
    var out = {
      supported: false,
      error: '',
      count: 0,
      hashInput: '',
      samples: [],
      scrollWidth: null,
      scrollHeight: null,
      removed: false
    };

    var host = null;
    var box = null;
    try {
      host = document.body || document.documentElement;
      if (!host) {
        out.error = '没有可用的 DOM 挂载点';
        return out;
      }
      box = document.createElement('div');
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:absolute;left:-10000px;top:0;width:640px;visibility:hidden;pointer-events:none;';

      var specs = [
        {
          tag: 'span',
          font: '16px Arial, sans-serif',
          letterSpacing: '0.5px',
          lineHeight: '1.37',
          padding: '0.3px',
          text: 'mmmmmmmmmmlliWWQ0123456789'
        },
        {
          tag: 'span',
          font: 'bold 18px "Times New Roman", serif',
          letterSpacing: '0px',
          lineHeight: '1.2',
          padding: '0.25px',
          text: '读机术 · 排版指纹'
        },
        {
          tag: 'span',
          font: '15px "Microsoft YaHei", sans-serif',
          letterSpacing: '0.35px',
          lineHeight: '1.42',
          padding: '0.3px',
          text: '中文字体度量 Chinese mix 0123'
        },
        {
          tag: 'div',
          font: '14px Georgia, serif',
          letterSpacing: '0.1px',
          lineHeight: '1.33',
          padding: '0.35px',
          width: '320px',
          text: 'The quick brown fox jumps over the lazy dog'
        },
        {
          tag: 'span',
          font: '17px Consolas, monospace',
          letterSpacing: '0.7px',
          lineHeight: '1.2',
          padding: '0.2px',
          text: '0123456789 hash'
        },
        {
          tag: 'span',
          font: '16px system-ui, -apple-system, sans-serif',
          letterSpacing: '0px',
          lineHeight: '1.5',
          padding: '0.3px',
          text: '✓ ★ ☃ 符号 emoji \uD83C\uDFA8'
        }
      ];

      var created = [];
      host.appendChild(box);
      var boxRect = box.getBoundingClientRect();

      specs.forEach(function (spec) {
        var el = document.createElement(spec.tag || 'span');
        el.style.display = spec.tag === 'div' ? 'block' : 'inline-block';
        el.style.font = spec.font;
        el.style.letterSpacing = spec.letterSpacing;
        el.style.lineHeight = spec.lineHeight;
        el.style.margin = '0';
        el.style.padding = spec.padding || '0';
        if (spec.width) el.style.width = spec.width;
        el.appendChild(document.createTextNode(spec.text));
        box.appendChild(el);
        created.push({ spec: spec, el: el });
      });

      var parts = [];
      created.forEach(function (item) {
        var rect = item.el.getBoundingClientRect();
        var sample = {
          font: item.spec.font,
          letterSpacing: item.spec.letterSpacing,
          width: round(rect.width, 3),
          height: round(rect.height, 3),
          left: round(rect.left - boxRect.left, 3),
          top: round(rect.top - boxRect.top, 3)
        };
        out.samples.push(sample);
        parts.push([sample.width, sample.height, sample.left, sample.top].join(':'));
      });

      out.scrollWidth = box.scrollWidth;
      out.scrollHeight = box.scrollHeight;
      parts.push('scroll:' + box.scrollWidth + 'x' + box.scrollHeight);
      out.hashInput = parts.join('|');
      out.count = created.length;
      out.supported = true;
    } catch (e) {
      out.error = String((e && e.message) || e);
    } finally {
      try {
        if (box && box.parentNode) box.parentNode.removeChild(box);
        out.removed = true;
      } catch (e) { /* ignore */ }
      box = null;
      host = null;
    }
    return out;
  }

  // -----------------------------------------------------------------
  // 启发式熵估算
  // -----------------------------------------------------------------
  function buildEntropy(canvasOk, webglOk, audioOk, rectsOk) {
    return [
      {
        key: 'canvas',
        label: 'Canvas 2D',
        bits: canvasOk ? 7.6 : 0,
        min: 6,
        max: 10,
        note: '像素 / 抗锯齿 / 字体渲染差异'
      },
      {
        key: 'webgl',
        label: 'WebGL',
        bits: webglOk ? 8.4 : 0,
        min: 6,
        max: 10,
        note: 'GPU / 驱动 / 着色器浮点差异'
      },
      {
        key: 'audio',
        label: '音频',
        bits: audioOk ? 5.6 : 0,
        min: 4,
        max: 8,
        note: '离线音频处理链浮点差异'
      },
      {
        key: 'fonts',
        label: '字体',
        bits: 7.0,
        min: 6,
        max: 9,
        note: '系统字体集合（由字体采集器提供，这里只计入组合估算）'
      },
      {
        key: 'math',
        label: 'Math / 引擎',
        bits: 3.0,
        min: 2,
        max: 4,
        note: '数学函数末位差异'
      },
      {
        key: 'rects',
        label: 'ClientRects',
        bits: rectsOk ? 3.6 : 0,
        min: 2,
        max: 5,
        note: '字体度量与亚像素布局差异'
      },
      {
        key: 'ua',
        label: 'UA / 语言',
        bits: 7.5,
        min: 6,
        max: 10,
        note: '由系统采集器覆盖，这里只计入组合估算'
      },
      {
        key: 'screen',
        label: '屏幕',
        bits: 4.5,
        min: 4,
        max: 6,
        note: '由显示采集器覆盖，这里只计入组合估算'
      }
    ];
  }

  function failureResult(message) {
    return {
      groups: [U.group('指纹采集', [
        U.row('状态', '未完成'),
        U.row('原因', U.truncate(String(message), 180)),
        U.row('说明', '本采集器只做本机只读测算，无网络、无权限申请、不写存储，不影响其他采集项。')
      ])],
      facts: {},
      findings: [],
      hashSignals: {},
      raw: { error: true, message: String(message) }
    };
  }

  // -----------------------------------------------------------------
  // 注册
  // -----------------------------------------------------------------
  DJT.registerCollector({
    id: 'fingerprint',
    tab: 'fingerprint',
    title: '指纹采集',
    icon: 'fingerprint',
    order: 55,
    summary: 'Canvas / WebGL / 离线音频 / Math / 排版尺寸的特征散列与熵估算',

    async run(ctx) {
      var started = U.now();
      var deadline = started + 2800;

      function progress(text) {
        try {
          if (ctx && typeof ctx.progress === 'function') ctx.progress(text);
        } catch (e) { /* ignore */ }
      }

      var groups = [];
      var facts = {};
      var findings = [];
      var hashSignals = {};
      var raw = {};

      try {
      progress('采集 Canvas 2D 指纹…');
      var canvasResult = await U.safeAsync(function () { return probeCanvas2D(); }, {
        supported: false, error: 'Canvas 采集异常', toDataUrlOk: false, hash: '', pixelHash: '',
        dataUrlHash: '', measurementText: '', measurements: [], capabilities: [], consistent: null,
        consistency: null, previewDataUrl: '', dataUrlLength: 0
      });

      progress('采集 WebGL 渲染指纹…');
      var webglResult = await U.safeAsync(function () { return probeWebGL(deadline); }, {
        supported: false, error: 'WebGL 采集异常', context: '', shaderOk: false, hash: '', pixelHash: '',
        consistentSameContext: null, consistentNewContext: null, previewDataUrl: '', params: {},
        vendor: '', renderer: '', unmaskedVendor: '', unmaskedRenderer: '', extensionCount: 0
      });

      progress('采集离线音频指纹…');
      var audioResult = await U.safeAsync(function () { return probeAudio(deadline); }, {
        supported: false, error: '音频采集异常', hash: '', consistent: null, consistency: '',
        configLabel: '', sampleRate: 0, channels: 0, length: 0, firstSamples: [],
        energy: null, mean: null, peak: null, sampleCount: 0
      });

      progress('采集 Math / 排版特征…');
      var mathResult = await U.safeAsync(function () { return probeMath(); }, {
        hash: '', items: ['不可用'], values: {}, sampleText: '不可用'
      });
      var rectsResult = U.safe(function () { return probeRects(); }, {
        supported: false, error: '排版采集异常', count: 0, hashInput: '', samples: [], removed: false
      });
      var rectsHash = '';
      if (rectsResult && rectsResult.supported && rectsResult.hashInput) {
        rectsHash = await hashText('rects|' + rectsResult.hashInput);
      }

      var canvasHash = (canvasResult && canvasResult.hash) || '';
      var webglHash = (webglResult && webglResult.hash) || '';
      var audioHash = (audioResult && audioResult.hash) || '';
      var mathHash = (mathResult && mathResult.hash) || '';

      // ---------------- 散列信号 ----------------
      hashSignals['fingerprint.canvas'] = canvasHash || 'unavailable';
      hashSignals['fingerprint.webgl'] = webglHash || 'unavailable';
      hashSignals['fingerprint.audio'] = audioHash || 'unavailable';
      hashSignals['fingerprint.math'] = mathHash || 'unavailable';
      hashSignals['fingerprint.rects'] = rectsHash || 'unavailable';

      // ---------------- 标准事实 ----------------
      facts.canvasHash = canvasHash ? shortHash(canvasHash, 16) : '不可用';
      facts.webglHash = webglHash ? shortHash(webglHash, 16) : '不可用';
      facts.audioHash = audioHash ? shortHash(audioHash, 16) : '不可用';
      facts.mathHash = mathHash ? shortHash(mathHash, 16) : '不可用';
      facts.rectsHash = rectsHash ? shortHash(rectsHash, 16) : '不可用';

      // ---------------- 文本整理 ----------------
      var canvasRandomText;
      if (!canvasResult.supported) {
        canvasRandomText = 'Canvas 2D 不可用，无法判断';
      } else if (canvasResult.consistent === false) {
        canvasRandomText = '两次独立渲染结果不一致，可能启用了抗指纹随机化';
      } else if (canvasResult.consistent === true) {
        canvasRandomText = '两次独立渲染结果一致，未检测到 Canvas 随机化';
      } else {
        canvasRandomText = '无法比较两次渲染结果';
      }

      var toDataUrlText;
      if (!canvasResult.supported) {
        toDataUrlText = 'Canvas 不可用';
      } else if (canvasResult.toDataUrlOk) {
        toDataUrlText = '可用 · PNG ' + U.formatBytes(canvasResult.dataUrlLength);
      } else {
        toDataUrlText = '被阻止或返回空白' + (canvasResult.toDataUrlError ? '（' + U.truncate(canvasResult.toDataUrlError, 40) + '）' : '');
      }

      var webglRandomText;
      if (!webglResult.supported) {
        webglRandomText = 'WebGL 不可用，无法判断';
      } else if (webglResult.consistentSameContext === false) {
        webglRandomText = '同一上下文两次渲染像素不一致，可能被随机化';
      } else if (webglResult.consistentNewContext === false) {
        webglRandomText = '新上下文渲染结果不同，可能存在按上下文的随机化';
      } else if (webglResult.consistentSameContext === true && webglResult.consistentNewContext === true) {
        webglRandomText = '同上下文与新上下文渲染均一致，未检测到随机化';
      } else if (webglResult.consistentSameContext === true) {
        webglRandomText = '同上下文一致；新上下文一致性未能比较';
      } else {
        webglRandomText = '无法比较 WebGL 渲染结果';
      }

      var audioRandomText;
      if (!audioResult.supported) {
        audioRandomText = '离线音频不可用，无法判断';
      } else if (audioResult.consistent === false) {
        audioRandomText = '两次独立渲染结果不一致，可能被随机化';
      } else if (audioResult.consistent === true) {
        audioRandomText = '两次独立渲染结果一致，未检测到音频随机化';
      } else {
        audioRandomText = '仅完成一次渲染：' + (audioResult.consistency || '未比较');
      }

      function consistencyResult(value) {
        if (value === true) return '一致';
        if (value === false) return '不一致';
        return '不可用';
      }

      // ---------------- Canvas 分组 ----------------
      groups.push(U.group('Canvas 2D 指纹', [
        U.row('Canvas 散列', canvasHash || '不可用', {
          mono: true,
          copy: true,
          note: '像素 RGB 采样 + 字体测量宽度，SHA-256'
        }),
        U.row('像素散列', canvasResult.pixelHash ? U.hashPreview(canvasResult.pixelHash, 8) : '不可用', {
          mono: true,
          note: '每 2 个像素取一个 RGB 采样后散列'
        }),
        U.row('PNG 图像散列', canvasResult.dataUrlHash ? U.hashPreview(canvasResult.dataUrlHash, 8) : '不可用', {
          mono: true,
          note: 'dataURL 的 SHA-256'
        }),
        U.row('渲染尺寸', CANVAS_W + '×' + CANVAS_H + '（固定尺寸，不随 dpr 放大，避免缩放引入不稳定信号）'),
        U.row('toDataURL', toDataUrlText, {
          badge: U.badge(canvasResult.toDataUrlOk ? '可导出' : '受限制', canvasResult.toDataUrlOk ? 'ok' : 'warn')
        }),
        U.row('两次独立渲染', canvasRandomText, {
          badge: U.badge(canvasResult.consistent === false ? '疑似随机化' : (canvasResult.consistent === true ? '稳定' : '未知'),
            canvasResult.consistent === false ? 'warn' : (canvasResult.consistent === true ? 'ok' : 'info'))
        }),
        U.row('文本测量样本', canvasResult.measurementText ? U.truncate(canvasResult.measurementText, 96) : '不可用', {
          mono: true,
          note: '6 种字体 × 4 段文本的 measureText 宽度（保留 3 位小数）'
        }),
        U.row('像素不透明率', canvasResult.opaqueRatio === null || canvasResult.opaqueRatio === undefined ? '—' : U.formatPercent(canvasResult.opaqueRatio * 100, 1)),
        U.row('说明', '仅在本机离屏画布上绘制和读取，不上传、不缓存；结果用于估算设备可区分度。')
      ]));

      // ---------------- WebGL 分组 ----------------
      var glRows = [
        U.row('WebGL 散列', webglHash || '不可用', {
          mono: true,
          copy: true,
          note: '时间无关着色器渲染像素的 SHA-256'
        }),
        U.row('上下文', webglResult.supported ? webglResult.context : '不可用'),
        U.row('着色器', webglResult.shaderOk ? '编译并渲染成功' : (webglResult.supported ? ('失败：' + U.truncate(webglResult.shaderLog || webglResult.error || '未知原因', 80)) : '不可用')),
        U.row('同上下文两次渲染', consistencyResult(webglResult.consistentSameContext), {
          badge: U.badge(webglResult.consistentSameContext === false ? '疑似随机化' : '—',
            webglResult.consistentSameContext === false ? 'warn' : 'info')
        }),
        U.row('新上下文渲染', consistencyResult(webglResult.consistentNewContext), {
          note: webglResult.errorMessage || '重新创建上下文后按相同着色器渲染'
        }),
        U.row('渲染器摘要', webglResult.unmaskedRenderer || webglResult.renderer || '未暴露', {
          mono: true,
          note: '仅作摘要；GPU 详细信息由显示与图形采集器提供'
        }),
        U.row('渲染尺寸', WEBGL_W + '×' + WEBGL_H + ' · 共创建不超过 2 个上下文，已释放'),
        U.row('抗指纹化迹象', webglRandomText)
      ];
      groups.push(U.group('WebGL 指纹', glRows));

      // ---------------- 音频分组 ----------------
      groups.push(U.group('音频指纹', [
        U.row('音频散列', audioHash || '不可用', {
          mono: true,
          copy: true,
          note: '离线渲染采样按 1e-4 量化后 SHA-256'
        }),
        U.row('渲染配置', audioResult.supported ? audioResult.configLabel : '不可用'),
        U.row('渲染状态', audioResult.hash ? '离线渲染成功' : (audioResult.error || '不可用'), {
          badge: U.badge(audioResult.hash ? '成功' : '不可用', audioResult.hash ? 'ok' : 'info')
        }),
        U.row('前 5 个采样值', (audioResult.firstSamples || []).slice(0, 5).join(', ') || '不可用', { mono: true }),
        U.row('能量 / 均值 / 峰值', (audioResult.hash && audioResult.energy !== null && audioResult.energy !== undefined)
          ? '均方值 ' + audioResult.energy + ' · 均值 ' + audioResult.mean + ' · 峰值 ' + audioResult.peak
          : '不可用', { mono: true }),
        U.row('两次独立渲染', audioRandomText, {
          badge: U.badge(audioResult.consistent === false ? '疑似随机化' : (audioResult.consistent === true ? '稳定' : '未知'),
            audioResult.consistent === false ? 'warn' : (audioResult.consistent === true ? 'ok' : 'info'))
        }),
        U.row('说明', '使用 OfflineAudioContext 离线渲染，不播放声音、不需要麦克风权限；只在本机内存中计算浮点采样差异。')
      ]));

      // ---------------- Math 分组 ----------------
      groups.push(U.group('Math / JS 引擎指纹', [
        U.row('Math 散列', mathHash || '不可用', {
          mono: true,
          copy: true,
          note: '22 组固定输入的 toPrecision(15) 结果，SHA-256'
        }),
        U.row('引擎差异样本', mathResult.sampleText || '不可用', { mono: true }),
        U.row('精度表示', 'toPrecision(15)；不同 JS 引擎在 sin / pow / exp / fround 等函数上可能有末位差异'),
        U.row('说明', '数学函数实现差异反映 JS 引擎与 CPU 架构，单独可区分度有限，但可与其他信号组合。')
      ]));

      // ---------------- ClientRects 分组 ----------------
      var rectsSampleText = '不可用';
      if (rectsResult.supported && rectsResult.samples && rectsResult.samples.length) {
        var first = rectsResult.samples[0];
        rectsSampleText = 'Arial 16px 宽 ' + first.width + 'px · 高 ' + first.height + 'px';
      }
      groups.push(U.group('ClientRects / 排版指纹', [
        U.row('排版散列', rectsHash || '不可用', {
          mono: true,
          copy: true,
          note: '6 组字体/字号/字距元素的 getBoundingClientRect 与 scroll 尺寸，SHA-256'
        }),
        U.row('测量样本', rectsResult.supported ? rectsResult.count + ' 组元素 + 容器滚动尺寸' : '不可用'),
        U.row('亚像素示例', rectsSampleText, { mono: true }),
        U.row('容器尺寸', rectsResult.supported
          ? 'scroll ' + rectsResult.scrollWidth + '×' + rectsResult.scrollHeight + '（绝对定位隐藏容器，测量后已移除）'
          : '不可用'),
        U.row('说明', '临时元素仅用于测量，测量完成后立即从 DOM 移除；不修改页面全局样式。')
      ]));

      // ---------------- 熵估算 ----------------
      var entropyRows = buildEntropy(
        !!(canvasResult.supported && canvasHash),
        !!(webglResult.supported && webglResult.shaderOk && webglHash),
        !!audioHash,
        !!(rectsResult.supported && rectsHash)
      );
      var typicalTotal = 0;
      var minTotal = 0;
      var maxTotal = 0;
      entropyRows.forEach(function (item) {
        typicalTotal += item.bits;
        minTotal += item.min;
        maxTotal += item.max;
      });
      typicalTotal = round(typicalTotal, 1);

      groups.push(U.group('可识别度估算（启发式）', [
        U.row('估算总熵', '约 ' + typicalTotal + ' bit', {
          badge: U.badge('粗略估算', 'info'),
          note: '把各信号按经验值相加，区间约 ' + minTotal + '–' + maxTotal + ' bit'
        }),
        U.row('可区分度', '不是实测唯一性，也不代表能唯一识别到个人；实际可区分度取决于用户群体、浏览器防护与信号组合。'),
        U.row('抗指纹影响', 'Tor Browser、Brave 的随机化/收紧模式会改变或屏蔽上述信号，此时部分散列不再稳定。'),
        U.row('说明', '上述估算只用于解释“被动可采集面”的大小，不用于声称识别个人。')
      ]));

      // ---------------- findings ----------------
      findings.push(U.finding(
        'fingerprint.canvas',
        'high',
        'Canvas 指纹可在无授权下被动读取',
        '任意网页只要在页面中绘制固定的文字/图形并读取像素或 dataURL，就能得到与 GPU、驱动、字体抗锯齿相关的稳定散列；整个过程不需要任何授权。' +
          (canvasResult.consistent === true ? '本次采集在两次独立渲染中得到了相同结果。' : '') +
          (canvasResult.consistent === false ? '本次两次独立渲染结果不同，可能启用了抗指纹随机化。' : ''),
        '使用 Tor Browser 等抗指纹浏览器，或关闭 JavaScript；清理 Cookie 不能阻止这类被动采集。'
      ));

      findings.push(U.finding(
        'fingerprint.webgl',
        'high',
        'WebGL 渲染差异可被动识别 GPU / 驱动组合',
        '网页可以离屏创建 WebGL 上下文、渲染固定着色器并读取像素，从而获得 GPU 型号、驱动版本与浮点实现差异，无需用户授权，也不会触发提示。',
        '在浏览器中限制 WebGL 或使用抗指纹浏览器；仅依赖隐私模式无法阻止该采集。'
      ));

      findings.push(U.finding(
        'fingerprint.audio',
        'medium',
        '音频处理链存在可被动采集的浮点特征',
        '使用 OfflineAudioContext 可以在不播放声音、不申请麦克风权限的情况下渲染音频并读取采样值，音频栈的差异同样可形成设备指纹。',
        '使用抗指纹浏览器或关闭 JavaScript。'
      ));

      findings.push(U.finding(
        'fingerprint.fonts.entropy',
        'medium',
        '字体渲染与字体集合构成高熵指纹',
        '通过 Canvas 文本宽度、ClientRects 排版尺寸可以推断系统可用字体与字体渲染细节，这类测量不需要任何授权，且不会出现可见提示。',
        '使用抗指纹浏览器，或在浏览器设置中收紧字体与 Canvas 相关能力。'
      ));

      findings.push(U.finding(
        'fingerprint.rects',
        'low',
        'ClientRects 排版尺寸会泄露字体度量差异',
        '页面可以通过临时隐藏元素读取文本的亚像素宽高，这些尺寸与字体、字号和引擎排版实现相关；单独使用区分度有限，但常与其他信号组合。',
        '这类被动测量无法通过常规权限弹窗阻止，建议使用抗指纹浏览器。'
      ));

      findings.push(U.finding(
        'fingerprint.combination',
        'medium',
        '多信号组合会显著提高可区分度',
        'Canvas、WebGL、音频、字体、排版与 UA/屏幕等信号都不需要授权即可采集，组合后的粗略熵估算约 ' +
          typicalTotal + ' bit；真实环境通常达不到全部信号，但仍可能把用户缩小到很小的人群。',
        '尽量减少不必要的浏览器特征暴露：使用抗指纹浏览器、关闭 JavaScript，或至少启用浏览器自带的防追踪随机化。'
      ));

      // ---------------- artifacts ----------------
      var gallery = [];
      if (canvasResult.previewDataUrl && isImageDataUrl(canvasResult.previewDataUrl)) {
        gallery.push({
          label: 'Canvas 2D 渲染预览',
          dataUrl: canvasResult.previewDataUrl,
          width: CANVAS_W,
          height: CANVAS_H,
          note: '仅本机 Canvas 生成，未上传'
        });
      }
      if (webglResult.previewDataUrl && isImageDataUrl(webglResult.previewDataUrl)) {
        gallery.push({
          label: 'WebGL 渲染预览',
          dataUrl: webglResult.previewDataUrl,
          width: 320,
          height: 160,
          note: '时间无关着色器输出，仅本机生成'
        });
      }

      var badges = [{
        title: '指纹信号可用性',
        items: [
          { label: 'Canvas 2D', state: canvasResult.supported ? 'yes' : 'no', note: canvasResult.supported ? '可离屏渲染并读取' : '不可用' },
          { label: 'toDataURL', state: canvasResult.toDataUrlOk ? 'yes' : 'no', note: canvasResult.toDataUrlOk ? '可导出 PNG' : '被限制或返回空白' },
          { label: 'WebGL', state: webglResult.supported ? (webglResult.shaderOk ? 'yes' : 'partial') : 'no', note: webglResult.supported ? webglResult.context : '不可用' },
          { label: '离线音频', state: audioResult.supported ? (audioHash ? 'yes' : 'partial') : 'no', note: audioResult.supported ? '不发声、无需麦克风' : '不可用' },
          { label: 'ClientRects', state: rectsResult.supported ? 'yes' : 'no', note: rectsResult.supported ? '排版尺寸可读取' : '不可用' }
        ]
      }];

      var bars = [{
        title: '启发式熵估算（不是实测唯一性）',
        items: entropyRows.map(function (item) {
          return {
            label: item.label,
            value: item.bits,
            max: 10,
            text: item.bits ? item.bits.toFixed(1) + ' bit' : '不可用',
            tone: item.bits ? 'info' : 'ok'
          };
        })
      }];

      var matrices = [];

      matrices.push({
        title: 'Canvas 2D 能力矩阵',
        headers: ['特性', '结果', '说明'],
        rows: (canvasResult.capabilities && canvasResult.capabilities.length)
          ? canvasResult.capabilities.map(function (item) { return [item.name, item.result, item.note || '']; })
          : [['Canvas 2D', '不可用', canvasResult.error || '无法创建上下文']]
      });

      matrices.push({
        title: '两次渲染一致性检测',
        headers: ['信号', '检测方式', '结果', '说明'],
        rows: [
          [
            'Canvas 2D',
            '两份独立画布分别比较 dataURL 与像素采样',
            consistencyResult(canvasResult.consistent),
            canvasRandomText
          ],
          ['WebGL（同上下文）', '同一上下文连续渲染两次后 readPixels', consistencyResult(webglResult.consistentSameContext), '时间无关着色器理论上应完全一致'],
          ['WebGL（新上下文）', '关闭第一个上下文后重建再渲染', consistencyResult(webglResult.consistentNewContext), webglResult.errorMessage || '检测按上下文随机化'],
          ['离线音频', '两次独立 OfflineAudioContext 渲染并散列采样', consistencyResult(audioResult.consistent), audioResult.consistency || '未比较']
        ]
      });

      var glParamRows = [];
      if (webglResult.supported) {
        glParamRows.push(['上下文', webglResult.context, '']);
        if (webglResult.params.VERSION) glParamRows.push(['GL 版本', String(webglResult.params.VERSION), '']);
        if (webglResult.params.SHADING_LANGUAGE_VERSION) glParamRows.push(['着色器语言', String(webglResult.params.SHADING_LANGUAGE_VERSION), '']);
        glParamRows.push(['厂商（masked）', webglResult.vendor || '未暴露', '']);
        glParamRows.push(['渲染器（masked）', webglResult.renderer || '未暴露', '']);
        glParamRows.push(['非遮蔽渲染器', webglResult.unmaskedRenderer || '未暴露（可能被隐私设置屏蔽）', '']);
        if (webglResult.params.MAX_TEXTURE_SIZE) glParamRows.push(['最大纹理尺寸', String(webglResult.params.MAX_TEXTURE_SIZE), '']);
        glParamRows.push([
          '颜色位深',
          ['RED', 'GREEN', 'BLUE', 'ALPHA'].map(function (k) {
            return (webglResult.params[k + '_BITS'] === undefined ? '?' : webglResult.params[k + '_BITS']);
          }).join(' / '),
          ''
        ]);
        glParamRows.push(['扩展数量', String(webglResult.extensionCount || 0), (webglResult.extensionSamples || []).slice(0, 4).join(', ')]);
      } else {
        glParamRows.push(['WebGL', '不可用', webglResult.error || '']);
      }
      matrices.push({
        title: 'WebGL 上下文参数（摘要）',
        headers: ['项目', '值', '备注'],
        rows: glParamRows
      });

      var artifacts = {
        badges: badges,
        bars: bars,
        gallery: gallery,
        matrices: matrices,
        entropy: entropyRows.map(function (item) {
          return {
            label: item.label,
            bits: item.bits,
            note: item.note + (item.bits ? '（约 ' + item.min + '–' + item.max + ' bit）' : '（本机不可用）')
          };
        }),
        code: [{
          title: 'Math 原始值（toPrecision(15)）',
          text: (mathResult.items || []).join('\n'),
          note: '不同 JS 引擎/CPU 在末位可能存在差异'
        }]
      };

      // ---------------- raw ----------------
      var entropyContext = {};
      try {
        entropyContext.uaLength = String(navigator.userAgent || '').length;
        entropyContext.languageCount = (navigator.languages && navigator.languages.length) || 0;
        entropyContext.colorDepth = window.screen ? screen.colorDepth : null;
      } catch (e) { /* ignore */ }

      raw = {
        method: {
          canvas: '固定 480×160 离屏画布绘制渐变/圆弧/贝塞尔/阴影/混合模式/亚像素文字，读取 ImageData 与 dataURL；用两份独立画布比较随机化',
          webgl: '固定 256×128 离屏画布，时间无关着色器渲染后 readPixels；同上下文与新建上下文各比较一次；用 WEBGL_lose_context 释放',
          audio: 'OfflineAudioContext 振荡器 → DynamicsCompressor → BiquadFilter → destination，渲染 1 秒后按 1e-4 量化散列；两次独立渲染比较随机化',
          math: '22 组固定输入的 Math 函数结果，toPrecision(15) 后散列',
          rects: '绝对定位隐藏容器内 6 组不同字体/字号/字距元素，读取 getBoundingClientRect 与容器 scroll 尺寸后移除',
          entropy: '启发式熵估算，不是实测唯一性，也不是概率。'
        },
        canvas: {
          supported: canvasResult.supported,
          error: canvasResult.error || '',
          toDataUrlOk: canvasResult.toDataUrlOk,
          toDataUrlError: canvasResult.toDataUrlError || '',
          dataUrlLength: canvasResult.dataUrlLength,
          opaqueRatio: canvasResult.opaqueRatio,
          pixelHash: canvasResult.pixelHash,
          dataUrlHash: canvasResult.dataUrlHash,
          hash: canvasHash,
          consistency: canvasResult.consistency,
          measurementText: canvasResult.measurementText,
          capabilities: canvasResult.capabilities
        },
        webgl: {
          supported: webglResult.supported,
          error: webglResult.error || '',
          context: webglResult.context,
          shaderOk: webglResult.shaderOk,
          shaderLog: webglResult.shaderLog || '',
          pixelHash: webglResult.pixelHash,
          hash: webglHash,
          consistentSameContext: webglResult.consistentSameContext,
          consistentNewContext: webglResult.consistentNewContext,
          params: webglResult.params,
          vendor: webglResult.vendor,
          renderer: webglResult.renderer,
          unmaskedVendor: webglResult.unmaskedVendor,
          unmaskedRenderer: webglResult.unmaskedRenderer,
          extensionCount: webglResult.extensionCount,
          extensionSamples: webglResult.extensionSamples,
          newContextNote: webglResult.errorMessage || ''
        },
        audio: {
          supported: audioResult.supported,
          error: audioResult.error || '',
          configLabel: audioResult.configLabel,
          sampleRate: audioResult.sampleRate,
          channels: audioResult.channels,
          length: audioResult.length,
          sampleCount: audioResult.sampleCount,
          hash: audioHash,
          consistent: audioResult.consistent,
          consistency: audioResult.consistency,
          firstSamples: audioResult.firstSamples,
          energy: audioResult.energy,
          mean: audioResult.mean,
          peak: audioResult.peak
        },
        math: {
          hash: mathHash,
          items: mathResult.items
        },
        rects: {
          supported: rectsResult.supported,
          error: rectsResult.error || '',
          hash: rectsHash,
          count: rectsResult.count,
          samples: rectsResult.samples,
          scrollWidth: rectsResult.scrollWidth,
          scrollHeight: rectsResult.scrollHeight,
          removed: rectsResult.removed
        },
        entropy: entropyRows.map(function (item) {
          return { label: item.label, bits: item.bits, range: [item.min, item.max], note: item.note };
        }),
        entropyTotal: { typical: typicalTotal, min: minTotal, max: maxTotal, unit: 'bit' },
        entropyContext: entropyContext
      };

      progress('指纹采集完成');

      return {
        groups: groups,
        artifacts: artifacts,
        facts: facts,
        findings: findings,
        hashSignals: hashSignals,
        raw: raw
      };
      } catch (err) {
        return failureResult('指纹采集异常：' + String((err && err.message) || err));
      }
    }
  });
})();
