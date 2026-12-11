// One IP-country lookup per visit, shared by language and currency detection.
let geoPromise = null;

export function getGeo() {
  if (!geoPromise) {
    geoPromise = fetch("https://ipapi.co/json/")
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  return geoPromise;
}
