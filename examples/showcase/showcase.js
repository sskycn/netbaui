const root = document.documentElement;
const tools = document.querySelector('.tools');
tools.hidden = false;
const modes = tools.querySelectorAll('button');
for (const mode of modes) {
  mode.addEventListener('click', () => {
    root.dataset.nbTheme = mode.value;
    for (const button of modes) button.setAttribute('aria-pressed', String(button === mode));
  });
}
tools.querySelector('select').addEventListener('change', event => {
  root.dataset.nbDensity = event.target.value;
});

const links = [...document.querySelectorAll('main section')].map(section => document.querySelector('nav a[href="#' + section.id + '"]'));
const sections = links.map(link => document.querySelector(link.hash));
let active;
function highlight() {
  const current = sections.findLastIndex(section => section.getBoundingClientRect().top <= 160);
  const next = window.innerHeight + window.scrollY >= root.scrollHeight - 2
    ? links.at(-1) : links[Math.max(0, current)];
  if (active === next) return;
  active?.removeAttribute('aria-current');
  next.setAttribute('aria-current', 'location');
  const rail = next.parentElement;
  if (rail.scrollHeight > rail.clientHeight) {
    const top = next.offsetTop - rail.scrollTop;
    if (top < 0 || top + next.offsetHeight > rail.clientHeight) {
      rail.scrollTop = next.offsetTop - rail.clientHeight / 2;
    }
  }
  active = next;
}
document.addEventListener('scroll', highlight, { passive: true });
highlight();
