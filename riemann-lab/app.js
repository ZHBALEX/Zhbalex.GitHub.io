import { CASES } from './solver.js';

const $ = (id) => document.getElementById(id);
const canvas = $('flow-canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const colorCanvas = $('colorbar');
const colorCtx = colorCanvas.getContext('2d');
const raster = document.createElement('canvas');
const rasterCtx = raster.getContext('2d', { alpha: false });
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const caseMap = new Map(CASES.map((item) => [item.id, item]));
let generation = 0;
let frame = null;
let view = 'density';
let currentConfig = null;
let simStatus = 'initializing';
let toastTimer;
let renderTimer = null;
let lastRenderTime = 0;

const viewMeta = {
  density: { title: '密度场', symbol: 'ρ', explanation: '颜色表示无量纲密度，显示当前计算网格上的解。' },
  pressure: { title: '压力场', symbol: 'p', explanation: '颜色表示无量纲压力，帮助辨认压缩与膨胀区域。' },
  speed: { title: '速度大小', symbol: '|u|', explanation: '颜色表示速度大小 √(u² + v²)，不表示速度方向。' },
  schlieren: { title: '数值纹影', symbol: '|∇ρ|', explanation: '纹影 = exp(−8 |∇ρ| / max |∇ρ|)，暗线突出密度间断。' },
  contour: { title: '密度等值线', symbol: 'ρ', explanation: '从当前密度场提取 22 条等值线，采用 marching squares。' }
};

const stops = [
  [0, [36, 33, 99]], [.13, [43, 87, 179]], [.28, [28, 157, 195]],
  [.43, [55, 205, 174]], [.58, [159, 227, 108]], [.72, [239, 226, 80]],
  [.86, [249, 147, 52]], [1, [179, 34, 49]]
];
const palette = new Uint8ClampedArray(256 * 3);
for (let k = 0; k < 256; k++) {
  const value = k / 255;
  let j = 0;
  while (j < stops.length - 2 && value > stops[j + 1][0]) j++;
  const f = (value - stops[j][0]) / (stops[j + 1][0] - stops[j][0]);
  for (let c = 0; c < 3; c++) palette[3 * k + c] = stops[j][1][c] * (1 - f) + stops[j + 1][1][c] * f;
}

function getConfig() {
  const nx = Number($('grid-select').value);
  return { nx, ny: nx, caseId: $('case-select').value, cfl: Number($('cfl-input').value), targetTime: Number($('target-time').value), gamma: 1.4, boundary: 'outflow', order: 2 };
}

function showToast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3600);
}

function updateCaseInfo() {
  const id = $('case-select').value;
  const item = caseMap.get(id);
  const descriptions = {
    riemann6: '四个接触间断相互作用，观察密度界面与旋转卷吸。',
    riemann3: '四个激波向中心相互作用，观察压缩波与接触结构。',
    sod: '沿 x 方向的一维激波管，用于检查激波、接触间断与稀疏波。'
  };
  $('case-description').textContent = descriptions[id] || item?.description || '';
  $('initial-description').textContent = id === 'sod'
    ? 'Sod 激波管：x < 0.5 为左状态，x ≥ 0.5 为右状态，沿 y 方向相同。'
    : '每个象限内为常值状态，分界位于 x = 0.5、y = 0.5。';
  const quadrants = item?.quadrants || (id === 'sod' ? { NE: [.125, 0, 0, .1], NW: [1, 0, 0, 1], SW: [1, 0, 0, 1], SE: [.125, 0, 0, .1] } : null);
  const names = { NE: '右上 NE', NW: '左上 NW', SW: '左下 SW', SE: '右下 SE' };
  $('initial-states').replaceChildren();
  if (quadrants) for (const key of ['NE', 'NW', 'SW', 'SE']) {
    const row = document.createElement('tr');
    const values = quadrants[key];
    if (!values) continue;
    for (const value of [names[key], ...values]) {
      const td = document.createElement('td');
      td.textContent = typeof value === 'number' ? value.toFixed(4).replace(/\.?0+$/, '') || '0' : value;
      row.append(td);
    }
    $('initial-states').append(row);
  }
}

function resetSimulation(notify = false) {
  const config = getConfig();
  if (!Number.isFinite(config.cfl) || config.cfl < .1 || config.cfl > .5) {
    $('cfl-input').value = '0.40';
    config.cfl = .4;
    showToast('CFL 请设为 0.10–0.50，已恢复为 0.40。');
  }
  if (!Number.isFinite(config.targetTime) || config.targetTime < .01 || config.targetTime > .6) {
    config.targetTime = caseMap.get(config.caseId)?.tEnd || .3;
    $('target-time').value = config.targetTime.toFixed(2);
    showToast('终止时间请设为 0.01–0.60，已恢复算例默认值。');
  }
  currentConfig = config;
  generation++;
  frame = null;
  $('export-png').disabled = true;
  $('export-data').disabled = true;
  simStatus = 'initializing';
  setStatus('initializing');
  $('cell-count').textContent = `${(config.nx * config.ny).toLocaleString()} 单元`;
  $('performance-note').textContent = config.nx >= 512
    ? '512² 需要较长计算时间，移动设备可能明显发热。可随时暂停；建议先用 128² 确认算例。'
    : config.nx >= 256
      ? '256² 提供更多界面细节。计算速度取决于设备；右上角显示的是物理时间。'
      : '128² 适合先看整体演化。加密网格会同时增加单步工作量和时间步数。';
  worker.postMessage({ type: 'init', generation, config });
  updateCaseInfo();
  if (notify) showToast('参数已更新，计算已重置。');
}

function setStatus(status, errorMessage = '') {
  simStatus = status;
  const isRunning = status === 'running';
  $('run-button').disabled = status === 'initializing' || status === 'error';
  $('reset-button').disabled = status === 'initializing';
  $('run-label').textContent = isRunning ? '暂停计算' : status === 'complete' ? '重新计算' : status === 'paused' ? '继续计算' : '开始计算';
  $('run-icon').textContent = isRunning ? 'Ⅱ' : '▶';
  $('status-line').className = `status-line ${status === 'error' ? 'error' : status === 'complete' ? 'complete' : ''}`;
  const labels = { ready: '已就绪 · 从初始状态开始', running: '正在计算 · 可切换视图或暂停', paused: '已暂停 · 当前结果可导出', complete: '计算完成 · 已到达终止时间', initializing: '正在初始化网格与求解器' };
  $('status-line').textContent = errorMessage || labels[status] || status;
}

function pretty(value, digits = 4) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function updateMetrics(data) {
  $('plot-time').textContent = data.t.toFixed(4);
  $('metric-time').textContent = data.t.toFixed(4);
  $('metric-steps').textContent = data.steps.toLocaleString();
  $('metric-elapsed').innerHTML = `${(data.computeMs / 1000).toFixed(1)} <small>s</small>`;
  $('metric-rate').innerHTML = `${data.cellRate ? (data.cellRate / 1e6).toFixed(2) : '—'} <small>Mcells/s</small>`;
  const progress = Math.min(100, Math.max(0, 100 * data.t / data.targetTime));
  $('progress-fill').style.width = `${progress}%`;
  $('progress-percent').textContent = `${progress.toFixed(progress < 100 ? 1 : 0)}%`;
  document.querySelector('.progress-track').setAttribute('aria-valuenow', progress.toFixed(1));
  const d = data.diagnostics;
  $('min-density').textContent = pretty(d.minDensity);
  $('min-pressure').textContent = pretty(d.minPressure);
  $('max-mach').textContent = pretty(d.maxMach, 3);
  $('mass-balance').textContent = Number.isFinite(d.massBalanceError) ? d.massBalanceError.toExponential(1) : '—';
  const rejected = d.rejectedSteps || 0;
  const fallbacks = d.fallbackFaces || 0;
  $('solver-health').textContent = rejected || fallbacks
    ? `保持正密度、正压力 · 步长重试 ${rejected} 次 · 通量回退 ${fallbacks} 次`
    : '密度与压力均为正 · 暂无步长重试或通量回退';
  if (!(d.minDensity > 0 && d.minPressure > 0)) $('solver-health').textContent = '检测到非物理状态，请检查求解器诊断。';
  $('export-png').disabled = false;
  $('export-data').disabled = false;
  $('plot-placeholder').classList.add('hidden');
}

function valuesForView(data) {
  if (view !== 'schlieren') return data.fields[view === 'contour' ? 'density' : view];
  const { nx, ny } = data;
  const rho = data.fields.density;
  const gradient = new Float32Array(nx * ny);
  let largest = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const left = Math.max(0, i - 1), right = Math.min(nx - 1, i + 1);
    const down = Math.max(0, j - 1), up = Math.min(ny - 1, j + 1);
    const gx = (rho[j * nx + right] - rho[j * nx + left]) * nx / (right - left || 1);
    const gy = (rho[up * nx + i] - rho[down * nx + i]) * ny / (up - down || 1);
    const g = Math.hypot(gx, gy);
    gradient[j * nx + i] = g;
    largest = Math.max(largest, g);
  }
  if (largest > 0) for (let k = 0; k < gradient.length; k++) gradient[k] = Math.exp(-8 * gradient[k] / largest);
  else gradient.fill(1);
  return gradient;
}

function range(values) {
  let min = Infinity, max = -Infinity;
  for (let k = 0; k < values.length; k++) {
    if (values[k] < min) min = values[k];
    if (values[k] > max) max = values[k];
  }
  return [min, max];
}

function drawColorbar(min, max) {
  const im = colorCtx.createImageData(256, 1);
  for (let k = 0; k < 256; k++) {
    if (view === 'schlieren') im.data.set([k, k, k, 255], k * 4);
    else im.data.set([palette[3 * k], palette[3 * k + 1], palette[3 * k + 2], 255], k * 4);
  }
  const tmp = document.createElement('canvas'); tmp.width = 256; tmp.height = 1;
  tmp.getContext('2d').putImageData(im, 0, 0);
  colorCtx.drawImage(tmp, 0, 0, colorCanvas.width, colorCanvas.height);
  $('colorbar-min').textContent = pretty(min, 3);
  $('colorbar-max').textContent = pretty(max, 3);
  $('colorbar-label').textContent = view === 'schlieren' ? '纹影强度' : `${viewMeta[view].symbol} · 逐帧色标`;
}

function drawContours(data, values, min, max, box) {
  const { nx, ny } = data;
  if (max - min < 1e-12) return;
  ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.size, box.size); ctx.clip();
  ctx.lineWidth = 1.15;
  const paths = Array.from({ length: 22 }, () => new Path2D());
  const increment = (max - min) / 23;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    // Visit each cell once; only process levels that actually cross it.
    const a = values[j * nx + i], b = values[j * nx + i + 1];
    const c = values[(j + 1) * nx + i + 1], d = values[(j + 1) * nx + i];
    const first = Math.max(1, Math.ceil((Math.min(a, b, c, d) - min) / increment));
    const last = Math.min(22, Math.floor((Math.max(a, b, c, d) - min) / increment));
    if (first > last) continue;
    const cell = [a, b, c, d];
    for (let levelIndex = first; levelIndex <= last; levelIndex++) {
      const level = min + increment * levelIndex;
      const path = paths[levelIndex - 1];
      // Counter-clockwise: bottom-left, bottom-right, top-right, top-left.
      const pos = [[i + .5, j + .5], [i + 1.5, j + .5], [i + 1.5, j + 1.5], [i + .5, j + 1.5]];
      const crossings = [];
      for (let edge = 0; edge < 4; edge++) {
        const next = (edge + 1) % 4;
        if ((cell[edge] < level) !== (cell[next] < level)) {
          const f = (level - cell[edge]) / (cell[next] - cell[edge]);
          crossings.push([box.x + (pos[edge][0] + f * (pos[next][0] - pos[edge][0])) / nx * box.size, box.y + box.size - (pos[edge][1] + f * (pos[next][1] - pos[edge][1])) / ny * box.size]);
        }
      }
      if (crossings.length === 2) { path.moveTo(...crossings[0]); path.lineTo(...crossings[1]); }
      else if (crossings.length === 4) {
        // A bilinear asymptotic decider resolves saddle cells consistently.
        const q = (cell[0] - level) * (cell[2] - level) - (cell[1] - level) * (cell[3] - level);
        const pairs = q >= 0 ? [[0, 1], [2, 3]] : [[0, 3], [1, 2]];
        for (const [a, b] of pairs) { path.moveTo(...crossings[a]); path.lineTo(...crossings[b]); }
      }
    }
  }
  for (let index = 0; index < 22; index++) {
    const color = Math.round(255 * (index + 1) / 23);
    ctx.strokeStyle = `rgb(${palette[3 * color]},${palette[3 * color + 1]},${palette[3 * color + 2]})`;
    ctx.stroke(paths[index]);
  }
  ctx.restore();
}

function requestRender(immediate = false) {
  if (renderTimer !== null) clearTimeout(renderTimer);
  const delay = immediate || simStatus !== 'running' ? 0 : Math.max(0, (view === 'contour' ? 330 : 90) - (performance.now() - lastRenderTime));
  renderTimer = setTimeout(() => { renderTimer = null; render(); }, delay);
}

function render() {
  if (!frame) return;
  lastRenderTime = performance.now();
  const values = valuesForView(frame);
  let [min, max] = range(values);
  if (view === 'schlieren') { min = 0; max = 1; }
  const { nx, ny } = frame;
  const box = { x: 71, y: 30, size: 780 };
  ctx.fillStyle = '#0b1420'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  raster.width = nx; raster.height = ny;
  const pixels = rasterCtx.createImageData(nx, ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    const dest = ((ny - 1 - j) * nx + i) * 4;
    const v = max - min > 1e-12 ? Math.max(0, Math.min(255, Math.round(255 * (values[k] - min) / (max - min)))) : 128;
    pixels.data[dest] = view === 'schlieren' ? v : palette[3 * v];
    pixels.data[dest + 1] = view === 'schlieren' ? v : palette[3 * v + 1];
    pixels.data[dest + 2] = view === 'schlieren' ? v : palette[3 * v + 2];
    pixels.data[dest + 3] = 255;
  }
  if (view === 'contour') {
    ctx.fillStyle = '#f5f7f7'; ctx.fillRect(box.x, box.y, box.size, box.size);
    drawContours(frame, values, min, max, box);
  } else {
    rasterCtx.putImageData(pixels, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(raster, box.x, box.y, box.size, box.size);
  }
  ctx.strokeStyle = '#829ab0'; ctx.lineWidth = 1.2;
  ctx.strokeRect(box.x, box.y, box.size, box.size);
  ctx.fillStyle = '#a8bacb'; ctx.font = '19px ui-monospace, SFMono-Regular, Consolas, monospace';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick / 4;
    const px = box.x + value * box.size;
    const py = box.y + (1 - value) * box.size;
    ctx.beginPath(); ctx.moveTo(px, box.y + box.size); ctx.lineTo(px, box.y + box.size + 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(box.x - 6, py); ctx.lineTo(box.x, py); ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(value.toFixed(2), px, box.y + box.size + 13);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(value.toFixed(2), box.x - 14, py);
  }
  ctx.font = 'italic 23px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#d5e3ee'; ctx.fillText('x', box.x + box.size + 26, box.y + box.size + 26); ctx.fillText('y', box.x, 11);
  drawColorbar(min, max);
  canvas.setAttribute('aria-label', `${viewMeta[view].title}，${nx} 乘 ${ny} 网格，时间 ${frame.t.toFixed(4)}，最小值 ${min.toFixed(4)}，最大值 ${max.toFixed(4)}`);
}

function setView(newView) {
  view = newView;
  for (const button of document.querySelectorAll('.view-tab')) {
    const selected = button.dataset.view === view;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
  const meta = viewMeta[view];
  $('view-title').replaceChildren(document.createTextNode(`${meta.title} `));
  const symbol = document.createElement('span'); symbol.textContent = meta.symbol; $('view-title').append(symbol);
  $('view-explanation').textContent = meta.explanation;
  requestRender(true);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

worker.onmessage = ({ data }) => {
  if (data.generation !== generation) return;
  if (data.type === 'error') { setStatus('error', `计算已停止：${data.message}`); showToast(data.message); return; }
  if (data.type === 'frame') {
    frame = data;
    setStatus(data.status);
    updateMetrics(data);
    requestRender();
  }
};
worker.onerror = (event) => {
  setStatus('error', '求解器加载失败，请通过 HTTP(S) 打开此页面。');
  $('plot-placeholder').textContent = '求解器未能加载。请刷新页面，或检查控制台中的错误信息。';
  console.error(event);
};

$('run-button').addEventListener('click', () => {
  if (simStatus === 'running') worker.postMessage({ type: 'pause', generation });
  else if (simStatus === 'complete') { resetSimulation(); worker.postMessage({ type: 'start', generation }); }
  else worker.postMessage({ type: 'start', generation });
});
$('reset-button').addEventListener('click', () => resetSimulation());
$('case-select').addEventListener('change', () => { $('target-time').value = (caseMap.get($('case-select').value)?.tEnd || .3).toFixed(2); resetSimulation(true); });
for (const id of ['grid-select', 'cfl-input', 'target-time']) $(id).addEventListener('change', () => resetSimulation(true));
for (const button of document.querySelectorAll('.view-tab')) {
  button.addEventListener('click', () => setView(button.dataset.view));
  button.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll('.view-tab')];
    const index = tabs.indexOf(button);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].focus(); setView(tabs[next].dataset.view);
  });
}
$('export-png').addEventListener('click', () => {
  if (!frame) return;
  render();
  const filename = `riemann-${currentConfig.caseId}-${view}-${frame.nx}-t${frame.t.toFixed(4)}.png`;
  const output = document.createElement('canvas'); output.width = 1000; output.height = 1060;
  const c = output.getContext('2d'); c.fillStyle = '#0b1420'; c.fillRect(0, 0, output.width, output.height);
  c.fillStyle = '#edf4fa'; c.font = '25px sans-serif'; c.fillText(`Riemann Lab · ${viewMeta[view].title}`, 50, 48);
  c.fillStyle = '#a8bacb'; c.font = '17px monospace'; c.fillText(`${currentConfig.caseId}  |  ${frame.nx} × ${frame.ny}  |  t = ${frame.t.toFixed(6)}  |  CFL = ${currentConfig.cfl}`, 50, 81);
  c.drawImage(canvas, 50, 103, 900, 870);
  c.drawImage(colorCanvas, 160, 991, 680, 13);
  c.fillStyle = '#a8bacb'; c.font = '16px monospace'; c.textAlign = 'right'; c.fillText($('colorbar-min').textContent, 145, 1005); c.textAlign = 'left'; c.fillText($('colorbar-max').textContent, 855, 1005);
  c.font = '13px sans-serif'; c.fillText('Euler · MUSCL / HLLC · SSP-RK2 · outflow boundaries', 50, 1040);
  output.toBlob((blob) => { if (blob) download(blob, filename); }, 'image/png');
  showToast('已导出带坐标、色标和计算参数的 PNG。');
});
$('export-data').addEventListener('click', () => {
  if (!frame) return;
  const data = {
    format: 'riemann-lab-field-v1', createdAt: new Date().toISOString(),
    config: currentConfig, time: frame.t, steps: frame.steps,
    coordinates: { domain: [0, 1, 0, 1], location: 'cell centers', layout: 'row-major; x varies fastest; y increases from bottom to top', x: '(i+0.5)/nx', y: '(j+0.5)/ny' },
    fieldPrecision: 'Float32 display/export samples from Float64 conservative solver state',
    diagnostics: frame.diagnostics,
    density: Array.from(frame.fields.density), pressure: Array.from(frame.fields.pressure), speed: Array.from(frame.fields.speed)
  };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `riemann-${currentConfig.caseId}-${frame.nx}-t${frame.t.toFixed(4)}.json`);
  showToast('已导出当前帧的密度、压力、速度大小与计算参数。');
});

setView('density');
$('target-time').value = (caseMap.get($('case-select').value)?.tEnd || .45).toFixed(2);
resetSimulation();
