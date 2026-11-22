/**
 * Riemann Lab — dependency-free 2-D ideal-gas Euler solver.
 * Conservative finite volumes, primitive MUSCL/MC, HLLC, SSP-RK2.
 * All arithmetic/state is Float64; fields() returns Float32 display copies.
 * See ../docs/numerics.md for equations, initial data, and limitations.
 */

export const CASES = Object.freeze([
  {
    id: 'riemann6', name: 'Riemann #6',
    description: 'Four contact discontinuities roll into a rotating structure.',
    tEnd: 0.45, gamma: 1.4,
    quadrants: {
      NE: [1, 0.75, -0.5, 1], NW: [2, 0.75, 0.5, 1],
      SW: [1, -0.75, 0.5, 1], SE: [3, -0.75, -0.5, 1],
    },
  },
  {
    id: 'riemann3', name: 'Riemann #3',
    description: 'Four shocks interact and form a diagonal jet.',
    tEnd: 0.3, gamma: 1.4,
    quadrants: {
      NE: [1.5, 0, 0, 1.5], NW: [0.5323, 1.206, 0, 0.3],
      SW: [0.138, 1.206, 1.206, 0.029], SE: [0.5323, 0, 1.206, 0.3],
    },
  },
  {
    id: 'sod', name: 'Sod shock tube',
    description: 'A one-dimensional shock tube embedded in the two-dimensional grid.',
    tEnd: 0.2, gamma: 1.4,
    quadrants: {
      NE: [0.125, 0, 0, 0.1], NW: [1, 0, 0, 1],
      SW: [1, 0, 0, 1], SE: [0.125, 0, 0, 0.1],
    },
  },
  {
    id: 'uniform', name: 'Uniform-flow check',
    description: 'A constant moving state, which should remain unchanged.',
    tEnd: 0.3, gamma: 1.4,
    quadrants: {
      NE: [1, 0.3, -0.2, 1], NW: [1, 0.3, -0.2, 1],
      SW: [1, 0.3, -0.2, 1], SE: [1, 0.3, -0.2, 1],
    },
  },
]);

// Monotonized-central slope: minmod(2 dl, (dl+dr)/2, 2 dr).
function mc(dl, dr) {
  if (dl * dr <= 0) return 0;
  const centered = 0.5 * (dl + dr);
  return Math.sign(centered) * Math.min(Math.abs(centered), 2 * Math.abs(dl), 2 * Math.abs(dr));
}

export class EulerSolver {
  constructor({
    nx = 128, ny = nx, caseId = 'riemann6', cfl = 0.4,
    gamma = 1.4, boundary = 'outflow', order = 2, initialFunction = null,
  } = {}) {
    if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 2 || ny < 2 || nx > 1024 || ny > 1024) {
      throw new RangeError('nx and ny must be integers from 2 to 1024.');
    }
    if (!(gamma > 1 && gamma <= 3) || !Number.isFinite(gamma)) throw new RangeError('gamma must lie in (1, 3].');
    if (!(cfl > 0 && cfl <= 0.5)) throw new RangeError('CFL must lie in (0, 0.5].');
    if (!['outflow', 'periodic'].includes(boundary)) throw new Error('Unknown boundary condition.');
    if (order !== 1 && order !== 2) throw new Error('order must be 1 or 2.');
    const problem = CASES.find(c => c.id === caseId);
    if (!problem) throw new Error(`Unknown case: ${caseId}`);
    this.nx = nx; this.ny = ny; this.pitch = nx + 4;
    this.gamma = gamma; this.gm1 = gamma - 1;
    this.cfl = cfl; this.boundary = boundary; this.order = order;
    this.caseId = caseId; this.dx = 1 / nx; this.dy = 1 / ny;
    const size = 4 * (nx + 4) * (ny + 4);
    this.U = new Float64Array(size);
    this._stage = new Float64Array(size);
    this._next = new Float64Array(size);
    this._rhsArray = new Float64Array(size);
    this._P = new Float64Array(size);
    this._sx = new Float64Array(size);
    this._sy = new Float64Array(size);
    this._face = new Float64Array(4);
    this._boundaryRate = new Float64Array(4);
    this.outflow = new Float64Array(4);
    this.initialTotals = new Float64Array(4);
    this.t = 0; this.steps = 0; this.lastDt = 0;
    this.rejectedSteps = 0; this.fallbackSteps = 0; this.fallbackFaces = 0;
    this.reconstructedFallbackFaces = 0;
    const q = problem.quadrants;
    this.initialize(initialFunction || ((x, y) => y >= 0.5 ? (x >= 0.5 ? q.NE : q.NW) : (x >= 0.5 ? q.SE : q.SW)));
  }

  /** Reset to arbitrary positive primitives [rho,u,v,p] at cell centers. */
  initialize(initialFunction) {
    if (typeof initialFunction !== 'function') throw new TypeError('initialize expects a function returning [rho,u,v,p].');
    const U = this.U, pitch = this.pitch, gm1 = this.gm1;
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const q = initialFunction((i + 0.5) / this.nx, (j + 0.5) / this.ny);
        if (!q || q.length !== 4 || !(q[0] > 0) || !(q[3] > 0) || !q.every(Number.isFinite)) {
          throw new Error('Initial primitive states must be finite with positive density and pressure.');
        }
        const k = 4 * ((j + 2) * pitch + i + 2);
        U[k] = q[0]; U[k + 1] = q[0] * q[1]; U[k + 2] = q[0] * q[2];
        U[k + 3] = q[3] / gm1 + 0.5 * q[0] * (q[1] * q[1] + q[2] * q[2]);
      }
    }
    this.t = 0; this.steps = 0; this.lastDt = 0;
    this.rejectedSteps = 0; this.fallbackSteps = 0; this.fallbackFaces = 0;
    this.reconstructedFallbackFaces = 0;
    this.outflow.fill(0);
    this.initialTotals.set(this._totals());
    this._fillGhost(U);
  }

  setUniform(rho = 1, u = 0.3, v = -0.2, p = 1) {
    this.initialize(() => [rho, u, v, p]);
  }

  /** Zero-gradient outflow, or two-cell periodic halo for validation. */
  _fillGhost(U) {
    const nx = this.nx, ny = this.ny, s = this.pitch;
    const periodic = this.boundary === 'periodic';
    for (let j = 2; j < ny + 2; j++) {
      const row = j * s;
      for (let g = 0; g < 2; g++) {
        const left = 4 * (row + g), right = 4 * (row + nx + 2 + g);
        const srcL = 4 * (row + (periodic ? nx + g : 2));
        const srcR = 4 * (row + (periodic ? 2 + g : nx + 1));
        for (let k = 0; k < 4; k++) { U[left + k] = U[srcL + k]; U[right + k] = U[srcR + k]; }
      }
    }
    // Include corners so every primitive stencil is defined.
    for (let g = 0; g < 2; g++) {
      const bottom = 4 * g * s, top = 4 * (ny + 2 + g) * s;
      const srcB = 4 * (periodic ? ny + g : 2) * s;
      const srcT = 4 * (periodic ? 2 + g : ny + 1) * s;
      for (let k = 0; k < 4 * s; k++) { U[bottom + k] = U[srcB + k]; U[top + k] = U[srcT + k]; }
    }
  }

  _primitives(U) {
    const P = this._P, gm1 = this.gm1;
    for (let k = 0; k < U.length; k += 4) {
      const rho = U[k], u = U[k + 1] / rho, v = U[k + 2] / rho;
      P[k] = rho; P[k + 1] = u; P[k + 2] = v;
      P[k + 3] = gm1 * (U[k + 3] - 0.5 * rho * (u * u + v * v));
    }
  }

  _slopes(order) {
    const sx = this._sx, sy = this._sy;
    if (order === 1) { sx.fill(0); sy.fill(0); return; }
    const P = this._P, s = this.pitch, rowStride = 4 * s;
    for (let j = 1; j < this.ny + 3; j++) {
      for (let i = 1; i < this.nx + 3; i++) {
        const a = 4 * (j * s + i);
        for (let m = 0; m < 4; m++) {
          const k = a + m;
          sx[k] = mc(P[k] - P[k - 4], P[k + 4] - P[k]);
          sy[k] = mc(P[k] - P[k - rowStride], P[k + rowStride] - P[k]);
        }
      }
    }
  }

  /** Normal/tangential HLLC flux; Einfeldt-type bounding speeds, HLLE fallback. */
  _flux(rL, uL, vL, pL, rR, uR, vR, pR, forceHLLE) {
    const f = this._face, gm1 = this.gm1, gamma = this.gamma;
    const EL = pL / gm1 + 0.5 * rL * (uL * uL + vL * vL);
    const ER = pR / gm1 + 0.5 * rR * (uR * uR + vR * vR);
    const aL = Math.sqrt(gamma * pL / rL), aR = Math.sqrt(gamma * pR / rR);
    const rootL = Math.sqrt(rL), rootR = Math.sqrt(rR), invRoot = 1 / (rootL + rootR);
    const uRoe = (rootL * uL + rootR * uR) * invRoot;
    const vRoe = (rootL * vL + rootR * vR) * invRoot;
    const hRoe = ((EL + pL) / rootL + (ER + pR) / rootR) * invRoot;
    const aRoe = Math.sqrt(Math.max(0, gm1 * (hRoe - 0.5 * (uRoe * uRoe + vRoe * vRoe))));
    const sL = Math.min(uL - aL, uR - aR, uRoe - aRoe);
    const sR = Math.max(uL + aL, uR + aR, uRoe + aRoe);
    const fl0 = rL * uL, fl1 = rL * uL * uL + pL, fl2 = rL * uL * vL, fl3 = (EL + pL) * uL;
    const fr0 = rR * uR, fr1 = rR * uR * uR + pR, fr2 = rR * uR * vR, fr3 = (ER + pR) * uR;
    if (sL >= 0) { f[0] = fl0; f[1] = fl1; f[2] = fl2; f[3] = fl3; return; }
    if (sR <= 0) { f[0] = fr0; f[1] = fr1; f[2] = fr2; f[3] = fr3; return; }
    if (!forceHLLE) {
      const dL = rL * (sL - uL), dR = rR * (sR - uR);
      const sM = (pR - pL + uL * dL - uR * dR) / (dL - dR);
      const pStar = pL + dL * (sM - uL);
      const rsL = dL / (sL - sM), rsR = dR / (sR - sM);
      const esL = ((sL - uL) * EL - pL * uL + pStar * sM) / (sL - sM);
      const esR = ((sR - uR) * ER - pR * uR + pStar * sM) / (sR - sM);
      if (Number.isFinite(sM) && sM > sL && sM < sR && pStar > 0 && rsL > 0 && rsR > 0 &&
          esL > 0.5 * rsL * (sM * sM + vL * vL) && esR > 0.5 * rsR * (sM * sM + vR * vR)) {
        if (sM >= 0) {
          f[0] = fl0 + sL * (rsL - rL);
          f[1] = fl1 + sL * (rsL * sM - rL * uL);
          f[2] = fl2 + sL * (rsL * vL - rL * vL);
          f[3] = fl3 + sL * (esL - EL);
        } else {
          f[0] = fr0 + sR * (rsR - rR);
          f[1] = fr1 + sR * (rsR * sM - rR * uR);
          f[2] = fr2 + sR * (rsR * vR - rR * vR);
          f[3] = fr3 + sR * (esR - ER);
        }
        return;
      }
    }
    this.fallbackFaces++;
    const inv = 1 / (sR - sL), product = sL * sR;
    f[0] = (sR * fl0 - sL * fr0 + product * (rR - rL)) * inv;
    f[1] = (sR * fl1 - sL * fr1 + product * (rR * uR - rL * uL)) * inv;
    f[2] = (sR * fl2 - sL * fr2 + product * (rR * vR - rL * vL)) * inv;
    f[3] = (sR * fl3 - sL * fr3 + product * (ER - EL)) * inv;
  }

  _rhs(U, order, forceHLLE) {
    this._fillGhost(U); this._primitives(U); this._slopes(order);
    const R = this._rhsArray, P = this._P, sx = this._sx, sy = this._sy, f = this._face;
    const nx = this.nx, ny = this.ny, s = this.pitch, rowStride = 4 * s;
    const b = this._boundaryRate;
    R.fill(0); b.fill(0);
    // Each face is evaluated exactly once and used by both adjacent cells.
    for (let j = 2; j < ny + 2; j++) {
      for (let i = 2; i <= nx + 2; i++) {
        const r = 4 * (j * s + i), l = r - 4;
        let rL = P[l] + 0.5 * sx[l], uL = P[l + 1] + 0.5 * sx[l + 1];
        let vL = P[l + 2] + 0.5 * sx[l + 2], pL = P[l + 3] + 0.5 * sx[l + 3];
        let rR = P[r] - 0.5 * sx[r], uR = P[r + 1] - 0.5 * sx[r + 1];
        let vR = P[r + 2] - 0.5 * sx[r + 2], pR = P[r + 3] - 0.5 * sx[r + 3];
        // MC reconstruction of positive primitives is positive. Keep this guard
        // for roundoff/extreme input; replace face states, never cell averages.
        if (!(rL > 0 && pL > 0 && rR > 0 && pR > 0)) {
          rL = P[l]; uL = P[l + 1]; vL = P[l + 2]; pL = P[l + 3];
          rR = P[r]; uR = P[r + 1]; vR = P[r + 2]; pR = P[r + 3];
          this.reconstructedFallbackFaces++;
        }
        this._flux(rL, uL, vL, pL, rR, uR, vR, pR, forceHLLE);
        for (let m = 0; m < 4; m++) {
          const value = f[m] * nx;
          R[l + m] -= value; R[r + m] += value;
          if (i === 2) b[m] -= f[m] / ny;
          if (i === nx + 2) b[m] += f[m] / ny;
        }
      }
    }
    for (let j = 2; j <= ny + 2; j++) {
      for (let i = 2; i < nx + 2; i++) {
        const r = 4 * (j * s + i), l = r - rowStride;
        let rL = P[l] + 0.5 * sy[l], uL = P[l + 2] + 0.5 * sy[l + 2];
        let vL = P[l + 1] + 0.5 * sy[l + 1], pL = P[l + 3] + 0.5 * sy[l + 3];
        let rR = P[r] - 0.5 * sy[r], uR = P[r + 2] - 0.5 * sy[r + 2];
        let vR = P[r + 1] - 0.5 * sy[r + 1], pR = P[r + 3] - 0.5 * sy[r + 3];
        if (!(rL > 0 && pL > 0 && rR > 0 && pR > 0)) {
          rL = P[l]; uL = P[l + 2]; vL = P[l + 1]; pL = P[l + 3];
          rR = P[r]; uR = P[r + 2]; vR = P[r + 1]; pR = P[r + 3];
          this.reconstructedFallbackFaces++;
        }
        this._flux(rL, uL, vL, pL, rR, uR, vR, pR, forceHLLE);
        for (let m = 0; m < 4; m++) {
          const component = m === 1 ? 2 : m === 2 ? 1 : m;
          const value = f[component] * ny;
          R[l + m] -= value; R[r + m] += value;
          if (j === 2) b[m] -= f[component] / nx;
          if (j === ny + 2) b[m] += f[component] / nx;
        }
      }
    }
    return R;
  }

  _estimateDt() {
    const U = this.U, gm1 = this.gm1, gamma = this.gamma, s = this.pitch;
    let ax = 0, ay = 0;
    for (let j = 2; j < this.ny + 2; j++) {
      for (let i = 2; i < this.nx + 2; i++) {
        const k = 4 * (j * s + i), rho = U[k], u = U[k + 1] / rho, v = U[k + 2] / rho;
        const p = gm1 * (U[k + 3] - 0.5 * rho * (u * u + v * v));
        if (!(rho > 0 && p > 0 && Number.isFinite(p))) throw new Error('Nonphysical input state.');
        const a = Math.sqrt(gamma * p / rho);
        ax = Math.max(ax, Math.abs(u) + a); ay = Math.max(ay, Math.abs(v) + a);
      }
    }
    return this.cfl / (ax * this.nx + ay * this.ny);
  }

  _valid(U) {
    const s = this.pitch;
    for (let j = 2; j < this.ny + 2; j++) {
      for (let i = 2; i < this.nx + 2; i++) {
        const k = 4 * (j * s + i), rho = U[k];
        const internal = U[k + 3] - 0.5 * (U[k + 1] * U[k + 1] + U[k + 2] * U[k + 2]) / rho;
        if (!(rho > 0 && internal > 0 && Number.isFinite(rho) && Number.isFinite(internal))) return false;
      }
    }
    return true;
  }

  /** Advance once; maxDt allows exact stopping at a requested simulation time. */
  step(maxDt = Infinity) {
    if (maxDt === 0) return 0;
    if (!(maxDt > 0) || !(this.cfl > 0 && this.cfl <= 0.5)) throw new RangeError('Positive maxDt and CFL in (0, 0.5] required.');
    let dt = Math.min(maxDt, this._estimateDt());
    const U = this.U, A = this._stage, V = this._next, s = this.pitch;
    for (let attempt = 0; attempt < 12; attempt++) {
      if (!(dt > 1e-16) || this.t + dt === this.t) throw new Error('Time step underflow; lower CFL or inspect initial data.');
      // A rejected high-order update is retried conservatively with first-order
      // HLLE at a smaller dt. Original U is never overwritten during a trial.
      const safe = attempt > 0, order = safe ? 1 : this.order;
      let R = this._rhs(U, order, safe);
      const b0 = this._boundaryRate[0], b1 = this._boundaryRate[1];
      const b2 = this._boundaryRate[2], b3 = this._boundaryRate[3];
      for (let j = 2; j < this.ny + 2; j++) {
        const start = 4 * (j * s + 2), end = start + 4 * this.nx;
        for (let k = start; k < end; k++) A[k] = U[k] + dt * R[k];
      }
      if (this._valid(A)) {
        R = this._rhs(A, order, safe);
        for (let j = 2; j < this.ny + 2; j++) {
          const start = 4 * (j * s + 2), end = start + 4 * this.nx;
          for (let k = start; k < end; k++) V[k] = 0.5 * (U[k] + A[k] + dt * R[k]);
        }
        if (this._valid(V)) {
          this.outflow[0] += 0.5 * dt * (b0 + this._boundaryRate[0]);
          this.outflow[1] += 0.5 * dt * (b1 + this._boundaryRate[1]);
          this.outflow[2] += 0.5 * dt * (b2 + this._boundaryRate[2]);
          this.outflow[3] += 0.5 * dt * (b3 + this._boundaryRate[3]);
          this.U = V; this._next = U;
          this.t += dt; this.steps++; this.lastDt = dt;
          if (safe) this.fallbackSteps++;
          return dt;
        }
      }
      this.rejectedSteps++; dt *= 0.5;
    }
    throw new Error('No positive conservative update after 12 attempts. Simulation stopped.');
  }

  fields() {
    const n = this.nx * this.ny, density = new Float32Array(n);
    const pressure = new Float32Array(n), speed = new Float32Array(n);
    const U = this.U, s = this.pitch, gm1 = this.gm1;
    let out = 0;
    for (let j = 2; j < this.ny + 2; j++) {
      for (let i = 2; i < this.nx + 2; i++, out++) {
        const k = 4 * (j * s + i), rho = U[k], u = U[k + 1] / rho, v = U[k + 2] / rho;
        density[out] = rho;
        pressure[out] = gm1 * (U[k + 3] - 0.5 * rho * (u * u + v * v));
        speed[out] = Math.sqrt(u * u + v * v);
      }
    }
    return { density, pressure, speed };
  }

  _totals() {
    const total = new Float64Array(4), U = this.U, s = this.pitch;
    for (let j = 2; j < this.ny + 2; j++) {
      for (let i = 2; i < this.nx + 2; i++) {
        const k = 4 * (j * s + i);
        for (let m = 0; m < 4; m++) total[m] += U[k + m];
      }
    }
    for (let m = 0; m < 4; m++) total[m] *= this.dx * this.dy;
    return total;
  }

  diagnostics() {
    const U = this.U, s = this.pitch, gm1 = this.gm1;
    let minDensity = Infinity, minPressure = Infinity, maxMach = 0;
    let maxDensity = 0, maxPressure = 0;
    for (let j = 2; j < this.ny + 2; j++) {
      for (let i = 2; i < this.nx + 2; i++) {
        const k = 4 * (j * s + i), rho = U[k], u = U[k + 1] / rho, v = U[k + 2] / rho;
        const p = gm1 * (U[k + 3] - 0.5 * rho * (u * u + v * v));
        minDensity = Math.min(minDensity, rho); maxDensity = Math.max(maxDensity, rho);
        minPressure = Math.min(minPressure, p); maxPressure = Math.max(maxPressure, p);
        maxMach = Math.max(maxMach, Math.sqrt((u * u + v * v) * rho / (this.gamma * p)));
      }
    }
    const total = this._totals();
    return {
      t: this.t, steps: this.steps, lastDt: this.lastDt,
      mass: total[0], totalMomentumX: total[1], totalMomentumY: total[2], totalEnergy: total[3],
      initialMass: this.initialTotals[0], massOutflow: this.outflow[0],
      massBalanceError: total[0] - this.initialTotals[0] + this.outflow[0],
      momentumXBalanceError: total[1] - this.initialTotals[1] + this.outflow[1],
      momentumYBalanceError: total[2] - this.initialTotals[2] + this.outflow[2],
      energyBalanceError: total[3] - this.initialTotals[3] + this.outflow[3],
      minDensity, maxDensity, minPressure, maxPressure, maxMach,
      rejectedSteps: this.rejectedSteps, fallbackSteps: this.fallbackSteps,
      fallbackFaces: this.fallbackFaces, reconstructedFallbackFaces: this.reconstructedFallbackFaces,
      stateBytes: this.U.byteLength * 7,
    };
  }
}
