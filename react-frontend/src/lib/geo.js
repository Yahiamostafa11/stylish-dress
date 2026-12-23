// One IP-country lookup per visit, used for the display currency.
let geoPromise = null;

export function getGeo() {
  if (!geoPromise) {
    geoPromise = fetch("https://ipapi.co/json/")
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  return geoPromise;
}
