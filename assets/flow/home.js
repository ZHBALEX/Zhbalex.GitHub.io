const swim = document.querySelector('#swim');
const toggle = document.querySelector('figcaption button');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const film = document.querySelector('#film');
const stages = document.querySelectorAll('.stages span');
const dialog = document.querySelector('dialog');
let enabled = !reduced.matches;
try { enabled = enabled && localStorage.getItem('hz-view') !== 'simple'; } catch {}

function syncButton() {
  toggle.title = swim.paused ? 'Play animation' : 'Pause animation';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.querySelector('use').setAttribute('href', swim.paused ? '#play' : '#pause');
}
function syncPlayback() {
  if (enabled && !dialog.open && !document.hidden) swim.play().catch(syncButton);
  else swim.pause();
}
swim.controls = false;
toggle.hidden = false;
swim.addEventListener('play', syncButton);
swim.addEventListener('pause', syncButton);
toggle.addEventListener('click', () => {
  enabled = swim.paused;
  try { localStorage.setItem('hz-view', enabled ? 'motion' : 'simple'); } catch {}
  syncPlayback();
});
reduced.addEventListener('change', () => {
  if (reduced.matches) {
    enabled = false;
    syncPlayback();
  }
});
document.addEventListener('visibilitychange', syncPlayback);
syncButton();
syncPlayback();

if (typeof dialog.showModal === 'function') {
  document.querySelector('#show-film').addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    dialog.showModal();
    swim.pause();
    film.currentTime = 0;
    film.play().catch(() => {}); // The native controls remain available.
  });
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (e.clientX < bounds.left || e.clientX > bounds.right ||
        e.clientY < bounds.top || e.clientY > bounds.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    film.pause();
    syncPlayback();
  });
  film.addEventListener('timeupdate', () => {
    const t = film.currentTime;
    const current = t < 1.7 ? 0 : t < 3.93 ? 1 : t < 10.45 ? 2 : 3;
    stages.forEach((label, i) => label.classList.toggle('active', current === i));
  });
}
