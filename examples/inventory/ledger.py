"""Application-owned inventory transactions. No dependencies on the UI toolkit."""
import datetime
import json
import sqlite3
from contextlib import closing, contextmanager
from decimal import Decimal, localcontext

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
CREATE TABLE IF NOT EXISTS order_index (
  id INTEGER PRIMARY KEY REFERENCES orders(id), kind TEXT NOT NULL, day TEXT NOT NULL,
  partner TEXT NOT NULL, cents INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS orders_kind ON order_index(kind,id);
CREATE INDEX IF NOT EXISTS orders_day ON order_index(day,id);
CREATE TABLE IF NOT EXISTS order_totals (
  day TEXT, kind TEXT, category TEXT, orders INTEGER NOT NULL, cents TEXT NOT NULL,
  PRIMARY KEY(day, kind, category)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS summarized (id INTEGER PRIMARY KEY REFERENCES orders(id));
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
        # Backfill pre-index journals in one transaction, streaming receipts.
        db.execute("BEGIN IMMEDIATE")
        for key, text in db.execute("SELECT id,receipt FROM orders WHERE id NOT IN (SELECT id FROM order_index)"):
            row = json.loads(text)
            index_order(db, key, row, int(Decimal(row['total']) * 100))
        for key, text in db.execute("SELECT id,receipt FROM orders WHERE id NOT IN (SELECT id FROM summarized)"):
            accumulate(db, key, json.loads(text))


def contributions(receipt):
    # Historical receipts predate the category snapshot. Never infer history
    # from the current catalog, which can be edited after posting.
    totals = {'': 0}
    for line in receipt['lines']:
        category = line.get('category') or '未记录分类'
        amount = cents(line['price']) * line['qty']
        if money(amount) != line['amount']:
            raise ValueError('Line amount mismatch')
        totals[category] = totals.get(category, 0) + amount
        totals[''] += amount
    if money(totals['']) != receipt['total']:
        raise ValueError('Order amount mismatch')
    for category, value in totals.items():
        yield (receipt['date'], receipt['kind'], category), value


def accumulate(db, key, receipt):
    db.execute("INSERT INTO summarized VALUES(?)", (key,))
    for group, value in contributions(receipt):
        # BEGIN IMMEDIATE serializes writers. SQLite SUM and numeric affinity
        # would turn large accumulated cent values into floats or overflow.
        current = db.execute("SELECT orders,cents FROM order_totals WHERE day=? AND kind=? AND category=?", group).fetchone()
        count, amount = current or (0, '0')
        db.execute("INSERT OR REPLACE INTO order_totals VALUES(?,?,?,?,?)",
                   (*group, count + 1, str(int(amount) + value)))


def reconcile(db, rebuild=False):
    expected = {}
    for row in db.execute('SELECT receipt FROM orders'):
        for group, value in contributions(json.loads(row[0])):
            count, amount = expected.get(group, (0, 0))
            expected[group] = count + 1, amount + value
    actual = {(day, kind, category):(count, int(amount)) for day, kind, category, count, amount
              in db.execute("SELECT * FROM order_totals")}
    if expected != actual:
        if not rebuild:
            raise ValueError('Order totals mismatch')
        db.execute('DELETE FROM order_totals')
        db.executemany('INSERT INTO order_totals VALUES(?,?,?,?,?)',
                       ((*k, count, str(value)) for k, (count, value) in expected.items()))
    return len(expected)


def index_order(db, key, row, total):
    db.execute("INSERT INTO order_index VALUES(?,?,?,?,?)",
               (key, row['kind'], row['date'], row['partner'], total))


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
    if payload.get('account', account) != account:
        return 409, None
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
        row = db.execute("SELECT name,cents,qty,category FROM products WHERE id=?", (key,)).fetchone()
        if not row or price != row['cents'] or not 0 <= row['qty'] + delta <= 999999:
            raise ValueError
        db.execute("UPDATE products SET qty=qty+? WHERE id=?", (delta, key))
        detail.append(dict(id=key, name=row['name'], category=row['category'], qty=count, price=money(price), amount=money(count * price)))
        total += count * price
    receipt = dict(kind='采购' if kind == 'purchase' else '销售', lines=detail, partner=partner,
                   total=money(total), date=datetime.date.today().isoformat(), requestId=request)
    inserted = db.execute("INSERT INTO orders(account,request,payload,receipt) VALUES(?,?,?,?)",
               (account, request, canonical, json.dumps(receipt, ensure_ascii=False)))
    index_order(db, inserted.lastrowid, receipt, total)
    accumulate(db, inserted.lastrowid, receipt)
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
        if query.get('view') == 'summary':
            db.create_aggregate('exact_total', 1, Total)
            qty, value, price, count = db.execute("""SELECT sum(qty),exact_total(qty*cents),exact_total(cents),count(*)
                                                    FROM products""").fetchone()
            with localcontext() as ctx:
                ctx.prec = 60
                average = str(Decimal(price) / count) if count else '0'
            return 200, {'items':[dict(qty=qty or 0, value=value or '0.00', price=average)]}
        meta, params = {}, ()
        if query:
            total = db.execute("SELECT count(*) FROM products").fetchone()[0]
            params = bounds(query, total)
            meta = dict(total=total, page=params[1]//params[0]+1)
        rows = db.execute("SELECT * FROM products ORDER BY id" + (" LIMIT ? OFFSET ?" if query else ""), params)
        return 200, {**meta, 'items':[dict(id=r['id'], name=r['name'], category=r['category'], qty=r['qty'],
                                    price=money(r['cents']), value=money(r['qty'] * r['cents'])) for r in rows]}
    if path == 'orders':
        if method == 'POST':
            return post_order(db, account, body)
        if method == 'GET':
            return 200, orders(db, account, query)
        return 405, None
    return resources(db, path, method, body, query)


def bounds(query, total=None):
    size = max(1, min(200, int(query.get('limit', 20))))
    page = max(0, int(query.get('page', 1)) - 1)
    if total is not None:
        page = min(page, max(0, total-1)//size)
    return size, page * size


class Total:
    # Sum in arbitrary precision and return text to avoid overflowing SQLite's int64.
    def __init__(self):
        self.value = 0

    def step(self, amount):
        self.value += int(amount)

    def finalize(self):
        return money(self.value)


def orders(db, account, query):
    if 'requestId' in query:
        row = db.execute("SELECT id,payload,receipt FROM orders WHERE request=? AND account=?",
                         (query['requestId'], account)).fetchone()
        if not row:
            return {'items':[]}
        kind, supplier, items = json.loads(row['payload'])
        original = dict(kind=kind, supplier=supplier,
                        lines=[dict(id=i, qty=q, price=money(p)) for i, q, p in items])
        return {'items':[dict(id=row['id'], business=original, **json.loads(row['receipt']))]}
    if query.get('view') == 'migration':
        count = db.execute("SELECT count(*) FROM orders").fetchone()[0]
        return dict(total=count, limit=20, pages=(count + 19)//20,
                    views=['page', 'detail', 'summary', 'categories'], legacyComplete=True)
    view = query.get('view', 'page' if query else 'legacy')
    if view in ('detail', 'legacy'):
        if view == 'detail':
            rows = db.execute("SELECT id,receipt FROM orders WHERE id=?", (int(query.get('id') or 0),))
        else:
            # Old projects compute reports over this collection. Never silently
            # truncate their totals. New pages always request an explicit view.
            rows = db.execute("SELECT id,receipt FROM orders ORDER BY id DESC")
        return {'items':[dict(id=r['id'], **json.loads(r['receipt'])) for r in rows]}
    clauses, args = [], []
    if query.get('kind'):
        clauses.append('kind=?')
        args.append({'sale':'销售','purchase':'采购'}[query['kind']])
    for param, op in [('from', '>='), ('to', '<=')]:
        if query.get(param):
            clauses.append('day' + op + '?')
            args.append(datetime.date.fromisoformat(query[param]).isoformat())
    if view in ('summary', 'categories') and not query.get('q'):
        categories = view == 'categories'
        clauses.append("category<>''" if categories else "category=''")
        group = 'kind,category' if categories else 'kind'
        db.create_aggregate('exact_total', 1, Total)
        rows = db.execute('SELECT ' + group + ',sum(orders) AS count,exact_total(cents) AS total '
                          'FROM order_totals WHERE ' + ' AND '.join(clauses) + ' GROUP BY ' + group, args)
        return {'items':list(map(dict, rows))}
    if query.get('q'):
        clauses.append('(id=? OR instr(lower(partner),lower(?))>0)')
        args.extend([query['q'], query['q']])
    source = ' FROM order_index' + (' WHERE ' + ' AND '.join(clauses) if clauses else '')
    if view == 'categories':
        grouped = {}
        for item, in db.execute('SELECT receipt FROM orders WHERE id IN (SELECT id' + source + ')', args):
            for (_, kind, category), amount in contributions(json.loads(item)):
                if category:
                    count, value = grouped.get((kind, category), (0, 0))
                    grouped[kind, category] = count + 1, value + amount
        return {'items':[dict(kind=k, category=c, count=n, total=money(v))
                         for (k,c),(n,v) in sorted(grouped.items())]}
    if view == 'summary':
        db.create_aggregate('exact_total', 1, Total)
        rows = db.execute('SELECT kind,count(*) AS count,exact_total(cents) AS total' + source + ' GROUP BY kind', args)
        return {'items':list(map(dict, rows))}
    if view != 'page':
        raise ValueError
    total = db.execute('SELECT count(*)' + source, args).fetchone()[0]
    size, offset = bounds(query, total)
    rows = db.execute('SELECT id,kind,day,partner,cents' + source + ' ORDER BY id DESC LIMIT ? OFFSET ?',
                      (*args, size, offset))
    return {'items':[dict(id=i,kind=k,date=d,partner=p,total=money(c)) for i,k,d,p,c in rows], 'total':total, 'page':offset//size+1}
