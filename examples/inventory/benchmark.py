"""Exercise the actual write and query paths with a temporary 100k-order ledger."""
import json
import tempfile
import time
import tracemalloc
from pathlib import Path

from ledger import execute, initialize, post_order, transaction, reconcile


def measure(db, query, expected):
    elapsed = []
    tracemalloc.start()
    for _ in range(20):
        start = time.perf_counter()
        status, reply = execute(db, 'operator', 'admin', 'orders', 'GET', None, query)
        payload = json.dumps(reply)
        elapsed.append((time.perf_counter() - start) * 1000)
        assert status == 200 and len(reply['items']) == expected
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert peak < 2 * 1024 * 1024
    print(query, 'p95_ms', round(sorted(elapsed)[18], 2), 'python_peak_bytes', peak, 'response_bytes', len(payload))
    return reply


def run(path):
    initialize(path)
    with transaction(path, True) as db:
        db.execute("INSERT INTO accounts VALUES('operator','admin',X'',X'')")
        db.execute("INSERT INTO categories(name) VALUES('Tea')")
        db.execute("INSERT INTO suppliers(name) VALUES('Farm')")
        db.execute("INSERT INTO products(name,category,cents) VALUES('Green','Tea',99999999)")
        lines = [dict(id=1, qty=999999, price='999999.99')]
        for i in range(100000):
            kind = 'sale' if i % 2 else 'purchase'
            status, _ = post_order(db, 'operator', dict(requestId=str(i), kind=kind, supplier='1', lines=lines))
            assert status == 201
    initialize(path)
    with transaction(path) as db:
        page = measure(db, dict(view='page', page=5000, limit=20), 20)
        assert page['total'] == 100000 and page['items'][-1]['id'] == 1
        assert all('lines' not in item for item in page['items'])
        assert measure(db, dict(view='page', kind='purchase', q='Farm'), 20)['total'] == 50000
        assert measure(db, dict(view='detail', id=99998), 1)['items'][0]['lines'][0]['qty'] == 999999
        assert measure(db, dict(requestId='99999'), 1)['items'][0]['business']['kind'] == 'sale'
        stats = measure(db, dict(view='summary'), 2)
        assert all(item['total'] == '49999949500000500.00' for item in stats['items'])
        assert db.execute('SELECT qty FROM products').fetchone()[0] == 0
        groups = measure(db, dict(view='categories'), 2)
        assert all(item['category']=='Tea' and item['total']=='49999949500000500.00' for item in groups['items'])
        assert reconcile(db) == 4


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(tmp) / 'load.sqlite')
