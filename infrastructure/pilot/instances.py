"""Run inside verify.sh against its two synthetic databases only."""
from contextlib import ExitStack
import hashlib
import json
import os
import secrets
import socket
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return str(listener.getsockname()[1])


def start(stack, command, cwd, env, url):
    process = subprocess.Popen(command, cwd=cwd, env=env, stdout=subprocess.DEVNULL)
    stack.callback(process.wait, timeout=15)
    stack.callback(process.terminate)
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Demo process exited")
        try:
            with urlopen(url, timeout=3) as r:
                return json.load(r)
        except URLError:
            time.sleep(0.2)
    raise RuntimeError("Demo startup timed out")


def demo(stack, db, name):
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    # Fixed test names, fixed database names and a generated hexadecimal digest.
    subprocess.run(["psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-d", db],
                   text=True, check=True, input=f"""
    INSERT INTO salon_settings (id,"businessName","updatedAt") VALUES ('default','{name}',now())
      ON CONFLICT (id) DO UPDATE SET "businessName"=excluded."businessName";
    INSERT INTO sessions ("userId","tokenHash","expiresAt")
      SELECT id,decode('{digest}','hex'),now()+interval '5 minutes' FROM users WHERE role='OWNER' LIMIT 1;
    """)
    api, web = port(), port()
    base = "http://127.0.0.1:" + api + "/api/v1"
    origin = "http://127.0.0.1:" + web
    env = dict(os.environ, API_PORT=api, APP_ORIGIN=origin, REDIS_URL="", NODE_ENV="test",
               DATABASE_URL=os.environ["DATABASE_URL"].rsplit("/", 1)[0] + "/" + db)
    start(stack, ["node", "dist/src/main.js"], ".", env, base + "/health/database")
    web_env = dict(PATH=os.environ["PATH"], HOME=os.environ["HOME"], NODE_ENV="production",
                   API_BASE_URL=base, NEXT_TELEMETRY_DISABLED="1")
    manifest = start(stack, ["node", "node_modules/next/dist/bin/next", "start", "-H",
                            "127.0.0.1", "-p", web], "../web", web_env,
                     origin + "/manifest.webmanifest")
    assert manifest["name"] == name and manifest["display"] == "standalone"
    return base, token


def access(base, token):
    req = Request(base + "/auth/me", headers={"Cookie": "salon_session=" + token})
    try:
        with urlopen(req, timeout=5) as response:
            return response.status
    except HTTPError as error:
        return error.code


if __name__ == "__main__":
    assert os.environ["PGHOST"] == "127.0.0.1" and os.environ["BACKUP_LOCAL_DRILL"] == "1"
    with ExitStack() as cleanup:
        a, first = demo(cleanup, "salon_discounts_test", "Rose Demo")
        b, second = demo(cleanup, "salon_finance_test", "Lotus Demo")
        assert access(a, first) == access(b, second) == 200
        assert access(a, second) == access(b, first) == 401
        print("Independent demo branding and session isolation verified")
