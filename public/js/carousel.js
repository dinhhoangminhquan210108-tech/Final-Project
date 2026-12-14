// Previous/next buttons for horizontally scrolling card rows.
// Without JavaScript the row still scrolls sideways, so the buttons stay hidden.
document.querySelectorAll('[data-carousel-controls]').forEach((controls) => {
  const track = document.getElementById(controls.dataset.carouselControls);
  if (!track) return;
  const [prev, next] = controls.querySelectorAll('button');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const step = () => {
    const card = track.firstElementChild;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    return card ? card.getBoundingClientRect().width + gap : track.clientWidth;
  };

  const update = () => {
    const max = track.scrollWidth - track.clientWidth - 2;
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft >= max;
    controls.hidden = max <= 0;
  };

  controls.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    track.scrollBy({
      left: Number(button.dataset.dir) * step(),
      behavior: reduceMotion.matches ? 'auto' : 'smooth',
    });
  });

  track.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
});
