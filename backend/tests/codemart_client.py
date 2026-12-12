"""Shared HTTP client for the CodeMart integration scripts (run against the seeded Compose stack)."""
import http.cookiejar
import json
import subprocess
import threading
from urllib.error import HTTPError
from urllib.parse import unquote
from urllib.request import build_opener, HTTPCookieProcessor, Request

BASE = 'http://127.0.0.1:8000/api/'
class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.jar))

    def call(self, path, method='GET', body=None, expected=200):
        status, data = self.raw(path, method, body)
        assert status == expected, (method, path, status, expected, data)
        return data

    def raw(self, path, method='GET', body=None):
        headers = {'Accept': 'application/json', 'Content-Type': 'application/json'}
        for cookie in self.jar:
            if cookie.name == 'XSRF-TOKEN':
                headers['X-XSRF-TOKEN'] = unquote(cookie.value)
        data = None if body is None else json.dumps(body).encode()
        try:
            res = self.opener.open(Request(BASE + path, data, headers, method=method))
        except HTTPError as error:
            res = error
        raw = res.read()
        if not raw:
            return res.status, None
        return res.status, (json.loads(raw) if 'json' in res.headers.get('Content-Type', '') else raw.decode())

    def login(self, name, password='Demo@2026'):
        self.call('me')
        return self.call('login', 'POST', {'username': name, 'password': password})['user']


def burst_results(calls):
    """Start every request at the same moment and return (status, body) for each, in call order."""
    gate = threading.Barrier(len(calls))
    results = [None] * len(calls)

    def run(i, fn):
        gate.wait()
        results[i] = fn()
    threads = [threading.Thread(target=run, args=(i, fn)) for i, fn in enumerate(calls)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


def burst(calls):
    """Start every request at the same moment and return the sorted status codes."""
    return sorted(status for status, _ in burst_results(calls))


def sql(query):
    out = subprocess.run(['docker', 'compose', 'exec', '-T', 'db', 'mysql', '-ucodemart', '-pcodemart_dev',
                          'codemart', '-Nse', query], check=True, capture_output=True, text=True).stdout
    return out.strip()
