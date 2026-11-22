import { EulerSolver } from './solver.js';

let solver = null;
let generation = 0;
let running = false;
let targetTime = 0.3;
let computeMs = 0;
let latestSnapshot = 0;
let timer = null;
let status = 'ready';

function snapshot(force = false) {
  const now = performance.now();
  if (!solver || (!force && now - latestSnapshot < 130)) return;
  latestSnapshot = now;
  const fields = solver.fields();
  // fields() owns the returned arrays; transferring avoids another full-field copy.
  const result = {
    type: 'frame', generation, status,
    nx: solver.nx, ny: solver.ny, t: solver.t, steps: solver.steps,
    targetTime, computeMs,
    cellRate: computeMs > 0 ? solver.steps * solver.nx * solver.ny / (computeMs / 1000) : 0,
    diagnostics: solver.diagnostics(), fields
  };
  postMessage(result, [fields.density.buffer, fields.pressure.buffer, fields.speed.buffer]);
}

function fail(error) {
  running = false;
  status = 'error';
  clearTimeout(timer);
  postMessage({ type: 'error', generation, message: error instanceof Error ? error.message : String(error) });
}

function pump() {
  if (!running || !solver) return;
  try {
    const chunkStart = performance.now();
    do {
      const remaining = targetTime - solver.t;
      if (remaining <= Math.max(1e-12, targetTime * 1e-10)) {
        running = false;
        status = 'complete';
        break;
      }
      const start = performance.now();
      const dt = solver.step(remaining);
      computeMs += performance.now() - start;
      if (!(dt > 0) || !Number.isFinite(solver.t)) throw new Error('时间步无效，计算已停止。');
    } while (running && performance.now() - chunkStart < 28);
    snapshot(!running);
    if (running) timer = setTimeout(pump, 0);
  } catch (error) { fail(error); }
}

self.onmessage = ({ data }) => {
  try {
    if (data.type === 'init') {
      running = false;
      clearTimeout(timer);
      generation = data.generation;
      targetTime = data.config.targetTime;
      computeMs = 0;
      solver = new EulerSolver(data.config);
      status = 'ready';
      snapshot(true);
      return;
    }
    if (data.generation !== generation || !solver) return;
    if (data.type === 'start') {
      if (running) return;
      status = solver.t >= targetTime - 1e-12 ? 'complete' : 'running';
      running = status === 'running';
      snapshot(true);
      if (running) timer = setTimeout(pump, 0);
    } else if (data.type === 'pause') {
      running = false;
      clearTimeout(timer);
      status = 'paused';
      snapshot(true);
    } else if (data.type === 'snapshot') snapshot(true);
  } catch (error) { fail(error); }
};
