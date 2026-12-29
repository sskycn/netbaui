import { createState } from '@netba/ui/state';

const counter = document.querySelector('#counter')!;
const add = document.createElement('button');
add.type = 'button';
add.className = 'nb-button nb-button-primary';
add.textContent = 'Add visitor';
const count = document.createElement('output');
count.setAttribute('aria-label', 'Visitor count');
const visitors = createState(0);
count.value = String(visitors.get());
visitors.subscribe(value => { count.value = String(value); });
add.onclick = () => visitors.set(visitors.get() + 1);
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  add.onclick = null;
  visitors.destroy();
});
counter.append(add, count);
