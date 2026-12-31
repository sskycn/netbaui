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
        CREATE INDEX IF NOT EXISTS by_owner ON applications(owner,updated);
        CREATE INDEX IF NOT EXISTS by_approver ON applications(approver,status,updated);
        CREATE TABLE IF NOT EXISTS decisions(
            id TEXT REFERENCES applications(id), version INTEGER, actor TEXT, payload TEXT,
            PRIMARY KEY(id,version));
        """)


def detail(row, actor, role):
    return dict(id=row['id'], owner=row['owner'], approver=row['approver'], note=row['note'],
                status=row['status'], version=row['version'], total=money(row['cents']),
                lines=json.loads(row['lines']),
                canEdit=row['owner'] == actor and row['status'] in ('草稿', '已驳回'),
                canDecide=row['approver'] == actor and row['status'] == '待审批' and role == 'admin')


def validate_lines(db, lines):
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
        if not product or product['id'] in seen or product['cents'] != cents(line['price']):
            raise ValueError
        seen.add(product['id'])
        amount = qty * product['cents']
        total += amount
        result.append(dict(product=str(product['id']), name=product['name'], qty=qty,
                           price=money(product['cents']), amount=money(amount)))
    return json.dumps(result), total


def applications(db, actor, role, path, method, body, query):
    if path in ('products', 'categories'):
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
            return (200, detail(row, actor, role)) if row else (404, None)
        if path == 'applications':
            where = ' FROM applications WHERE ' + visible + " AND instr(id||owner||approver||status,?)>0"
            args += (query.get('q', ''),)
            db.create_aggregate('exact_total', 1, Total)
            count, total = db.execute("SELECT count(*),exact_total(cents)" + where, args).fetchone()
            rows = db.execute("SELECT id,owner,approver,status,cents" + where +
                              " ORDER BY updated DESC,id LIMIT 50 OFFSET ?", (*args, max(0, int(query.get('offset', 0)))))
            return 200, dict(count=count, total=total or '0.00', items=[
                dict(id=r['id'], owner=r['owner'], approver=r['approver'], status=r['status'],
                     total=money(r['cents'])) for r in rows])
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
            return 200, detail(row, actor, role)
        return 409, None
    if mode in ('draft', 'submit'):
        if row and (row['owner'] != actor or row['status'] not in ('草稿', '已驳回')):
            return 403, None
        if not row and version:
            return 409, None
        person = body['approver']
        if person == actor or not db.execute("SELECT 1 FROM accounts WHERE name=? AND role='admin'", (person,)).fetchone():
            return 422, None
        lines, total = validate_lines(db, body['lines'])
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
    db.execute('INSERT INTO decisions VALUES(?,?,?,?)', (key, version, actor, payload))
    return 200, detail(db.execute('SELECT * FROM applications WHERE id=?', (key,)).fetchone(), actor, role)


class Purchasing(Handler):
    execute = staticmethod(applications)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', type=Path, required=True)
    parser.add_argument('--root', type=Path, default=Path('dist'))
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--account')
    parser.add_argument('--role', choices=('admin', 'clerk'), default='clerk')
    args = parser.parse_args()
    os.umask(0o077)
    prepare(args.db)
    if args.account:
        create_account(args.db, args.account, args.role, getpass.getpass())
    else:
        serve(args.db, args.root, args.port, Purchasing)
