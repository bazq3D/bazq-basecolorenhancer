// State Management
const state = {
  splitRatio: 0.5,
  isExporting: false,
  // Levels data for both channels
  levels: {
    master: { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255 },
    r: { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255, fill: 1.0 },
    g: { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255, fill: 1.0 }
  },
  activeChannel: 'linked', // 'linked', 'red', 'green'
  
  // Textures state
  textures: {
    base: { loaded: false, image: null, width: 0, height: 0, fileType: null },
    normal: { loaded: false, image: null, width: 0, height: 0, fileType: null }
  },
  
  // Layer visibility state
  layers: {
    group1: true,
    levelsR: true,
    levelsG: true,
    base: true
  },
  
  // Selected layer
  selectedLayerId: 'layer-levels-r',
  
  // Viewport Zoom & Pan
  viewport: {
    zoom: 1.0,
    panX: 0,
    panY: 0,
    isDragging: false,
    startX: 0,
    startY: 0
  },
  
  // texconv engine status
  texconvReady: false
};

// WebGL Globals
let gl = null;
let shaderProgram = null;
let glTextures = { base: null, normal: null };
let positionBuffer = null;

// DOM Elements
const elements = {
  texIndicator: document.getElementById('texconv-status-indicator'),
  texText: document.getElementById('texconv-status-text'),
  retryDownloadBtn: document.getElementById('retry-download-btn'),
  
  // Slots
  baseDropzone: document.getElementById('base-dropzone'),
  normalDropzone: document.getElementById('normal-dropzone'),
  basePreview: document.getElementById('base-preview'),
  normalPreview: document.getElementById('normal-preview'),
  clearBaseBtn: document.getElementById('clear-base-btn'),
  clearNormalBtn: document.getElementById('clear-normal-btn'),
  
  // Viewport
  canvasContainer: document.getElementById('canvas-container'),
  placeholder: document.getElementById('viewport-placeholder'),
  glCanvas: document.getElementById('gl-canvas'),
  splitSliderContainer: document.getElementById('split-slider-container'),
  splitLine: document.getElementById('split-line'),
  zoomFitBtn: document.getElementById('zoom-fit-btn'),
  zoom100Btn: document.getElementById('zoom-100-btn'),
  zoomVal: document.getElementById('zoom-value'),
  
  // Export
  exportFormat: document.getElementById('export-format'),
  ddsCompressionGroup: document.getElementById('dds-compression-group'),
  ddsCompression: document.getElementById('dds-compression'),
  ddsMipmapsGroup: document.getElementById('dds-mipmaps-group'),
  ddsMipmaps: document.getElementById('dds-mipmaps'),
  exportBtn: document.getElementById('export-btn'),
  
  // Histogram
  histogramCanvas: document.getElementById('histogram-canvas'),
  
  // Levels UI Inputs
  resetLevelsBtn: document.getElementById('reset-levels-btn'),
  tabLinked: document.getElementById('tab-linked'),
  tabRed: document.getElementById('tab-red'),
  tabGreen: document.getElementById('tab-green'),
  
  inputMinVal: document.getElementById('input-min-val'),
  inputMinSlider: document.getElementById('input-min-slider'),
  inputGammaVal: document.getElementById('input-gamma-val'),
  inputGammaSlider: document.getElementById('input-gamma-slider'),
  inputMaxVal: document.getElementById('input-max-val'),
  inputMaxSlider: document.getElementById('input-max-slider'),
  
  outputMinVal: document.getElementById('output-min-val'),
  outputMinSlider: document.getElementById('output-min-slider'),
  outputMaxVal: document.getElementById('output-max-val'),
  outputMaxSlider: document.getElementById('output-max-slider'),
  
  // Layers Tree
  layersPlaceholder: document.getElementById('layers-placeholder'),
  layerLevelsR: document.getElementById('layer-levels-r'),
  layerLevelsG: document.getElementById('layer-levels-g'),
  layerBaseColor: document.getElementById('layer-base-color'),
  
  // Layer Toggles
  toggleLevelsRBtn: document.getElementById('toggle-levels-r-btn'),
  toggleLevelsGBtn: document.getElementById('toggle-levels-g-btn'),
  toggleBaseBtn: document.getElementById('toggle-base-btn'),
  baseLayerThumb: document.getElementById('base-layer-thumb'),
  
  // Fill controls
  layerFillSlider: document.getElementById('layer-fill-slider'),
  layerFillValue: document.getElementById('layer-fill-value')
};

// Initialize Application
function init() {
  setupEventListeners();
  loadPreferences();
  setupWebGL();
  checkTexconvStatus();
  updateLevelsSlidersUI();
  updateLayerSelectionUI();
  updateLayersVisibilityUI();
  
  // Handle updates from backend download
  if (window.api) {
    window.api.onTexconvStatus((data) => {
      updateTexconvStatus(data);
    });
  } else {
    updateTexconvStatus({ ready: false, error: "Tarayıcı önizleme modu (Sınırlı DDS desteği)" });
  }
}

// ----------------------------------------------------
// 1. Texconv Downloader & Status Handler
// ----------------------------------------------------
async function checkTexconvStatus() {
  if (!window.api) return;
  try {
    const status = await window.api.getTexconvStatus();
    updateTexconvStatus(status);
  } catch (err) {
    console.error("Failed to check status", err);
  }
}

function updateTexconvStatus(status) {
  state.texconvReady = status.ready;
  if (!elements.texIndicator || !elements.texText || !elements.retryDownloadBtn) return;
  
  if (status.ready) {
    elements.texIndicator.className = "status-indicator success";
    elements.texText.textContent = "DDS Engine Active (Compression Ready)";
    elements.retryDownloadBtn.classList.add('hidden');
  } else if (status.downloading) {
    elements.texIndicator.className = "status-indicator warning";
    const prog = status.progress >= 0 ? ` (${status.progress}%)` : "";
    elements.texText.textContent = `Downloading DDS Engine${prog}...`;
    elements.retryDownloadBtn.classList.add('hidden');
  } else {
    elements.texIndicator.className = "status-indicator danger";
    elements.texText.textContent = status.error || "DDS Engine Not Found";
    elements.retryDownloadBtn.classList.remove('hidden');
  }
}

// ----------------------------------------------------
// 2. WebGL Pipeline
// ----------------------------------------------------
const vertexShaderSource = `
  attribute vec2 a_position;
  varying vec2 v_texCoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    // Convert to normalized texture coordinate, flipped vertically for standard image formats
    v_texCoord = a_position * 0.5 + 0.5;
    v_texCoord.y = 1.0 - v_texCoord.y;
  }
`;

const fragmentShaderSource = `
  precision mediump float;
  varying vec2 v_texCoord;
  
  uniform sampler2D u_baseTexture;
  uniform sampler2D u_normalTexture;
  
  uniform bool u_hasBase;
  uniform bool u_hasNormal;
  
  uniform bool u_showBase;
  uniform bool u_showRLevels;
  uniform bool u_showGLevels;
  
  // Levels Red
  uniform float u_rInMin;
  uniform float u_rGamma;
  uniform float u_rInMax;
  uniform float u_rOutMin;
  uniform float u_rOutMax;
  uniform float u_rFill;
  
  // Levels Green
  uniform float u_gInMin;
  uniform float u_gGamma;
  uniform float u_gInMax;
  uniform float u_gOutMin;
  uniform float u_gOutMax;
  uniform float u_gFill;

  // Split-screen comparison ratio
  uniform float u_splitRatio;
  
  float applyLevels(float val, float inMin, float gamma, float inMax, float outMin, float outMax) {
    float valNorm = clamp((val - inMin) / (inMax - inMin), 0.0, 1.0);
    valNorm = pow(valNorm, 1.0 / gamma);
    return valNorm * (outMax - outMin) + outMin;
  }
  
  void main() {
    vec4 base = vec4(1.0);
    
    if (u_hasBase && u_showBase) {
      base = texture2D(u_baseTexture, v_texCoord);
    } else if (u_showBase) {
      base = vec4(1.0);
    } else {
      base = vec4(0.0, 0.0, 0.0, 0.0);
    }
    
    // Only apply modifications on the right side of the split line
    if (v_texCoord.x >= u_splitRatio) {
      if (u_hasNormal) {
        vec4 normal = texture2D(u_normalTexture, v_texCoord);
        
        float rMultiplier = 1.0;
        if (u_showRLevels) {
          float rAdjusted = applyLevels(normal.r, u_rInMin, u_rGamma, u_rInMax, u_rOutMin, u_rOutMax);
          rMultiplier = mix(1.0, rAdjusted, u_rFill);
        }
        
        float gMultiplier = 1.0;
        if (u_showGLevels) {
          float gAdjusted = applyLevels(normal.g, u_gInMin, u_gGamma, u_gInMax, u_gOutMin, u_gOutMax);
          gMultiplier = mix(1.0, gAdjusted, u_gFill);
        }
        
        base.rgb = base.rgb * rMultiplier * gMultiplier;
      }
    }
    
    gl_FragColor = base;
  }
`;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error("Shader compiling failed: ", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function setupWebGL() {
  gl = elements.glCanvas.getContext("webgl", { preserveDrawingBuffer: true });
  if (!gl) {
    alert("WebGL not supported! Cannot run real-time texture blender.");
    return;
  }

  const vs = createShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);
  
  shaderProgram = gl.createProgram();
  gl.attachShader(shaderProgram, vs);
  gl.attachShader(shaderProgram, fs);
  gl.linkProgram(shaderProgram);

  if (!gl.getProgramParameter(shaderProgram, gl.LINK_STATUS)) {
    console.error("WebGL program link error:", gl.getProgramInfoLog(shaderProgram));
    return;
  }

  // Define canvas quad geometry
  const vertices = new Float32Array([
    -1.0, -1.0,
     1.0, -1.0,
    -1.0,  1.0,
    -1.0,  1.0,
     1.0, -1.0,
     1.0,  1.0,
  ]);

  positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

  // Initialize textures
  glTextures.base = createGLTexture();
  glTextures.normal = createGLTexture();
}

function createGLTexture() {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

function bindTextureImage(tex, img) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
}

function renderCanvas() {
  if (!gl) return;

  const width = elements.glCanvas.width;
  const height = elements.glCanvas.height;
  gl.viewport(0, 0, width, height);
  gl.clearColor(0.0, 0.0, 0.0, 0.0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.useProgram(shaderProgram);

  // Bind base texture
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, glTextures.base);
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_baseTexture"), 0);

  // Bind normal texture
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, glTextures.normal);
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_normalTexture"), 1);

  // Uniform toggles
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_hasBase"), state.textures.base.loaded);
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_hasNormal"), state.textures.normal.loaded);
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_showBase"), state.layers.base);
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_showRLevels"), state.layers.levelsR);
  gl.uniform1i(gl.getUniformLocation(shaderProgram, "u_showGLevels"), state.layers.levelsG);

  // Uniform levels R (divided by 255.0 for shaders)
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_rInMin"), state.levels.r.inMin / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_rGamma"), state.levels.r.gamma);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_rInMax"), state.levels.r.inMax / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_rOutMin"), state.levels.r.outMin / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_rOutMax"), state.levels.r.outMax / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_rFill"), state.levels.r.fill);

  // Uniform levels G (divided by 255.0 for shaders)
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_gInMin"), state.levels.g.inMin / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_gGamma"), state.levels.g.gamma);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_gInMax"), state.levels.g.inMax / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_gOutMin"), state.levels.g.outMin / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_gOutMax"), state.levels.g.outMax / 255.0);
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_gFill"), state.levels.g.fill);

  // Pass split ratio (only active when comparing, bypassed during export)
  const isSplitActive = state.textures.normal.loaded && !state.isExporting;
  gl.uniform1f(gl.getUniformLocation(shaderProgram, "u_splitRatio"), isSplitActive ? state.splitRatio : 0.0);

  // Position attributes
  const positionLocation = gl.getAttribLocation(shaderProgram, "a_position");
  gl.enableVertexAttribArray(positionLocation);
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// ----------------------------------------------------
// 3. Viewport Zoom & Pan
// ----------------------------------------------------
function updateCanvasTransform() {
  const transformStr = `translate(${state.viewport.panX}px, ${state.viewport.panY}px) scale(${state.viewport.zoom})`;
  elements.glCanvas.style.transform = transformStr;
  if (elements.splitSliderContainer) {
    elements.splitSliderContainer.style.transform = transformStr;
  }
  elements.zoomVal.textContent = `${Math.round(state.viewport.zoom * 100)}%`;
}

function zoomToFit() {
  if (!state.textures.base.loaded && !state.textures.normal.loaded) {
    state.viewport.zoom = 1.0;
    state.viewport.panX = 0;
    state.viewport.panY = 0;
    updateCanvasTransform();
    return;
  }

  // Get dimensions
  const texW = state.textures.base.loaded ? state.textures.base.width : state.textures.normal.width;
  const texH = state.textures.base.loaded ? state.textures.base.height : state.textures.normal.height;
  
  const containerW = elements.canvasContainer.clientWidth - 40;
  const containerH = elements.canvasContainer.clientHeight - 40;

  const scaleX = containerW / texW;
  const scaleY = containerH / texH;
  
  state.viewport.zoom = Math.min(scaleX, scaleY, 1.0); // Fit but don't upscale beyond 100% on fit
  state.viewport.panX = 0;
  state.viewport.panY = 0;
  updateCanvasTransform();
}

// ----------------------------------------------------
// 4. Histogram Generator
// ----------------------------------------------------
function drawHistogram() {
  const hCanvas = elements.histogramCanvas;
  const hCtx = hCanvas.getContext('2d');
  
  // Set drawing dims
  const w = hCanvas.width = hCanvas.parentElement.clientWidth;
  const h = hCanvas.height = 96;
  
  hCtx.fillStyle = '#121214';
  hCtx.fillRect(0, 0, w, h);

  if (!state.textures.normal.loaded) {
    // Draw empty grid
    hCtx.strokeStyle = '#2e2e36';
    hCtx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const x = (w / 4) * i;
      hCtx.beginPath();
      hCtx.moveTo(x, 0);
      hCtx.lineTo(x, h);
      hCtx.stroke();
    }
    return;
  }

  // Compute normal map channel distribution
  const img = state.textures.normal.image;
  
  // Draw onto hidden helper canvas to read pixels (small resolution for quick check)
  const calcCanvas = document.createElement('canvas');
  calcCanvas.width = 128;
  calcCanvas.height = 128;
  const calcCtx = calcCanvas.getContext('2d');
  calcCtx.drawImage(img, 0, 0, 128, 128);
  
  let data;
  try {
    data = calcCtx.getImageData(0, 0, 128, 128).data;
  } catch (err) {
    console.error("Histogram read blocked by security: ", err);
    return;
  }

  const rHist = new Array(256).fill(0);
  const gHist = new Array(256).fill(0);

  // Compute LUT for Red and Green channel levels adjustments
  const lutR = new Uint8Array(256);
  const lutG = new Uint8Array(256);

  function getAdjustedVal(val, lev) {
    const v = val / 255;
    const inMin = lev.inMin / 255;
    const inMax = lev.inMax / 255;
    const outMin = lev.outMin / 255;
    const outMax = lev.outMax / 255;

    // Apply levels input clamp
    let valNorm = (v - inMin) / (inMax - inMin);
    valNorm = Math.max(0, Math.min(1, valNorm));

    // Apply gamma
    valNorm = Math.pow(valNorm, 1.0 / lev.gamma);

    // Apply levels output mapping
    const adjusted = valNorm * (outMax - outMin) + outMin;

    // Blend with original (fill option)
    const finalVal = 1.0 * (1.0 - lev.fill) + adjusted * lev.fill;
    return Math.round(finalVal * 255);
  }

  for (let i = 0; i < 256; i++) {
    lutR[i] = getAdjustedVal(i, state.levels.r);
    lutG[i] = getAdjustedVal(i, state.levels.g);
  }

  for (let i = 0; i < data.length; i += 4) {
    rHist[lutR[data[i]]]++;       // R channel adjusted
    gHist[lutG[data[i + 1]]]++;   // G channel adjusted
  }

  // Get max height to normalize
  const maxVal = Math.max(...rHist, ...gHist, 1);

  // Helper draw function for path
  function drawChannelPath(hist, colorFill, colorStroke) {
    hCtx.beginPath();
    hCtx.moveTo(0, h);

    for (let x = 0; x < 256; x++) {
      const px = (x / 255) * w;
      const py = h - (hist[x] / maxVal) * (h - 10);
      hCtx.lineTo(px, py);
    }
    hCtx.lineTo(w, h);
    hCtx.closePath();

    hCtx.fillStyle = colorFill;
    hCtx.fill();
    hCtx.strokeStyle = colorStroke;
    hCtx.lineWidth = 1.5;
    hCtx.stroke();
  }

  // Render overlays
  if (state.activeChannel === 'red' || state.activeChannel === 'linked') {
    drawChannelPath(rHist, 'rgba(255, 71, 87, 0.25)', '#ff4757');
  }
  if (state.activeChannel === 'green' || state.activeChannel === 'linked') {
    drawChannelPath(gHist, 'rgba(46, 213, 115, 0.25)', '#2ed573');
  }
}

// ----------------------------------------------------
// 5. File Import & Processing
// ----------------------------------------------------
async function handleFileImport(file, slot) {
  const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
  
  if (ext === '.dds') {
    // DDS needs conversion by backend
    try {
      // Set loader text in UI
      if (elements.texText) elements.texText.textContent = "Converting DDS...";
      if (elements.texIndicator) elements.texIndicator.className = "status-indicator warning";
      
      const result = await window.api.convertDdsToPng(file.path);
      
      checkTexconvStatus(); // Restore status
      
      loadTextureFromUrl(result.dataUrl, slot, 'dds');
    } catch (err) {
      alert(`Failed to load DDS: ${err.message}`);
      checkTexconvStatus();
    }
  } else if (['.png', '.jpg', '.jpeg'].includes(ext)) {
    if (!window.api) {
      // Browser fallback: load via FileReader
      const reader = new FileReader();
      reader.onload = (e) => {
        loadTextureFromUrl(e.target.result, slot, ext.replace('.', ''));
      };
      reader.readAsDataURL(file);
    } else {
      // Electron path: read file directly via backend
      try {
        const dataUrl = await window.api.loadFileAsDataUrl(file.path);
        loadTextureFromUrl(dataUrl, slot, ext.replace('.', ''));
      } catch (err) {
        alert(`Failed to load image: ${err.message}`);
      }
    }
  } else {
    alert("Unsupported file format! Please upload PNG, JPG, or DDS files only.");
  }
}

function loadTextureFromUrl(url, slot, type) {
  const img = new Image();
  img.onload = () => {
    state.textures[slot].image = img;
    state.textures[slot].width = img.width;
    state.textures[slot].height = img.height;
    state.textures[slot].loaded = true;
    state.textures[slot].fileType = type;

    if (slot === 'base') {
      elements.basePreview.src = url;
      elements.basePreview.classList.remove('hidden');
      elements.clearBaseBtn.classList.remove('hidden');
      elements.baseDropzone.querySelector('.drop-zone-content').classList.add('hidden');
      
      // Update Layer list thumbnail
      elements.baseLayerThumb.innerHTML = `<img src="${url}" />`;
      
      // Auto-set canvas size to base dimensions if it is the first loaded texture
      if (!state.textures.normal.loaded) {
        elements.glCanvas.width = img.width;
        elements.glCanvas.height = img.height;
      }
    } else {
      elements.normalPreview.src = url;
      elements.normalPreview.classList.remove('hidden');
      elements.clearNormalBtn.classList.remove('hidden');
      elements.normalDropzone.querySelector('.drop-zone-content').classList.add('hidden');
      
      // Calculate normal map dimensions and size canvas if base not loaded
      if (!state.textures.base.loaded) {
        elements.glCanvas.width = img.width;
        elements.glCanvas.height = img.height;
      }
      
      drawHistogram();
    }

    // Refresh GL bindings
    if (slot === 'base') {
      bindTextureImage(glTextures.base, img);
    } else {
      bindTextureImage(glTextures.normal, img);
    }

    // Update UI states
    elements.placeholder.classList.add('hidden');
    elements.glCanvas.classList.remove('hidden');
    elements.exportBtn.removeAttribute('disabled');

    // Show split screen overlay when normal texture is loaded
    if (slot === 'normal') {
      elements.splitSliderContainer.classList.remove('hidden');
      elements.splitLine.style.left = '50%';
      state.splitRatio = 0.5;
    }
    syncSplitSliderSize();

    zoomToFit();
    updateLayersVisibilityUI();
    renderCanvas();
  };
  img.src = url;
}

function syncSplitSliderSize() {
  if (elements.splitSliderContainer) {
    elements.splitSliderContainer.style.width = `${elements.glCanvas.width}px`;
    elements.splitSliderContainer.style.height = `${elements.glCanvas.height}px`;
  }
}

function clearSlot(slot) {
  state.textures[slot].loaded = false;
  state.textures[slot].image = null;
  state.textures[slot].width = 0;
  state.textures[slot].height = 0;
  state.textures[slot].fileType = null;

  if (slot === 'base') {
    elements.basePreview.src = "";
    elements.basePreview.classList.add('hidden');
    elements.clearBaseBtn.classList.add('hidden');
    elements.baseDropzone.querySelector('.drop-zone-content').classList.remove('hidden');
    elements.baseLayerThumb.innerHTML = `<svg viewBox="0 0 24 24"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>`;
    
    // Bind transparent texture
    gl.bindTexture(gl.TEXTURE_2D, glTextures.base);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  } else {
    elements.normalPreview.src = "";
    elements.normalPreview.classList.add('hidden');
    elements.clearNormalBtn.classList.add('hidden');
    elements.normalDropzone.querySelector('.drop-zone-content').classList.remove('hidden');
    
    // Bind neutral normal (flat normal map: RGB 128,128,255)
    gl.bindTexture(gl.TEXTURE_2D, glTextures.normal);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
    
    drawHistogram();
  }

  // If both empty, show placeholder
  if (!state.textures.base.loaded && !state.textures.normal.loaded) {
    elements.placeholder.classList.remove('hidden');
    elements.glCanvas.classList.add('hidden');
    elements.exportBtn.setAttribute('disabled', 'true');
  } else {
    // Re-adjust size to remaining loaded texture
    const active = state.textures.base.loaded ? 'base' : 'normal';
    elements.glCanvas.width = state.textures[active].width;
    elements.glCanvas.height = state.textures[active].height;
  }

  // Hide split screen overlay when normal texture is cleared
  if (slot === 'normal') {
    elements.splitSliderContainer.classList.add('hidden');
  }
  syncSplitSliderSize();

  zoomToFit();
  updateLayersVisibilityUI();
  renderCanvas();
}

// ----------------------------------------------------
// 6. Levels Sliders Controller
function updateLevelsSlidersUI() {
  const ch = state.activeChannel === 'linked' ? 'master' : (state.activeChannel === 'green' ? 'g' : 'r');
  const currentLevels = state.levels[ch];

  // Sync inputs and range sliders
  elements.inputMinVal.value = currentLevels.inMin;
  elements.inputMinSlider.value = currentLevels.inMin;
  
  elements.inputGammaVal.value = currentLevels.gamma.toFixed(2);
  elements.inputGammaSlider.value = Math.round(currentLevels.gamma * 100);
  
  elements.inputMaxVal.value = currentLevels.inMax;
  elements.inputMaxSlider.value = currentLevels.inMax;
  
  elements.outputMinVal.value = currentLevels.outMin;
  elements.outputMinSlider.value = currentLevels.outMin;
  
  elements.outputMaxVal.value = currentLevels.outMax;
  elements.outputMaxSlider.value = currentLevels.outMax;

  // Sync ghost sliders if we are in linked mode
  if (state.activeChannel === 'linked') {
    document.getElementById('input-min-slider-r').value = state.levels.r.inMin;
    document.getElementById('input-gamma-slider-r').value = Math.round(state.levels.r.gamma * 100);
    document.getElementById('input-max-slider-r').value = state.levels.r.inMax;
    document.getElementById('output-min-slider-r').value = state.levels.r.outMin;
    document.getElementById('output-max-slider-r').value = state.levels.r.outMax;

    document.getElementById('input-min-slider-g').value = state.levels.g.inMin;
    document.getElementById('input-gamma-slider-g').value = Math.round(state.levels.g.gamma * 100);
    document.getElementById('input-max-slider-g').value = state.levels.g.inMax;
    document.getElementById('output-min-slider-g').value = state.levels.g.outMin;
    document.getElementById('output-max-slider-g').value = state.levels.g.outMax;
  }

  // Add distinct colors for Red/Green channel active states
  const slidersContainer = document.querySelector('.levels-sliders');
  slidersContainer.classList.remove('theme-red', 'theme-green', 'theme-linked');
  if (state.activeChannel === 'red') slidersContainer.classList.add('theme-red');
  else if (state.activeChannel === 'green') slidersContainer.classList.add('theme-green');
  else slidersContainer.classList.add('theme-linked');
}

function handleLevelChange(property, val) {
  // Update state
  if (state.activeChannel === 'linked') {
    // Proportional drag logic: compute shift delta on master channel
    const oldVal = state.levels.master[property];
    const delta = val - oldVal;
    
    // Apply delta to Red and Green channels proportionally
    applyShiftDelta(property, delta);

    // Update master values with bounds
    if (property === 'inMin') {
      state.levels.master.inMin = Math.max(0, Math.min(state.levels.master.inMax - 2, val));
    } else if (property === 'inMax') {
      state.levels.master.inMax = Math.max(state.levels.master.inMin + 2, Math.min(255, val));
    } else if (property === 'gamma') {
      state.levels.master.gamma = Math.max(0.01, Math.min(9.99, val));
    } else if (property === 'outMin') {
      state.levels.master.outMin = Math.max(0, Math.min(state.levels.master.outMax - 2, val));
    } else if (property === 'outMax') {
      state.levels.master.outMax = Math.max(state.levels.master.outMin + 2, Math.min(255, val));
    }
  } else {
    const ch = state.activeChannel === 'green' ? 'g' : 'r';
    state.levels[ch][property] = val;

    // Prevent input min/max overlapping
    if (property === 'inMin') {
      if (state.levels[ch].inMin >= state.levels[ch].inMax) {
        state.levels[ch].inMax = Math.min(val + 2, 255);
        elements.inputMaxVal.value = state.levels[ch].inMax;
        elements.inputMaxSlider.value = state.levels[ch].inMax;
      }
    } else if (property === 'inMax') {
      if (state.levels[ch].inMax <= state.levels[ch].inMin) {
        state.levels[ch].inMin = Math.max(val - 2, 0);
        elements.inputMinVal.value = state.levels[ch].inMin;
        elements.inputMinSlider.value = state.levels[ch].inMin;
      }
    }
  }

  // Keep ghost sliders updated in real time as the user drags
  if (state.activeChannel === 'linked') {
    document.getElementById(`input-min-slider-r`).value = state.levels.r.inMin;
    document.getElementById(`input-min-slider-g`).value = state.levels.g.inMin;
    document.getElementById(`input-gamma-slider-r`).value = Math.round(state.levels.r.gamma * 100);
    document.getElementById(`input-gamma-slider-g`).value = Math.round(state.levels.g.gamma * 100);
    document.getElementById(`input-max-slider-r`).value = state.levels.r.inMax;
    document.getElementById(`input-max-slider-g`).value = state.levels.g.inMax;
    document.getElementById(`output-min-slider-r`).value = state.levels.r.outMin;
    document.getElementById(`output-min-slider-g`).value = state.levels.g.outMin;
    document.getElementById(`output-max-slider-r`).value = state.levels.r.outMax;
    document.getElementById(`output-max-slider-g`).value = state.levels.g.outMax;
  }

  savePreferences();
  renderCanvas();
  drawHistogram();
}

function applyShiftDelta(property, delta) {
  ['r', 'g'].forEach(ch => {
    let current = state.levels[ch][property];
    let target = current + delta;
    
    // Apply property-specific validation limits
    if (property === 'inMin') {
      state.levels[ch].inMin = Math.max(0, Math.min(state.levels[ch].inMax - 2, target));
    } else if (property === 'inMax') {
      state.levels[ch].inMax = Math.max(state.levels[ch].inMin + 2, Math.min(255, target));
    } else if (property === 'gamma') {
      state.levels[ch].gamma = Math.max(0.01, Math.min(9.99, target));
    } else if (property === 'outMin') {
      state.levels[ch].outMin = Math.max(0, Math.min(state.levels[ch].outMax - 2, target));
    } else if (property === 'outMax') {
      state.levels[ch].outMax = Math.max(state.levels[ch].outMin + 2, Math.min(255, target));
    }
  });
}

function resetLevels() {
  if (state.activeChannel === 'linked' || state.activeChannel === 'red') {
    state.levels.r = { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255, fill: state.levels.r.fill };
  }
  if (state.activeChannel === 'linked' || state.activeChannel === 'green') {
    state.levels.g = { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255, fill: state.levels.g.fill };
  }
  if (state.activeChannel === 'linked') {
    state.levels.master = { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255 };
  }
  updateLevelsSlidersUI();
  savePreferences();
  renderCanvas();
  drawHistogram();
}

// ----------------------------------------------------
// 7. Layers Tree Panel Navigation
// ----------------------------------------------------
function updateLayerSelectionUI() {
  // Remove selection from all
  elements.layerLevelsR.classList.remove('selected');
  elements.layerLevelsG.classList.remove('selected');
  elements.layerBaseColor.classList.remove('selected');

  // Select active
  if (state.activeChannel === 'linked') {
    // If Linked mode, select both channel layers to show they are linked
    elements.layerLevelsR.classList.add('selected');
    elements.layerLevelsG.classList.add('selected');
    
    // Enable and update fill slider
    elements.layerFillSlider.removeAttribute('disabled');
    const fillVal = Math.round(state.levels.r.fill * 100);
    elements.layerFillSlider.value = fillVal;
    elements.layerFillValue.textContent = fillVal + '%';
  } else if (state.selectedLayerId === 'layer-levels-r') {
    elements.layerLevelsR.classList.add('selected');
    
    // Enable and update fill slider
    elements.layerFillSlider.removeAttribute('disabled');
    const fillVal = Math.round(state.levels.r.fill * 100);
    elements.layerFillSlider.value = fillVal;
    elements.layerFillValue.textContent = fillVal + '%';
  } else if (state.selectedLayerId === 'layer-levels-g') {
    elements.layerLevelsG.classList.add('selected');
    
    // Enable and update fill slider
    elements.layerFillSlider.removeAttribute('disabled');
    const fillVal = Math.round(state.levels.g.fill * 100);
    elements.layerFillSlider.value = fillVal;
    elements.layerFillValue.textContent = fillVal + '%';
  } else if (state.selectedLayerId === 'layer-base-color') {
    elements.layerBaseColor.classList.add('selected');
    
    // Disable fill slider (Base color has no blending fill)
    elements.layerFillSlider.setAttribute('disabled', 'true');
    elements.layerFillSlider.value = 100;
    elements.layerFillValue.textContent = 'N/A';
  }
}

function updateLayersVisibilityUI() {
  const baseLoaded = state.textures.base.loaded;
  const normalLoaded = state.textures.normal.loaded;

  // Show/hide placeholders and layer rows
  if (!baseLoaded && !normalLoaded) {
    elements.layersPlaceholder.classList.remove('hidden');
    elements.layerLevelsR.classList.add('hidden');
    elements.layerLevelsG.classList.add('hidden');
    elements.layerBaseColor.classList.add('hidden');
    
    elements.layerFillSlider.setAttribute('disabled', 'true');
    elements.layerFillSlider.value = 100;
    elements.layerFillValue.textContent = 'N/A';
    return;
  }

  elements.layersPlaceholder.classList.add('hidden');

  if (normalLoaded) {
    elements.layerLevelsR.classList.remove('hidden');
    elements.layerLevelsG.classList.remove('hidden');
  } else {
    elements.layerLevelsR.classList.add('hidden');
    elements.layerLevelsG.classList.add('hidden');
  }

  if (baseLoaded) {
    elements.layerBaseColor.classList.remove('hidden');
  } else {
    elements.layerBaseColor.classList.add('hidden');
  }
}

// ----------------------------------------------------
// 8. Event Listeners Setup
// ----------------------------------------------------
function setupEventListeners() {
  
  // texconv install trigger
  if (elements.retryDownloadBtn) {
    elements.retryDownloadBtn.addEventListener('click', () => {
      if (window.api) {
        window.api.retryDownload();
      }
    });
  }

  function triggerFileSelector(slot) {
    if (!window.api) {
      // Browser fallback: trigger standard file input (fully synchronous context)
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png, image/jpeg';
      input.onchange = (evt) => {
        if (evt.target.files.length > 0) {
          handleFileImport(evt.target.files[0], slot);
        }
      };
      input.click();
      return;
    }
    
    // Electron path: run asynchronously
    (async () => {
      const options = {
        title: slot === 'base' ? 'Select Base Color Texture' : 'Select Normal Map Texture',
        filters: [
          { name: 'Texture Files', extensions: ['png', 'jpg', 'jpeg', 'dds'] },
          { name: 'DirectDraw Surface (.dds)', extensions: ['dds'] },
          { name: 'Image Files (.png, .jpg)', extensions: ['png', 'jpg', 'jpeg'] }
        ],
        properties: ['openFile']
      };

      const result = await window.api.selectFile(options);
      if (result && !result.canceled && result.filePaths.length > 0) {
        const filePath = result.filePaths[0];
        // Create virtual file object since path is the only thing we need
        const fileObj = {
          name: filePath.substring(filePath.lastIndexOf('\\') + 1),
          path: filePath
        };
        handleFileImport(fileObj, slot);
      }
    })();
  }

  // Browser button select dialogs
  document.querySelectorAll('.select-file-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const slot = e.target.getAttribute('data-slot');
      triggerFileSelector(slot);
    });
  });

  // Clear slots buttons
  elements.clearBaseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    clearSlot('base');
  });
  elements.clearNormalBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    clearSlot('normal');
  });

  // Drag & drop dropzones
  setupDragDrop(elements.baseDropzone, 'base');
  setupDragDrop(elements.normalDropzone, 'normal');

  function setupDragDrop(zone, slot) {
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('dragover');
    });
    
    zone.addEventListener('dragleave', () => {
      zone.classList.remove('dragover');
    });
    
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');
      
      if (e.dataTransfer.files.length > 0) {
        handleFileImport(e.dataTransfer.files[0], slot);
      }
    });

    zone.addEventListener('click', () => {
      triggerFileSelector(slot);
    });
  }

  // Viewport zoom fitting
  elements.zoomFitBtn.addEventListener('click', zoomToFit);
  elements.zoom100Btn.addEventListener('click', () => {
    state.viewport.zoom = 1.0;
    state.viewport.panX = 0;
    state.viewport.panY = 0;
    updateCanvasTransform();
  });

  // Viewport Pan/Zoom Events
  elements.canvasContainer.addEventListener('wheel', (e) => {
    if (!state.textures.base.loaded && !state.textures.normal.loaded) return;
    e.preventDefault();
    
    const zoomFactor = 1.1;
    const oldZoom = state.viewport.zoom;
    
    if (e.deltaY < 0) {
      state.viewport.zoom = Math.min(state.viewport.zoom * zoomFactor, 15.0);
    } else {
      state.viewport.zoom = Math.max(state.viewport.zoom / zoomFactor, 0.05);
    }

    // Zoom around mouse cursor position
    const rect = elements.canvasContainer.getBoundingClientRect();
    const mouseX = e.clientX - rect.left - rect.width / 2;
    const mouseY = e.clientY - rect.top - rect.height / 2;

    state.viewport.panX = mouseX - (mouseX - state.viewport.panX) * (state.viewport.zoom / oldZoom);
    state.viewport.panY = mouseY - (mouseY - state.viewport.panY) * (state.viewport.zoom / oldZoom);

    updateCanvasTransform();
  });

  elements.glCanvas.addEventListener('mousedown', (e) => {
    e.preventDefault();
    // Allow dragging with Left or Middle click
    if (e.button === 0 || e.button === 1) {
      state.viewport.isDragging = true;
      state.viewport.startX = e.clientX - state.viewport.panX;
      state.viewport.startY = e.clientY - state.viewport.panY;
      elements.glCanvas.style.cursor = 'grabbing';
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (state.viewport.isDragging) {
      state.viewport.panX = e.clientX - state.viewport.startX;
      state.viewport.panY = e.clientY - state.viewport.startY;
      updateCanvasTransform();
    }
  });

  window.addEventListener('mouseup', () => {
    if (state.viewport.isDragging) {
      state.viewport.isDragging = false;
      elements.glCanvas.style.cursor = 'grab';
    }
  });

  // Comparison split screen dragging logic
  let isDraggingSplit = false;

  elements.splitLine.addEventListener('mousedown', (e) => {
    isDraggingSplit = true;
    e.stopPropagation();
    e.preventDefault();
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDraggingSplit) return;
    
    const rect = elements.splitSliderContainer.getBoundingClientRect();
    let ratio = (e.clientX - rect.left) / rect.width;
    ratio = Math.max(0.0, Math.min(1.0, ratio));
    
    state.splitRatio = ratio;
    elements.splitLine.style.left = `${ratio * 100}%`;
    renderCanvas();
  });

  window.addEventListener('mouseup', () => {
    isDraggingSplit = false;
  });

  // Levels tabs selection
  elements.tabLinked.addEventListener('click', () => {
    setActiveChannel('linked');
  });
  elements.tabRed.addEventListener('click', () => {
    setActiveChannel('red');
  });
  elements.tabGreen.addEventListener('click', () => {
    setActiveChannel('green');
  });

  function setActiveChannel(ch) {
    elements.tabLinked.classList.remove('active');
    elements.tabRed.classList.remove('active');
    elements.tabGreen.classList.remove('active');
    
    if (ch === 'linked') elements.tabLinked.classList.add('active');
    else if (ch === 'red') elements.tabRed.classList.add('active');
    else if (ch === 'green') elements.tabGreen.classList.add('active');

    state.activeChannel = ch;

    // Recalculate master levels as the average of r and g when switching to linked mode
    if (ch === 'linked') {
      state.levels.master = {
        inMin: Math.round((state.levels.r.inMin + state.levels.g.inMin) / 2),
        inMax: Math.round((state.levels.r.inMax + state.levels.g.inMax) / 2),
        gamma: parseFloat(((state.levels.r.gamma + state.levels.g.gamma) / 2).toFixed(2)),
        outMin: Math.round((state.levels.r.outMin + state.levels.g.outMin) / 2),
        outMax: Math.round((state.levels.r.outMax + state.levels.g.outMax) / 2)
      };
    }

    // Auto-select corresponding layer in tree
    if (ch === 'red') {
      state.selectedLayerId = 'layer-levels-r';
    } else if (ch === 'green') {
      state.selectedLayerId = 'layer-levels-g';
    } else if (ch === 'linked') {
      state.selectedLayerId = null;
    }
    
    savePreferences();
    updateLayerSelectionUI();
    updateLevelsSlidersUI();
    drawHistogram();
  }

  // Reset button
  elements.resetLevelsBtn.addEventListener('click', resetLevels);

  // Sliders binding
  bindSliderAndNumInput('input-min-slider', 'input-min-val', 'inMin');
  bindSliderAndNumInput('input-max-slider', 'input-max-val', 'inMax');
  bindSliderAndNumInput('output-min-slider', 'output-min-val', 'outMin');
  bindSliderAndNumInput('output-max-slider', 'output-max-val', 'outMax');

  // Gamma handles special scale (slider 1-999 mapped to 0.01 - 9.99 float)
  elements.inputGammaSlider.addEventListener('input', (e) => {
    const floatVal = parseInt(e.target.value, 10) / 100;
    elements.inputGammaVal.value = floatVal.toFixed(2);
    handleLevelChange('gamma', floatVal);
  });
  elements.inputGammaVal.addEventListener('change', (e) => {
    let val = parseFloat(e.target.value);
    if (isNaN(val)) val = 1.0;
    val = Math.max(0.01, Math.min(val, 9.99));
    e.target.value = val.toFixed(2);
    elements.inputGammaSlider.value = Math.round(val * 100);
    handleLevelChange('gamma', val);
  });

  function bindSliderAndNumInput(sliderId, numId, stateProperty) {
    const slider = document.getElementById(sliderId);
    const num = document.getElementById(numId);

    slider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      num.value = val;
      handleLevelChange(stateProperty, val);
    });

    num.addEventListener('change', (e) => {
      let val = parseInt(e.target.value, 10);
      if (isNaN(val)) val = 0;
      val = Math.max(parseInt(slider.min, 10), Math.min(val, parseInt(slider.max, 10)));
      e.target.value = val;
      slider.value = val;
      handleLevelChange(stateProperty, val);
    });
  }



  // Layer items selection
  elements.layerLevelsR.addEventListener('click', () => {
    state.selectedLayerId = 'layer-levels-r';
    updateLayerSelectionUI();
    setActiveChannel('red');
  });
  elements.layerLevelsG.addEventListener('click', () => {
    state.selectedLayerId = 'layer-levels-g';
    updateLayerSelectionUI();
    setActiveChannel('green');
  });
  elements.layerBaseColor.addEventListener('click', () => {
    state.selectedLayerId = 'layer-base-color';
    updateLayerSelectionUI();
  });

  // Layer visibility eye toggles
  elements.toggleLevelsRBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.layers.levelsR = !state.layers.levelsR;
    elements.toggleLevelsRBtn.classList.toggle('active', state.layers.levelsR);
    renderCanvas();
  });

  elements.toggleLevelsGBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.layers.levelsG = !state.layers.levelsG;
    elements.toggleLevelsGBtn.classList.toggle('active', state.layers.levelsG);
    renderCanvas();
  });

  elements.toggleBaseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.layers.base = !state.layers.base;
    elements.toggleBaseBtn.classList.toggle('active', state.layers.base);
    renderCanvas();
  });

  // Export Settings toggles
  elements.exportFormat.addEventListener('change', (e) => {
    const format = e.target.value;
    if (format === 'dds') {
      document.querySelectorAll('.dds-option').forEach(el => el.classList.remove('hidden'));
    } else {
      document.querySelectorAll('.dds-option').forEach(el => el.classList.add('hidden'));
    }
    savePreferences();
  });

  document.getElementById('dds-compression').addEventListener('change', savePreferences);
  document.getElementById('dds-mipmaps').addEventListener('change', savePreferences);
  document.getElementById('export-quality').addEventListener('change', savePreferences);
  document.getElementById('export-resolution').addEventListener('change', savePreferences);

  // Export File Process Execution
  elements.exportBtn.addEventListener('click', async () => {
    if (!state.textures.base.loaded && !state.textures.normal.loaded) return;

    const format = elements.exportFormat.value;
    const defaultName = `blended_texture.${format}`;
    
    // Browser fallback
    if (!window.api) {
      if (format === 'dds') {
        alert("DDS compression is only supported in the desktop app (Electron). Exporting as PNG.");
      }
      
      elements.exportBtn.setAttribute('disabled', 'true');
      elements.exportBtn.textContent = "Exporting...";

      try {
        const activeSlot = state.textures.base.loaded ? 'base' : 'normal';
        const nativeW = state.textures[activeSlot].width;
        const nativeH = state.textures[activeSlot].height;

        const prevW = elements.glCanvas.width;
        const prevH = elements.glCanvas.height;

        state.isExporting = true;
        elements.glCanvas.width = nativeW;
        elements.glCanvas.height = nativeH;
        renderCanvas();

        const dataUrl = elements.glCanvas.toDataURL('image/png');

        elements.glCanvas.width = prevW;
        elements.glCanvas.height = prevH;
        state.isExporting = false;
        renderCanvas();

        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `blended_texture.png`;
        a.click();
        
        alert("Image downloaded to browser!");
      } catch (err) {
        alert(`Export failed: ${err.message}`);
      } finally {
        elements.exportBtn.removeAttribute('disabled');
        elements.exportBtn.textContent = "Export";
      }
      return;
    }

    // 1. Get save destination path
    const saveOptions = {
      title: 'Select Export Destination',
      defaultPath: defaultName,
      filters: format === 'png' 
        ? [{ name: 'Portable Network Graphics (.png)', extensions: ['png'] }]
        : [{ name: 'DirectDraw Surface (.dds)', extensions: ['dds'] }]
    };

    const dialogResult = await window.api.selectSavePath(saveOptions);
    if (dialogResult && !dialogResult.canceled && dialogResult.filePath) {
      const outputPath = dialogResult.filePath;
      
      // Update UI button to exporting state
      elements.exportBtn.setAttribute('disabled', 'true');
      elements.exportBtn.textContent = "Exporting...";

      try {
        // Render at native texture resolution (1:1 scale) on screen canvas temporarily to extract base64
        const activeSlot = state.textures.base.loaded ? 'base' : 'normal';
        const nativeW = state.textures[activeSlot].width;
        const nativeH = state.textures[activeSlot].height;

        // Backup current layout dimensions
        const prevW = elements.glCanvas.width;
        const prevH = elements.glCanvas.height;

        // Resize GL surface to native size
        state.isExporting = true;
        elements.glCanvas.width = nativeW;
        elements.glCanvas.height = nativeH;
        
        // Draw scene at 1:1 scale
        renderCanvas();

        // Capture data URL
        const dataUrl = elements.glCanvas.toDataURL('image/png');

        // Restore canvas layout size and redraw screen preview
        elements.glCanvas.width = prevW;
        elements.glCanvas.height = prevH;
        state.isExporting = false;
        renderCanvas();

        // Send to main process
        if (format === 'png') {
          await window.api.savePng({ base64Data: dataUrl, outputPath: outputPath });
        } else {
          // Verify texconv is loaded
          if (!state.texconvReady) {
            throw new Error("DDS Engine (texconv.exe) is not downloaded yet! Please wait.");
          }
          
          const compression = elements.ddsCompression.value;
          const mipmaps = elements.ddsMipmaps.checked;
          const quality = document.getElementById('export-quality').value;
          const resolutionVal = document.getElementById('export-resolution').value;

          // Calculate output dimensions based on scale
          let outW = nativeW;
          let outH = nativeH;
          if (resolutionVal === '50') {
            outW = Math.round(nativeW * 0.5);
            outH = Math.round(nativeH * 0.5);
          } else if (resolutionVal === '25') {
            outW = Math.round(nativeW * 0.25);
            outH = Math.round(nativeH * 0.25);
          } else if (resolutionVal === '2048') {
            if (nativeW > 2048 || nativeH > 2048) {
              const scale = 2048 / Math.max(nativeW, nativeH);
              outW = Math.round(nativeW * scale);
              outH = Math.round(nativeH * scale);
            }
          } else if (resolutionVal === '1024') {
            if (nativeW > 1024 || nativeH > 1024) {
              const scale = 1024 / Math.max(nativeW, nativeH);
              outW = Math.round(nativeW * scale);
              outH = Math.round(nativeH * scale);
            }
          }

          await window.api.saveDds({
            base64Data: dataUrl,
            outputPath: outputPath,
            format: compression,
            mipmaps: mipmaps,
            quality: quality,
            width: outW,
            height: outH
          });
        }

        alert("Export completed successfully!");
      } catch (err) {
        alert(`Export failed: ${err.message}`);
      } finally {
        elements.exportBtn.removeAttribute('disabled');
        elements.exportBtn.textContent = "Export";
      }
    }
  });

  // Layer Fill (Dolgu) Slider Event Listener
  elements.layerFillSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    elements.layerFillValue.textContent = val + '%';
    
    const floatVal = val / 100;
    if (state.activeChannel === 'linked') {
      state.levels.r.fill = floatVal;
      state.levels.g.fill = floatVal;
    } else {
      if (state.selectedLayerId === 'layer-levels-r') {
        state.levels.r.fill = floatVal;
      } else if (state.selectedLayerId === 'layer-levels-g') {
        state.levels.g.fill = floatVal;
      }
    }
    savePreferences();
    renderCanvas();
  });

  // Window resize handler to maintain responsiveness
  window.addEventListener('resize', () => {
    if (state.textures.base.loaded || state.textures.normal.loaded) {
      drawHistogram();
    }
  });
}

// ----------------------------------------------------
// 8. User Preferences Persistence Manager
// ----------------------------------------------------
const PREFS_KEY = 'bazq-enhancer-preferences';

function savePreferences() {
  const prefs = {
    exportFormat: elements.exportFormat.value,
    ddsCompression: elements.ddsCompression.value,
    ddsMipmaps: elements.ddsMipmaps.checked,
    exportQuality: document.getElementById('export-quality')?.value || 'normal',
    exportResolution: document.getElementById('export-resolution')?.value || '100',
    levels: state.levels,
    activeChannel: state.activeChannel
  };
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

function loadPreferences() {
  try {
    const data = localStorage.getItem(PREFS_KEY);
    if (!data) return;
    const prefs = JSON.parse(data);
    
    if (prefs.exportFormat) elements.exportFormat.value = prefs.exportFormat;
    if (prefs.ddsCompression) elements.ddsCompression.value = prefs.ddsCompression;
    if (prefs.ddsMipmaps !== undefined) elements.ddsMipmaps.checked = prefs.ddsMipmaps;
    if (prefs.exportQuality && document.getElementById('export-quality')) {
      document.getElementById('export-quality').value = prefs.exportQuality;
    }
    if (prefs.exportResolution && document.getElementById('export-resolution')) {
      document.getElementById('export-resolution').value = prefs.exportResolution;
    }
    if (prefs.levels) {
      state.levels = {
        master: prefs.levels.master || { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255 },
        r: prefs.levels.r || { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255, fill: 1.0 },
        g: prefs.levels.g || { inMin: 0, gamma: 1.0, inMax: 255, outMin: 0, outMax: 255, fill: 1.0 }
      };
    }
    if (prefs.activeChannel) {
      state.activeChannel = prefs.activeChannel;
      
      // Sync the tab active states visually
      elements.tabLinked.classList.remove('active');
      elements.tabRed.classList.remove('active');
      elements.tabGreen.classList.remove('active');
      
      if (state.activeChannel === 'linked') elements.tabLinked.classList.add('active');
      else if (state.activeChannel === 'red') elements.tabRed.classList.add('active');
      else if (state.activeChannel === 'green') elements.tabGreen.classList.add('active');

      // Update selected layer mapping
      if (state.activeChannel === 'red') state.selectedLayerId = 'layer-levels-r';
      else if (state.activeChannel === 'green') state.selectedLayerId = 'layer-levels-g';
      else state.selectedLayerId = null;
    }

    // Toggle DDS options visibility based on loaded format preference
    const format = elements.exportFormat.value;
    if (format === 'dds') {
      document.querySelectorAll('.dds-option').forEach(el => el.classList.remove('hidden'));
    } else {
      document.querySelectorAll('.dds-option').forEach(el => el.classList.add('hidden'));
    }
  } catch (err) {
    console.error("Failed to load preferences:", err);
  }
}


// Start App
init();
