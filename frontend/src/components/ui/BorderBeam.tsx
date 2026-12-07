export function pulseGlow(element: HTMLElement | null) {
  if (
    !element?.animate ||
    window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches
  )
    return;
  element.getAnimations().forEach((animation) => animation.cancel());
  element.animate(
    [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0.55, offset: 0.52 }, { opacity: 0 }],
    {
      duration: 580,
      easing: 'ease-out',
    },
  );
}
