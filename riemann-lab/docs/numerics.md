# Numerical method and benchmark definitions

This is a small, explicit solver for the **two-dimensional compressible Euler equations**. It advances actual conservative flow states in JavaScript. Images are derived from those states; they are not prescribed animations. All quantities are nondimensional.

The browser implementation is intended for interactive exploration and numerical-method teaching. It is a simplified analogue of the supplied high-resolution Riemann-problem image, not an exact reproduction of its undisclosed solver, limiter, or numerical dissipation.

## Governing equations

On the unit square, with a uniform Cartesian grid,

\[
\frac{\partial U}{\partial t}+\frac{\partial F(U)}{\partial x}+\frac{\partial G(U)}{\partial y}=0,
\qquad
U=(\rho,\rho u,\rho v,E)^T,
\]

\[
F=(\rho u,\rho u^2+p,\rho uv,(E+p)u)^T,
\quad
G=(\rho v,\rho uv,\rho v^2+p,(E+p)v)^T,
\]

\[
p=(\gamma-1)\left[E-\tfrac12\rho(u^2+v^2)\right],\qquad\gamma=1.4.
\]

`U` stores finite-volume cell averages in double precision. The domain is `[0,1] × [0,1]`; cell centers are `((i+0.5)/nx, (j+0.5)/ny)`. Arrays exposed by `fields()` use x as the fastest index and increasing y from bottom to top. The plotting layer therefore reverses rows when drawing to a Canvas, whose vertical pixel coordinate increases downward.

## Spatial and temporal discretization

1. Convert conservative cell averages to primitives `(rho,u,v,p)`.
2. Reconstruct left and right face states using piecewise-linear MUSCL reconstruction and the componentwise monotonized-central limiter:
   
   \[
   s=\operatorname{minmod}(2\delta_-,(\delta_-+\delta_+)/2,2\delta_+).
   \]

3. Evaluate an HLLC numerical flux in the normal direction of each face. For y faces the normal and tangential velocity components exchange roles. Wave-speed bounds include both states' acoustic speeds and Roe-averaged acoustic bounds. If either HLLC star state is inadmissible, use the two-wave HLLE flux with the same bounding speeds.
4. Add each face flux once with opposite signs to its two adjacent cells. Both x and y contributions enter the same spatial operator; this is an unsplit method-of-lines update.
5. Integrate with two-stage SSP-RK2:
   
   \[
   U^{(1)}=U^n+\Delta t\,L(U^n),
   \qquad
   U^{n+1}=\tfrac12U^n+\tfrac12[U^{(1)}+\Delta t\,L(U^{(1)})].
   \]

The normal mode is formally second order for smooth solutions. Discontinuities and limited extrema do not retain uniform second-order pointwise accuracy. The `order:1` API option disables spatial slopes while retaining RK2 integration.

The timestep is selected using

\[
\Delta t = \frac{\mathrm{CFL}}
{\max_{i,j}(|u|+c)/\Delta x+\max_{i,j}(|v|+c)/\Delta y},
\quad c=\sqrt{\gamma p/\rho}.
\]

The default CFL is 0.4, and the API accepts `0 < CFL ≤ 0.5`. `step(maxDt)` clips the step to an externally specified remaining time, so a run can stop exactly at a target time. Grid dimensions may be rectangular in the solver API; the user interface supplies square grids.

## Initial conditions

The quadrant boundary is at `(0.5,0.5)`. NE, NW, SW, and SE denote the physical upper-right, upper-left, lower-left, and lower-right quadrants. Values below are ordered **`(rho,u,v,p)`**.

### Riemann configuration 6

| Quadrant | rho | u | v | p |
|---|---:|---:|---:|---:|
| NE | 1 | 0.75 | −0.5 | 1 |
| NW | 2 | 0.75 | 0.5 | 1 |
| SW | 1 | −0.75 | 0.5 | 1 |
| SE | 3 | −0.75 | −0.5 | 1 |

These are configuration 6 in Kurganov and Tadmor's published numerical study, which plots this case at `t=0.3` [1]. The app's default `t=0.45` is a later interactive viewing time chosen to approach the time displayed in the supplied screenshot (approximately `0.4463`). The initial interfaces are contact/shear discontinuities. They subsequently interact and develop a rotating structure.

### Riemann configuration 3

| Quadrant | rho | u | v | p |
|---|---:|---:|---:|---:|
| NE | 1.5 | 0 | 0 | 1.5 |
| NW | 0.5323 | 1.206 | 0 | 0.3 |
| SW | 0.138 | 1.206 | 1.206 | 0.029 |
| SE | 0.5323 | 0 | 1.206 | 0.3 |

These are configuration 3 in [1]. The default end time is `0.3`. The numerical values are the published rounded values; the program does not replace them with more precise inferred jump relations.

### Sod shock tube

For `x<0.5`, `(rho,u,v,p)=(1,0,0,1)`. For `x≥0.5`, the state is `(0.125,0,0,0.1)`. The data are uniform in y. The default end time is `0.2`, before the major waves reach the x boundaries. This embedded one-dimensional problem is compared with an independently computed exact Riemann solution in the validation script.

### Uniform-flow check

All cells have `(rho,u,v,p)=(1,0.3,−0.2,1)`. The numerical solution should remain constant up to roundoff, including with outflow boundaries. This test checks cancellation of fluxes, not shock accuracy.

## Boundaries and conservation

The app uses **zero-gradient, transmissive boundaries**, conventionally called outflow boundaries for these benchmarks. Two ghost-cell layers copy the adjacent interior state. This is not an exact nonreflecting boundary condition, and the extrapolation does not enforce one-way flow. It permits inflow where the computed boundary velocity points inward.

An additional `boundary:'periodic'` option supports verification of smooth advection and global conservation. It is available through the solver API.

With transmissive boundaries, domain mass need not stay constant. The appropriate mass-conservation residual is

\[
\epsilon_M=M(t)-M(0)+\int_0^t\oint_{\partial\Omega}\rho\mathbf{u}\cdot\mathbf{n}\,ds\,dt.
\]

The solver accumulates the **actual numerical boundary fluxes**, using the same RK2 weights as the conservative update. `massBalanceError` reports this residual, not the raw change in domain mass. Momentum and total-energy residuals are available in `diagnostics()` as well.

`massOutflow` is the integrated outward mass flux; a negative value means net inflow. Flux counters are cumulative evaluations, including RK stages and rejected trial work, rather than the number of distinct grid faces.

## Admissibility and failure behavior

There are **no density or pressure floors applied to cell-average conservative states**. Both RK stages are checked for finite, strictly positive density and internal energy. A rejected trial leaves the previous solution untouched, halves the timestep, and recomputes using first-order spatial reconstruction and HLLE fluxes. After 12 failed trials the solver throws an error and the UI stops the run.

The MC limiter preserves positive face density and pressure for positive neighboring primitive data. A defensive reconstruction guard falls back to piecewise-constant face states if extreme roundoff violates that condition; it does not overwrite cell averages. HLLC-to-HLLE fallback, reconstruction fallback, rejected trial, and accepted fallback-step counts are reported explicitly.

This protection is an implemented failure-recovery strategy, not a proof that the high-order scheme preserves positivity for arbitrary Euler data. Tests exercise the supported presets and additional quantitative checks. Passing those tests does not establish reliability for every near-vacuum, very high Mach number, or strong-shock problem.

## Accuracy, performance, and scope

- JavaScript `Float64Array` stores the conservative state and working arrays. `Float32Array` copies are created for visualization, so plot and export precision should not be mistaken for solver arithmetic precision.
- Seven main working arrays require approximately `224 × (nx+4) × (ny+4)` bytes. At `512²`, this is about 56.9 MiB before visualization buffers, browser copies, and the JavaScript runtime.
- For a fixed physical end time and an explicit acoustic CFL constraint, a square-grid refinement by two in each direction usually costs about eight times as much work: four times as many cells and roughly twice as many steps. Actual timings also depend on CPU, browser, JIT warm-up, display frequency, and solution-dependent wave speeds.
- A Web Worker keeps numerical work off the page's main thread. It improves UI responsiveness; it does not make the single-worker numerical kernel parallel.
- There is no physical viscosity, turbulence model, adaptive mesh refinement, or WENO reconstruction. Fine roll-up of Euler vortex sheets depends on resolution and numerical dissipation. A `128²` or `256²` MUSCL solution cannot be interpreted as the same resolved result as a `1500²` high-order computation.
- The validation and benchmark scripts record quantitative results separately. Timings measured in Node are measurements of that environment, not promises for a phone, tablet, or desktop browser.

## Sources

1. A. Kurganov and E. Tadmor, *Solution of Two-Dimensional Riemann Problems for Gas Dynamics without Riemann Problem Solvers*, Numerical Methods for Partial Differential Equations 18 (2002), 584–608. Initial states for configurations 3 and 6 are given in section 3. Author-hosted paper: <https://www.math.umd.edu/~tadmor/centralstation/KT_2D_Riemann.NMPDEs02.pdf>.
2. E. F. Toro, M. Spruce, and W. Speares, *Restoration of the contact surface in the HLL-Riemann solver*, Shock Waves 4 (1994), 25–34. <https://doi.org/10.1007/BF01414629>.
3. S. Gottlieb and C.-W. Shu, *Total variation diminishing Runge–Kutta schemes*, Mathematics of Computation 67 (1998), 73–85. Author-hosted paper: <https://www.cfm.brown.edu/people/sg/SSP1.pdf>.

The initial data and algorithm families above follow these sources. The particular JavaScript implementation, fallback logic, diagnostics, and interface are original code for this project.
