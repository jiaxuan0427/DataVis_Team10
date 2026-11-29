(() => {
  const carousel = document.querySelector('[data-resource-carousel]');
  if (!carousel) return;

  const cards = [...carousel.querySelectorAll('[data-resource-card]')];
  const previousButton = carousel.querySelector('[data-resource-previous]');
  const nextButton = carousel.querySelector('[data-resource-next]');
  const currentNumber = carousel.querySelector('[data-resource-current]');
  const progressBar = carousel.querySelector('[data-resource-progress]');
  const liveRegion = carousel.querySelector('[data-resource-live]');
  const transitionDuration = 360;
  let activeIndex = 0;
  let transitioning = false;
  let transitionTimer;
  let pointerStart = null;
  let ignoreNextClick = false;

  const pad = (number) => String(number).padStart(2, '0');

  function announceCard(card, side) {
    liveRegion.textContent = side === 'details'
      ? 'Card details shown. Press Escape to return to the front.'
      : 'Card front shown.';
  }

  function setFlipped(card, flipped) {
    const front = card.querySelector('.resource-face-front');
    const back = card.querySelector('.resource-face-back');
    card.classList.toggle('is-flipped', flipped);
    front?.setAttribute('aria-hidden', String(flipped));
    if (front) front.tabIndex = flipped ? -1 : 0;
    back?.setAttribute('aria-hidden', String(!flipped));
    if (back) back.inert = !flipped;
  }

  function updateProgress() {
    currentNumber.textContent = pad(activeIndex + 1);
    progressBar.style.setProperty('--resource-progress', `${((activeIndex + 1) / cards.length) * 100}%`);
    progressBar.setAttribute('aria-valuenow', String(activeIndex + 1));
    previousButton.disabled = activeIndex === 0 || transitioning;
    nextButton.disabled = activeIndex === cards.length - 1 || transitioning;
  }

  function goTo(nextIndex) {
    if (transitioning || nextIndex < 0 || nextIndex >= cards.length || nextIndex === activeIndex) return;

    transitioning = true;
    const direction = nextIndex > activeIndex ? 'next' : 'previous';
    const outgoing = cards[activeIndex];
    const incoming = cards[nextIndex];
    const focusWasInOutgoing = outgoing.contains(document.activeElement);
    setFlipped(outgoing, false);
    outgoing.setAttribute('aria-hidden', 'true');
    outgoing.inert = true;
    setFlipped(incoming, false);
    incoming.hidden = false;
    incoming.removeAttribute('aria-hidden');
    incoming.inert = false;
    incoming.classList.remove('is-active', 'is-entering-next', 'is-entering-previous', 'is-exiting-next', 'is-exiting-previous');
    incoming.classList.add(direction === 'next' ? 'is-entering-next' : 'is-entering-previous');
    outgoing.classList.remove('is-entering-next', 'is-entering-previous', 'is-exiting-next', 'is-exiting-previous');
    outgoing.classList.add(direction === 'next' ? 'is-exiting-next' : 'is-exiting-previous');
    activeIndex = nextIndex;
    updateProgress();

    requestAnimationFrame(() => {
      incoming.classList.remove('is-entering-next', 'is-entering-previous');
      incoming.classList.add('is-active');
    });

    window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(() => {
      outgoing.hidden = true;
      outgoing.classList.remove('is-active', 'is-exiting-next', 'is-exiting-previous');
      transitioning = false;
      updateProgress();
      if (!focusWasInOutgoing) {
        liveRegion.textContent = `Resource ${pad(activeIndex + 1)} of ${pad(cards.length)}: ${incoming.dataset.resourceTitle}.`;
      }
      if (focusWasInOutgoing) incoming.querySelector('.resource-face-front')?.focus({ preventScroll: true });
    }, transitionDuration);
  }

  cards.forEach((card, index) => {
    setFlipped(card, false);
    card.hidden = index !== activeIndex;
    card.inert = index !== activeIndex;
    if (index !== activeIndex) card.setAttribute('aria-hidden', 'true');
    card.classList.toggle('is-active', index === activeIndex);
    card.dataset.resourceTitle = card.querySelector('h2')?.textContent.trim() || `Resource ${pad(index + 1)}`;

    card.querySelector('.resource-face-front')?.addEventListener('click', (event) => {
      if (ignoreNextClick) {
        ignoreNextClick = false;
        event.preventDefault();
        return;
      }
      setFlipped(card, true);
      card.querySelector('.resource-face-back h2')?.focus({ preventScroll: true });
      announceCard(card, 'details');
    });
    card.querySelector('.resource-face-back')?.addEventListener('click', (event) => {
      if (event.target.closest('a, button')) return;
      setFlipped(card, false);
      card.querySelector('.resource-face-front')?.focus({ preventScroll: true });
      announceCard(card, 'front');
    });
    card.querySelector('.resource-face-back h2')?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      setFlipped(card, false);
      card.querySelector('.resource-face-front')?.focus({ preventScroll: true });
      announceCard(card, 'front');
    });
  });

  previousButton.addEventListener('click', () => goTo(activeIndex - 1));
  nextButton.addEventListener('click', () => goTo(activeIndex + 1));

  carousel.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goTo(activeIndex - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      goTo(activeIndex + 1);
    } else if (event.key === 'Escape' && cards[activeIndex].classList.contains('is-flipped')) {
      event.preventDefault();
      setFlipped(cards[activeIndex], false);
      cards[activeIndex].querySelector('.resource-face-front')?.focus({ preventScroll: true });
      announceCard(cards[activeIndex], 'front');
    }
  });

  carousel.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || (event.target.closest('a, button') && !event.target.closest('.resource-face-front'))) return;
    pointerStart = { x: event.clientX, y: event.clientY };
  });
  carousel.addEventListener('pointerup', (event) => {
    if (!pointerStart || event.pointerType !== 'touch') return;
    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;
    pointerStart = null;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
    ignoreNextClick = true;
    goTo(activeIndex + (deltaX < 0 ? 1 : -1));
    window.setTimeout(() => { ignoreNextClick = false; }, 500);
  });
  carousel.addEventListener('pointercancel', () => { pointerStart = null; });

  updateProgress();
})();
