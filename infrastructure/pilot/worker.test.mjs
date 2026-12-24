import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../../apps/web/public/sw.js", import.meta.url),
  "utf8",
);
const origin = "https://salon.example.test";

function setup() {
  const listeners = {},
    stored = new Map(),
    deleted = [];
  const context = {
    self: {
      location: { origin },
      clients: { claim() {} },
      addEventListener: (key, listener) => {
        listeners[key] = listener;
      },
    },
    URL,
    Response,
    fetch: async (path, options) => {
      assert.equal(path, "/offline.html");
      assert.equal(options.credentials, "omit");
      return new Response("Public notice", {
        headers: { "content-type": "text/html" },
      });
    },
    caches: {
      open: async () => ({ put: (url, value) => stored.set(url, value) }),
      keys: async () => ["salon-public-shell-v0", "unrelated-cache"],
      delete: async (key) => deleted.push(key),
      match: async (url) => stored.get(url)?.clone(),
    },
  };
  runInNewContext(script, context);
  const dispatch = (name, request) => {
    let response;
    const capture = (value) => {
      response = value;
    };
    listeners[name]({ request, waitUntil: capture, respondWith: capture });
    return response;
  };
  return { context, dispatch, stored, deleted };
}
test("only the connection notice persists and updates preserve unrelated caches", async () => {
  const { dispatch, context, stored, deleted } = setup();
  await dispatch("install");
  await dispatch("activate");
  assert.deepEqual([...stored.keys()], ["/offline.html"]);
  assert.deepEqual(deleted, ["salon-public-shell-v0"]);
  const request = {
    method: "GET",
    mode: "navigate",
    url: origin + "/workspace",
  };
  context.fetch = async () => new Response("Private workspace");
  assert.equal(
    await (await dispatch("fetch", request)).text(),
    "Private workspace",
  );
  context.fetch = async () => {
    throw new Error("disconnected");
  };
  const response = await dispatch("fetch", request);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(await response.text(), "Public notice");
  assert.deepEqual([...stored.keys()], ["/offline.html"]);
});
test("writes, data requests and other origins bypass the worker", () => {
  const { dispatch } = setup();
  const request = {
    method: "GET",
    mode: "navigate",
    url: origin + "/workspace",
  };
  for (const overrides of [
    { method: "POST" },
    { method: "PATCH" },
    { mode: "cors" },
    { mode: "same-origin" },
    { url: "https://example.test" },
  ]) {
    assert.equal(dispatch("fetch", { ...request, ...overrides }), undefined);
  }
});
