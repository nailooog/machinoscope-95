/*
 * 读机术 · 图形处理器
 * 只读枚举 WebGL / WebGPU 能力；无网络、无权限申请、无用户交互、无存储写入。
 * 离屏 Canvas 生成的渲染预览只在本机内存中存在。
 */
(function () {
  'use strict';

  var U = DJT.util;

  var PREVIEW_W = 320;
  var PREVIEW_H = 160;
  var TEXTURE_SIZE = 8;

  // WebGL1 / WebGL2 共有参数
  var COMMON_PARAMS = [
    'MAX_TEXTURE_SIZE',
    'MAX_RENDERBUFFER_SIZE',
    'MAX_VIEWPORT_DIMS',
    'MAX_VERTEX_ATTRIBS',
    'MAX_VERTEX_UNIFORM_VECTORS',
    'MAX_FRAGMENT_UNIFORM_VECTORS',
    'MAX_VARYING_VECTORS',
    'MAX_COMBINED_TEXTURE_IMAGE_UNITS',
    'MAX_TEXTURE_IMAGE_UNITS',
    'MAX_VERTEX_TEXTURE_IMAGE_UNITS',
    'MAX_CUBE_MAP_TEXTURE_SIZE'
  ];

  // 仅 WebGL2 参数（WebGL1 中常量不存在，读取时跳过）
  var WEBGL2_ONLY_PARAMS = [
    'MAX_SAMPLES',
    'MAX_COLOR_ATTACHMENTS',
    'MAX_DRAW_BUFFERS',
    'MAX_UNIFORM_BUFFER_BINDINGS',
    'MAX_ELEMENT_INDEX',
    'MAX_3D_TEXTURE_SIZE',
    'MAX_ARRAY_TEXTURE_LAYERS',
    'MAX_UNIFORM_BLOCK_SIZE',
    'MAX_COMBINED_UNIFORM_BLOCKS',
    'MAX_TEXTURE_LOD_BIAS'
  ];

  var ALL_PARAMS = COMMON_PARAMS.concat(WEBGL2_ONLY_PARAMS);

  var PRECISION_FORMATS = ['HIGH_FLOAT', 'MEDIUM_FLOAT', 'LOW_FLOAT', 'HIGH_INT', 'MEDIUM_INT', 'LOW_INT'];

  var WEBGPU_LIMIT_KEYS = [
    'maxTextureDimension1D',
    'maxTextureDimension2D',
    'maxTextureDimension3D',
    'maxTextureArrayLayers',
    'maxBufferSize',
    'maxStorageBufferBindingSize',
    'maxUniformBufferBindingSize',
    'maxComputeWorkgroupSizeX',
    'maxComputeWorkgroupSizeY',
    'maxComputeWorkgroupSizeZ',
    'maxComputeInvocationsPerWorkgroup',
    'maxComputeWorkgroupsPerDimension',
    'maxBindGroups',
    'maxBindingsPerBindGroup',
    'maxVertexBuffers',
    'maxSampledTexturesPerShaderStage',
    'maxStorageBuffersPerShaderStage',
    'maxColorAttachments'
  ];

  function text(value) {
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  function truncate(value, limit) {
    var s = text(value);
    return s.length > limit ? s.slice(0, limit - 1) + '…' : s;
  }

  function formatParam(value) {
    if (value === null || value === undefined) return '—';
    if (Array.isArray(value)) return value.join(' × ');
    if (typeof value === 'number') return U.formatNumber(value);
    return String(value);
  }

  function formatPrecision(precision) {
    if (!precision) return '未暴露';
    return 'range ' + precision.rangeMin + '…' + precision.rangeMax + '，precision ' + precision.precision + ' bit';
  }

  // -----------------------------------------------------------------
  // WebGL 上下文探测
  // -----------------------------------------------------------------
  function readParam(gl, name) {
    if (!gl) return null;
    return U.safe(function () {
      var constant = gl[name];
      if (constant === undefined) return null;
      var value = gl.getParameter(constant);
      if (value && typeof value.length === 'number' && typeof value !== 'string') {
        var out = [];
        for (var i = 0; i < value.length; i++) out.push(value[i]);
        return out;
      }
      return value;
    }, null);
  }

  function readExtensions(gl) {
    return U.safe(function () {
      var list = gl.getSupportedExtensions();
      return Array.isArray(list) ? U.sortStrings(list) : [];
    }, []);
  }

  function readPrecision(gl) {
    var out = { vertex: {}, fragment: {} };
    ['VERTEX_SHADER', 'FRAGMENT_SHADER'].forEach(function (stage) {
      var key = stage === 'VERTEX_SHADER' ? 'vertex' : 'fragment';
      PRECISION_FORMATS.forEach(function (format) {
        out[key][format] = U.safe(function () {
          var formatInfo = gl.getShaderPrecisionFormat(gl[stage], gl[format]);
          if (!formatInfo) return null;
          return {
            rangeMin: formatInfo.rangeMin,
            rangeMax: formatInfo.rangeMax,
            precision: formatInfo.precision
          };
        }, null);
      });
    });
    return out;
  }

  function readAttributes(gl) {
    return U.safe(function () {
      var attrs = gl.getContextAttributes() || {};
      return {
        alpha: attrs.alpha,
        antialias: attrs.antialias,
        depth: attrs.depth,
        stencil: attrs.stencil,
        premultipliedAlpha: attrs.premultipliedAlpha,
        preserveDrawingBuffer: attrs.preserveDrawingBuffer,
        powerPreference: attrs.powerPreference,
        failIfMajorPerformanceCaveat: attrs.failIfMajorPerformanceCaveat,
        desynchronized: attrs.desynchronized
      };
    }, null);
  }

  function readAnisotropy(gl) {
    return U.safe(function () {
      var ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (!ext) return null;
      var value = gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      return typeof value === 'number' ? value : null;
    }, null);
  }

  function probeContext(kind) {
    var canvas = document.createElement('canvas');
    canvas.width = PREVIEW_W;
    canvas.height = PREVIEW_H;
    var attrs = {
      alpha: false,
      antialias: false,
      depth: true,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false
    };
    var gl = U.safe(function () {
      if (kind === 'webgl2') return canvas.getContext('webgl2', attrs);
      return canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
    }, null);

    var info = {
      kind: kind,
      available: false,
      reason: '',
      vendor: null,
      renderer: null,
      unmaskedVendor: null,
      unmaskedRenderer: null,
      version: null,
      shadingLanguageVersion: null,
      debugRendererExtension: false,
      extensions: [],
      params: {},
      precision: null,
      contextAttributes: null,
      maxAnisotropy: null,
      drawingBufferWidth: null,
      drawingBufferHeight: null,
      error: null
    };

    if (!gl) {
      info.reason = kind === 'webgl2'
        ? '创建 WebGL2 上下文失败：浏览器不支持，或 WebGL 已被隐私设置、驱动黑名单禁用'
        : '创建 WebGL 上下文失败：浏览器不支持，或 WebGL 已被隐私设置、驱动黑名单禁用';
      return { info: info, canvas: canvas, gl: null };
    }

    info.available = true;
    U.safe(function () {
      info.vendor = gl.getParameter(gl.VENDOR);
      info.renderer = gl.getParameter(gl.RENDERER);
      info.version = gl.getParameter(gl.VERSION);
      info.shadingLanguageVersion = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
      var debugExtension = gl.getExtension('WEBGL_debug_renderer_info');
      if (debugExtension) {
        info.debugRendererExtension = true;
        info.unmaskedVendor = U.safe(function () {
          return gl.getParameter(debugExtension.UNMASKED_VENDOR_WEBGL);
        }, null);
        info.unmaskedRenderer = U.safe(function () {
          return gl.getParameter(debugExtension.UNMASKED_RENDERER_WEBGL);
        }, null);
      }
      info.extensions = readExtensions(gl);
      ALL_PARAMS.forEach(function (name) {
        if (kind !== 'webgl2' && WEBGL2_ONLY_PARAMS.indexOf(name) !== -1) {
          info.params[name] = null;
          return;
        }
        info.params[name] = readParam(gl, name);
      });
      info.maxAnisotropy = readAnisotropy(gl);
      info.precision = readPrecision(gl);
      info.contextAttributes = readAttributes(gl);
      info.drawingBufferWidth = gl.drawingBufferWidth;
      info.drawingBufferHeight = gl.drawingBufferHeight;
    }, null);

    return { info: info, canvas: canvas, gl: gl };
  }

  // -----------------------------------------------------------------
  // WebGL 渲染预览（渐变三角形 + 多色顶点 + 纹理采样）
  // -----------------------------------------------------------------
  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) throw new Error('createShader 返回 null');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var log = U.safe(function () { return gl.getShaderInfoLog(shader); }, '未知错误');
      gl.deleteShader(shader);
      throw new Error('着色器编译失败：' + log);
    }
    return shader;
  }

  function createProgram(gl, vertexSource, fragmentSource) {
    var vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    var fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    var program = gl.createProgram();
    if (!program) throw new Error('createProgram 返回 null');
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      var log = U.safe(function () { return gl.getProgramInfoLog(program); }, '未知错误');
      gl.deleteProgram(program);
      throw new Error('着色器链接失败：' + log);
    }
    return program;
  }

  var VERTEX_SHADER_SOURCE = [
    'attribute vec2 aPos;',
    'attribute vec3 aColor;',
    'varying vec3 vColor;',
    'varying vec2 vUv;',
    'void main() {',
    '  vColor = aColor;',
    '  vUv = aPos * 0.5 + 0.5;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FRAGMENT_SHADER_SOURCE = [
    'precision mediump float;',
    'uniform sampler2D uTex;',
    'varying vec3 vColor;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec3 tex = texture2D(uTex, vUv).rgb;',
    '  vec3 base = vec3(vUv.x, vUv.y, 0.55);',
    '  gl_FragColor = vec4(clamp(vColor * (0.35 + tex * 0.9) + base * 0.25, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  function renderPreview(canvas, gl) {
    var result = {
      ok: false,
      error: null,
      dataUrl: null,
      pixelBytes: 0,
      readOk: false,
      pixelString: null,
      width: PREVIEW_W,
      height: PREVIEW_H
    };
    if (!gl) {
      result.error = '没有可用的 WebGL 上下文';
      return result;
    }
    try {
      canvas.width = PREVIEW_W;
      canvas.height = PREVIEW_H;
      gl.viewport(0, 0, PREVIEW_W, PREVIEW_H);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0.03, 0.05, 0.1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);

      var program = createProgram(gl, VERTEX_SHADER_SOURCE, FRAGMENT_SHADER_SOURCE);
      gl.useProgram(program);

      var vertices = new Float32Array([
        // x, y, r, g, b
        -0.92, -0.86, 1.0, 0.25, 0.2,
        0.92, -0.86, 0.2, 1.0, 0.45,
        0.0, 0.92, 0.25, 0.45, 1.0
      ]);
      var vertexBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      var positionLocation = gl.getAttribLocation(program, 'aPos');
      var colorLocation = gl.getAttribLocation(program, 'aColor');
      gl.enableVertexAttribArray(positionLocation);
      gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(colorLocation);
      gl.vertexAttribPointer(colorLocation, 3, gl.FLOAT, false, 20, 8);

      // 程序化纹理（8×8），保证采样来自本机生成的数据
      var pixels = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4);
      for (var y = 0; y < TEXTURE_SIZE; y++) {
        for (var x = 0; x < TEXTURE_SIZE; x++) {
          var index = (y * TEXTURE_SIZE + x) * 4;
          pixels[index] = (x * 32 + 16) & 255;
          pixels[index + 1] = (y * 32 + 16) & 255;
          pixels[index + 2] = ((x + y) % 2 === 0) ? 220 : 40;
          pixels[index + 3] = 255;
        }
      }
      var texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, TEXTURE_SIZE, TEXTURE_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(program, 'uTex'), 0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.finish();

      // 读取像素用于散列（仅用于预览指纹，不保留图像以外的数据）
      var pixelBuffer = new Uint8Array(PREVIEW_W * PREVIEW_H * 4);
      gl.readPixels(0, 0, PREVIEW_W, PREVIEW_H, gl.RGBA, gl.UNSIGNED_BYTE, pixelBuffer);
      result.pixelBytes = pixelBuffer.length;
      result.readOk = true;
      var chunks = [];
      for (var offset = 0; offset < pixelBuffer.length; offset += 8192) {
        chunks.push(String.fromCharCode.apply(null, pixelBuffer.subarray(offset, Math.min(offset + 8192, pixelBuffer.length))));
      }
      result.pixelString = chunks.join('');

      var dataUrl = canvas.toDataURL('image/png');
      if (typeof dataUrl === 'string' && dataUrl.indexOf('data:image/png') === 0) {
        result.dataUrl = dataUrl;
      }
      result.ok = true;
    } catch (error) {
      result.error = error && error.message ? String(error.message) : '渲染预览失败';
    }
    return result;
  }

  function releaseContext(gl) {
    U.safe(function () {
      if (!gl) return;
      var extension = gl.getExtension('WEBGL_lose_context');
      if (extension && typeof extension.loseContext === 'function') {
        extension.loseContext();
      }
    }, null);
  }

  // -----------------------------------------------------------------
  // WebGPU 适配器探测（只读，不请求 device）
  // -----------------------------------------------------------------
  function readStringSet(value) {
    return U.safe(function () {
      var out = [];
      if (!value) return out;
      if (typeof value.forEach === 'function') {
        value.forEach(function (item) { out.push(String(item)); });
        return out;
      }
      if (typeof value[Symbol.iterator] === 'function') {
        for (var item of value) out.push(String(item));
      }
      return out;
    }, []);
  }

  function readAdapterInfo(adapter) {
    return U.safe(function () {
      var info = adapter.info || null;
      if (!info) return null;
      return {
        vendor: info.vendor || '',
        architecture: info.architecture || '',
        device: info.device || '',
        description: info.description || ''
      };
    }, null);
  }

  async function probeWebGPU() {
    var out = {
      apiAvailable: false,
      adapterAvailable: false,
      reason: '',
      isFallbackAdapter: null,
      info: null,
      features: [],
      limits: {},
      wgslLanguageFeatures: [],
      preferredCanvasFormat: null
    };

    var gpu = U.safe(function () { return navigator.gpu || null; }, null);
    if (!gpu || typeof gpu.requestAdapter !== 'function') {
      out.reason = '浏览器未暴露 navigator.gpu（WebGPU 不可用）';
      return out;
    }
    out.apiAvailable = true;
    out.wgslLanguageFeatures = U.sortStrings(readStringSet(U.safe(function () { return gpu.wgslLanguageFeatures; }, null)));
    out.preferredCanvasFormat = U.safe(function () { return gpu.getPreferredCanvasFormat(); }, null);

    var adapter = await U.withTimeout(
      U.safeAsync(function () { return gpu.requestAdapter(); }, null),
      2000,
      null
    );
    if (!adapter) {
      out.reason = '未获得 GPUAdapter（可能无可用适配器、被隐私设置或驱动禁用，或请求超时）';
      return out;
    }
    out.adapterAvailable = true;
    out.isFallbackAdapter = U.safe(function () {
      return typeof adapter.isFallbackAdapter === 'boolean' ? adapter.isFallbackAdapter : null;
    }, null);

    out.info = readAdapterInfo(adapter);
    if (!out.info && typeof adapter.requestAdapterInfo === 'function') {
      var legacyInfo = await U.withTimeout(
        U.safeAsync(function () { return adapter.requestAdapterInfo(); }, null),
        1500,
        null
      );
      if (legacyInfo) {
        out.info = {
          vendor: legacyInfo.vendor || '',
          architecture: legacyInfo.architecture || '',
          device: legacyInfo.device || '',
          description: legacyInfo.description || ''
        };
      }
    }

    out.features = U.sortStrings(readStringSet(U.safe(function () { return adapter.features; }, null)));
    WEBGPU_LIMIT_KEYS.forEach(function (key) {
      var value = U.safe(function () { return adapter.limits && adapter.limits[key]; }, null);
      out.limits[key] = (typeof value === 'number' && isFinite(value)) ? value : null;
    });

    return out;
  }

  // -----------------------------------------------------------------
  // GPU 字符串分类（全部为启发式推断）
  // -----------------------------------------------------------------
  function classifyGPU(webgl1, webgl2) {
    var texts = [];
    [webgl2, webgl1].forEach(function (info) {
      if (!info) return;
      [info.unmaskedRenderer, info.unmaskedVendor, info.renderer, info.vendor].forEach(function (value) {
        if (typeof value === 'string' && value) texts.push(value);
      });
    });
    var haystack = texts.join(' ');
    var lower = haystack.toLowerCase();
    var result = {
      texts: texts,
      vendors: [],
      angleBackend: null,
      angleString: null,
      software: false,
      softwareHints: [],
      virtualization: [],
      unknown: false,
      rendererConsistent: null
    };
    if (!haystack) {
      result.unknown = true;
      return result;
    }

    // ANGLE 后端
    var angleMatch = /angle\s*\(([^)]*)\)/i.exec(haystack);
    if (angleMatch) {
      result.angleString = truncate(angleMatch[0], 160);
      var inner = angleMatch[1];
      [
        ['Direct3D 11', /d3d11|direct3d11|vs_5_0|ps_5_0/i],
        ['Direct3D 9', /d3d9|direct3d9/i],
        ['Vulkan', /vulkan/i],
        ['Metal', /metal/i],
        ['OpenGL ES', /opengl\s*es|gles/i],
        ['OpenGL', /opengl/i]
      ].some(function (entry) {
        if (entry[1].test(inner)) {
          result.angleBackend = entry[0];
          return true;
        }
        return false;
      });
    }

    // 软件渲染
    [
      ['SwiftShader', /swiftshader/i],
      ['llvmpipe', /llvmpipe/i],
      ['softpipe / swrast', /softpipe|swrast/i],
      ['Microsoft Basic Render Driver', /microsoft basic render/i],
      ['软件光栅化', /software rasterizer|software renderer/i]
    ].forEach(function (entry) {
      if (entry[1].test(lower)) result.softwareHints.push(entry[0]);
    });
    result.software = result.softwareHints.length > 0;

    // 虚拟化 / 远程桌面
    [
      ['VMware SVGA', /vmware|svga/i],
      ['VirtualBox', /virtualbox|vbox/i],
      ['QEMU / virgl', /qemu|virgl/i],
      ['Parallels', /parallels/i],
      ['Hyper-V / RemoteFX', /hyper-v|remotefx|microsoft basic render/i]
    ].forEach(function (entry) {
      if (entry[1].test(lower)) result.virtualization.push(entry[0]);
    });

    // 厂商
    [
      ['NVIDIA', /nvidia|geforce|rtx|gtx|quadro|tesla/i],
      ['AMD', /\bamd\b|radeon|firepro|\bati\b/i],
      ['Intel', /intel|iris|uhd graphics|hd graphics/i],
      ['Apple', /apple|metal|m[1-4](\s|$|\b)/i],
      ['Qualcomm', /qualcomm|adreno/i],
      ['ARM', /\barm\b|mali/i],
      ['Imagination', /imagination|powervr/i],
      ['Microsoft', /microsoft/i]
    ].forEach(function (entry) {
      if (entry[1].test(lower)) result.vendors.push(entry[0]);
    });

    // WebGL1 / WebGL2 渲染器是否一致
    var rendererA = webgl1 && (webgl1.unmaskedRenderer || webgl1.renderer);
    var rendererB = webgl2 && (webgl2.unmaskedRenderer || webgl2.renderer);
    if (rendererA && rendererB) {
      result.rendererConsistent = String(rendererA).toLowerCase() === String(rendererB).toLowerCase();
    }

    return result;
  }

  // -----------------------------------------------------------------
  // 采集器注册
  // -----------------------------------------------------------------
  DJT.registerCollector({
    id: 'gpu',
    tab: 'display',
    title: '图形处理器',
    icon: 'gpu',
    order: 30,
    summary: 'WebGL / WebGPU 渲染器、限制、扩展与渲染预览',
    async run(ctx) {
      var startedAt = U.now();
      if (ctx && typeof ctx.progress === 'function') {
        U.safe(function () { ctx.progress('图形：探测 WebGL / WebGPU 能力…'); }, null);
      }

      try {
        // ---------------- WebGL ----------------
        var webgl2Probe = probeContext('webgl2');
        var webgl1Probe = probeContext('webgl1');
        var webgl2 = webgl2Probe.info;
        var webgl1 = webgl1Probe.info;
        var preview = null;
        var previewHash = null;

        // 最多创建 2 个 WebGL 上下文：优先在 WebGL2 上绘制，否则用 WebGL1
        var drawProbe = null;
        if (webgl2.available && webgl2Probe.gl) drawProbe = webgl2Probe;
        else if (webgl1.available && webgl1Probe.gl) drawProbe = webgl1Probe;

        if (drawProbe) {
          preview = renderPreview(drawProbe.canvas, drawProbe.gl);
        }

        // 先释放上下文，再计算散列（散列只依赖本地字符串）
        releaseContext(webgl2Probe.gl);
        releaseContext(webgl1Probe.gl);

        var previewInfo = {
          ok: !!(preview && preview.ok),
          error: preview ? preview.error : '没有可用的 WebGL 上下文，预览未生成',
          width: PREVIEW_W,
          height: PREVIEW_H,
          pixelBytes: preview ? preview.pixelBytes : 0,
          dataUrl: preview && preview.dataUrl ? preview.dataUrl : null,
          hash: null
        };
        if (preview && preview.pixelString) {
          previewHash = await U.sha256Hex(preview.pixelString);
          previewInfo.hash = previewHash;
        }

        // ---------------- WebGPU ----------------
        var webgpu = await probeWebGPU();

        // ---------------- 推断 ----------------
        var inference = classifyGPU(webgl1, webgl2);
        var webgpuInfoText = [webgpu.info && webgpu.info.vendor, webgpu.info && webgpu.info.architecture, webgpu.info && webgpu.info.device, webgpu.info && webgpu.info.description].join(' ').toLowerCase();
        if (/swiftshader|llvmpipe|softpipe|software/.test(webgpuInfoText)) {
          inference.software = true;
          if (inference.softwareHints.indexOf('WebGPU 软件适配器') === -1) inference.softwareHints.push('WebGPU 软件适配器');
        }
        var primaryRenderer = webgl2.unmaskedRenderer || webgl1.unmaskedRenderer || webgl2.renderer || webgl1.renderer || '';
        var primaryVendor = webgl2.unmaskedVendor || webgl1.unmaskedVendor || webgl2.vendor || webgl1.vendor || '';

        var apis = [];
        if (webgl1.available) apis.push('WebGL1');
        if (webgl2.available) apis.push('WebGL2');
        if (webgpu.adapterAvailable) apis.push('WebGPU');

        var gpuApiText = apis.length ? apis.join(' + ') : '不可用';

        // ---------------- groups ----------------
        var rendererRows = [];
        [
          ['WebGL2', webgl2],
          ['WebGL1', webgl1]
        ].forEach(function (entry) {
          var label = entry[0];
          var info = entry[1];
          rendererRows.push(U.row(label + ' 可用性', info.available ? '可用' : '不可用', {
            note: info.available ? '' : info.reason
          }));
          if (!info.available) return;
          rendererRows.push(U.row(label + ' 未脱敏渲染器（debug）', info.unmaskedRenderer || '未暴露（WEBGL_debug_renderer_info 不可用或被屏蔽）', {
            mono: true,
            copy: !!info.unmaskedRenderer
          }));
          rendererRows.push(U.row(label + ' 未脱敏厂商（debug）', info.unmaskedVendor || '未暴露', {
            mono: true
          }));
          rendererRows.push(U.row(label + ' 普通 RENDERER', info.renderer || '未暴露', { mono: true }));
          rendererRows.push(U.row(label + ' 普通 VENDOR', info.vendor || '未暴露', { mono: true }));
          rendererRows.push(U.row(label + ' 版本', info.version || '未暴露', { mono: true, copy: true }));
          rendererRows.push(U.row(label + ' GLSL 版本', info.shadingLanguageVersion || '未暴露', { mono: true }));
        });

        if (previewInfo.ok && previewInfo.dataUrl) {
          rendererRows.push(U.row('渲染预览', '已生成 ' + PREVIEW_W + ' × ' + PREVIEW_H + ' PNG（仅本机）', {
            note: '使用渐变三角形、多色顶点与程序化纹理绘制，经 readPixels 取像素散列',
            mono: false
          }));
          rendererRows.push(U.row('渲染预览像素散列', U.hashPreview(previewInfo.hash), {
            note: 'readPixels 像素数据的 SHA-256 摘要，仅用于本机对比',
            mono: true,
            copy: true
          }));
        } else {
          rendererRows.push(U.row('渲染预览', '未生成', { note: previewInfo.error }));
        }

        // WebGL 限制（主上下文优先）
        var primary = webgl2.available ? webgl2 : webgl1;
        var limitRows = [];
        [
          'MAX_TEXTURE_SIZE',
          'MAX_RENDERBUFFER_SIZE',
          'MAX_VIEWPORT_DIMS',
          'MAX_VERTEX_ATTRIBS',
          'MAX_COMBINED_TEXTURE_IMAGE_UNITS',
          'MAX_FRAGMENT_UNIFORM_VECTORS',
          'MAX_SAMPLES',
          'MAX_DRAW_BUFFERS',
          'MAX_ELEMENT_INDEX',
          'MAX_3D_TEXTURE_SIZE'
        ].forEach(function (name) {
          limitRows.push(U.row(name, formatParam(primary.params[name]), {
            note: WEBGL2_ONLY_PARAMS.indexOf(name) !== -1 && !webgl2.available ? '常量仅 WebGL2 提供' : '',
            mono: true
          }));
        });
        limitRows.push(U.row('MAX_TEXTURE_MAX_ANISOTROPY_EXT', primary.maxAnisotropy === null ? '—（扩展不可用）' : primary.maxAnisotropy, {
          note: '需要 EXT_texture_filter_anisotropic 扩展',
          mono: true
        }));
        if (primary.precision) {
          limitRows.push(U.row('顶点着色器 HIGH_FLOAT 精度', formatPrecision(primary.precision.vertex.HIGH_FLOAT), {
            note: 'getShaderPrecisionFormat 结果，反映 GPU 浮点精度能力',
            mono: true
          }));
          limitRows.push(U.row('片元着色器 HIGH_FLOAT 精度', formatPrecision(primary.precision.fragment.HIGH_FLOAT), {
            note: '高精度浮点在片元阶段对某些渲染算法很重要',
            mono: true
          }));
        }
        if (!primary.available) {
          limitRows = [U.row('WebGL 限制', '不可用', { note: '没有可读取的 WebGL 上下文' })];
        }

        // WebGL 扩展
        var extensionRows = [];
        if (webgl2.available || webgl1.available) {
          if (webgl2.available) {
            extensionRows.push(U.row('WebGL2 扩展数量', webgl2.extensions.length, { note: 'getSupportedExtensions() 返回并排序' }));
            extensionRows.push(U.row('WebGL2 扩展列表', webgl2.extensions.length ? webgl2.extensions : ['（空）'], {
              mono: true,
              note: '按字母序排列'
            }));
          }
          if (webgl1.available) {
            extensionRows.push(U.row('WebGL1 扩展数量', webgl1.extensions.length));
            extensionRows.push(U.row('WebGL1 扩展列表', webgl1.extensions.length ? webgl1.extensions : ['（空）'], {
              mono: true,
              note: '按字母序排列'
            }));
          }
          extensionRows.push(U.row('WEBGL_debug_renderer_info', webgl2.debugRendererExtension || webgl1.debugRendererExtension ? '可用（暴露未脱敏型号）' : '不可用', {
            note: '不可用时只能读取普通 VENDOR/RENDERER'
          }));
          extensionRows.push(U.row('EXT_texture_filter_anisotropic', primary.maxAnisotropy === null ? '不可用' : '可用（最大 ' + U.formatNumber(primary.maxAnisotropy) + 'x）', {
            note: '各向异性纹理过滤能力'
          }));
          var compressed = U.unique((webgl2.extensions || []).concat(webgl1.extensions || []).filter(function (name) {
            return /compressed_texture|etc1|s3tc|astc|bptc|pvrtc|atc/i.test(name);
          }));
          extensionRows.push(U.row('压缩纹理相关扩展', compressed.length ? compressed : '未发现', {
            note: '不同 GPU 支持的压缩纹理格式不同，也是常见指纹来源',
            mono: true
          }));
        } else {
          extensionRows.push(U.row('WebGL 扩展', '不可用', { note: '没有可读取的 WebGL 上下文' }));
        }

        // WebGPU 适配器
        var webgpuRows = [];
        webgpuRows.push(U.row('WebGPU API', webgpu.apiAvailable ? '存在（navigator.gpu）' : '不存在', {
          note: webgpu.apiAvailable ? '未请求 GPUDevice，仅读取适配器信息' : webgpu.reason
        }));
        webgpuRows.push(U.row('适配器获取', webgpu.adapterAvailable ? '成功' : '未获取', {
          note: webgpu.adapterAvailable ? '' : webgpu.reason
        }));
        if (webgpu.adapterAvailable) {
          var info = webgpu.info || {};
          webgpuRows.push(U.row('适配器厂商', text(info.vendor), { mono: true }));
          webgpuRows.push(U.row('适配器架构', text(info.architecture), { mono: true }));
          webgpuRows.push(U.row('适配器设备', text(info.device), { mono: true }));
          webgpuRows.push(U.row('适配器描述', text(info.description), { mono: true, copy: true }));
          var fallbackText;
          if (typeof webgpu.isFallbackAdapter === 'boolean') {
            fallbackText = webgpu.isFallbackAdapter ? '是（很可能为软件实现）' : '否';
          } else if (/swiftshader|llvmpipe|softpipe|software/.test(webgpuInfoText)) {
            fallbackText = '未知（适配器标识为软件实现）';
          } else {
            fallbackText = '未知';
          }
          webgpuRows.push(U.row('是否为回退适配器', fallbackText, {
            note: 'adapter.isFallbackAdapter（部分浏览器不再暴露该属性），软件回退实现通常性能较低'
          }));
          webgpuRows.push(U.row('特性数量', webgpu.features.length));
          webgpuRows.push(U.row('特性列表', webgpu.features.length ? webgpu.features : ['（无扩展特性）'], { mono: true }));
          webgpuRows.push(U.row('WGSL 语言特性', webgpu.wgslLanguageFeatures.length ? webgpu.wgslLanguageFeatures : '未暴露', { mono: true }));
          webgpuRows.push(U.row('首选画布格式', text(webgpu.preferredCanvasFormat), { mono: true }));
        } else if (!webgpu.apiAvailable) {
          webgpuRows.push(U.row('适配器信息', '未暴露', { note: '浏览器未提供 WebGPU' }));
        }

        // WebGPU 限制
        var webgpuLimitRows = [];
        if (webgpu.adapterAvailable) {
          WEBGPU_LIMIT_KEYS.forEach(function (key) {
            webgpuLimitRows.push(U.row(key, webgpu.limits[key] === null ? '未暴露' : U.formatNumber(webgpu.limits[key]), { mono: true }));
          });
        } else {
          webgpuLimitRows.push(U.row('WebGPU 限制', '未获取适配器，无法读取', { note: webgpu.reason }));
        }

        // GPU 推断
        var inferenceRows = [];
        inferenceRows.push(U.row('厂商推断', inference.vendors.length ? inference.vendors.join(' / ') : (primaryVendor ? primaryVendor + '（未匹配到已知厂商关键词）' : '未知'), {
          note: '根据未脱敏渲染器字符串启发式匹配，仅供参考'
        }));
        inferenceRows.push(U.row('ANGLE 后端推断', inference.angleBackend || '未检测到 ANGLE 字符串', {
          note: inference.angleString ? '原始片段：' + inference.angleString : '渲染器字符串中未出现 ANGLE (...)'
        }));
        inferenceRows.push(U.row('软件渲染迹象', inference.software ? '疑似：' + inference.softwareHints.join('、') : '未发现', {
          note: '软件渲染通常意味着无 GPU 加速、headless/容器环境，或浏览器关闭了硬件加速'
        }));
        inferenceRows.push(U.row('虚拟化 / 远程环境迹象', inference.virtualization.length ? inference.virtualization.join(' / ') : '未发现', {
          note: '虚拟机、远程桌面或容器中的 GPU 字符串特征'
        }));
        inferenceRows.push(U.row('WebGL1 / WebGL2 渲染器一致性', inference.rendererConsistent === null ? '无法比较（缺少渲染器字符串）' : (inference.rendererConsistent ? '一致' : '不一致（浏览器可能使用了不同后端）'), {
          note: '正常情况下同一设备两次读取应一致'
        }));
        inferenceRows.push(U.row('可用图形 API', gpuApiText, { note: 'WebGPU 只读取适配器信息，未申请 GPUDevice' }));
        inferenceRows.push(U.row('说明', '以上推断均为启发式判断，受浏览器隐私设置、ANGLE 字符串格式与驱动差异影响，不能作为准确结论。'));

        var groups = [
          U.group('WebGL 渲染器', rendererRows),
          U.group('WebGL 限制', limitRows, { note: '完整 WebGL1 / WebGL2 参数对比见下方“WebGL 参数对比”表格' }),
          U.group('WebGL 扩展', extensionRows),
          U.group('WebGPU 适配器', webgpuRows),
          U.group('WebGPU 限制', webgpuLimitRows),
          U.group('GPU 推断', inferenceRows, { note: '推断结果仅用于解释字符串特征，不构成对硬件型号的确认' })
        ];

        // ---------------- facts ----------------
        var facts = {
          gpuVendor: truncate(inference.vendors.length ? inference.vendors.join(' / ') : (primaryVendor || '未暴露'), 40),
          gpuRenderer: primaryRenderer ? truncate(primaryRenderer, 90) : '未暴露',
          gpuApi: gpuApiText
        };

        // ---------------- hashSignals ----------------
        var webglSignalSource = [
          'vendor=' + (webgl2.unmaskedVendor || webgl1.unmaskedVendor || webgl2.vendor || webgl1.vendor || ''),
          'renderer=' + primaryRenderer,
          'version=' + (webgl2.version || webgl1.version || ''),
          'glsl=' + (webgl2.shadingLanguageVersion || webgl1.shadingLanguageVersion || ''),
          'ext2=' + U.sortStrings(webgl2.extensions || []).join(','),
          'ext1=' + U.sortStrings(webgl1.extensions || []).join(','),
          'limits=' + ALL_PARAMS.map(function (name) {
              return name + ':' + formatParam((webgl2.available ? webgl2 : webgl1).params[name]);
            }).join(','),
          'aniso=' + text((webgl2.available ? webgl2 : webgl1).maxAnisotropy),
          'preview=' + text(previewInfo.hash)
        ].join('|');

        var hashSignals = {
          'gpu.webgl': await U.sha256Hex(webglSignalSource)
        };
        if (webgpu.adapterAvailable) {
          hashSignals['gpu.webgpu'] = await U.sha256Hex([
            'vendor=' + text(webgpu.info && webgpu.info.vendor),
            'arch=' + text(webgpu.info && webgpu.info.architecture),
            'device=' + text(webgpu.info && webgpu.info.device),
            'desc=' + text(webgpu.info && webgpu.info.description),
            'fallback=' + text(webgpu.isFallbackAdapter),
            'features=' + webgpu.features.join(','),
            'format=' + text(webgpu.preferredCanvasFormat)
          ].join('|'));
        }

        // ---------------- artifacts ----------------
        var badges = [{
          title: '图形能力',
          items: [
            { label: 'WebGL2', state: webgl2.available ? 'yes' : 'no', note: webgl2.available ? '可用' : '不可用' },
            { label: 'WebGL1', state: webgl1.available ? 'yes' : 'no', note: webgl1.available ? '可用' : '不可用' },
            { label: 'WebGPU', state: webgpu.adapterAvailable ? 'yes' : (webgpu.apiAvailable ? 'partial' : 'no'), note: webgpu.adapterAvailable ? '适配器可用' : (webgpu.apiAvailable ? 'API 存在但未获取适配器' : '不可用') },
            { label: '调试渲染器信息', state: (webgl2.debugRendererExtension || webgl1.debugRendererExtension) ? 'yes' : 'no', note: (webgl2.unmaskedRenderer || webgl1.unmaskedRenderer) ? '已读取' : '未暴露' },
            { label: '软件渲染', state: inference.software ? 'yes' : 'no', note: inference.software ? inference.softwareHints.join('、') : '未发现' }
          ]
        }];

        var gallery = [];
        if (previewInfo.ok && previewInfo.dataUrl) {
          gallery.push({
            label: 'WebGL 渲染预览',
            dataUrl: previewInfo.dataUrl,
            width: PREVIEW_W,
            height: PREVIEW_H,
            note: '离屏 Canvas 绘制（渐变三角形 + 多色 + 纹理采样），仅本机生成'
          });
        }

        var matrixRows = ALL_PARAMS.map(function (name) {
          return [name, formatParam(webgl1.params[name]), formatParam(webgl2.params[name])];
        });
        matrixRows.push(['MAX_TEXTURE_MAX_ANISOTROPY_EXT', webgl1.maxAnisotropy === null ? '—' : U.formatNumber(webgl1.maxAnisotropy), webgl2.maxAnisotropy === null ? '—' : U.formatNumber(webgl2.maxAnisotropy)]);

        var matrices = [{
          title: 'WebGL 参数对比',
          headers: ['参数', 'WebGL1', 'WebGL2'],
          rows: matrixRows,
          mono: true
        }];
        if (webgpu.adapterAvailable) {
          matrices.push({
            title: 'WebGPU 适配器限制',
            headers: ['限制项', '值'],
            rows: WEBGPU_LIMIT_KEYS.map(function (key) {
              return [key, webgpu.limits[key] === null ? '未暴露' : U.formatNumber(webgpu.limits[key])];
            }),
            mono: true
          });
        }

        // ---------------- findings ----------------
        var findings = [];
        if (webgl1.available || webgl2.available) {
          findings.push(U.finding(
            'fingerprint.webgl',
            'high',
            'WebGL 可读取显卡型号与大量硬件能力',
            '任意网页无需授权即可读取未脱敏的 GPU 厂商、型号、驱动字符串、扩展列表与数十项硬件上限，并通过绘制像素的细微差异形成跨站稳定的指纹。' +
              (inference.software ? '当前环境疑似软件渲染；软件渲染的实现差异同样具有可区分性。' : ''),
            '使用抗指纹浏览器或关闭 JavaScript；部分浏览器可屏蔽 WEBGL_debug_renderer_info，但普通渲染器字符串与像素差异仍可用。'
          ));
        }
        if (webgpu.adapterAvailable) {
          findings.push(U.finding(
            'fingerprint.webgpu',
            'medium',
            'WebGPU 适配器信息同样可被动读取',
            'WebGPU 会暴露新的适配器标识、特性与限制集合，且不同实现的默认限制值差异明显，可与其他信号组合用于设备识别。',
            '关注可识别性时，可在浏览器设置中禁用 WebGPU 或使用限制图形 API 的隐私配置。'
          ));
        }

        var raw = {
          webgl1: webgl1,
          webgl2: webgl2,
          preview: {
            ok: previewInfo.ok,
            error: previewInfo.error,
            width: previewInfo.width,
            height: previewInfo.height,
            pixelBytes: previewInfo.pixelBytes,
            hash: previewInfo.hash,
            hasDataUrl: !!previewInfo.dataUrl
          },
          webgpu: webgpu,
          inference: inference,
          apis: apis,
          hashSignals: hashSignals,
          timingMs: Math.round((U.now() - startedAt) * 10) / 10
        };

        return {
          groups: groups,
          artifacts: {
            badges: badges,
            gallery: gallery,
            matrices: matrices
          },
          facts: facts,
          findings: findings,
          hashSignals: hashSignals,
          raw: raw
        };
      } catch (error) {
        // 异常路径也返回结构完整的结果，不向 app 抛出；尽力释放已创建的 WebGL 上下文
        U.safe(function () {
          if (typeof webgl2Probe !== 'undefined' && webgl2Probe) releaseContext(webgl2Probe.gl);
          if (typeof webgl1Probe !== 'undefined' && webgl1Probe) releaseContext(webgl1Probe.gl);
        }, null);
        return {
          groups: [U.group('采集异常', [
            U.row('说明', '图形能力采集过程中出现异常，WebGL / WebGPU 数据可能不完整。'),
            U.row('异常信息', error && error.message ? String(error.message) : String(error), { mono: true })
          ])],
          artifacts: {
            badges: [{ title: '图形能力', items: [{ label: '状态', state: 'info', note: '采集异常' }] }]
          },
          facts: { gpuApi: '采集异常' },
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
