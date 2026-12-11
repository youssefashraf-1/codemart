"""Run on the disposable seeded MySQL stack used by CI. Exercises real web middleware."""
import copy
import http.cookiejar
import json
import subprocess
import uuid
from urllib.error import HTTPError
from urllib.parse import unquote
from urllib.request import build_opener, HTTPCookieProcessor, Request

BASE = 'http://127.0.0.1:8000/api/'


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.jar))

    def call(self, path, method='GET', body=None, expected=200, csrf=True):
        headers = {'Accept': 'application/json', 'Content-Type': 'application/json'}
        if csrf:
            for cookie in self.jar:
                if cookie.name == 'XSRF-TOKEN':
                    headers['X-XSRF-TOKEN'] = unquote(cookie.value)
        data = None if body is None else json.dumps(body).encode()
        try:
            res = self.opener.open(Request(BASE + path, data, headers, method=method))
        except HTTPError as error:
            res = error
        raw = res.read()
        assert res.status == expected, (method, path, res.status, expected, raw[:350])
        if not raw:
            return None
        return json.loads(raw) if 'json' in res.headers.get('Content-Type','') else raw.decode()

    def login(self, name):
        self.call('me')
        return self.call('login', 'POST', {'username': name, 'password': 'Demo@2026'})['user']


guest = Client()
assert guest.call('me')['user'] is None
assert len(guest.call('cohorts')) == 3
assert all(p['active'] for p in guest.call('products'))
guest.call('finance/workspace', expected=401)
guest.call('login', 'POST', {'username':'student','password':'Demo@2026'}, 419, csrf=False)

student = Client()
assert student.login('student')['role'] == 'student'
assert student.call('me')['user']['id'] == 'student-demo'
records = student.call('student/workspace')
assert len(records['invoices']) == 3 and records['budget'] == [] and records['accounts'] == []
assert all(o['studentId'] == 'student-demo' for o in records['orders'])
assert student.call('orders/ORD-101')['id'] == 'ORD-101'
assert 'Interface Starter Kit' in student.call('orders/ORD-101/downloads/starter')
student.call('orders/ORD-102', expected=404)
student.call('orders/ORD-102/downloads/sql', expected=404)
student.call('orders/ORD-101/downloads/sql', expected=404)
student.call('finance/workspace', expected=403)
student.call('finance/invoices', 'POST', {}, 403)
student.call('admin/products', 'PUT', {}, 403)
student.call('invoices/CM-105/payments', 'POST', {}, 404)
student.call('invoices/CM-102/payments', 'POST', {}, 204)
student.call('invoices/CM-102/payments', 'POST', {}, 409)
student.call('enrollments','POST',{'track':'Data'},204)
student.call('enrollments','POST',{'track':'Data'},409)
fees = [i['amount'] for i in student.call('student/workspace')['invoices'] if i['track']=='Data']
assert fees == [3500,3500,3500]
student.call('bag/angular','POST',{})
order = {'requestId':str(uuid.uuid4())}
receipt = student.call('orders','POST',order,201)
assert student.call('orders','POST',order) == receipt

finance = Client()
assert finance.login('finance')['role'] == 'accountant'
records = finance.call('finance/workspace')
lines = [line for o in records['orders'] if o['id']==receipt['id'] for line in o['lines']]
assert len(lines)==1 and lines[0]['royalty'] == 150
finance.call('admin/products','PUT',{},403)
finance.call('finance/invoices','POST',{'studentId':'student-demo','track':'Web','label':'Extra session','amount':75,'dueOn':'2026-12-20'},204)
invoice = next(i for i in finance.call('finance/workspace')['invoices'] if i['label']=='Extra session')
finance.call('invoices/'+invoice['id']+'/payments','POST',{},204)
budget = {'id':'AUTH-CHECK','track':'Web','type':'Expense','label':'Test expense','date':'2026-12-10','amount':15}
finance.call('finance/budget','PUT',budget,204)
finance.call('finance/budget/AUTH-CHECK','DELETE',{},204)
finance.call('finance/payroll','PUT',{'instructorId':'dina','month':'2026-12','salary':5500,'allowances':0,'deductions':0},204)

admin = Client()
assert admin.login('admin')['role']=='admin'
product = next(p for p in admin.call('finance/workspace')['products'] if p['id']=='angular')
admin.call('admin/products','PUT',{**product,'active':False},204)
assert all(p['id']!='angular' for p in guest.call('products'))
admin.call('admin/products','PUT',product,204)

person = {'username':'phase3test','name':'Demo User','email':'phase3@example.test','track':'Web',
          'password':'TestAccount123','preferences':{'updates':False,'schedule':'Weekends'}}
guest.call('register','POST',{**person,'role':'admin'},422)
registered = guest.call('register','POST',person,201)['user']
assert registered['role']=='student'
guest.call('profile','PUT',{'name':'Updated Name','email':'updated@example.test','track':'Cyber','preferences':person['preferences']})
assert guest.call('profile')['user']['name']=='Updated Name'
old = Client()
for cookie in guest.jar:
    old.jar.set_cookie(copy.copy(cookie))
guest.call('logout','POST',{},204)
old.call('profile',expected=401)
guest.call('login','POST',{'username':person['username'],'password':person['password']})
guest.call('profile','DELETE',{'password':'incorrect'},422)
guest.call('profile','DELETE',{'password':person['password']},204)
guest.call('profile',expected=401)
guest.call('login','POST',{'username':person['username'],'password':person['password']},422)

# Rate limits: 12 failed logins lock out that username only; other logins and signups keep their own budgets.
attacker = Client()
attacker.call('me')
for _ in range(12):
    attacker.call('login', 'POST', {'username': 'nobody', 'password': 'wrong-guess'}, 422)
attacker.call('login', 'POST', {'username': 'nobody', 'password': 'wrong-guess'}, 429)
assert Client().login('admin')['role'] == 'admin'
fresh = Client()
fresh.call('me')
fresh.call('register', 'POST', {**person, 'username': 'ratecheck', 'email': 'ratecheck@example.test'}, 201)

# Age only the disposable test runner's file sessions to exercise Laravel's real idle timeout.
subprocess.run(['docker','compose','exec','-T','api','sh','-c',
                'find storage/framework/sessions -type f ! -name .gitignore -exec touch -d "3 hours ago" {} +'],check=True)
student.call('student/workspace',expected=401)
print('Verified sessions, CSRF, ownership, profile CRUD, finance, catalog roles, checkout and timeout.')
