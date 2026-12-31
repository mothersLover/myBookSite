// Apply preferences before the first chapter text is painted.
if (document.currentScript.dataset.preview !== 'true' && 'scrollRestoration' in history) {
  history.scrollRestoration = 'manual'
}
try {
  if (localStorage.getItem('night') === 'true') document.body.classList.add('night')
} catch {
  // Storage may be disabled in the reader's browser.
}
