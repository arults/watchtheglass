import {
  columnUnit,
  describeFailure,
  formatChange,
  formatPressure,
  formatRecordTime,
  lookupPlace,
  parseCoordinatePair,
  readPublicPressure,
  readUnreadableRecord,
  tendencyWord,
} from "./lib/glass.mjs";
import { PLACES, placeQueryFromSearch, resolvePlaceQuery, searchWithPlace } from "./lib/places.mjs";

const form = document.getElementById("place-form");
const placesEl = document.getElementById("places");
const input = document.getElementById("place");
const instrument = document.getElementById("instrument");
const column = document.getElementById("column");
const placeLabel = document.getElementById("place-label");
const tendencyEl = document.getElementById("tendency");
const pressureEl = document.getElementById("pressure");
const changeEl = document.getElementById("change");
const whenEl = document.getElementById("when");
const hintEl = document.getElementById("hint");
const failedButton = document.getElementById("failed-read");
const scaleEl = document.getElementById("scale");

let selectedId = null;
let inFlight = 0;

function syncPlaceInUrl(token) {
  if (typeof history === "undefined" || typeof history.replaceState !== "function") return;
  if (typeof location === "undefined") return;
  const next = searchWithPlace(location.search, token);
  const currentSearch = location.search || "";
  if (next === currentSearch) return;
  history.replaceState(null, "", `${location.pathname}${next}${location.hash || ""}`);
}

function renderScale() {
  const marks = [1050, 1040, 1030, 1020, 1010, 1000, 990, 980, 970, 960];
  scaleEl.replaceChildren(
    ...marks.map((value) => {
      const item = document.createElement("li");
      item.textContent = String(value);
      const unit = columnUnit(value);
      item.style.setProperty("--unit", unit == null ? "0" : String(unit));
      return item;
    })
  );
}

function renderPlaces() {
  for (const place of PLACES) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = place.id;
    button.textContent = place.name;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      selectedId = place.id;
      input.value = "";
      syncPressed();
      syncPlaceInUrl(place.id);
      void readPlace({ name: place.name, latitude: place.latitude, longitude: place.longitude });
    });
    placesEl.append(button);
  }
}

function syncPressed() {
  for (const button of placesEl.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", button.dataset.id === selectedId ? "true" : "false");
  }
}

function clearNumbers() {
  pressureEl.textContent = "";
  changeEl.textContent = "";
  whenEl.textContent = "";
  column.style.setProperty("--fill", "0");
}

function setFill(pressure) {
  const unit = columnUnit(pressure);
  column.style.setProperty("--fill", unit == null ? "0" : String(unit));
}

function revealGlance() {
  if (window.matchMedia("(min-width: 801px)").matches) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  instrument.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
}

function setIdle() {
  instrument.dataset.state = "idle";
  instrument.dataset.tendency = "";
  placeLabel.textContent = "";
  tendencyEl.textContent = "Pick a place";
  hintEl.textContent = "Pick a place to read the public glass.";
  clearNumbers();
}

function setLoading(name) {
  instrument.dataset.state = "loading";
  instrument.dataset.tendency = "";
  placeLabel.textContent = name || "";
  tendencyEl.textContent = "Reading";
  hintEl.textContent = "Reading the public record.";
  clearNumbers();
}

function setLive(name, reading) {
  instrument.dataset.state = "live";
  instrument.dataset.tendency = reading.tendency;
  placeLabel.textContent = name;
  tendencyEl.textContent = tendencyWord(reading.tendency);
  pressureEl.textContent = formatPressure(reading.latest) || "";
  changeEl.textContent = formatChange(reading.delta, reading.windowHours) || "";
  whenEl.textContent = formatRecordTime(reading.latestTime, reading.timezone) || "";
  hintEl.textContent = "Public mean sea-level pressure. Not a forecast, and not advice.";
  setFill(reading.latest);
  revealGlance();
}

function setPartial(name, reading) {
  instrument.dataset.state = "partial";
  instrument.dataset.tendency = "";
  placeLabel.textContent = name || "";
  tendencyEl.textContent = "No change to show";
  pressureEl.textContent = formatPressure(reading.latest) || "";
  changeEl.textContent = "";
  whenEl.textContent = formatRecordTime(reading.latestTime, reading.timezone) || "";
  hintEl.textContent = describeFailure("no_comparison_pressure");
  setFill(reading.latest);
  revealGlance();
}

function setFailed(message, name = "") {
  instrument.dataset.state = "error";
  instrument.dataset.tendency = "";
  placeLabel.textContent = name;
  tendencyEl.textContent = "Not read";
  hintEl.textContent = message;
  clearNumbers();
  revealGlance();
}

async function readPlace({ name, latitude, longitude }) {
  const ticket = ++inFlight;
  setLoading(name);
  const reading = await readPublicPressure({ latitude, longitude });
  if (ticket !== inFlight) return;
  if (reading.ok) {
    setLive(name, reading);
    return;
  }
  if (reading.reason === "no_comparison_pressure" && reading.latest != null) {
    setPartial(name, reading);
    return;
  }
  setFailed(describeFailure(reading.reason), name);
}

async function readTypedPlace(raw) {
  const text = raw.trim();
  if (!text) {
    syncPlaceInUrl(null);
    setFailed(describeFailure("empty_place"));
    return;
  }
  syncPlaceInUrl(text);
  const coords = parseCoordinatePair(text);
  if (coords.ok) {
    selectedId = null;
    syncPressed();
    await readPlace({
      name: `${coords.latitude}, ${coords.longitude}`,
      latitude: coords.latitude,
      longitude: coords.longitude,
    });
    return;
  }
  if (coords.reason === "invalid_coordinates") {
    selectedId = null;
    syncPressed();
    setFailed(describeFailure("invalid_coordinates"));
    return;
  }
  const ticket = ++inFlight;
  setLoading(text);
  const found = await lookupPlace(text);
  if (ticket !== inFlight) return;
  if (!found.ok) {
    selectedId = null;
    syncPressed();
    setFailed(describeFailure(found.reason), text);
    return;
  }
  selectedId = null;
  syncPressed();
  await readPlace({
    name: found.label || found.name,
    latitude: found.latitude,
    longitude: found.longitude,
  });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void readTypedPlace(input.value);
});

failedButton.addEventListener("click", async () => {
  selectedId = null;
  syncPressed();
  input.value = "";
  syncPlaceInUrl(null);
  const ticket = ++inFlight;
  setLoading("");
  const reading = await readUnreadableRecord();
  if (ticket !== inFlight) return;
  setFailed(
    `${describeFailure(reading.ok ? "api_error" : reading.reason)} This was a deliberate test: the page asked a broken address on purpose, so no number is shown.`,
    "Test of a broken read",
  );
});

renderScale();
renderPlaces();
setIdle();

const fromUrl = typeof location !== "undefined" ? placeQueryFromSearch(location.search) : null;
const resolved = fromUrl ? resolvePlaceQuery(fromUrl, PLACES) : null;
if (resolved && resolved.kind === "preset") {
  selectedId = resolved.place.id;
  input.value = "";
  syncPressed();
  void readPlace({
    name: resolved.place.name,
    latitude: resolved.place.latitude,
    longitude: resolved.place.longitude,
  });
} else if (resolved && resolved.kind === "typed") {
  input.value = resolved.text;
  void readTypedPlace(resolved.text);
}
