/** Watch the Glass — public pressure tendency, fail-closed. */

export const STEADY_THRESHOLD_HPA = 0.5;
export const PREFERRED_WINDOW_HOURS = 3;
export const MIN_WINDOW_HOURS = 2;
export const MAX_LOOKBACK_HOURS = 6;
export const FETCH_TIMEOUT_MS = 8000;
export const FORECAST_API = "https://api.open-meteo.com/v1/forecast";
export const GEOCODING_API = "https://geocoding-api.open-meteo.com/v1/search";
export const FAIL_CLOSED_DEMO_URL = "https://api.open-meteo.com/v1/does-not-exist";
export const SCALE_MIN_HPA = 960;
export const SCALE_MAX_HPA = 1050;

export function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function roundHpa(value) {
  if (!isFiniteNumber(value)) return null;
  return Math.round(value * 10) / 10;
}

export function isValidLatitude(lat) {
  return isFiniteNumber(lat) && lat >= -90 && lat <= 90;
}

export function isValidLongitude(lon) {
  return isFiniteNumber(lon) && lon >= -180 && lon <= 180;
}

export function parseCoordinatePair(text) {
  if (typeof text !== "string") {
    return { ok: false, reason: "invalid_coordinates" };
  }
  const match = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) {
    return { ok: false, reason: "not_coordinates" };
  }
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) {
    return { ok: false, reason: "invalid_coordinates" };
  }
  return { ok: true, latitude, longitude };
}

export function buildForecastUrl({
  latitude,
  longitude,
  pastHours = MAX_LOOKBACK_HOURS,
} = {}) {
  if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) {
    return { ok: false, reason: "invalid_coordinates" };
  }
  const url = new URL(FORECAST_API);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("hourly", "pressure_msl");
  url.searchParams.set("past_hours", String(pastHours));
  url.searchParams.set("forecast_hours", "0");
  url.searchParams.set("timezone", "auto");
  return { ok: true, url: url.toString() };
}

export function buildGeocodingUrl(name, { count = 1, language = "en" } = {}) {
  if (typeof name !== "string" || name.trim() === "") {
    return { ok: false, reason: "empty_place" };
  }
  const url = new URL(GEOCODING_API);
  url.searchParams.set("name", name.trim());
  url.searchParams.set("count", String(count));
  url.searchParams.set("language", language);
  url.searchParams.set("format", "json");
  return { ok: true, url: url.toString() };
}

export function parseGeocoding(payload) {
  if (payload == null || typeof payload !== "object") {
    return { ok: false, reason: "missing_payload" };
  }
  if (payload.error === true) {
    return {
      ok: false,
      reason: "api_error",
      detail: typeof payload.reason === "string" ? payload.reason : undefined,
    };
  }
  const results = payload.results;
  if (!Array.isArray(results) || results.length === 0) {
    return { ok: false, reason: "place_not_found" };
  }
  const first = results[0];
  if (!first || !isValidLatitude(first.latitude) || !isValidLongitude(first.longitude)) {
    return { ok: false, reason: "missing_coordinates" };
  }
  const name = typeof first.name === "string" && first.name.trim() ? first.name.trim() : null;
  if (!name) {
    return { ok: false, reason: "missing_place_name" };
  }
  const admin = typeof first.admin1 === "string" ? first.admin1 : "";
  const country =
    typeof first.country === "string"
      ? first.country
      : typeof first.country_code === "string"
        ? first.country_code
        : "";
  let label = name;
  if (country && country !== name) {
    label = admin && admin !== name ? `${name}, ${admin}, ${country}` : `${name}, ${country}`;
  }
  return {
    ok: true,
    name,
    label,
    latitude: first.latitude,
    longitude: first.longitude,
    timezone: typeof first.timezone === "string" ? first.timezone : undefined,
  };
}

export function parseOpenMeteoPressure(payload) {
  if (payload == null || typeof payload !== "object") {
    return { ok: false, reason: "missing_payload" };
  }
  if (payload.error === true) {
    return {
      ok: false,
      reason: "api_error",
      detail: typeof payload.reason === "string" ? payload.reason : undefined,
    };
  }
  const hourly = payload.hourly;
  if (hourly == null || typeof hourly !== "object") {
    return { ok: false, reason: "missing_hourly" };
  }
  const times = hourly.time;
  const pressures = hourly.pressure_msl;
  if (!Array.isArray(times)) {
    return { ok: false, reason: "missing_times" };
  }
  if (!Array.isArray(pressures)) {
    return { ok: false, reason: "missing_pressure" };
  }
  if (times.length !== pressures.length) {
    return { ok: false, reason: "length_mismatch" };
  }

  const hours = [];
  for (let i = 0; i < times.length; i += 1) {
    const time = times[i];
    if (typeof time !== "string" || time.length === 0) continue;
    const pressure = pressures[i];
    hours.push({
      time,
      pressure: isFiniteNumber(pressure) ? pressure : null,
    });
  }

  if (hours.length === 0 || hours.every((hour) => hour.pressure == null)) {
    return { ok: false, reason: "missing_pressure" };
  }

  return {
    ok: true,
    hours,
    timezone: typeof payload.timezone === "string" ? payload.timezone : undefined,
  };
}

function parseTime(iso) {
  if (typeof iso !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }
  // Treat the clock fields as a stable timeline so hour gaps do not depend on the box timezone.
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5])
  );
}

export function hoursBetween(earlierIso, laterIso) {
  const earlier = parseTime(earlierIso);
  const later = parseTime(laterIso);
  if (earlier == null || later == null) return null;
  return (later - earlier) / 3_600_000;
}

export function measureTendency(hours) {
  if (!Array.isArray(hours) || hours.length === 0) {
    return { ok: false, reason: "missing_pressure" };
  }

  let latestIndex = -1;
  for (let i = hours.length - 1; i >= 0; i -= 1) {
    if (hours[i] && isFiniteNumber(hours[i].pressure)) {
      latestIndex = i;
      break;
    }
  }
  if (latestIndex < 0) {
    return { ok: false, reason: "no_current_pressure" };
  }

  const latest = hours[latestIndex];
  if (parseTime(latest.time) == null) {
    return { ok: false, reason: "missing_times" };
  }

  let earlier = null;
  let windowHours = null;
  let bestDistance = Infinity;

  for (let i = 0; i < latestIndex; i += 1) {
    const row = hours[i];
    if (!row || !isFiniteNumber(row.pressure)) continue;
    const deltaHours = hoursBetween(row.time, latest.time);
    if (deltaHours == null) continue;
    if (deltaHours < MIN_WINDOW_HOURS || deltaHours > MAX_LOOKBACK_HOURS) continue;
    const distance = Math.abs(deltaHours - PREFERRED_WINDOW_HOURS);
    if (distance < bestDistance - 1e-9) {
      earlier = row;
      windowHours = deltaHours;
      bestDistance = distance;
    }
  }

  const latestRounded = roundHpa(latest.pressure);

  if (!earlier) {
    return {
      ok: false,
      reason: "no_comparison_pressure",
      latest: latestRounded,
      latestTime: latest.time,
    };
  }

  const earlierRounded = roundHpa(earlier.pressure);
  const delta = roundHpa(latestRounded - earlierRounded);
  let tendency;
  if (Math.abs(delta) < STEADY_THRESHOLD_HPA) {
    tendency = "steady";
  } else if (delta <= -STEADY_THRESHOLD_HPA) {
    tendency = "falling";
  } else {
    tendency = "rising";
  }

  return {
    ok: true,
    tendency,
    latest: latestRounded,
    earlier: earlierRounded,
    delta,
    windowHours,
    latestTime: latest.time,
    earlierTime: earlier.time,
  };
}

export function columnUnit(pressure, min = SCALE_MIN_HPA, max = SCALE_MAX_HPA) {
  if (!isFiniteNumber(pressure) || !(max > min)) return null;
  const unit = (pressure - min) / (max - min);
  return Math.min(1, Math.max(0, unit));
}

export function tendencyWord(tendency) {
  if (tendency === "falling") return "Falling";
  if (tendency === "rising") return "Rising";
  if (tendency === "steady") return "Steady";
  return null;
}

export function formatPressure(hpa) {
  const rounded = roundHpa(hpa);
  if (rounded == null) return null;
  return `${rounded.toFixed(1)} hPa`;
}

function formatHours(hours) {
  const rounded = Math.round(hours * 10) / 10;
  if (Number.isInteger(rounded)) {
    return rounded === 1 ? "1 hour" : `${rounded} hours`;
  }
  return `${rounded} hours`;
}

export function formatChange(delta, windowHours) {
  if (!isFiniteNumber(delta)) return null;
  const amount = Math.abs(delta).toFixed(1);
  const window = isFiniteNumber(windowHours) ? formatHours(windowHours) : null;
  if (Math.abs(delta) < STEADY_THRESHOLD_HPA) {
    return window ? `Changed by ${amount} hPa in the last ${window}` : `Changed by ${amount} hPa`;
  }
  if (delta < 0) {
    return window ? `Down ${amount} hPa in the last ${window}` : `Down ${amount} hPa`;
  }
  return window ? `Up ${amount} hPa in the last ${window}` : `Up ${amount} hPa`;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatTimezone(timezone) {
  if (typeof timezone !== "string" || timezone.trim() === "") return null;
  return timezone.replaceAll("_", " ");
}

export function formatRecordTime(iso, timezone) {
  if (typeof iso !== "string" || iso.length === 0) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return iso;
  const day = String(Number(match[3]));
  const text = `Public record at ${match[4]}:${match[5]} on ${day} ${month} ${match[1]}`;
  const zone = formatTimezone(timezone);
  return zone ? `${text}, ${zone}` : text;
}

export const FAILURE_COPY = {
  missing_payload: "The public record could not be read.",
  missing_hourly: "A needed number is missing, so this page will not invent one.",
  missing_pressure: "A needed number is missing, so this page will not invent one.",
  missing_times: "A needed number is missing, so this page will not invent one.",
  length_mismatch: "The public record was incomplete, so this page will not invent a number.",
  no_current_pressure: "A needed number is missing, so this page will not invent one.",
  no_comparison_pressure: "The current pressure is here, but the change could not be measured.",
  invalid_coordinates: "That is not a place this page can read.",
  not_coordinates: "That is not a place this page can read.",
  empty_place: "Type or pick a place first.",
  place_not_found: "That place could not be found in the public place list.",
  missing_coordinates: "That place could not be read.",
  missing_place_name: "That place could not be read.",
  api_error: "The public record could not be read.",
  http_error: "The public record could not be read.",
  timeout: "The public record could not be read in time.",
  network_error: "The public record could not be read.",
  not_json: "The public record could not be read.",
};

export function describeFailure(reason) {
  return FAILURE_COPY[reason] || "The public record could not be read.";
}

export async function fetchJson(url, { fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  if (typeof url !== "string" || url.length === 0) {
    return { ok: false, reason: "network_error" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response || typeof response.ok !== "boolean") {
      return { ok: false, reason: "network_error" };
    }
    if (!response.ok) {
      return { ok: false, reason: "http_error", status: response.status };
    }
    try {
      const payload = await response.json();
      return { ok: true, payload };
    } catch {
      return { ok: false, reason: "not_json" };
    }
  } catch (error) {
    const name = error && error.name;
    if (name === "AbortError" || name === "TimeoutError") {
      return { ok: false, reason: "timeout" };
    }
    return { ok: false, reason: "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

export async function readPublicPressure({
  latitude,
  longitude,
  fetchImpl,
  timeoutMs,
} = {}) {
  const built = buildForecastUrl({ latitude, longitude });
  if (!built.ok) return built;
  const fetched = await fetchJson(built.url, { fetchImpl, timeoutMs });
  if (!fetched.ok) return fetched;
  const parsed = parseOpenMeteoPressure(fetched.payload);
  if (!parsed.ok) return parsed;
  const measured = measureTendency(parsed.hours);
  return { ...measured, timezone: parsed.timezone };
}

export async function lookupPlace(name, { fetchImpl, timeoutMs } = {}) {
  const built = buildGeocodingUrl(name);
  if (!built.ok) return built;
  const fetched = await fetchJson(built.url, { fetchImpl, timeoutMs });
  if (!fetched.ok) return fetched;
  return parseGeocoding(fetched.payload);
}

export async function readUnreadableRecord({ fetchImpl, timeoutMs } = {}) {
  const fetched = await fetchJson(FAIL_CLOSED_DEMO_URL, { fetchImpl, timeoutMs });
  if (!fetched.ok) return fetched;
  return parseOpenMeteoPressure(fetched.payload);
}
