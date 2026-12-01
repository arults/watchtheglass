/** Built-in places. Coordinates are public and fixed in this file. */

export const PLACES = [
  { id: "hong-kong", name: "Hong Kong", latitude: 22.3, longitude: 114.2 },
  { id: "london", name: "London", latitude: 51.5074, longitude: -0.1278 },
  { id: "new-york", name: "New York", latitude: 40.7128, longitude: -74.006 },
  { id: "tokyo", name: "Tokyo", latitude: 35.6762, longitude: 139.6503 },
  { id: "singapore", name: "Singapore", latitude: 1.3521, longitude: 103.8198 },
  { id: "sydney", name: "Sydney", latitude: -33.8688, longitude: 151.2093 },
  { id: "san-francisco", name: "San Francisco", latitude: 37.7749, longitude: -122.4194 },
  { id: "reykjavik", name: "Reykjavik", latitude: 64.1466, longitude: -21.9426 },
  { id: "cape-town", name: "Cape Town", latitude: -33.9249, longitude: 18.4241 },
  { id: "mumbai", name: "Mumbai", latitude: 19.076, longitude: 72.8777 },
  { id: "buenos-aires", name: "Buenos Aires", latitude: -34.6037, longitude: -58.3816 },
  { id: "nairobi", name: "Nairobi", latitude: -1.2921, longitude: 36.8219 },
];

export function findPlace(id) {
  return PLACES.find((place) => place.id === id) || null;
}

/** Read the shareable place token from a query string such as ?place=hong-kong. */
export function placeQueryFromSearch(search) {
  const raw = String(search || "");
  const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const value = (params.get("place") || "").trim();
  return value || null;
}

/** A built-in place id or name, or a typed query to look up. */
export function resolvePlaceQuery(raw, places = PLACES) {
  const text = String(raw || "").trim();
  if (!text) return null;
  const lowered = text.toLowerCase();
  const preset =
    places.find((place) => place.id === text) ||
    places.find((place) => place.name.toLowerCase() === lowered);
  if (preset) return { kind: "preset", place: preset };
  return { kind: "typed", text };
}

/** Set or drop the place parameter, keeping any other query keys. */
export function searchWithPlace(search, token) {
  const raw = String(search || "");
  const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const value = String(token || "").trim();
  if (value) params.set("place", value);
  else params.delete("place");
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
