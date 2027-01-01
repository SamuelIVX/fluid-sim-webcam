# Spec 12 · Green theme and engine navigation

## Objective

Give the field explorer and drawing studio a shared visual identity. Make it clear which engine is running and how to switch without losing recorded work.

## Scope

- Both HTML entry points, shared CSS, the swirl favicon and the WebGL2 recording panel.
- Browser checks for navigation, layout, motion protection and the initial transfer budget.

## Non-goals

Preserve the solver, simulation palettes, motion format and existing URLs. No cross-engine state transfer or automatic storage.

## Invariants

The CPU demo remains the homepage. Navigation works without WebGL2 or camera permission. The camera stays opt-in and shuts down on page exit. A switch opens a fresh simulation.

## Requirements

1. Both pages use the original deep ink background, teal radial glow, mint accent and pale text. Use one local SVG for the tab and header.
2. Show CPU and WebGL2 together in a labeled navigation region. Mark the current page with a dot and `aria-current`. Make the destination a native link. Remove duplicate demo links, development numbers and the project specifications link.
3. Ask before leaving an active recording or locally captured motion that has no requested JSON download. Keep recording state when the user cancels.
4. Place the tank after the introductory text on phones. Preserve desktop columns, keyboard focus, native history and modified link clicks.

## Failure modes and edge cases

- If graphics initialization fails, keep the CPU link and existing retry action available.
- A successful import has an existing source file. A failed import must leave pending motion protected.
- A zero-tick capture must preserve any previous unsaved clip. WebM and PNG exports do not preserve editable motion.

## Acceptance criteria

- **R1** — Both pages load the same SVG at the Pages base path within the 500 KiB initial transfer budget. Check the icon at 16 and 32 pixels.
- **R2** — Tab and Enter reach the other engine in either direction. Back returns to the previous page. CPU navigation remains usable on unsupported hardware.
- **R3** — Canceling departure preserves the active or stopped clip. Save JSON and diagnostics downloads release the guard. Imported clips require no warning.
- **R4** — At 320 CSS pixels and 200% zoom controls remain accessible without horizontal page scrolling. Normal text meets 4.5:1 contrast and control edges and focus indicators meet 3:1.

## Design

Use shared CSS variables, a wrapping header and the two existing static routes. Attach a native unload warning only while a recording is at risk. The browser controls the warning text and may suppress it. A download request is observable, completion on disk is not.

## Current state

The shared header replaces the old asymmetric demo links. The camera preview and field selector remain on CPU. In the WebGL2 studio, you can draw with your index finger and replay recorded motion. [Graphics recovery](18-gpu-capabilities-degradation.md) can switch live modes within WebGL2. CPU navigation stays manual so you can save motion before leaving the tab.

## Tests

Run the production browser suite, including navigation, GPU fallback, recording and transfer checks. Inspect both routes at mobile and desktop widths and verify the appearance of the icon and keyboard focus.

## Constraints

Depends on [00](00-project-foundation.md), [01](01-cpu-reference-solver.md), [05](05-force-injection-dye-rendering.md) and [06](06-motion-recording-offline-rerender.md). No new dependencies.
