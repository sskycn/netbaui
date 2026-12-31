"""Compose fresh Studio projects into a new directory, never edit the inputs."""
import argparse
import json
import shutil
import tempfile
from pathlib import Path

here = Path(__file__).resolve().parent


def load(file):
    return json.loads(file.read_text(encoding='utf-8'))


def save(file, data):
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def replace(file, before, after):
    text = file.read_text(encoding='utf-8')
    if text.count(before) != 1:
        raise ValueError('Unexpected source, review before integrating: '+str(file))
    file.write_text(text.replace(before, after), encoding='utf-8')


def build(stockroom, approval, destination):
    if destination.exists():
        raise ValueError('Use a new directory')
    if any(p.is_symlink() for p in (stockroom/'src').rglob('*')):
        raise ValueError('Linked sources require manual review')
    src = destination/'src'
    shutil.copytree(stockroom/'src', src)
    config = load(stockroom/'netbaui.config.json')
    config.update(outDir='dist', base='/', maxCompress=True, manifest=True, extra=['application.routes.json'])
    save(destination/'netbaui.config.json',config)
    for name in ['products','suppliers','categories']:
        shutil.copy(stockroom/(name+'.json'), destination)
    for path in [here/'erp.py',here.parent/'purchasing/host.py',here.parents[1]/'inventory/server.py',
                 here.parents[1]/'inventory/ledger.py']:
        shutil.copy(path, destination)
    pages = src/'pages'
    system = pages/'system'
    manifest = load(src/'modules.json')
    if [m['id'] for m in manifest['modules']] != ['system'] or not (system/'index.html.data.js').is_file():
        raise ValueError('Create the system module using the role template first')
    if not load(src/'application.json').get('auth'):
        raise ValueError('Enable session handling before integrating the projects')
    extra = pages/'approval'
    extra.mkdir()
    for name in ['index.html','index.html.data.js','desk.css']:
        shutil.copy(approval/'src/pages'/name, extra)
    replace(extra/'index.html', '<header><strong>采购工作台</strong><nav><a href="#queue">申请记录</a><a href="./login.html">切换账号</a></nav></header>', '')
    replace(extra/'index.html','href="./login.html"','href="../login.html"')
    for folder, roles in [(system,'admin'),(extra,'admin,clerk')]:
        path = folder/'index.html'
        replace(path,'<body>' if folder == extra else '<body class="nb-body">',
                '<body class="nb-body" data-login="../login.html" data-access="'+roles+'"><nb-include src="../../layouts/inventory.html"></nb-include>')
        replace(path,'<main ','<main hidden ')
        replace(path,'</head>','<link rel="stylesheet" href="../ledger.css"></head>')
        replace(path,'./index.html.data.js','./index.html.boot.js')
        with (folder/'index.html.boot.js').open('x') as boot:
            boot.write("import {start} from '../../scripts/session.js';\nstart(() => import('./index.html.data.js'));\n")
    replace(src/'layouts/inventory.html','</nav>',
            '<a hidden data-roles="admin,clerk" href="../pages/approval/index.html">申请审批</a>'
            '<a hidden data-roles="admin" href="../pages/system/index.html">系统管理</a></nav>')
    if (src/'scripts/overview.js').exists():
        raise ValueError('The project already has a custom overview')
    shutil.copy(here/'overview.js',src/'scripts')
    replace(pages/'index.html','./index.html.boot.js','../scripts/overview.js')
    replace(pages/'index.html','</h1>','</h1><p>库存金额 · 元　<output id="stock-value">…</output></p>')
    routes = load(src/'application.routes.json')
    for name in ['approval','system']:
        if not any(item['file']==name+'/index.html' for item in routes['routes']):
            routes['routes'].append(dict(path='/'+name+'/',file=name+'/index.html',mode='static'))
    routes['routes'].sort(key=lambda item:item['path'])
    save(src/'application.routes.json',routes)
    modules = manifest['modules']
    modules[0].update(roles=['admin'],files=sorted(p.relative_to(src).as_posix() for p in system.glob('*')))
    for key, title, pattern, depends in [
            ('catalog','基础资料','products/index.html',[]),
            ('purchase','采购管理','purchase.html',['catalog','inventory']),
            ('sales','销售管理','sale.html',['catalog','inventory']),
            ('inventory','库存管理','stock.html',['catalog']),
            ('approval','审批管理','approval/index.html',['catalog']),
            ('reports','统计报表','report.html',['inventory','purchase','sales'])]:
        files = [p for p in pages.glob(pattern+'*') if p.is_file()]
        if key == 'catalog':
            files.extend(pages.glob('categories/index.html'))
            files.extend(pages.glob('suppliers/index.html'))
        if key == 'inventory':
            files.extend(pages.glob('orders.html*'))
        if key == 'approval':
            files.append(extra/'desk.css')
        roles = ['admin','clerk'] if key in ['approval','purchase'] else []
        modules.append(dict(id=key,title=title,entry='pages/'+pattern,roles=roles,depends=sorted(depends),
                            version='1.0.0',files=sorted(p.relative_to(src).as_posix() for p in files)))
    modules.sort(key=lambda m:m['id'])
    save(src/'modules.json',manifest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('stockroom', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--approval', type=Path, default=here.parent/'purchasing')
    args = parser.parse_args()
    if args.destination.exists() or args.destination.is_symlink():
        parser.error('Choose a new output directory')
    with tempfile.TemporaryDirectory(dir=args.destination.parent) as temp:
        project = Path(temp)/'erp'
        build(args.stockroom,args.approval,project)
        project.rename(args.destination)
