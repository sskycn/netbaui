"""Integration tests using real HTTP requests, transaction rollback and SQLite."""
import json
import secrets
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlencode

from server import Handler, ThreadingHTTPServer, create_account, initialize


class InventoryTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        db = Path(tmp.name) / 'test.sqlite'
        initialize(db)
        self.db = db
        self.start()
        self.cookies = {}
        for role in ('admin', 'viewer', 'clerk'):
            password = secrets.token_urlsafe()
            create_account(db, role, role, password)
            self.call('POST', 'login', {'username':role, 'password':password}, role, 303)

    def start(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        server.database = self.db
        self.port = server.server_port
        threading.Thread(target=server.serve_forever, kwargs={'poll_interval':0.03}, daemon=True).start()

    def call(self, verb, path, data=None, role='admin', expected=200):
        transport = HTTPConnection('127.0.0.1', self.port, timeout=6)
        try:
            headers = {'Origin':f'http://127.0.0.1:{self.port}', 'Cookie':self.cookies.get(role, '')}
            if path == 'login':
                data = urlencode(data)
                headers['Content-Type'] = 'application/x-www-form-urlencoded'
            elif data is not None:
                data = json.dumps(data)
                headers['Content-Type'] = 'application/json'
            transport.request(verb, '/api/' + path, data, headers)
            response = transport.getresponse()
            raw = response.read()
            self.assertIn(response.status, expected if isinstance(expected, tuple) else (expected,))
            if path == 'login':
                self.cookies[role] = response.getheader('set-cookie').split(';')[0]
            return json.loads(raw) if raw else response.status
        finally:
            transport.close()

    def test_lifecycle(self):
        self.call('POST', 'categories', {'name':'Tea'}, 'viewer', 403)
        self.call('POST', 'categories', {'name':'Tea'}, expected=201)
        self.call('POST', 'suppliers', {'name':'Farm'}, expected=201)
        for name, price in [('Black', '1.15'), ('Green', '0.10')]:
            self.call('POST', 'products', dict(category='Tea', name=name, price=price), expected=201)
        self.assertEqual(self.call('GET', 'products?sort=name&direction=asc&page=2&limit=1')['data']['items'][0]['name'], 'Green')
        lines = [dict(id=1, qty=3, price='1.15'), dict(id=2, qty=2, price='0.10')]
        buy = dict(kind='purchase', requestId='a', lines=lines, supplier='1')
        with ThreadPoolExecutor(max_workers=4) as pool:
            replies = list(pool.map(lambda _:self.call('POST', 'orders', buy, 'clerk', (201,204)), range(4)))
        self.assertEqual(sorted(replies), [201,204,204,204])
        # Another process opening the same data must resolve the same request.
        self.start()
        self.call('POST', 'orders', buy, 'clerk', 204)
        self.call('POST', 'orders', dict(buy, supplier='2'), 'clerk', 409)
        receipt = self.call('GET', 'orders?requestId=a', role='clerk')['items'][0]
        self.assertEqual(receipt['total'], '3.65')
        sell = dict(kind='sale', requestId='b', lines=[lines[0], dict(lines[1], qty=3)])
        self.call('POST', 'orders', sell, expected=422)
        self.assertEqual([r['qty'] for r in self.call('GET', 'stock')['items']], [3,2])
        self.call('POST', 'orders', dict(sell, requestId='c', lines=[dict(lines[0],qty=2),lines[1]]), expected=201)
        self.assertEqual([r['value'] for r in self.call('GET', 'stock')['items']], ['1.15','0.00'])
        self.assertEqual([r['total'] for r in self.call('GET','orders')['items']], ['2.50','3.65'])
        self.call('DELETE', 'products/1', expected=409)
        self.call('PATCH', 'products/2', {'name':'White'}, expected=204)
        self.call('DELETE', 'products/2', expected=204)
        self.call('POST', 'logout', expected=204)
        self.call('GET', 'session', expected=401)


if __name__ == '__main__':
    unittest.main()
