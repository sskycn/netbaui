"""Exercise the purchase host through independent HTTP connections."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from urllib.parse import urlencode
from tempfile import TemporaryDirectory
from threading import Thread, Barrier
import json, secrets, time

from host import reconcile_requests, Purchasing, create_account, prepare, transaction
from server import InventoryServer


with TemporaryDirectory() as folder:
    db=Path(folder)/'private.db'
    prepare(db)
    identities={'creator':'clerk','manager':'admin','other':'admin','viewer':'viewer'}
    cookies={}
    server=InventoryServer(('127.0.0.1',0), Purchasing)
    server.database=db
    thread=Thread(target=server.serve_forever,daemon=True)
    thread.start()
    def request(name,path,body=None):
        headers={'Origin':f'http://127.0.0.1:{server.server_port}','Cookie':cookies.get(name,'')}
        if path=='login':
            data=urlencode(body)
            headers['Content-Type']='application/x-www-form-urlencoded'
        elif body is not None:
            headers['Content-Type']='application/json'
            data=json.dumps(body)
        else:
            data=None
        http=HTTPConnection('127.0.0.1',server.server_port,timeout=8)
        try:
            http.request('GET' if data is None else 'POST','/api/'+path,body=data,headers=headers)
            res=http.getresponse()
            raw=res.read()
            if path=='login' and res.status==303:
                cookies[name]=res.getheader('Set-Cookie').split(';')[0]
            return res.status, json.loads(raw) if raw else None
        finally:
            http.close()
    try:
        for name,role in identities.items():
            password=secrets.token_urlsafe()
            create_account(db,name,role,password)
            assert request(name,'login',dict(username=name,password=password))[0]==303
        assert request('anonymous','applications')[0]==401
        assert request('viewer','applications')[0]==403
        assert request('manager','categories',dict(name='Tools'))[0]==201
        for name,price in [('A','0.01'),('B','1.02')]:
            assert request('manager','products',dict(name=name,category='Tools',price=price))[0]==201
        key=request('creator','start')[1]['id']
        lines=[dict(product='1',price='0.01',qty=3),dict(product='2',price='1.02',qty=4)]
        submit=dict(id=key,version=0,lines=lines,approver='manager',mode='submit')
        assert request('creator','applications',dict(submit,lines=[lines[0],lines[0]]))[0]==422
        assert request('creator','applications',dict(submit,lines=[dict(lines[0],price='0.00')]))[0]==422
        assert request('creator','applications')[1]['count']==0
        def race(actor,payloads):
            gate=Barrier(len(payloads))
            def post(value):
                gate.wait()
                return request(actor,'applications',value)
            with ThreadPoolExecutor(max_workers=len(payloads)) as pool:
                return list(pool.map(post,payloads))
        results=race('creator',[submit]*8)
        assert all(r[0]==200 and r[1]['version']==1 and r[1]['total']=='4.11' for r in results)
        print('8 simultaneous identical submissions: one version, one request, total 4.11')
        assert request('other','detail?id='+key)[0]==404
        decision=dict(id=key,version=1,mode='approve')
        assert request('other','applications',decision)[0]==403
        assert request('manager','applications',dict(decision,mode='reject'))[0]==422
        results=race('manager',[decision,dict(decision,mode='reject',note='Review')])
        assert sorted(r[0] for r in results)==[200,409]
        doc=request('creator','detail?id='+key)[1]
        assert doc['version']==2 and doc['status'] in ('已通过','已驳回')
        print('Concurrent approve and reject: one success and one 409, only one decision persisted')
        with transaction(db) as sql:
            assert sql.execute('SELECT count(*) FROM applications').fetchone()[0]==1
            assert sql.execute('SELECT count(*) FROM decisions').fetchone()[0]==2
        for _ in range(50):
            new=request('creator','start')[1]['id']
            assert request('creator','applications',dict(submit,mode='draft',id=new))[0]==200
        a=request('creator','applications')[1]
        b=request('creator','applications?offset=50')[1]
        assert (a['count'],len(a['items']),len(b['items']))==(51,50,1)
        assert b['items'][0]['id'] not in {v['id'] for v in a['items']}
        assert a['total']==b['total']=='209.61'
        assert request('manager','applications')[1]['count']==1
        print('51 applications, 50+1 nonoverlapping headers, total 209.61. Only one visible to approver.')
        key = request('creator','start')[1]['id']
        saved = dict(submit, id=key, mode='draft')
        assert request('creator','applications',saved)[0] == 200
        with transaction(db, True) as sql:
            sql.execute("UPDATE products SET cents=5 WHERE id=1")
        retry = dict(saved, version=1, mode='submit')
        assert request('creator','applications',retry)[0] == 409
        retry['lines'] = [dict(lines[0], price='0.05'), lines[1]]
        assert request('creator','applications',retry)[0] == 409
        retry['lines'][0]['priceChange'] = {'from':'0.01', 'to':'0.05'}
        assert request('creator','applications',retry)[1]['total'] == '4.23'
        assert request('creator','applications',dict(saved,version=1))[0] == 409
        with transaction(db, True) as sql:
            sql.execute("UPDATE products SET cents=12 WHERE id=1")
        approved = request('manager','applications',dict(id=key,mode='approve',version=2))[1]
        assert approved['total'] == '4.23' and len(approved['history']) == 3
        assert request('creator','applications?limit=10&offset=1000')[1]['offset'] == 50
        with transaction(db) as sql:
            assert reconcile_requests(sql)
        print('Repricing, stale draft, history, page bounds and totals verified')
        with transaction(db,True) as sql:sql.execute('UPDATE sessions SET expires=?',(int(time.time())-1,))
        assert request('creator','applications')[0]==401
        print('Role and expiry checks, price mismatch, duplicate lines and rollback passed')
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
