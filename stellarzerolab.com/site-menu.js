'use strict';

(function () {
  const header = document.getElementById('siteHeader');
  const menuButton = document.getElementById('siteMenuButton');
  const navLinks = document.getElementById('siteNavLinks');
  if (!header || !menuButton || !navLinks) return;

  const closeMenu = ({ restoreFocus = false } = {}) => {
    if (!navLinks.classList.contains('is-open')) return;
    navLinks.classList.remove('is-open');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Open navigation');
    menuButton.querySelector('i').className = 'bi bi-list';
    if (restoreFocus) menuButton.focus();
  };

  const updateHeader = () => header.classList.toggle('is-scrolled', window.scrollY > 18);
  updateHeader();
  window.addEventListener('scroll', updateHeader, { passive: true });

  menuButton.addEventListener('click', () => {
    const open = navLinks.classList.toggle('is-open');
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    menuButton.querySelector('i').className = open ? 'bi bi-x-lg' : 'bi bi-list';
  });
  navLinks.addEventListener('click', (event) => {
    if (event.target.closest('a')) closeMenu();
  });
  document.addEventListener('click', (event) => {
    if (!header.contains(event.target)) closeMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenu({ restoreFocus: true });
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1120) closeMenu();
  });
})();
