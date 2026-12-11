"""Phase 4 journey on the seeded Compose stack: enroll, see three installments, pay one, Accounting sees one payment.
Fires simultaneous duplicate requests to prove Laravel and MySQL accept each enrollment and payment once."""
import uuid

from codemart_client import Client, burst, sql


guest = Client()
listed = guest.call('cohorts')
assert [c['track'] for c in listed] == ['Web', 'Data', 'Cyber']
for c in listed:
    assert len(c['installments']) == 3 and round(sum(c['installments']), 2) == c['price'], c
guest.call('cohorts/Unknown', expected=404)
preview = guest.call('cohorts/Cyber')
assert preview['enrolledOn'] is None and preview['invoices'] == []
assert [p['number'] for p in preview['schedule']] == [1, 2, 3]
assert [p['amount'] for p in preview['schedule']] == [3800, 3800, 3800]
guest.call('enrollments', 'POST', {'track': 'Cyber'}, 401)

# A brand-new student so the journey starts with no enrollment.
student = Client()
student.call('me')
name = 'p4_' + uuid.uuid4().hex[:10]
student.call('register', 'POST', {'username': name, 'name': 'Phase Four', 'email': name + '@example.test',
                                  'track': 'Cyber', 'password': 'TestAccount123',
                                  'preferences': {'updates': False, 'schedule': 'Weekends'}}, 201)
me = student.call('me')['user']['id']

# Six simultaneous enrollment requests (a double-click storm): exactly one succeeds.
codes = burst([lambda: student.raw('enrollments', 'POST', {'track': 'Cyber'})] * 6)
assert codes == [204] + [409] * 5, codes
assert sql(f"SELECT COUNT(*) FROM enrollments WHERE student_id='{me}' AND track='Cyber'") == '1'

detail = student.call('cohorts/Cyber')
assert detail['enrolledOn'] == preview['schedule'][0]['dueOn']
mine = student.call('student/workspace')['invoices']
assert [i['installment'] for i in mine] == [1, 2, 3], mine
assert [i['amount'] for i in mine] == [3800, 3800, 3800] and sum(i['amount'] for i in mine) == 11400
assert [i['dueOn'] for i in mine] == [p['dueOn'] for p in preview['schedule']]
assert all(i['status'] == 'Due' and i['paidOn'] is None and i['studentId'] == me for i in mine)
assert [i['id'] for i in detail['invoices']] == [i['id'] for i in mine]

# Eight simultaneous payments for installment 1, from the student and from Accounting: exactly one lands.
finance = Client()
finance.login('finance')
first = mine[0]['id']
pay = 'invoices/' + first + '/payments'
codes = burst([lambda: student.raw(pay, 'POST', {})] * 5 + [lambda: finance.raw(pay, 'POST', {})] * 3)
assert codes == [204] + [409] * 7, codes
student.call(pay, 'POST', {}, 409)

after = student.call('student/workspace')['invoices']
assert after[0]['status'] == 'Paid' and after[0]['paidOn'] == mine[0]['dueOn']
assert [i['status'] for i in after[1:]] == ['Due', 'Due']

# Accounting sees exactly one matching payment for that installment.
ledger = [i for i in finance.call('finance/workspace')['invoices'] if i['studentId'] == me]
assert len(ledger) == 3 and sum(1 for i in ledger if i['paidOn']) == 1
paid = next(i for i in ledger if i['paidOn'])
assert paid['id'] == first and paid['installment'] == 1 and paid['amount'] == 3800
assert sql(f"SELECT COUNT(*), SUM(amount) FROM payments WHERE invoice_id='{first}'").split() == ['1', '3800.00']
assert sql("SELECT COUNT(*) FROM payments p JOIN invoices i ON i.id=p.invoice_id "
           f"WHERE i.student_id='{me}'") == '1'

# Another student cannot see or pay these installments.
other = Client()
other.login('student')
other.call('invoices/' + mine[1]['id'] + '/payments', 'POST', {}, 404)
assert all(i['studentId'] == 'student-demo' for i in other.call('student/workspace')['invoices'])

print('Verified cohort list/detail, one enrollment, exact three-part schedule, one payment and the Accounting view.')
