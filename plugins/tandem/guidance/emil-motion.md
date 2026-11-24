Motion is functional first. Before anything animates, answer these questions in order.

1. **Should it animate at all?** It depends on how often people see it:
   - Hundreds of times a day (keyboard shortcuts, a command palette): no animation, ever. Never animate keyboard-initiated actions.
   - Tens of times a day (hover effects, list navigation): remove it or drastically reduce it.
   - Occasionally (modals, drawers, toasts): standard animation.
   - Rarely or the first time (onboarding, celebrations): room for delight.
2. **What is the purpose?** Valid purposes:
   - spatial consistency (a toast leaves the way it came)
   - showing a state change
   - explaining how something works
   - confirming an action (a button presses in)
   - avoiding jarring jumps

   If the only reason is "it looks cool" and people see it often, don't animate it.
3. **Which easing?**
   - Entering or exiting: ease-out.
   - Moving on screen: ease-in-out.
   - Hover or color changes: ease.
   - Constant motion: linear.
   - Never use ease-in for UI; it feels sluggish.
   - Prefer strong custom curves, such as `cubic-bezier(0.23, 1, 0.32, 1)` for ease-out.
4. **How fast?**
   - Button press feedback: 100–160ms.
   - Tooltips and small popovers: 125–200ms.
   - Dropdowns: 150–250ms.
   - Modals and drawers: 200–500ms.
   - Keep UI animation under 300ms otherwise. Faster feels more responsive.

**Component details**
- Pressed buttons scale down slightly (about 0.97) so the interface feels like it heard the click.
- Never animate from `scale(0)`. Start from about 0.95 with opacity, so elements grow from something.
- Popovers and menus scale from their trigger (origin-aware), not from the center. Modals are the exception.
- Tooltips: once one is open, show the next instantly without delay or animation.
- Use CSS transitions rather than keyframes for interactive UI, so motion can be interrupted mid-way.
- Exits can be faster and subtler than entrances.
- Stagger list entrances only slightly (30–80ms per item), and only where it aids comprehension.

**Accessibility and touch**
- Under `prefers-reduced-motion`, keep opacity and color transitions but remove movement.
- Gate hover-only effects behind `(hover: hover) and (pointer: fine)` so touch devices don't get stuck hover states.
- Animate transform and opacity only.
