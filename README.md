# Keyframe Studio

A visual editor for CSS `@keyframes` animations. Drag keyframes on a timeline, shape the easing
with a bezier curve editor, scrub through the motion frame by frame, and copy clean CSS. You can
also paste existing `@keyframes` CSS and edit it visually.

**Try it:** https://richardmagiday-cell.github.io/keyframe-studio/

![The studio: a preview stage, a keyframe timeline with a playhead, the generated CSS, and an inspector with property sliders and a bezier curve editor](docs/screenshot.png)

## Features

- **Timeline:**
  - Double-click to add a keyframe; it starts with the values the animation already has at
    that point, so nothing jumps.
  - Drag markers to move them, or use the arrow keys (<kbd>Shift</kbd> for 10% steps).
  - <kbd>Delete</kbd> removes the selected keyframe.
- **Scrubbing:** press or drag along the track to pause on any frame. Play, pause and speed
  (0.25× to 2×) control the live preview.
- **Properties per keyframe:** move X/Y, rotate, scale, opacity, corner radius and colour.
- **Easing editor:**
  - Drag the two control points of a `cubic-bezier()`, or use the arrow keys.
  - Named curves, including "back" curves that overshoot, and `steps()`.
  - Easing can apply to the whole animation or to the segment after one keyframe, as CSS
    allows.
- **Clean CSS output:**
  - Properties that never change go in the element's rule instead of every keyframe.
  - Every keyframe lists the same transform functions, so browsers interpolate each one rather
    than falling back to matrix maths.
  - A `prefers-reduced-motion` rule is included.
- **Import:** paste CSS from anywhere. The importer reads:
  - `from`/`to`/percentage selectors and selector lists;
  - `translate*`, `rotate` (deg, turn, rad), `scale`, opacity, colours (hex, `rgb()`, common
    names) and border radius;
  - per-keyframe easing, and the `animation` shorthand or longhands from the rule that uses it.

  Anything unsupported (skew, box-shadow, percentage translations) is skipped with a note
  explaining what was left out.
- **Undo/redo:** <kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd>.
  Dragging a slider counts as one step, not a hundred.
- **Share links:** the whole animation is encoded in the URL fragment, which browsers never send
  to a server.
- **Reduced motion:** if your system asks for reduced motion, the preview starts paused.

## How it works

**The preview runs the real CSS.** The generated stylesheet is put on the page as-is, so what
you see is exactly what you copy. For play, pause, speed and scrubbing, the app takes the
browser's `CSSAnimation` object for the preview box (through the Web Animations API) and
controls it directly. Scrubbing sets its `currentTime`, adjusted for delay and direction.

**Easing maths.** [easing.ts](src/model/easing.ts) evaluates `cubic-bezier()` the way browsers
do:
- The curve is parametric, so for a progress value x it first solves x(t) = x.
- That uses Newton's method, falling back to bisection where the slope is too flat to converge.
- It then returns y(t).

The tests check the results against values computed independently with exact-arithmetic
bisection. `steps()` implements all four jump positions from the CSS Easing spec.

**Model.** [animation.ts](src/model/animation.ts) holds the state, and every edit returns a new
object without changing the old one. That makes undo a stack of snapshots
([history.ts](src/model/history.ts)) and keeps the UI a function of the current state.

**Import.** [css.ts](src/model/css.ts) applies CSS's own rules when reading keyframes:
- Repeated offsets merge, with later declarations winning.
- A missing `0%` or `100%` keyframe takes the element's base values.
- A property missing from a middle keyframe is interpolated from its neighbours.

The presets are written as plain CSS and loaded through the same importer, so they test it too.

## Run it

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # 67 tests
npm run build     # type-check and build to dist/
```

## Tests

67 Vitest tests:
- **Easing:** bezier values against independent references, flat-slope convergence, overshoot,
  every `steps()` jump mode, parsing and formatting.
- **Model:** keyframe add/move/remove rules, interpolation through segment easing, undo
  coalescing and limits, share-link round trips and rejection of damaged links.
- **CSS:** generator output; import of hand-written CSS with units, selector lists, missing
  keyframes and unsupported features. Generating CSS and parsing it back gives the same
  animation, checked for a complex example and for every preset.

CI runs the tests and build on each push. Pushes to `main` deploy to GitHub Pages.

## License

MIT
