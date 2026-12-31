"""Application-owned inventory transactions. No dependencies on the UI toolkit."""
import datetime
import json
import sqlite3
from contextlib import closing, contextmanager
from decimal import Decimal

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
  name TEXT PRIMARY KEY, role TEXT NOT NULL, salt BLOB NOT NULL, verifier BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  digest BLOB PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(name), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL REFERENCES categories(name) ON UPDATE CASCADE,
  cents INTEGER NOT NULL CHECK (cents >= 0), qty INTEGER NOT NULL DEFAULT 0 CHECK (qty BETWEEN 0 AND 999999));
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL REFERENCES accounts(name),
  request TEXT NOT NULL UNIQUE, payload TEXT NOT NULL, receipt TEXT NOT NULL);
"""


@contextmanager
def transaction(path, write=False):
    with closing(sqlite3.connect(path, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        with db:
            yield db


def initialize(path):
    with transaction(path) as db:
        db.executescript(SCHEMA)


def cents(value):
    if isinstance(value, bool) or not isinstance(value, (str, Decimal, int)):
        raise ValueError
    amount = Decimal(value)
    if not amount.is_finite() or not 0 <= amount < 1000000 or amount != amount.quantize(Decimal('.01')):
        raise ValueError
    return int(amount * 100)


def money(value):
    return f'{value // 100}.{value % 100:02d}'


def post_order(db, account, payload):
    request = payload['requestId']
    kind, lines = payload['kind'], payload['lines']
    if not isinstance(request, str) or not 1 <= len(request) <= 128:
        raise ValueError
    if kind not in ('purchase', 'sale') or not isinstance(lines, list) or not 1 <= len(lines) <= 1000:
        raise ValueError
    if any(not isinstance(line, dict) or type(line['id']) is not int or type(line['qty']) is not int
           or not 1 <= line['qty'] <= 999999 for line in lines):
        raise ValueError
    # Compare normalized business data. Never trust client labels or totals.
    items = [(line['id'], line['qty'], cents(line['price'])) for line in lines]
    supplier = str(payload.get('supplier', '')) if kind == 'purchase' else ''
    canonical = json.dumps([kind, supplier, items])
    previous = db.execute("SELECT account,payload FROM orders WHERE request=?", (request,)).fetchone()
    if previous:
        return (204, None) if tuple(previous) == (account, canonical) else (409, None)
    partner = '零售客户'
    if kind == 'purchase':
        partner = db.execute("SELECT name FROM suppliers WHERE id=?", (int(supplier),)).fetchone()[0]
    total, detail, seen = 0, [], set()
    for key, count, price in items:
        if key in seen:
            raise ValueError
        seen.add(key)
        delta = count if kind == 'purchase' else -count
        row = db.execute("SELECT name,cents,qty FROM products WHERE id=?", (key,)).fetchone()
        if not row or price != row['cents'] or not 0 <= row['qty'] + delta <= 999999:
            raise ValueError
        db.execute("UPDATE products SET qty=qty+? WHERE id=?", (delta, key))
        detail.append(dict(id=key, name=row['name'], qty=count, price=money(price), amount=money(count * price)))
        total += count * price
    receipt = dict(kind='采购' if kind == 'purchase' else '销售', lines=detail, partner=partner,
                   total=money(total), date=datetime.date.today().isoformat(), requestId=request)
    db.execute("INSERT INTO orders(account,request,payload,receipt) VALUES(?,?,?,?)",
               (account, request, canonical, json.dumps(receipt, ensure_ascii=False)))
    return 201, None


def resources(db, path, method, body, query):
    table, _, part = path.partition('/')
    if table not in ('products', 'suppliers', 'categories'):
        return 404, None
    stock = table == 'products'

    def remove(key):
        try:
            return db.execute(f"DELETE FROM {table} WHERE id=?" + (" AND qty=0" if stock else ''), (key,)).rowcount
        except sqlite3.IntegrityError:
            return 0

    if stock and part == 'batch-delete' and method == 'POST':
        ids = body['ids']
        if not isinstance(ids, list) or not all(type(k) is int for k in ids) or len(ids) != len(set(ids)):
            raise ValueError
        return 200, {'failed': [key for key in ids if not remove(key)]}
    key = int(part) if part else None
    cols = 'id,name,category,cents/100.0 AS price' if stock else 'id,name'
    item = db.execute(f"SELECT {cols} FROM {table} WHERE id=?", (key,)).fetchone() if part else None
    if part and not item:
        return 404, None
    if method == 'GET':
        if item:
            return 200, dict(item)
        limit = max(1, min(500, int(query.get('limit', 10))))
        offset = max(0, int(query.get('page', 1)) - 1) * limit
        sort = query.get('sort', 'id')
        if sort not in (('id', 'name', 'category', 'price') if stock else ('id', 'name')):
            raise ValueError
        order = 'DESC' if query.get('direction', 'desc') == 'desc' else 'ASC'
        clause = f"FROM {table} WHERE instr(lower(name),lower(?))>0"
        term = query.get('q', '')
        total = db.execute('SELECT count(*) ' + clause, (term,)).fetchone()[0]
        rows = db.execute(f"SELECT {cols} {clause} ORDER BY {sort} {order},id LIMIT ? OFFSET ?", (term, limit, offset))
        data = {'data': {'items': list(map(dict, rows)), 'total':total}}
        if table == 'suppliers' and not query:
            data['items'] = list(map(dict, db.execute('SELECT id,name FROM suppliers ORDER BY name')))
        return 200, data
    if method == 'DELETE' and part:
        return (204, None) if remove(key) else (409, None)
    if not ((method == 'POST' and not part) or (method == 'PATCH' and part)):
        return 405, None
    data = {**dict(item or {}), **body}
    name = data['name'].strip() if isinstance(data['name'], str) else ''
    if not 1 <= len(name) <= 60:
        raise ValueError
    fields = {'name':name}
    if stock:
        fields.update(category=data['category'], cents=cents(body['price'] if 'price' in body else str(data['price'])))
    if item:
        terms = ','.join(field + '=?' for field in fields)
        db.execute(f"UPDATE {table} SET {terms} WHERE id=?", (*fields.values(), key))
        return 204, None
    db.execute(f"INSERT INTO {table} ({','.join(fields)}) VALUES ({','.join('?' for _ in fields)})", tuple(fields.values()))
    return 201, None


def execute(db, account, role, path, method, body, query):
    if method != 'GET' and role != 'admin' and not (role == 'clerk' and method == 'POST' and path == 'orders'):
        return 403, None
    if path == 'stock' and method == 'GET':
        rows = db.execute("SELECT * FROM products ORDER BY id")
        return 200, {'items':[dict(id=r['id'], name=r['name'], category=r['category'], qty=r['qty'],
                                    price=money(r['cents']), value=money(r['qty'] * r['cents'])) for r in rows]}
    if path == 'orders':
        if method == 'POST':
            return post_order(db, account, body)
        if method == 'GET':
            sql, args = 'SELECT id,receipt FROM orders', ()
            if 'requestId' in query:
                sql += ' WHERE request=? AND account=?'
                args = (query['requestId'], account)
            rows = db.execute(sql + ' ORDER BY id DESC', args)
            return 200, {'items':[dict(id=r['id'], **json.loads(r['receipt'])) for r in rows]}
        return 405, None
    return resources(db, path, method, body, query)
