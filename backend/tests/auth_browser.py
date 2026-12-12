"""Exercise Angular login, reload, route guards and logout using ChromeDriver on CI."""
import json
import subprocess
import time
from urllib.request import Request, urlopen
from urllib.error import URLError

driver = subprocess.Popen(['chromedriver','--port=9515'],stdout=subprocess.DEVNULL)
base = 'http://127.0.0.1:9515'
session = ''


def call(path, method='GET', data=None):
    req = Request(base+path, None if data is None else json.dumps(data).encode(),
                  {'Content-Type':'application/json'},method=method)
    with urlopen(req,timeout=25) as response:
        return json.load(response)['value']


def js(script):
    return call(session+'/execute/sync','POST',{'script':script,'args':[]})


def wait(script):
    for _ in range(100):
        if js(script):
            return
        time.sleep(0.15)
    raise AssertionError(script)


try:
    for _ in range(50):
        try:
            call('/status')
            break
        except URLError:
            time.sleep(0.2)
    result=call('/session','POST',{'capabilities':{'alwaysMatch':{'browserName':'chrome',
        'goog:chromeOptions':{'args':['--headless','--no-sandbox','--disable-dev-shm-usage']}}}})
    session='/session/'+result['sessionId']
    call(session+'/url','POST',{'url':'http://127.0.0.1:4200/#/login'})
    wait("return !!document.querySelector('.demo-buttons button')")
    js("document.querySelector('.demo-buttons button').click()")
    wait("return !document.querySelector('form button[type=submit]').disabled && document.querySelector('form').classList.contains('ng-valid')")
    js("document.querySelector('form button[type=submit]').click()")
    wait("return location.hash.includes('/student') && document.body.innerText.includes('Nour Hassan')")
    call(session+'/refresh','POST',{})
    wait("return document.body.innerText.includes('Nour Hassan') && !!document.querySelector('.sign-out')")
    call(session+'/url','POST',{'url':'http://127.0.0.1:4200/#/office'})
    wait("return location.hash.includes('/profile') && document.body.innerText.includes('Nour Hassan')")
    js("document.querySelector('.sign-out').click()")
    wait("return !document.querySelector('.sign-out') && !!document.querySelector('a.nav-login')")
    call(session+'/url','POST',{'url':'http://127.0.0.1:4200/#/student'})
    wait("return location.hash.includes('/login') && !!document.querySelector('.demo-buttons button')")
    print('Chrome verified Angular login, persisted session on reload, role guard and logout.')
finally:
    if session:
        call(session,'DELETE')
    driver.terminate()
