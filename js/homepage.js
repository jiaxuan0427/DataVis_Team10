(() => {
  const stops = [
    {
      title: 'How have hospitalised road injury counts changed over time across Australia?',
      description: 'Explore how annual hospitalised road injury counts changed across Australia from 2011 to 2021.',
      visual: 'National trend line chart',
      href: '#q1'
    },
    {
      title: 'How did hospitalised road injuries differ by gender and road-user type?',
      description: 'Compare hospitalised road injury counts across gender and road-user groups.',
      visual: 'Gender and road-user comparison chart',
      href: '#q2'
    },
    {
      title: 'How were hospitalised injury counts distributed across Australian states and territories, and how did this distribution change over the years?',
      description: 'Explore the geographic distribution of hospitalised injuries across Australian states and territories over time.',
      visual: 'Interactive Australia choropleth map',
      href: '#q3'
    },
    {
      title: 'How did hospitalised road injuries vary across age groups and road-user types?',
      description: 'Explore how hospitalised road injury patterns vary across age groups and road-user categories.',
      visual: 'Age and road-user heatmap',
      href: '#q4'
    },
    {
      title: 'How did hospitalised road injuries vary across remoteness areas?',
      description: 'Compare hospitalised road injury counts across remoteness classifications.',
      visual: 'Remoteness comparison chart',
      href: '#q5'
    }
  ];

  const signs = [...document.querySelectorAll('.road-sign-stop')];
  const preview = document.getElementById('road-preview');
  const previewLive = document.getElementById('road-preview-live');
  if (!preview || signs.length !== stops.length) return;

  function selectStop(index, { focusSign = false, scrollToPreview = false, announce = true } = {}) {
    const activeStop = Math.max(0, Math.min(stops.length - 1, index));
    const stop = stops[activeStop];

    signs.forEach((sign, i) => {
      const selected = i === activeStop;
      sign.classList.toggle('is-active', selected);
      sign.setAttribute('aria-pressed', String(selected));
    });

    document.getElementById('road-preview-count').textContent = `STOP ${String(activeStop + 1).padStart(2, '0')} / 05`;
    document.getElementById('road-preview-title').textContent = stop.title;
    document.getElementById('road-preview-description').textContent = stop.description;
    document.getElementById('road-preview-visual').textContent = stop.visual;
    if (previewLive && announce) previewLive.textContent = `Stop ${String(activeStop + 1).padStart(2, '0')} of 5 selected. ${stop.title}`;

    const link = document.getElementById('road-preview-link');
    link.href = stop.href;
    link.dataset.viewLink = `q${activeStop + 1}`;

    const progress = activeStop + 1;
    document.getElementById('road-progress-label').textContent = `STOP ${String(progress).padStart(2, '0')} OF 05`;
    const progressFill = document.getElementById('road-progress-fill');
    progressFill.style.width = `${progress * 20}%`;
    progressFill.parentElement.setAttribute('aria-valuenow', String(progress));

    if (focusSign) signs[activeStop].focus();
    if (scrollToPreview) {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      preview.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }
  }

  signs.forEach((sign, i) => {
    sign.addEventListener('click', () => selectStop(i, { scrollToPreview: true }));
    sign.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        selectStop(i + 1, { focusSign: true });
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        selectStop(i - 1, { focusSign: true });
      }
      if (event.key === 'Home') {
        event.preventDefault();
        selectStop(0, { focusSign: true });
      }
      if (event.key === 'End') {
        event.preventDefault();
        selectStop(stops.length - 1, { focusSign: true });
      }
    });
  });

  selectStop(0, { announce: false });
})();
