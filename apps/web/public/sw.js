// Only the public connection notice belongs in Cache Storage. Never queue writes.
const prefix = "salon-public-shell-";
const version = prefix + "v1";
const notice = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch(notice, {
        cache: "reload",
        credentials: "omit",
        redirect: "error",
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("text/html")
      )
        throw new Error("Connection notice unavailable");
      await (await caches.open(version)).put(notice, response);
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (
    req.method !== "GET" ||
    req.mode !== "navigate" ||
    new URL(req.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(req).catch(async () => {
      const page = await caches.match(notice, { cacheName: version });
      return new Response(
        page?.body ?? "Offline. Reconnect to use the salon workspace.",
        {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          },
        },
      );
    }),
  );
});
