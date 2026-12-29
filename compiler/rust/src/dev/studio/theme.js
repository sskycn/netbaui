import { editHistory } from './controls.js';

const colors = {
  primary:['主色','#2563eb','#92bbff'], 'on-primary':['主色上的文字','#ffffff','#101828'],
  'primary-hover':['悬停','#1d4ed8','#b2ceff'], 'primary-active':['按下','#1e40af','#77aaff'],
  focus:['焦点','#1d4ed8','#a1c6ff'], bg:['页面背景','#f6f8fb','#101521'], surface:['内容背景','#ffffff','#192233'],
  text:['正文','#172033','#f1f5fc'], 'text-secondary':['次要文字','#53647b','#b4c1d5'],
  border:['边框','#e2e8f0','#36445a'], success:['成功','#087451','#6ee7b7'],
  warning:['警告','#914900','#ffcf76'], danger:['危险','#bd2638','#ff9ba8'], info:['信息','#086b99','#7dd3fc']
};
const palettes = [
  ['蓝色','#2563eb','#92bbff'], ['紫色','#7236cf','#c4a5ff'], ['青色','#047875','#64e0d8'],
  ['绿色','#087451','#6ee7b7'], ['橙色','#b54a0c','#ffbb7a'], ['红色','#b81c45','#ffa4b8']
];
const dimensions = {
  radius:['圆角','radius-md',0,24], padding:['页面边距','page-padding',0,64],
  sidebar:['侧栏宽度','sidebar-width',144,400], size:['正文字号','font-size-md',12,20]
};
const fonts = { system:'system-ui, -apple-system, "Segoe UI", "PingFang SC", sans-serif',
  serif:'Georgia, "Songti SC", serif', mono:'ui-monospace, Consolas, monospace' };
const byId = id => document.getElementById(id);
export function defaults() {
  return { mode:'system', density:'normal', font:'system', radius:6, padding:24, sidebar:224, size:14, colors:{} };
}
function luminance(color) {
  const channels = color.match(/[0-9a-f]{2}/ig).map(hex => parseInt(hex,16)/255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return channels[0]*0.2126 + channels[1]*0.7152 + channels[2]*0.0722;
}
function shade(value, scale) {
  return '#' + value.match(/[0-9a-f]{2}/ig).map(v =>
    Math.min(255,Math.round(parseInt(v,16)*scale)).toString(16).padStart(2,'0')).join('');
}

export function themeEditor(theme, changed) {
  const screen = byId('screen');
  let editing;
  const history = editHistory(byId('theme-undo'), byId('theme-redo'), () => structuredClone(theme), previous => {
    editing = null;
    Object.assign(theme, previous);
    build();
    changed();
  });
  // A continuous colour or range drag is one edit.
  function remember(input) {
    if (!input || editing !== input) history.remember();
    editing = input;
    if (input) input.onchange = input.onblur = () => { editing = null; };
  }
  const pair = name => theme.colors[name] || colors[name].slice(1);
  function render() {
    screen.dataset.nbTheme = byId('scheme').value || theme.mode;
    screen.dataset.nbDensity = theme.density;
    for (const name in colors) screen.style.setProperty('--nb-color-' + name,'light-dark(' + pair(name).join(',') + ')');
    for (const name in dimensions) screen.style.setProperty('--nb-' + dimensions[name][1], theme[name]/16 + 'rem');
    screen.style.setProperty('--nb-font-family', fonts[theme.font]);
    const warnings = [];
    for (const [fg,bg] of [['text','bg'],['text','surface'],['text-secondary','surface'],['on-primary','primary'],
      ['on-primary','primary-hover'],['on-primary','primary-active'],['danger','surface'],['focus','surface']]) {
      for (const index of [0,1]) {
        const a = luminance(pair(fg)[index]), b = luminance(pair(bg)[index]);
        const ratio = (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
        if (ratio < (fg === 'focus' ? 3 : 4.5)) warnings.push((index ? '深色 ' : '浅色 ') +
          colors[fg][0] + ' / ' + colors[bg][0] + ' 对比不足 (' + ratio.toFixed(2) + ')');
      }
    }
    byId('contrast').textContent = warnings.join('\n');
  }
  const update = () => { render(); changed(); };
  byId('scheme').onchange = render;
  byId('reset').onclick = () => { remember(); Object.assign(theme,defaults()); build(); changed(); };
  function build() {
    for (const id of ['palette','colors','metrics','appearance']) byId(id).replaceChildren();
    for (const [key,name,choices] of [
      ['mode','默认外观',{system:'跟随系统',light:'浅色',dark:'深色'}],
      ['density','界面密度',{normal:'标准',compact:'紧凑',comfortable:'宽松'}],
      ['font','字体',{system:'系统字体',serif:'衬线',mono:'等宽'}]
    ]) {
      const label = document.createElement('label');
      const input = document.createElement('select');
      input.className = 'nb-select nb-select-sm';
      for (const [value,text] of Object.entries(choices)) input.add(new Option(text,value));
      input.value = theme[key];
      input.onchange = () => { remember(); theme[key] = input.value; update(); };
      label.append(name,input);
      byId(key === 'font' ? 'metrics' : 'appearance').append(label);
    }
    for (const [name,light,dark] of palettes) {
      const swatch = document.createElement('button');
      swatch.style.backgroundColor = light;
      swatch.setAttribute('aria-label',name + '预设');
      swatch.onclick = () => {
        remember();
        Object.assign(theme.colors,{ primary:[light,dark], 'primary-hover':[shade(light,.84),shade(dark,1.1)],
          'primary-active':[shade(light,.74),shade(dark,.93)], focus:[light,dark] });
        palette(); update();
      };
      byId('palette').append(swatch);
    }
    for (const [key,[name,,min,max]] of Object.entries(dimensions)) {
      const label = document.createElement('label');
      const field = document.createElement('input');
      const output = document.createElement('span');
      field.type = 'range';
      field.min = min;
      field.max = max;
      field.value = theme[key];
      field.setAttribute('aria-label',name);
      const display = () => { output.textContent = name + ' · ' + theme[key] + ' px'; };
      field.oninput = () => { remember(field); theme[key] = Number(field.value); display(); update(); };
      display();
      label.append(output,field);
      byId('metrics').append(label);
    }
    palette();
    render();
  }
  function palette() {
    byId('colors').replaceChildren();
    for (const [key,[name]] of Object.entries(colors)) {
      const row = document.createElement('div');
      row.className = 'pair';
      row.append(name);
      for (const index of [0,1]) {
        const field = document.createElement('input');
        field.type = 'color';
        field.value = pair(key)[index];
        field.setAttribute('aria-label',(index ? '深色' : '浅色') + name);
        field.oninput = () => { remember(field); const next = [...pair(key)]; next[index] = field.value; theme.colors[key] = next; update(); };
        row.append(field);
      }
      const reset = document.createElement('button');
      reset.className = 'text';
      reset.setAttribute('aria-label','重置' + name);
      reset.textContent = '恢复';
      reset.onclick = () => {
        remember();
        delete theme.colors[key];
        row.querySelectorAll('input').forEach((input,i) => { input.value = pair(key)[i]; });
        update();
      };
      row.append(reset);
      byId('colors').append(row);
    }
  }
  build();
}
