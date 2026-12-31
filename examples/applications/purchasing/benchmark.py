"""Measure real queries, including migration from an unindexed request archive."""
import statistics
import tempfile
import time
from host import reconcile_requests, prepare, applications, transaction, Path, money


def measure(db, query, count, offset):
    samples = []
    for _ in range(12):
        start = time.perf_counter()
        code, result = applications(db, 'buyer', 'clerk', 'applications', 'GET', {}, query)
        samples.append((time.perf_counter()-start)*1000)
        assert code == 200 and result['count'] == count and len(result['items']) == 50
        assert result['total'] == money(count * 1234567890123456)
        assert result['items'][0]['id'] == f'{offset:032x}'
    print(query, 'median ms', round(statistics.median(samples), 3), 'max', round(max(samples), 3))


with tempfile.TemporaryDirectory() as folder:
    path = Path(folder)/'test.sqlite'
    prepare(path)
    with transaction(path, True) as db:
        for name, role in [('buyer','clerk'), ('manager','admin')]:
            db.execute("INSERT INTO accounts VALUES(?,?,X'',X'')", (name, role))
        db.executemany("INSERT INTO applications VALUES(?,'buyer','manager',?,1,'[]',1234567890123456,'',1)",
                       ((f'{i:032x}', '待审批' if i%2 else '草稿') for i in range(100000)))
        db.execute('DROP TABLE IF EXISTS application_totals')
    prepare(path)
    with transaction(path) as db:
        measure(db, {}, 100000, 0)
        measure(db, {'offset':99950}, 100000, 99950)
        measure(db, {'q':'待审批'}, 50000, 1)
        measure(db, {'status':'待审批'}, 50000, 1)
        assert reconcile_requests(db)
        assert applications(db, 'manager', 'admin', 'applications', 'GET', {}, {'offset':'50000'})[1]['offset'] == 49950
    with transaction(path, True) as db:
        db.execute("UPDATE application_totals SET cents='1'")
        assert not reconcile_requests(db)
        assert reconcile_requests(db, True)
