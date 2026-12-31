"""Loopback HTTP host for a Studio inventory release and its SQLite API."""
import argparse
import getpass
import hashlib
import json
import mimetypes
import os
import secrets
import sqlite3
import time
from decimal import Decimal, InvalidOperation
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from ledger import execute, initialize, transaction, reconcile


class InventoryServer(ThreadingHTTPServer):
    # Concurrent tabs can open more connections than the default backlog.
    request_queue_size = 32


def derive(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.encode(), salt, 600000)


def create_account(path, name, role, password):
    if not name.strip() or len(password) < 12 or role not in ('admin', 'clerk', 'viewer'):
        raise ValueError("Use a nonempty name, a supported role and at least 12 password characters")
    salt = secrets.token_bytes(16)
    with transaction(path, True) as db:
        db.execute("INSERT INTO accounts VALUES(?,?,?,?)", (name, role, salt, derive(password, salt)))


def digest(token):
    return hashlib.sha256(token.encode()).digest()


class Handler(BaseHTTPRequestHandler):
    execute = staticmethod(execute)

    def send(self, status, value=None, mime='application/json', headers=()):
        data = b'' if value is None else value if isinstance(value, bytes) else json.dumps(value).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        for key, val in headers:
            self.send_header(key, val)
        self.end_headers()
        self.wfile.write(data)

    def login(self, data):
        params = parse_qs(data.decode())
        name, password = params['username'][0], params['password'][0]
        with transaction(self.server.database) as db:
            row = db.execute("SELECT salt,verifier FROM accounts WHERE name=?", (name,)).fetchone()
        if not row or not secrets.compare_digest(derive(password, row['salt']), row['verifier']):
            return self.send(401)
        token = secrets.token_urlsafe(32)
        with transaction(self.server.database, True) as db:
            db.execute("DELETE FROM sessions WHERE expires<=?", (time.time(),))
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), name, int(time.time()) + 900))
        cookie = f'ledger={token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=900'
        self.send(303, headers=[('Set-Cookie', cookie), ('Location', '/index.html')])

    def dispatch(self):
        host = '127.0.0.1:' + str(self.server.server_port)
        if self.headers.get('Host') != host or (self.command != 'GET' and self.headers.get('Origin') != 'http://' + host):
            return self.send(403)
        url = urlsplit(self.path)
        path = url.path
        if not path.startswith('/api/'):
            file = self.server.assets.get(path + 'index.html' if path.endswith('/') else path)
            if self.command != 'GET' or file is None:
                return self.send(404)
            return self.send(200, file.read_bytes(), mimetypes.guess_type(str(file))[0])
        try:
            body = {}
            if self.command in ('POST', 'PATCH') and path != '/api/logout':
                size = int(self.headers.get('Content-Length', '0'))
                if not 0 < size <= 262144:
                    return self.send(413)
                data = self.rfile.read(size)
                if path == '/api/login' and self.command == 'POST':
                    return self.login(data)
                if self.headers.get_content_type() != 'application/json':
                    return self.send(415)
                body = json.loads(data, parse_float=Decimal)
                if not isinstance(body, dict):
                    raise ValueError
            token = SimpleCookie(self.headers.get('Cookie', '')).get('ledger')
            key = digest(token.value if token else '')
            with transaction(self.server.database, self.command != 'GET') as db:
                account = db.execute("""SELECT name,role FROM sessions JOIN accounts ON account=name
                    WHERE digest=? AND expires>?""", (key, time.time())).fetchone()
                if not account:
                    status, result = 401, None
                elif path == '/api/session' and self.command == 'GET':
                    status, result = 200, {'id': account['name'], 'name': account['name'], 'roles':[account['role']]}
                elif path == '/api/logout' and self.command == 'POST':
                    db.execute("DELETE FROM sessions WHERE digest=?", (key,))
                    status, result = 204, None
                else:
                    query = {k: v[0] for k, v in parse_qs(url.query).items()}
                    status, result = self.execute(db, *account, path[5:], self.command, body, query)
        except (sqlite3.IntegrityError, TypeError, ValueError, OverflowError, InvalidOperation, KeyError):
            return self.send(422, {'errors':{'name':'请检查名称、分类、价格及可用库存'}})
        except sqlite3.OperationalError:
            return self.send(503)
        # Never send a successful response until the transaction has committed.
        legacy = path == '/api/orders' and self.command == 'GET' and not url.query and status == 200
        headers = [('Link', '</api/orders?view=migration>; rel="deprecation"'),
                   ('X-Order-View', 'legacy-full')] if legacy else ()
        self.send(status, result, headers=headers)

    do_GET = do_POST = do_PATCH = do_DELETE = dispatch


def serve(database, root, port, handler=Handler):
    root = root.resolve()
    if not (root/'index.html').is_file() or root in database.resolve().parents:
        raise ValueError('Specify a compiled release directory separate from the private database')
    server = InventoryServer(('127.0.0.1', port), handler)
    server.database = database
    server.assets = {'/' + p.relative_to(root).as_posix():p for p in root.rglob('*')
                     if p.is_file() and p.suffix in ('.html', '.js', '.css', '.svg', '.webp', '.png', '.woff2')
                     and root in p.resolve().parents and not p.is_symlink()}
    print(f'http://127.0.0.1:{server.server_port}/', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', type=Path, required=True)
    parser.add_argument('--root', type=Path, default=Path('release-server'))
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--account')
    parser.add_argument('--totals', choices=('check','rebuild'))
    parser.add_argument('--role', choices=('admin', 'clerk', 'viewer'), default='viewer')
    args = parser.parse_args()
    os.umask(0o077)
    initialize(args.db)
    if args.totals:
        with transaction(args.db, args.totals == 'rebuild') as db:
            print('Verified groups:', reconcile(db, args.totals == 'rebuild'))
    elif args.account:
        create_account(args.db, args.account, args.role, getpass.getpass())
    else:
        serve(args.db, args.root, args.port)
