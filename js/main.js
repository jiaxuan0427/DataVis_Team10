(() => {
  const menuToggle = document.querySelector('.menu-toggle');
  const backToTop = document.querySelector('.back-top');
  const siteFooter = document.querySelector('.site-footer');
  const navigation = document.querySelector('.primary-nav');
  const dropdowns = [...document.querySelectorAll('.dropdown')];
  const views = [...document.querySelectorAll('[data-page]')];
  const pageLinks = [...document.querySelectorAll('[data-view-link]')];
  const questionPages = new Set(['q1', 'q2', 'q3', 'q4', 'q5']);

  function closeDropdowns(except = null) {
    dropdowns.forEach((dropdown) => {
      if (dropdown === except) return;
      const button = dropdown.querySelector('.dropdown-toggle');
      const menu = dropdown.querySelector('.dropdown-menu');
      button?.setAttribute('aria-expanded', 'false');
      if (menu) menu.hidden = true;
    });
  }

  function closeNavigation() {
    menuToggle?.setAttribute('aria-expanded', 'false');
    menuToggle?.setAttribute('aria-label', 'Open navigation');
    navigation?.classList.remove('is-open');
  }

  backToTop?.addEventListener('click', () => {
    const currentView = document.querySelector('.page-view:not([hidden])');
    if (currentView) currentView.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  if (backToTop && siteFooter) {
    let footerPositionFrame = 0;
    const keepBackToTopAboveFooter = () => {
      cancelAnimationFrame(footerPositionFrame);
      footerPositionFrame = requestAnimationFrame(() => {
        const footerOverlap = Math.max(0, window.innerHeight - siteFooter.getBoundingClientRect().top);
        backToTop.style.setProperty('--back-top-clearance', `${footerOverlap + 20}px`);
      });
    };
    window.addEventListener('scroll', keepBackToTopAboveFooter, { passive: true });
    window.addEventListener('resize', keepBackToTopAboveFooter);
    keepBackToTopAboveFooter();
  }

  function viewFromHash() {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (views.some((view) => view.dataset.page === hash)) return { page: hash };
    const target = hash ? document.getElementById(hash) : null;
    const owner = target?.closest('[data-page]');
    return { page: owner?.dataset.page || 'home', target };
  }

  function showView(pageName, anchorTarget = null, scrollToTop = true) {
    const activePage = views.some((view) => view.dataset.page === pageName) ? pageName : 'home';

    views.forEach((view) => { view.hidden = view.dataset.page !== activePage; });

    const navPage = questionPages.has(activePage) ? 'visualise' : activePage;
    document.querySelectorAll('.primary-nav > [data-view-link], .primary-nav .dropdown-toggle').forEach((link) => {
      const route = link.dataset.viewLink || link.dataset.navRoute || 'data-sources';
      const active = route === navPage;
      link.classList.toggle('is-active', active);
      if (link.matches('a')) {
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    });

    closeDropdowns();
    closeNavigation();
    if (anchorTarget) requestAnimationFrame(() => anchorTarget.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    else if (scrollToTop) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  menuToggle?.addEventListener('click', () => {
    const opening = menuToggle.getAttribute('aria-expanded') !== 'true';
    menuToggle.setAttribute('aria-expanded', String(opening));
    menuToggle.setAttribute('aria-label', opening ? 'Close navigation' : 'Open navigation');
    navigation?.classList.toggle('is-open', opening);
    if (!opening) closeDropdowns();
  });

  dropdowns.forEach((dropdown) => {
    const button = dropdown.querySelector('.dropdown-toggle');
    const menu = dropdown.querySelector('.dropdown-menu');
    button?.addEventListener('click', () => {
      const opening = button.getAttribute('aria-expanded') !== 'true';
      closeDropdowns(dropdown);
      button.setAttribute('aria-expanded', String(opening));
      if (menu) menu.hidden = !opening;
    });
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.dropdown')) closeDropdowns();
  });

  pageLinks.forEach((link) => {
    link.addEventListener('click', (event) => {
      const page = link.dataset.viewLink;
      if (!page) return;
      event.preventDefault();
      const hash = link.getAttribute('href');
      const target = hash?.startsWith('#') ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
      if (window.location.hash !== hash) history.pushState({ page }, '', hash);
      showView(page, target?.closest('[data-page]')?.dataset.page === page ? target : null, !target);
    });
  });

  function syncFromLocation() {
    const state = viewFromHash();
    showView(state.page, state.target, !state.target);
  }
  window.addEventListener('popstate', syncFromLocation);
  window.addEventListener('hashchange', syncFromLocation);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openDropdown = dropdowns.find((dropdown) => dropdown.querySelector('.dropdown-toggle')?.getAttribute('aria-expanded') === 'true');
    closeDropdowns();
    closeNavigation();
    (openDropdown?.querySelector('.dropdown-toggle') || menuToggle)?.focus();
  });

  const initial = viewFromHash();
  showView(initial.page, initial.target, !initial.target);
})();

