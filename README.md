# Watch the Glass

See whether the glass is falling, in one glance.

You pick a place. This page reads public mean sea-level pressure and the recent hours from the free Open-Meteo forecast record, measures the change, and shows only whether the glass is falling, rising, or steady. If the public record cannot be read, or a needed number is missing, the page says so and does not invent a number. It is not a forecast, and it is not advice. There is no login.

## What is live

- The public website: https://watchtheglass.vercel.app/
  Also: https://watchtheglass-eden-0d67.vercel.app/ (this alias may ask for Vercel authentication; use the first URL).
- Pick a built-in place, type a place name, or enter coordinates such as `22.3, 114.2`. The glass updates from the public record in your browser.
- A large reading of falling, rising, or steady, plus the public pressure in hectopascals and the change over recent hours.
- A fail-closed path: if the record cannot be read, the glass stays empty and the page tells you so.
- A short real-use demo video: https://watchtheglass.vercel.app/demo.mp4
- The public repository: https://github.com/arults/watchtheglass (MIT, license visible on the repository).

## What is not live

- A forecast, a weather map, or a go / no-go outdoor recommendation
- Alerts after you look away
- Any login or personal weather station
- Official Kiroween filing

## How the rule works

1. You pick a built-in place, type a place name, or type coordinates.
2. The page asks Open-Meteo for hourly mean sea-level pressure for the past six hours, with no forecast hours and no API key.
3. It compares the latest public reading with a reading about three hours earlier (or the closest valid reading between two and six hours earlier).
4. A change of 0.5 hPa or more is rising or falling. A smaller change is steady.
5. If a needed public number is missing, or the record cannot be read, the page does not invent a number or a tendency.

Built-in places work without geocoding. Typed names use the public Open-Meteo geocoding API, which was checked on 30 November 2026. If that lookup fails, the page says so.

## Honesty about Kiro

Kiro was not used to build this slice. There is no `/.kiro` directory in this repository, and one will not be invented. Official Kiroween 2026 rules require real use of Kiro (IDE, CLI, Web, and/or Kiro Crew) and a real `/.kiro` folder at the root of a public GitHub repository. Until a real Kiro session exists, this project is not an official entry and must not be filed.

## Run it locally

```bash
npm test
npm run build
npm run site
```

Then open http://127.0.0.1:8793/

## Tests

`npm test` covers tendency math, the rising / falling / steady threshold, and fail-closed behavior: missing values, broken payloads, invalid coordinates, timeouts, and HTTP errors do not invent a number.

## License

MIT. © 2026 Arul Thiyagarajan Saravanan.
