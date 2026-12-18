/* global caches, fetch, self */

const CACHE_NAME = "kheti-lens-offline-v1";
const OFFLINE_URL = "/offline.html";
const PUSH_TAG_PREFIX = "kheti-lens-alert:";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("kheti-lens-offline-") && key !== CACHE_NAME
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.mode !== "navigate") {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(async () => {
      const offlinePage = await caches.match(OFFLINE_URL);
      if (!offlinePage) {
        throw new Error("Offline page is not available in the service worker cache.");
      }
      return offlinePage;
    })
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      title: "KrishiDrishti weather warning",
      body: "Open the app to review the forecast warning.",
    };
  }

  const title =
    typeof payload.title === "string"
      ? payload.title
      : "KrishiDrishti weather warning";
  const body =
    typeof payload.body === "string"
      ? payload.body
      : "Open the app to review the forecast warning.";
  const alertId =
    typeof payload.alertId === "string" ? payload.alertId : String(Date.now());
  const url =
    typeof payload.url === "string" && payload.url.startsWith("/")
      ? payload.url
      : "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: { url, alertId },
      tag: `${PUSH_TAG_PREFIX}${alertId}`,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url =
    event.notification.data &&
    typeof event.notification.data.url === "string"
      ? event.notification.data.url
      : "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
      (clients) => {
        const existing = clients.find((client) =>
          client.url.startsWith(self.location.origin)
        );
        if (existing) {
          existing.focus();
          existing.postMessage({
            type: "OPEN_WEATHER_ALERT",
            url,
          });
          return;
        }
        return self.clients.openWindow(url);
      }
    )
  );
});
