const CACHE_NAME = "ritm-app-shell-v34";
const EXERCISE_MEDIA_CACHE = "ritm-exercise-media-v1";
const CHARACTER_SCENES = ["achievement", "disappointed", "exercise-complete", "measurement", "personal-progress", "rest-complete", "rest", "support", "surprised", "thoughtful", "weekly-goal", "welcome", "workout-complete", "workout-start"];
const APP_FILES = [
  "./",
  "./index.html",
  "./style.css?v=4.9",
  "./data/catalog.js?v=1",
  "./data/storage.js?v=3",
  "./data/schedule.js?v=1",
  "./seeds/exercises.json?v=1",
  "./seeds/exercises.local.js?v=1",
  "./data/exercise-reference.js?v=1",
  "./exercise-library.js?v=2",
  "./schedule-calendar.js?v=1",
  "./script.js?v=4.9",
  ...["vadim", "dasha"].flatMap((person) => CHARACTER_SCENES.map((scene) => `./images/frames/${person}/${person}-${scene}.png`)),
  "./manifest.webmanifest",
  "./icons/apple-touch-icon.png",
  "./icons/ritm-192.png",
  "./icons/ritm-512.png",
  "./icons/ritm-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("ritm-app-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  const mediaFolder = new URL("media/exercises/", self.registration.scope);
  if (request.destination === "image" && url.pathname.startsWith(mediaFolder.pathname)) {
    event.respondWith(cacheExerciseIllustration(request));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", response.clone()));
      return response;
    }).catch(() => caches.match("./index.html")));
    return;
  }

  event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
    return response;
  })));
});

async function cacheExerciseIllustration(request) {
  let cache;
  try {
    cache = await caches.open(EXERCISE_MEDIA_CACHE);
    const saved = await cache.match(request);
    if (saved) return saved;
  } catch (error) {
    console.warn("Ritm: illustration cache unavailable", error);
  }
  try {
    const response = await fetch(request);
    if (cache && response.ok && response.headers.get("content-type")?.startsWith("image/")) {
      try { await cache.put(request, response.clone()); }
      catch (error) { console.warn("Ritm: illustration could not be cached", error); }
    }
    return response;
  } catch {
    return Response.error();
  }
}
