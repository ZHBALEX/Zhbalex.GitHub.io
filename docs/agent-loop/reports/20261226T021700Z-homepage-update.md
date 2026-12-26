# Homepage update

2026-12-26 02:17 UTC · Task `homepage-update` · User-requested release of the reviewed homepage. Local checks covered the working-tree changes on top of [3ef6024](https://github.com/ZHBALEX/Zhbalex.GitHub.io/commit/3ef602488bea578342bf106f09fd0565c5971d7c).

The homepage introduces underwater propulsion and presents two short, silent films. The school shows grey and blue Q isosurfaces at 11 and 55. The separate orca study uses 50 and 250. Both follow the conventions of Picar_Post VortexQ. The footage and mesh are approximately aligned and the simulation uses an independent time base. Media are compressed for web display.

The site includes a concise CV, an archived PDF link, selected work and a static UVA research group section. The existing Scholar workflow is unchanged.

Preflight on Windows with Git 2.50, Node 24 and Python 3.12 passed. The following commands ran from the parent workspace and exited successfully. The preview harness and raw data remain local.

- `node --check homepage/assets/flow/home.js` and `git -C homepage diff --check`
- `python work/preview.py` and `python work/package.py` verified 109 local references, both H.264 decodes and archive integrity.
- `node work/picar-vortex/check-web.cjs` verified eight viewport widths, reduced motion, playback, dismissal and navigation in headless Edge.

Ruby was unavailable locally. The preview used a template renderer. Verify the deployed Jekyll output, CV, lab and two videos on GitHub Pages after publishing.
