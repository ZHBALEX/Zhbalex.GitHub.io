---
layout: archive
title: Research
permalink: /research/
---

## Underwater propulsion

How does the motion of a propulsor set water in motion? I use computational fluid dynamics to connect the forces on moving surfaces with the wake that forms behind them. Animal swimming and bio-inspired propulsion offer two ways to study the same question.

### From footage to simulation

The [orca sequence](../assets/flow/propulsion.mp4) starts with a hand-traced outline from frame 63. A window frame obscures part of the body. I aligned an existing 3D mesh approximately with the visible outline. The simulation uses a separate time scale and shows a slice of the vorticity field followed by three-dimensional vortex structures. Picar_Post draws grey and blue isosurfaces of the solver’s Q field at 50 and 250, following the Sweep35 case settings.

### Collective swimming

The [four-swimmer animation](../#research) shows a vertical diamond formation. Grey and blue indicate Q = 11 and 55 in solver units for this case.

A fish swimming in a group meets water that its neighbours have already set in motion. I study how the school’s arrangement changes the vortices each swimmer encounters and how those interactions affect thrust and efficiency.

## Pancreatic duct flow

At Johns Hopkins, I worked on estimating pressure in the pancreatic duct using medical images and computational flow models. Each reconstruction describes a different duct geometry. The simulation predicts how pressure varies as fluid travels through that geometry.

<img src="{{ '/PD_study/PD_Overview.jpg' | relative_url }}" alt="Overview of pancreatic duct modelling and flow analysis">

### From CFD to fast prediction

We also studied reduced-order estimates of pressure drop. A quasi-one-dimensional model follows from the Navier–Stokes equations. Physics-informed learning and geometry encoders offer ways to represent variation across patient-specific anatomies.

[Annals of Biomedical Engineering, 2026](https://doi.org/10.1007/s10439-026-04018-8) · [APS Division of Fluid Dynamics, 2024](https://meetings.aps.org/Meeting/DFD24/Session/ZC16.10)
