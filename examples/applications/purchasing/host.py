"""Application-owned purchase requests on the inventory host's session and catalog."""
import argparse
import getpass
import json
import os
import secrets
import sys
from pathlib import Path

if not Path(__file__).with_name('server.py').is_file():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'inventory'))
from server import Handler, serve, create_account, initialize, transaction
from ledger import cents, money, execute, Total


def prepare(database):
    initialize(database)
    with transaction(database, True) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS applications(
            id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(name),
            approver TEXT NOT NULL REFERENCES accounts(name), status TEXT NOT NULL,
            version INTEGER NOT NULL, lines TEXT NOT NULL, cents INTEGER NOT NULL,
            note TEXT NOT NULL, updated INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS requests_by_owner ON applications(owner,updated DESC,id,status,approver,cents);
        CREATE INDEX IF NOT EXISTS requests_by_status ON applications(owner,status,updated DESC,id,approver,cents);
        CREATE INDEX IF NOT EXISTS inbox_by_date ON applications(approver,updated DESC,id,status,owner,cents) WHERE status<>'草稿';
        CREATE INDEX IF NOT EXISTS inbox_by_status ON applications(approver,status,updated DESC,id,owner,cents) WHERE status<>'草稿';
        CREATE INDEX IF NOT EXISTS by_approver ON applications(approver,status,updated);
        CREATE TABLE IF NOT EXISTS decisions(
            id TEXT REFERENCES applications(id), version INTEGER, actor TEXT, payload TEXT,
            PRIMARY KEY(id,version));
        """)
        db.execute('BEGIN IMMEDIATE')
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='application_totals'").fetchone():
            db.execute("""CREATE TABLE application_totals(
                account TEXT, incoming INTEGER, status TEXT, records INTEGER NOT NULL, cents TEXT NOT NULL,
                PRIMARY KEY(account,incoming,status)) WITHOUT ROWID""")
            reconcile_requests(db, True)


def scopes(row):
    yield row['owner'], 0, row['status']
    if row['status'] != '草稿' and row['owner'] != row['approver']:
        yield row['approver'], 1, row['status']


def reconcile_requests(db, rebuild=False):
    expected = {}
    for row in db.execute('SELECT owner,approver,status,cents FROM applications'):
        for key in scopes(row):
            records, value = expected.get(key, (0, 0))
            expected[key] = (records+1, value+row['cents'])
    if rebuild:
        db.execute("DELETE FROM application_totals")
        db.executemany("INSERT INTO application_totals VALUES(?,?,?,?,?)",
                       ((*k, n, str(v)) for k, (n, v) in expected.items()))
    actual = {tuple(r[:3]): (r[3], int(r[4])) for r in db.execute(
        "SELECT account,incoming,status,records,cents FROM application_totals")}
    return expected == actual


def adjust(db, row, delta):
    # SQLite SUM can overflow well before a single document exceeds int64.
    for key in scopes(row):
        where = " WHERE account=? AND incoming=? AND status=?"
        records, value = db.execute("SELECT records,cents FROM application_totals" + where, key).fetchone() or (0, 0)
        records += delta
        value = int(value) + delta * row['cents']
        if records < 0 or value < 0 or not records and value:
            raise ValueError('Inconsistent totals')
        if not records:
            db.execute("DELETE FROM application_totals" + where, key)
        else:
            db.execute("INSERT OR REPLACE INTO application_totals VALUES(?,?,?,?,?)", (*key, records, str(value)))


def inbox(db, actor, role, query):
    limit = min(200, max(1, int(query.get('limit', 50))))
    offset = max(0, int(query.get('offset', 0)))
    status, search = query.get('status'), query.get('q')
    select = 'SELECT id,owner,approver,status,cents,updated FROM applications WHERE '
    scopes = ['owner=?']
    if role == 'admin':
        scopes.append("approver=? AND status<>'草稿' AND owner<>?")
    args, scans = [], []
    for scope in scopes:
        args.extend([actor]*scope.count('?'))
        if status:
            scope += ' AND status=?'
            args.append(status)
        if search:
            scope += ' AND instr(id||owner||approver||status,?)>0'
            args.append(search)
        scans.append(select + scope)
    source = ' UNION ALL '.join(scans)
    if search:
        db.create_aggregate('exact_total', 1, Total)
        count, total = db.execute('SELECT count(*),exact_total(cents) FROM ('+source+')', args).fetchone()
    else:
        count = amount = 0
        for state, n, value in db.execute('SELECT status,records,cents FROM application_totals WHERE account=? AND incoming<=?',
                                          (actor, int(role == 'admin'))):
            if not status or status == state:
                count += n
                amount += int(value)
        total = money(amount)
    offset = min(offset//limit, max(0, count-1)//limit)*limit
    rows = db.execute(source + " ORDER BY updated DESC,id LIMIT ? OFFSET ?", (*args, limit, offset))
    return dict(count=count, total=total or '0.00', limit=limit, offset=offset, items=[
        dict(id=r['id'], owner=r['owner'], approver=r['approver'], status=r['status'],
             total=money(r['cents'])) for r in rows])


def history(db, key):
    result = []
    for version, actor, text in db.execute('SELECT version,actor,payload FROM decisions WHERE id=? ORDER BY version', (key,)):
        body = json.loads(text)
        action = {'approve':'批准', 'submit':'提交', 'reject':'驳回', 'draft':'保存草稿'}[body['mode']]
        result.append(dict(version=version+1, actor=actor, action=action, note=body.get('note', '')))
    return result


def detail(row, actor, role):
    return dict(id=row['id'], owner=row['owner'], approver=row['approver'], note=row['note'],
                status=row['status'], version=row['version'], total=money(row['cents']),
                lines=json.loads(row['lines']),
                canEdit=row['owner'] == actor and row['status'] in ('草稿', '已驳回'),
                canDecide=row['approver'] == actor and row['status'] == '待审批' and role == 'admin')


def validate_lines(db, lines, previous, submit):
    saved = {r['product']: r['price'] for r in json.loads(previous['lines'])} if previous else {}
    if not isinstance(lines, list) or not 1 <= len(lines) <= 1000:
        raise ValueError
    result, seen, total = [], set(), 0
    for line in lines:
        if not isinstance(line, dict):
            raise ValueError
        key, qty = str(line['product']), line['qty']
        if not key.isdecimal() or type(qty) is not int or not 1 <= qty <= 999999:
            raise ValueError
        product = db.execute('SELECT * FROM products WHERE id=?', (key,)).fetchone()
        if not product or product['id'] in seen or key != str(product['id']):
            raise ValueError
        price = cents(line['price'])
        before = saved.get(key)
        if before is not None and before != money(price):
            if line.get('priceChange') != {'from':before, 'to':money(price)}:
                raise PriceConflict
        if price != product['cents']:
            if before is None:
                raise ValueError
            if submit or before != money(price):
                raise PriceConflict
        seen.add(product['id'])
        amount = qty * price
        total += amount
        result.append(dict(product=str(product['id']), name=product['name'], qty=qty,
                           price=money(price), amount=money(amount)))
    return json.dumps(result), total


class PriceConflict(ValueError):
    pass


def applications(db, actor, role, path, method, body, query):
    if path.split('/')[0] in ('products', 'categories'):
        return execute(db, actor, role, path, method, body, query)
    if role not in ('admin', 'clerk'):
        return 403, None
    if method == 'GET':
        if path == 'start':
            return 200, dict(id=secrets.token_hex(16), owner=actor, status='新申请', version=0,
                             approver='', lines=[], note='', canEdit=True, canDecide=False)
        if path == 'people':
            return 200, [dict(name=name) for name, in db.execute(
                "SELECT name FROM accounts WHERE role='admin' AND name<>? ORDER BY name", (actor,))]
        if path == 'catalog':
            return 200, [dict(id=str(key), name=name, price=money(value)) for key, name, value in
                         db.execute('SELECT id,name,cents FROM products ORDER BY name')]
        visible = "(owner=? OR (approver=? AND ?='admin' AND status<>'草稿'))"
        args = (actor, actor, role)
        if path == 'detail':
            row = db.execute('SELECT * FROM applications WHERE id=? AND ' + visible, (query['id'], *args)).fetchone()
            return (200, dict(detail(row, actor, role), history=history(db, row['id']))) if row else (404, None)
        if path == 'applications':
            return 200, inbox(db, actor, role, query)
    if path != 'applications' or method != 'POST':
        return 404, None
    key, version, mode = body['id'], body['version'], body['mode']
    if not isinstance(key, str) or len(key) != 32 or not all(c in '0123456789abcdef' for c in key):
        raise ValueError
    if type(version) is not int or version < 0:
        raise ValueError
    row = db.execute('SELECT * FROM applications WHERE id=?', (key,)).fetchone()
    payload = json.dumps(body, sort_keys=True, default=str)
    if row and row['version'] != version:
        previous = db.execute('SELECT actor,payload FROM decisions WHERE id=? AND version=?', (key, version)).fetchone()
        if row['version'] == version + 1 and previous and tuple(previous) == (actor, payload):
            return 200, dict(detail(row, actor, role), history=history(db, key))
        return 409, None
    if mode in ('draft', 'submit'):
        if row and (row['owner'] != actor or row['status'] not in ('草稿', '已驳回')):
            return 403, None
        if not row and version:
            return 409, None
        person = body['approver']
        if person == actor or not db.execute("SELECT 1 FROM accounts WHERE name=? AND role='admin'", (person,)).fetchone():
            return 422, None
        try:
            lines, total = validate_lines(db, body['lines'], row, mode == 'submit')
        except PriceConflict:
            return 409, {'message':'价格已变动，请核对单价后重新提交'}
        status = '草稿' if mode == 'draft' else '待审批'
        db.execute("""INSERT INTO applications VALUES(?,?,?,?,?,?,?,'',strftime('%s','now'))
            ON CONFLICT(id) DO UPDATE SET approver=excluded.approver,status=excluded.status,version=excluded.version,
            lines=excluded.lines,cents=excluded.cents,note='',updated=excluded.updated""",
                   (key, actor, person, status, version+1, lines, total))
    elif mode in ('approve', 'reject'):
        if not row or not detail(row, actor, role)['canDecide'] or actor == row['owner']:
            return 403, None
        note = body.get('note', '')
        if not isinstance(note, str) or len(note) > 500 or mode == 'reject' and not note.strip():
            return 422, None
        db.execute("""UPDATE applications SET status=?,version=version+1,note=?,updated=strftime('%s','now')
                      WHERE id=?""", ('已通过' if mode == 'approve' else '已驳回', note.strip(), key))
    else:
        return 422, None
    if row:
        adjust(db, row, -1)
    current = db.execute('SELECT * FROM applications WHERE id=?', (key,)).fetchone()
    adjust(db, current, 1)
    db.execute('INSERT INTO decisions VALUES(?,?,?,?)', (key, version, actor, payload))
    return 200, dict(detail(current, actor, role), history=history(db, key))


class Purchasing(Handler):
    execute = staticmethod(applications)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', type=Path, required=True)
    parser.add_argument('--root', type=Path, default=Path('dist'))
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--totals', choices=('check','rebuild'))
    parser.add_argument('--account')
    parser.add_argument('--role', choices=('admin', 'clerk'), default='clerk')
    args = parser.parse_args()
    os.umask(0o077)
    prepare(args.db)
    if args.totals:
        with transaction(args.db, args.totals == 'rebuild') as db:
            if not reconcile_requests(db, args.totals == 'rebuild'):
                raise SystemExit('Request totals mismatch')
            print('Request totals verified')
    elif args.account:
        create_account(args.db, args.account, args.role, getpass.getpass())
    else:
        serve(args.db, args.root, args.port, Purchasing)
