"""Phase 5 journey on the seeded Compose stack: browse, keep a guest bag in the Laravel session through login,
check out once, download, and confirm Accounting's royalty survives later catalog changes."""
import uuid

from codemart_client import Client, burst, burst_results, sql

# Catalog: listing, server-side filters and details, with instructor names for courses.
guest = Client()
products = guest.call('products')
assert {p['track'] for p in products} == {'Web', 'Data', 'Cyber'} and all(p['active'] for p in products)
assert {p['id'] for p in guest.call('products?track=Data')} == {'sql', 'data-voucher'}
assert [p['id'] for p in guest.call('products?track=Web&kind=Course')] == ['angular']
guest.call('products?track=Space', expected=422)
angular = guest.call('products/angular')
assert (angular['name'], angular['price'], angular['instructorName']) == ('Angular in Practice', 1250, 'Dina Sami')
guest.call('products/missing', expected=404)

# Guest bag lives in the server session: adds are idempotent and survive parallel clicks.
assert guest.call('bag') == {'items': [], 'total': 0, 'count': 0}
assert burst([lambda: guest.raw('bag/angular', 'POST', {}), lambda: guest.raw('bag/starter', 'POST', {}),
              lambda: guest.raw('bag/angular', 'POST', {})]) == [200, 200, 200]
bag = guest.call('bag')
assert sorted(i['id'] for i in bag['items']) == ['angular', 'starter'] and bag['total'] == 1630, bag
guest.call('bag/missing', 'POST', {}, 404)
guest.call('bag/starter', 'DELETE', {})
assert [i['id'] for i in guest.call('bag')['items']] == ['angular']
guest.call('orders', 'POST', {'requestId': str(uuid.uuid4())}, 401)

# Each browser has its own session bag.
assert Client().call('bag')['items'] == []

# Signing in as a student keeps the guest bag (same session, new session ID).
guest.login('student')
student = guest
bag = student.call('bag')
assert [i['id'] for i in bag['items']] == ['angular'] and bag['total'] == 1250

# Staff cannot shop, and a staff login drops a guest bag.
staff = Client()
staff.call('me')
staff.call('bag/sql', 'POST', {})
staff.login('finance')
staff.call('bag', expected=403)
staff.call('bag/sql', 'POST', {}, 403)
orders_before = int(sql("SELECT COUNT(*) FROM orders"))

# Five simultaneous checkouts with one key (a double-click storm): one order, same receipt for every reply.
key = str(uuid.uuid4())
replies = burst_results([lambda: student.raw('orders', 'POST', {'requestId': key})] * 5)
codes = sorted(status for status, _ in replies)
assert codes == [200, 200, 200, 200, 201], codes
receipt = next(body for status, body in replies if status == 201)
assert all(body == receipt for _, body in replies), replies
number = receipt['id']
assert len(number) == 10 and number.startswith('ORD-'), number
assert receipt['total'] == 1250 and [(l['productId'], l['price']) for l in receipt['lines']] == [('angular', 1250)]
assert 'royalty' not in receipt['lines'][0]
assert sql(f"SELECT COUNT(*) FROM orders WHERE request_id='{key}'") == '1'
assert student.call('bag')['items'] == []
# A late retry with the same key still returns the same order instead of buying again.
assert student.call('orders', 'POST', {'requestId': key}) == receipt
student.call('orders', 'POST', {'requestId': str(uuid.uuid4())}, 422)  # empty bag

# The download unlocks for the owner only.
assert 'Angular in Practice' in student.call(f'orders/{number}/downloads/angular')
assert student.call(f'orders/{number}') == receipt
other = Client()
other.call('me')
other.call('register', 'POST', {'username': 'p5_' + uuid.uuid4().hex[:8], 'name': 'Other Student',
                                'email': uuid.uuid4().hex[:8] + '@example.test', 'track': 'Web',
                                'password': 'TestAccount123', 'preferences': {'updates': False}}, 201)
other.call(f'orders/{number}', expected=404)
other.call(f'orders/{number}/downloads/angular', expected=404)

# Accounting opens the same order number and sees one EGP 150 royalty for Dina Sami.
finance = staff
copy = finance.call(f'finance/orders/{number.lower()}')
assert copy['id'] == number and copy['studentName'] == 'Nour Hassan' and copy['total'] == 1250
line = copy['lines'][0]
assert (line['instructorName'], line['royaltyPercent'], line['royalty']) == ('Dina Sami', 12, 150)
assert sql(f"SELECT COUNT(*), SUM(royalty_amount) FROM order_items WHERE order_id='{number}' AND instructor_id='dina'").split() == ['1', '150.00']
finance.call('finance/orders/ORD-NOPE00', expected=404)
student.call(f'finance/orders/{number}', expected=403)

# Admin changes the price, track and instructor; the earlier receipt and royalty keep their checkout values.
admin = Client()
admin.login('admin')
original = next(p for p in admin.call('finance/workspace')['products'] if p['id'] == 'angular')
admin.call('admin/products', 'PUT', {**original, 'price': 1500, 'track': 'Data', 'instructorId': 'karim'}, 204)
assert guest.call('products/angular')['price'] == 1500
assert student.call(f'orders/{number}') == receipt
line = finance.call(f'finance/orders/{number}')['lines'][0]
assert (line['price'], line['instructorName'], line['royalty'], line['track']) == (1250, 'Dina Sami', 150, 'Web')

# A new purchase uses the new terms: EGP 1,500 at Karim's 10% = EGP 150 for Karim.
student.call('bag/angular', 'POST', {})
second = student.call('orders', 'POST', {'requestId': str(uuid.uuid4())}, 201)
assert second['id'] != number and second['total'] == 1500
line = finance.call('finance/orders/' + second['id'])['lines'][0]
assert (line['instructorName'], line['royalty']) == ('Karim Hany', 150)

# A product hidden after it was added stays in the bag, blocks checkout with a clear message, and is kept.
student.call('bag/sql', 'POST', {})
sql_item = next(p for p in admin.call('finance/workspace')['products'] if p['id'] == 'sql')
admin.call('admin/products', 'PUT', {**sql_item, 'active': False}, 204)
bag = student.call('bag')
assert [(i['id'], i['available']) for i in bag['items']] == [('sql', False)] and bag['total'] == 0
status, error = student.raw('orders', 'POST', {'requestId': str(uuid.uuid4())})
assert status == 422 and 'SQL Field Notes' in error['message'], (status, error)
assert [i['id'] for i in student.call('bag')['items']] == ['sql']
student.call('bag/sql', 'DELETE', {})

admin.call('admin/products', 'PUT', {**sql_item, 'active': True}, 204)
admin.call('admin/products', 'PUT', original, 204)
assert int(sql("SELECT COUNT(*) FROM orders")) == orders_before + 2  # exactly the two purchases above
print('Verified catalog filters, session bag through login, one order per checkout, owner downloads, '
      'shared order number, royalty and receipts that survive catalog edits.')
