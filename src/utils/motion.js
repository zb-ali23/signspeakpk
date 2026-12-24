// Let the browser handle timings and changes to the reduced-motion setting.
export function afterMotion(element, onFinish) {
  let active = true;
  const animations = element?.getAnimations?.() ?? [];
  Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
    if (active) onFinish();
  });
  return () => { active = false; };
}
