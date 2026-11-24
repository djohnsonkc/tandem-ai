A checklist of interface details that users notice. Apply the ones relevant to the UI at hand.

**Accessibility and focus**
- Icon-only buttons need an accessible name. Form controls need a label. Decorative icons are hidden from assistive tech.
- Use a button for actions and a link for navigation, never a clickable div.
- Images need alt text (empty for decorative ones). Headings are hierarchical; include a skip link to the main content.
- Async updates (toasts, validation) are announced politely to screen readers.
- Every interactive element has a visible focus style (`:focus-visible`). Never remove an outline without a replacement. Sticky headers and overlays must not cover the focused element.

**Forms**
- Inputs have the right type, `inputmode` and `autocomplete`. Never block paste. Clicking a label focuses its control; checkbox and label share one hit target.
- The submit button stays enabled until the request starts, then shows progress.
- Errors appear inline next to the field, and focus moves to the first error on submit. Placeholders show an example and end with "…".
- Warn before leaving with unsaved changes.

**Motion**
- Honor `prefers-reduced-motion`. Animate transform and opacity only, never `transition: all`. Animations can be interrupted by user input.
- Autoplaying motion longer than 5 seconds needs a way to pause it.

**Typography and copy**
- Use "…" not "...", and curly quotes. Loading states end with "…" ("Saving…"). Use tabular numbers in columns of figures. Balance heading wraps to avoid orphans.
- Active voice. Specific button labels ("Save API key", not "Continue"). Error messages include the fix or the next step. Numerals for counts ("8 deployments").

**Content and layout**
- Containers handle short, average and very long content: truncate, clamp or wrap. Empty states never render broken UI.
- Images have explicit dimensions so the layout doesn't jump.
- Full-bleed layouts respect safe-area insets. No unintended horizontal scroll.

**Navigation and state**
- The URL reflects state worth sharing: filters, tabs, pagination, open panels.
- Destructive actions need confirmation or an undo window, never immediate deletion.

**Touch and interaction**
- Buttons and links have hover, active and focus states, each more prominent than the resting state.
- Modals and drawers contain their scroll. Gestures (drag, swipe, pinch) always have a tap or keyboard alternative.
- Don't autofocus inputs on mobile.

**Theming and locale**
- Dark themes set `color-scheme: dark` and a matching `theme-color`.
- Format dates, times, numbers and currency for the user's locale.

**Flag these anti-patterns:** zoom disabled (`user-scalable=no`), blocked paste, `transition: all`, outlines removed with no focus style, clickable divs or spans, images without dimensions, inputs without labels, icon buttons without names, and gesture-only actions.
