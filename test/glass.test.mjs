import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readFileSync } from "node:fs";
import {
  STEADY_THRESHOLD_HPA,
  PREFERRED_WINDOW_HOURS,
  FAIL_CLOSED_DEMO_URL,
  FORECAST_API,
  GEOCODING_API,
  buildForecastUrl,
  buildGeocodingUrl,
  columnUnit,
  describeFailure,
  fetchJson,
  formatChange,
  formatPressure,
  formatRecordTime,
  hoursBetween,
  lookupPlace,
  measureTendency,
  parseCoordinatePair,
  parseGeocoding,
  parseOpenMeteoPressure,
  readPublicPressure,
  readUnreadableRecord,
  roundHpa,
  tendencyWord,
} from "../src/glass.mjs";
import { PLACES, findPlace, placeQueryFromSearch, resolvePlaceQuery, searchWithPlace } from "../src/places.mjs";

function hour(offset, pressure, base = "2026-11-30T08:00") {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(base);
  const start = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5])
  );
  const time = new Date(start + offset * 3_600_000);
  const iso = time.toISOString().slice(0, 16);
  return { time, pressure };
}

function series(pressures, startOffset = -6) {
  return pressures.map((pressure, index) => hour(startOffset + index, pressure));
}

describe("tendency math", () => {
  it("treats a 1.1 hPa rise over three hours as rising", () => {
    const hours = series([1022.9, 1023.1, 1023.4, 1024.0, 1024.0], -3);
    // Need a point 3 hours before the last 1024.0. Rebuild explicitly.
    const explicit = [
      { time: "2026-11-30T05:00", pressure: 1022.9 },
      { time: "2026-11-30T06:00", pressure: 1023.2 },
      { time: "2026-11-30T07:00", pressure: 1023.6 },
      { time: "2026-11-30T08:00", pressure: 1024.0 },
    ];
    const result = measureTendency(explicit);
    assert.equal(result.ok, true);
    assert.equal(result.tendency, "rising");
    assert.equal(result.latest, 1024.0);
    assert.equal(result.earlier, 1022.9);
    assert.equal(result.delta, 1.1);
    assert.equal(result.windowHours, 3);
    assert.equal(result.latestTime, "2026-11-30T08:00");
    assert.equal(result.earlierTime, "2026-11-30T05:00");
  });

  it("uses the public Hong Kong fixture shape from 30 November 2026", () => {
    const parsed = parseOpenMeteoPressure({
      timezone: "Asia/Hong_Kong",
      hourly: {
        time: [
          "2026-11-30T02:00",
          "2026-11-30T03:00",
          "2026-11-30T04:00",
          "2026-11-30T05:00",
          "2026-11-30T06:00",
          "2026-11-30T07:00",
          "2026-11-30T08:00",
        ],
        pressure_msl: [1022.9, 1023.0, 1023.2, 1023.4, 1023.6, 1023.8, 1024.0],
      },
    });
    assert.equal(parsed.ok, true);
    const result = measureTendency(parsed.hours);
    assert.equal(result.ok, true);
    assert.equal(result.tendency, "rising");
    assert.equal(result.latest, 1024.0);
    assert.equal(result.earlier, 1023.4);
    assert.equal(result.delta, 0.6);
    assert.equal(result.windowHours, PREFERRED_WINDOW_HOURS);
  });

  it("measures hours between naive Open-Meteo timestamps without using the box timezone", () => {
    assert.equal(hoursBetween("2026-11-30T05:00", "2026-11-30T08:00"), 3);
    assert.equal(hoursBetween("2026-11-30T23:00", "2026-12-01T01:00"), 2);
  });

  it("rounds pressure to one tenth of a hectopascal before subtracting", () => {
    assert.equal(roundHpa(1024.04), 1024.0);
    assert.equal(roundHpa(1023.46), 1023.5);
    assert.equal(roundHpa(Number.NaN), null);
  });
});

describe("rising, falling, and steady thresholds", () => {
  it("is falling when the three-hour change is at or below -0.5 hPa", () => {
    const result = measureTendency([
      { time: "2026-11-30T05:00", pressure: 1016.2 },
      { time: "2026-11-30T08:00", pressure: 1015.7 },
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.tendency, "falling");
    assert.equal(result.delta, -0.5);
    assert.equal(Math.abs(result.delta) >= STEADY_THRESHOLD_HPA, true);
  });

  it("is rising when the three-hour change is at or above +0.5 hPa", () => {
    const result = measureTendency([
      { time: "2026-11-30T05:00", pressure: 1015.7 },
      { time: "2026-11-30T08:00", pressure: 1016.2 },
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.tendency, "rising");
    assert.equal(result.delta, 0.5);
  });

  it("is steady when the absolute change is below 0.5 hPa, including no change", () => {
    const almost = measureTendency([
      { time: "2026-11-30T05:00", pressure: 1016.0 },
      { time: "2026-11-30T08:00", pressure: 1016.4 },
    ]);
    assert.equal(almost.ok, true);
    assert.equal(almost.tendency, "steady");
    assert.equal(almost.delta, 0.4);

    const flat = measureTendency([
      { time: "2026-11-30T05:00", pressure: 1016.0 },
      { time: "2026-11-30T08:00", pressure: 1016.0 },
    ]);
    assert.equal(flat.ok, true);
    assert.equal(flat.tendency, "steady");
    assert.equal(flat.delta, 0);
  });

  it("prefers a three-hour comparison when a longer series is present", () => {
    const result = measureTendency([
      { time: "2026-11-30T02:00", pressure: 1000.0 },
      { time: "2026-11-30T05:00", pressure: 1010.0 },
      { time: "2026-11-30T08:00", pressure: 1010.2 },
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.earlierTime, "2026-11-30T05:00");
    assert.equal(result.earlier, 1010.0);
    assert.equal(result.tendency, "steady");
    assert.equal(result.windowHours, 3);
  });

  it("falls back to a two-to-six hour comparison if the three-hour reading is missing", () => {
    const result = measureTendency([
      { time: "2026-11-30T02:00", pressure: 1012.0 },
      { time: "2026-11-30T08:00", pressure: 1014.0 },
    ]);
    assert.equal(result.ok, true);
    assert.equal(result.windowHours, 6);
    assert.equal(result.tendency, "rising");
    assert.equal(result.delta, 2.0);
  });

  it("returns human words and change lines that match the threshold", () => {
    assert.equal(tendencyWord("falling"), "Falling");
    assert.equal(tendencyWord("rising"), "Rising");
    assert.equal(tendencyWord("steady"), "Steady");
    assert.equal(tendencyWord("maybe"), null);
    assert.equal(formatPressure(1024), "1024.0 hPa");
    assert.equal(formatChange(1.1, 3), "Up 1.1 hPa in the last 3 hours");
    assert.equal(formatChange(-0.8, 3), "Down 0.8 hPa in the last 3 hours");
    assert.equal(formatChange(0.2, 3), "Changed by 0.2 hPa in the last 3 hours");
    assert.equal(
      formatRecordTime("2026-11-30T08:00", "Asia/Hong_Kong"),
      "Public record at 08:00 on 30 November 2026, Asia/Hong Kong"
    );
    assert.equal(
      formatRecordTime("2026-11-30T08:00", "UTC"),
      "Public record at 08:00 on 30 November 2026, UTC"
    );
    assert.equal(
      formatRecordTime("2026-11-30T08:00"),
      "Public record at 08:00 on 30 November 2026"
    );
  });
});

describe("fail-closed behavior", () => {
  it("does not invent a tendency when the current pressure has no comparison", () => {
    const result = measureTendency([{ time: "2026-11-30T08:00", pressure: 1024.0 }]);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "no_comparison_pressure");
    assert.equal(result.latest, 1024.0);
    assert.equal(result.tendency, undefined);
    assert.equal(result.delta, undefined);
    assert.match(describeFailure(result.reason), /change could not be measured/);
  });

  it("ignores a comparison that is less than two hours old", () => {
    const result = measureTendency([
      { time: "2026-11-30T07:00", pressure: 1020.0 },
      { time: "2026-11-30T08:00", pressure: 1010.0 },
    ]);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "no_comparison_pressure");
    assert.equal(result.latest, 1010.0);
    assert.equal(result.tendency, undefined);
  });

  it("does not invent a number when the current reading is missing", () => {
    const result = measureTendency([
      { time: "2026-11-30T05:00", pressure: 1016.0 },
      { time: "2026-11-30T08:00", pressure: null },
    ]);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "no_comparison_pressure");
    assert.equal(result.latest, 1016.0);
    assert.equal(result.tendency, undefined);
  });

  it("returns no_current_pressure when every value is missing", () => {
    const result = measureTendency([
      { time: "2026-11-30T07:00", pressure: null },
      { time: "2026-11-30T08:00", pressure: Number.NaN },
    ]);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "no_current_pressure");
    assert.equal(result.latest, undefined);
    assert.equal(result.tendency, undefined);
  });

  it("refuses to parse a missing, incomplete, or erroneous Open-Meteo payload", () => {
    assert.equal(parseOpenMeteoPressure(null).reason, "missing_payload");
    assert.equal(parseOpenMeteoPressure({}).reason, "missing_hourly");
    assert.equal(parseOpenMeteoPressure({ hourly: { time: ["2026-11-30T08:00"] } }).reason, "missing_pressure");
    assert.equal(
      parseOpenMeteoPressure({ hourly: { pressure_msl: [1024], time: "2026-11-30T08:00" } }).reason,
      "missing_times"
    );
    assert.equal(
      parseOpenMeteoPressure({
        hourly: { time: ["2026-11-30T08:00"], pressure_msl: [1024, 1025] },
      }).reason,
      "length_mismatch"
    );
    assert.equal(
      parseOpenMeteoPressure({
        hourly: { time: ["2026-11-30T08:00"], pressure_msl: [null] },
      }).reason,
      "missing_pressure"
    );
    const apiError = parseOpenMeteoPressure({ error: true, reason: "Latitude must be in range of -90 to 90 degrees." });
    assert.equal(apiError.ok, false);
    assert.equal(apiError.reason, "api_error");
    assert.equal(apiError.detail, "Latitude must be in range of -90 to 90 degrees.");
    for (const reason of [
      "missing_payload",
      "missing_hourly",
      "missing_pressure",
      "length_mismatch",
      "api_error",
    ]) {
      const copy = describeFailure(reason);
      assert.equal(typeof copy, "string");
      assert.equal(/[0-9]{3,}/.test(copy), false);
    }
  });

  it("skips non-numeric slots instead of inventing a value for them", () => {
    const parsed = parseOpenMeteoPressure({
      hourly: {
        time: ["2026-11-30T05:00", "2026-11-30T06:00", "2026-11-30T08:00"],
        pressure_msl: [1012.0, "1013.0", 1014.0],
      },
    });
    assert.equal(parsed.ok, true);
    assert.equal(parsed.hours[1].pressure, null);
    const result = measureTendency(parsed.hours);
    assert.equal(result.ok, true);
    assert.equal(result.earlier, 1012.0);
    assert.equal(result.latest, 1014.0);
  });

  it("rejects invalid coordinates and does not build a forecast URL for them", () => {
    assert.equal(parseCoordinatePair("99, 0").reason, "invalid_coordinates");
    assert.equal(parseCoordinatePair("22.3, 200").reason, "invalid_coordinates");
    assert.equal(parseCoordinatePair("Hong Kong").reason, "not_coordinates");
    assert.equal(parseCoordinatePair("22.3, 114.2").ok, true);
    assert.deepEqual(parseCoordinatePair("22.3, 114.2"), {
      ok: true,
      latitude: 22.3,
      longitude: 114.2,
    });
    assert.equal(buildForecastUrl({ latitude: 99, longitude: 0 }).ok, false);
    const url = buildForecastUrl({ latitude: 22.3, longitude: 114.2 });
    assert.equal(url.ok, true);
    assert.equal(url.url.startsWith(FORECAST_API), true);
    assert.match(url.url, /hourly=pressure_msl/);
    assert.match(url.url, /forecast_hours=0/);
    assert.match(url.url, /timezone=auto/);
  });

  it("does not invent a place when geocoding is empty or broken", () => {
    assert.equal(parseGeocoding(null).reason, "missing_payload");
    assert.equal(parseGeocoding({ results: [] }).reason, "place_not_found");
    assert.equal(parseGeocoding({ results: [{ name: "Nowhere" }] }).reason, "missing_coordinates");
    assert.equal(buildGeocodingUrl("").reason, "empty_place");
    const url = buildGeocodingUrl("Hong Kong");
    assert.equal(url.ok, true);
    assert.equal(url.url.startsWith(GEOCODING_API), true);
    const found = parseGeocoding({
      results: [{ name: "Hong Kong", latitude: 22.27832, longitude: 114.17469, country: "Hong Kong" }],
    });
    assert.equal(found.ok, true);
    assert.equal(found.name, "Hong Kong");
    assert.equal(found.latitude, 22.27832);
  });
});

describe("network reads stay fail-closed", () => {
  it("returns a timeout without a number when the fetch is aborted", async () => {
    const result = await readPublicPressure({
      latitude: 22.3,
      longitude: 114.2,
      timeoutMs: 20,
      fetchImpl: () =>
        new Promise((_, reject) => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "timeout");
    assert.equal(result.latest, undefined);
    assert.equal(result.tendency, undefined);
    assert.equal(describeFailure(result.reason), "The public record could not be read in time.");
  });

  it("returns a network error without a number when fetch throws", async () => {
    const result = await readPublicPressure({
      latitude: 22.3,
      longitude: 114.2,
      fetchImpl: async () => {
        throw new Error("offline");
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "network_error");
    assert.equal(result.latest, undefined);
  });

  it("returns an http error without a number when the record is not ok", async () => {
    const result = await readPublicPressure({
      latitude: 22.3,
      longitude: 114.2,
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "http_error");
    assert.equal(result.status, 404);
    assert.equal(result.latest, undefined);
  });

  it("does not invent a number from a body that is not JSON", async () => {
    const result = await fetchJson("https://example.invalid/record", {
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("not json");
        },
      }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "not_json");
  });

  it("refuses invalid coordinates before any fetch runs", async () => {
    let called = 0;
    const result = await readPublicPressure({
      latitude: 99,
      longitude: 0,
      fetchImpl: async () => {
        called += 1;
        return { ok: true, json: async () => ({ hourly: { time: [], pressure_msl: [] } }) };
      },
    });
    assert.equal(called, 0);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid_coordinates");
    assert.equal(result.latest, undefined);
  });

  it("passes a successful public record through measureTendency", async () => {
    const result = await readPublicPressure({
      latitude: 22.3,
      longitude: 114.2,
      fetchImpl: async (url) => {
        assert.match(String(url), /latitude=22\.3/);
        return {
          ok: true,
          json: async () => ({
            timezone: "Asia/Hong_Kong",
            hourly: {
              time: ["2026-11-30T05:00", "2026-11-30T08:00"],
              pressure_msl: [1022.9, 1024.0],
            },
          }),
        };
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.tendency, "rising");
    assert.equal(result.latest, 1024.0);
    assert.equal(result.timezone, "Asia/Hong_Kong");
  });

  it("keeps the current number but not a tendency when history is missing", async () => {
    const result = await readPublicPressure({
      latitude: 22.3,
      longitude: 114.2,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          hourly: { time: ["2026-11-30T08:00"], pressure_msl: [1024.0] },
        }),
      }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "no_comparison_pressure");
    assert.equal(result.latest, 1024.0);
    assert.equal(result.tendency, undefined);
  });

  it("looks up a place only from the public geocoding payload", async () => {
    const missing = await lookupPlace("", { fetchImpl: async () => ({ ok: true, json: async () => ({}) }) });
    assert.equal(missing.reason, "empty_place");
    const found = await lookupPlace("Hong Kong", {
      fetchImpl: async (url) => {
        assert.match(String(url), /name=Hong/);
        return {
          ok: true,
          json: async () => ({
            results: [{ name: "Hong Kong", latitude: 22.27832, longitude: 114.17469, country_code: "HK" }],
          }),
        };
      },
    });
    assert.equal(found.ok, true);
    assert.equal(found.latitude, 22.27832);
  });

  it("uses the unreadable-record path without inventing a number", async () => {
    const result = await readUnreadableRecord({
      fetchImpl: async (url) => {
        assert.equal(url, FAIL_CLOSED_DEMO_URL);
        return { ok: false, status: 404, json: async () => ({}) };
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "http_error");
    assert.equal(result.latest, undefined);
    assert.equal(result.tendency, undefined);
  });
});

describe("visual scale and built-in places", () => {
  it("maps pressure onto the glass without inventing a value outside the scale", () => {
    assert.equal(columnUnit(960), 0);
    assert.equal(columnUnit(1050), 1);
    assert.equal(columnUnit(1005), 0.5);
    assert.equal(columnUnit(900), 0);
    assert.equal(columnUnit(1100), 1);
    assert.equal(columnUnit(Number.NaN), null);
  });

  it("ships a built-in Hong Kong pair that matches the verified public check", () => {
    const hongKong = findPlace("hong-kong");
    assert.equal(hongKong.latitude, 22.3);
    assert.equal(hongKong.longitude, 114.2);
    assert.equal(PLACES.length >= 8, true);
    assert.equal(findPlace("not-a-place"), null);
  });
});

describe("shipped site library", () => {
  it("keeps site/lib files identical to src, so the hosted page runs the tested rule", async () => {
    const { readFileSync } = await import("node:fs");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    for (const name of ["glass.mjs", "places.mjs"]) {
      const source = readFileSync(join(root, "src", name), "utf8");
      const shipped = readFileSync(join(root, "site", "lib", name), "utf8");
      assert.equal(shipped, source, `${name} in site/lib drifted from src`);
    }
  });
});

describe("shareable place query", () => {
  it("reads a place token from the query string", () => {
    assert.equal(placeQueryFromSearch("?place=hong-kong"), "hong-kong");
    assert.equal(placeQueryFromSearch("place=London"), "London");
    assert.equal(placeQueryFromSearch(""), null);
    assert.equal(placeQueryFromSearch("?other=1"), null);
  });

  it("resolves a built-in id or name, otherwise keeps the typed text", () => {
    const byId = resolvePlaceQuery("hong-kong");
    assert.equal(byId.kind, "preset");
    assert.equal(byId.place.name, "Hong Kong");
    const byName = resolvePlaceQuery("Tokyo");
    assert.equal(byName.kind, "preset");
    assert.equal(byName.place.id, "tokyo");
    const typed = resolvePlaceQuery("22.3, 114.2");
    assert.equal(typed.kind, "typed");
    assert.equal(typed.text, "22.3, 114.2");
    assert.equal(resolvePlaceQuery("  "), null);
  });

  it("sets or drops the place parameter and keeps other keys", () => {
    assert.equal(searchWithPlace("", "hong-kong"), "?place=hong-kong");
    assert.equal(searchWithPlace("?ref=demo", "london"), "?ref=demo&place=london");
    assert.equal(searchWithPlace("?place=hong-kong", ""), "");
    assert.equal(searchWithPlace("?ref=demo&place=hong-kong", null), "?ref=demo");
  });
});

describe("shipped page guards", () => {
  const root = new URL("../", import.meta.url);
  const read = (path) => readFileSync(new URL(path, root), "utf8");

  it("keeps the place form inside a narrow screen", () => {
    const css = read("site/styles.css");
    const fieldset = /fieldset\s*\{([^}]*)\}/.exec(css);
    assert.ok(fieldset, "fieldset rule present");
    assert.match(fieldset[1], /min-width:\s*0/);
  });

  it("keeps the honest Kiro line and has no .kiro folder", () => {
    const html = read("site/index.html");
    assert.match(html, /Kiro was not used to build this slice/);
    assert.match(html, /this is not a filed submission/);
    assert.equal(existsSync(new URL(".kiro", root)), false);
  });

  it("states the 0.5 hPa rule in plain words", () => {
    const html = read("site/index.html");
    assert.match(html, /0\.5 hPa or more over about three hours reads falling or rising; anything smaller reads steady/);
    assert.equal(STEADY_THRESHOLD_HPA, 0.5);
  });
});
