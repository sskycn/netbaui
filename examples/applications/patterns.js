import { createAppLayout, createSplitPane } from '../../dist/netbaui-layout.min.js';
createAppLayout('#mixed');
createSplitPane('.nb-split', { ratio: .35 });
for (const title of ['Success', 'Warning', 'Failed', 'Empty', 'No matches', 'Service unavailable']) {
  const panel = document.createElement('section');
  panel.className = 'nb-card nb-result';
  panel.style.minBlockSize = '8rem';
  const heading = document.createElement('h2');
  heading.className = 'nb-heading nb-heading-sm';
  heading.textContent = title;
  const back = document.createElement('a');
  back.href = 'index.html';
  back.className = 'nb-link';
  back.textContent = 'Return to overview';
  panel.append(heading, back);
  document.querySelector('#results').append(panel);
}
