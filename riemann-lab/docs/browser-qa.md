# Browser verification

Date: 2026-11-22. Tested in the available cloud Chrome browser. The browser machine is not the user's iPad; these observations should not be used as a promise for another device.

- The actual static page loaded, created its ES-module Worker and rendered the initialized128² configuration6 field with density ranging from1 to3.
- Pressing Start advanced the actual solver to t=0.45 in550 accepted steps. The page reported about4.0s of solver execution time in this run; density and numerical schlieren showed a central rotating spiral. Minimum density was0.2534 and minimum pressure0.1293.
- Changing the grid to256² reset the calculation. Start and Pause worked; the inspected paused state was t≈0.0576 and137 steps. Switching to the contour view retained that state.
- PNG and JSON export both produced real downloads. The PNG decoded as a1000×1060image. The JSON included configuration, time, step count, coordinate convention, Float32 field precision, diagnostics, and16,384finite values for each exported field. These export checks used the initialized128² state after a development reload.
- Worker integration verification separately covered exact target-time completion, pause, reset, and ignoring stale generation messages.
- Browser console inspection found no application-origin errors in the inspected log entries. Cloud-browser extension messages were outside this application.

The final visual adjustments enlarged interface text and separated the y-axis label from the upper tick. Responsive layout is implemented with CSS breakpoints; an actual iPad Safari session was not available for device-specific testing.
