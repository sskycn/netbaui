"""Local ERP host. Three modules use the same authenticated SQLite transaction."""
import argparse
import getpass
import os
import sys
from pathlib import Path
from urllib.parse import unquote

if not Path(__file__).with_name('host.py').is_file():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'purchasing'))
from host import Handler, prepare, applications, execute, serve, create_account


def dispatch(db, actor, role, path, method, body, query):
    if path in ('applications','catalog','start','detail','people'):
        return applications(db, actor, role, path, method, body, query)
    if path.split('/')[0] != 'members':
        return execute(db, actor, role, path, method, body, query)
    if role != 'admin':
        return 403, None
    if path == 'members' and method == 'GET':
        rows = db.execute('SELECT name,role FROM accounts ORDER BY name')
        return 200, {'items':list(map(dict, rows))}
    if method != 'PATCH' or not path.startswith('members/'):
        return 405, None
    name = unquote(path[8:])
    if name == actor or name != body.get('name'):
        return 403, None
    if body.get('role') not in ('admin','clerk','viewer'):
        return 422, None
    if body['role'] != 'admin' and db.execute(
            "SELECT 1 FROM applications WHERE approver=? AND status='待审批' LIMIT 1", (name,)).fetchone():
        return 409, None
    changed = db.execute('UPDATE accounts SET role=? WHERE name=? AND role=?',
                         (body['role'], name, body['previous']))
    if not changed.rowcount:
        return 409, None
    db.execute('DELETE FROM sessions WHERE account=?', (name,))
    return 204, None


class ERP(Handler):
    execute = staticmethod(dispatch)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', type=Path, required=True)
    parser.add_argument('--root', type=Path, default=Path('dist'))
    parser.add_argument('--port', type=int, default=8080)
    parser.add_argument('--account')
    parser.add_argument('--role', choices=('admin','clerk','viewer'), default='viewer')
    args = parser.parse_args()
    os.umask(0o077)
    prepare(args.db)
    if args.account:
        create_account(args.db,args.account,args.role,getpass.getpass())
    else:
        serve(args.db,args.root,args.port,ERP)
