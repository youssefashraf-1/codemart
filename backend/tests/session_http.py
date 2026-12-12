"""Phase 11 checks on the seeded Compose stack: the track cookie Laravel sets, and the
status codes Angular turns into permission-denied, missing-record and session states."""
import http.cookiejar
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from codemart_client import Client  # noqa: E402

TRACK = 'codemart_track'


def track_cookie(client):
    return next((c for c in client.jar if c.name == TRACK), None)


def preset(client, value):
    client.jar.set_cookie(http.cookiejar.Cookie(
        0, TRACK, value, None, False, '127.0.0.1', False, False, '/', True,
        False, None, False, None, None, {}))


# A guest has no account track, so Laravel leaves the store unfiltered.
guest = Client()
assert guest.call('me')['user'] is None
assert track_cookie(guest) is None

# First signed-in visit: Laravel sets the student's track in a cookie Angular can read.
student = Client()
user = student.login('student')
cookie = track_cookie(student)
assert cookie is not None, 'login should set the track cookie'
assert cookie.value == user['track'], (cookie.value, user['track'])  # plain text, not encrypted
assert not cookie.has_nonstandard_attr('HttpOnly') and not cookie.has_nonstandard_attr('httponly')

# Clearing the filter in Angular deletes the cookie; Laravel must not put it back this session.
student.jar.clear('127.0.0.1', '/', TRACK)
student.call('me')
student.call('profile')
assert track_cookie(student) is None, 'Laravel re-set a track the visitor cleared'

# A track the visitor already chose is never overwritten by the account's track.
chosen = Client()
preset(chosen, 'Cyber')
chosen.login('student')
assert track_cookie(chosen).value == 'Cyber'

# Status codes behind Angular's states.
assert student.raw('finance/workspace')[0] == 403          # permission denied
assert student.raw('orders/CM-NOT-YOURS')[0] == 404        # missing (or someone else's) record
assert student.raw('products/no-such-course')[0] == 404
status, body = Client().raw('no-such-endpoint')
assert status == 404 and isinstance(body, dict), (status, body)  # JSON, not an HTML page
assert Client().raw('student/workspace')[0] == 401         # signed out / expired session

print('session_http: track cookie and error statuses OK')
