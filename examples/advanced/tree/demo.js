import { createTree, createTreeSelect, createCascader } from '../../../dist/netbaui-hierarchy.min.js';
import { nodes, loadChildren } from '../data.js';

const settings = { nodes, expanded: ['east','field'], loadChildren: (node, ctx) => loadChildren(node, ctx) };
const data = nodes.map(node => node.id === 'east' ? { ...node, children: node.children.map(item =>
  ({ ...item, children: item.children?.map(child => ({ ...child, leaf: true })) ?? [] })) } : node);
settings.nodes = data;
const trees = ['independent','cascade'].map(strategy => createTree('#' + strategy, {
  ...settings, strategy, label: strategy, checkable: true, onChange: summarize
}));
function summarize() {
  document.querySelector('output').textContent = trees.map(tree => tree.getValues().join(', ') || 'None').join(' · ');
}
document.querySelector('#search').oninput = event => trees.forEach(tree => tree.search(event.target.value));
createTreeSelect('#team', { ...settings, leafOnly: true, value: 'pump' });
createCascader('#path', { options: data, loadChildren, value: ['east','field','soil'] });
summarize();
