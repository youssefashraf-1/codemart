"""Phase 6 journey on the seeded Compose stack: a sale and a tuition payment made in a student's browser appear in a
separate Accounting browser, and the receipt, payroll entry, dashboard totals, ledger and JSON exports all agree."""
import uuid

from codemart_client import Client, sql


def cents(amount):
    return round(amount * 100)


def by(rows, key):
    return {row[key]: row for row in rows}


# A brand-new student so the journey does not depend on earlier test runs.
student = Client()
student.call('me')
name = 'p6_' + uuid.uuid4().hex[:10]
student.call('register', 'POST', {'username': name, 'name': 'Phase Six', 'email': name + '@example.test',
                                  'track': 'Web', 'password': 'TestAccount123',
                                  'preferences': {'updates': False}}, 201)
month = student.call('cohorts/Web')['schedule'][0]['dueOn'][:7]  # today's month in Cairo

# Accounting signs in from a different browser (its own cookie jar and session).
finance = Client()
finance.login('finance')
before = finance.call(f'finance/reports/{month}')
assert before['month'] == month and before['currency'] == 'EGP' and before['timeZone'] == 'Africa/Cairo'

# Permissions: only Accounting and Admin read reports and payment records.
Client().call(f'finance/reports/{month}', expected=401)
student.call(f'finance/reports/{month}', expected=403)
student.call(f'finance/reports/{month}/export', expected=403)
student.call('finance/payments/CM-101', expected=403)
finance.call('finance/reports/2026-13', expected=422)
finance.call('finance/reports/last-month', expected=422)
finance.call('finance/payments/CM-NOPE', expected=404)

# The student buys Angular in Practice.
product = student.call('products/angular')
student.call('bag/angular', 'POST', {})
receipt = student.call('orders', 'POST', {'requestId': str(uuid.uuid4())}, 201)
assert receipt['date'][:7] == month and receipt['total'] == product['price']

# The student enrolls in Data and pays installment 1.
student.call('enrollments', 'POST', {'track': 'Data'}, 204)
first = student.call('student/workspace')['invoices'][0]
student.call(f"invoices/{first['id']}/payments", 'POST', {}, 204)

after = finance.call(f'finance/reports/{month}')
copy = finance.call('finance/orders/' + receipt['id'])
line = copy['lines'][0]
assert copy['id'] == receipt['id'] and copy['total'] == receipt['total']

# Dashboard: Web sales and Data fees moved by exactly the new transactions.
old, new = by(before['departments'], 'track'), by(after['departments'], 'track')
assert cents(new['Web']['sales'] - old['Web']['sales']) == cents(product['price']), (old['Web'], new['Web'])
assert cents(new['Data']['fees'] - old['Data']['fees']) == cents(first['amount']), (old['Data'], new['Data'])
assert cents(after['totals']['income'] - before['totals']['income']) == cents(product['price'] + first['amount'])

# Payroll: the instructor's royalties and net pay grew by the royalty on the Accounting copy.
pay_old, pay_new = by(before['payroll'], 'name'), by(after['payroll'], 'name')
instructor = line['instructorName']
assert cents(pay_new[instructor]['royalties'] - pay_old[instructor]['royalties']) == cents(line['royalty'])
assert cents(pay_new[instructor]['net'] - pay_old[instructor]['net']) == cents(line['royalty'])
track_of = pay_new[instructor]['track']
assert cents(new[track_of]['payrollExpense'] - old[track_of]['payrollExpense']) == cents(line['royalty'])

# Ledger: the sale and payment are traceable to their sources, and every department total is the sum of its rows.
sale = next(e for e in after['ledger'] if e['source'] == 'sale' and e['ref'] == receipt['id'])
assert (sale['label'], sale['amount'], sale['royalty'], sale['track'], sale['productId']) == \
    (line['name'], line['price'], line['royalty'], line['track'], line['productId'])
paid = next(e for e in after['ledger'] if e['source'] == 'payment' and e['ref'] == first['id'])
assert paid['amount'] == first['amount'] and paid['track'] == 'Data'
record = finance.call('finance/payments/' + first['id'])
assert (record['invoiceId'], record['amount'], record['studentName'], record['installment']) == \
    (first['id'], first['amount'], 'Phase Six', 1)
assert record['paidOn'] == paid['date'] and record['paidOn'][:7] == month
assert sql(f"SELECT COUNT(*) FROM payments WHERE invoice_id='{first['id']}'") == '1'
fields = {'payment': 'fees', 'sale': 'sales', 'income': 'otherIncome', 'expense': 'operatingExpenses',
          'payroll': 'payrollExpense'}
for department in after['departments']:
    for source, field in fields.items():
        rows = [e['amount'] for e in after['ledger'] if e['track'] == department['track'] and e['source'] == source]
        assert sum(cents(a) for a in rows) == cents(department[field]), (department['track'], source)

# Exports: the department file is the dashboard report, and the payroll file matches its payroll table.
assert finance.call(f'finance/reports/{month}/export') == after
payroll_file = finance.call(f'finance/reports/{month}/payroll')
assert payroll_file == {'month': month, 'currency': 'EGP', 'payroll': after['payroll']}

# Admin reads the same report.
admin = Client()
admin.login('admin')
assert admin.call(f'finance/reports/{month}')['totals'] == after['totals']

print('Verified the Accounting report, ledger sources, payment trace, payroll royalty and JSON exports agree '
      'with a sale and a tuition payment made in a separate student session.')
