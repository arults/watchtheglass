# Watch the Glass — design system

This direction was chosen for a house barometer, not a weather dashboard. UXKIN was not connected, so these decisions are not based on a library of live site examples.

The page should feel like a quiet instrument on a plaster wall: warm paper, iron-gall ink, a little brass. It should not look like a night-mode trading HUD, and it should not use a costume-nautical kit (anchors, rope borders, compass roses).

## Color

| Token | Value | Role |
| --- | --- | --- |
| `--paper` | `#f3eee3` | Page background |
| `--paper-deep` | `#e7e0d1` | Slightly deeper paper, if needed |
| `--ink` | `#1e1a14` | Primary text and the main button |
| `--muted` | `#5e574d` | Supporting copy, idle tendency, timestamps |
| `--line` | `#d4cbb8` | Input and chip borders, footer rule |
| `--brass` | `#7a5a2e` | The product mark, place name, quiet actions (dark enough for body text on paper) |
| `--brass-soft` | `#c4a574` | Scale marks on the dark housing only |
| `--housing` | `#2c261f` | Wooden case around the glass |
| `--plate` | `#3a3228` | Inner plate |
| `--liquid` | `#243f3c` | The column in the glass — a sea-glass ink, not a warning red |
| `--liquid-top` | `#3d625c` | Meniscus |
| `--error` | `#6b2e22` | Fail-closed hint only |
| `--focus` | `#7a5a2e` | Visible focus ring |

Falling, rising, and steady use the same ink. The word is the signal; the color is not a go / no-go code.

Text on paper is at least 4.5:1. Scale labels sit on the dark housing, not on paper.

## Typography

- Display (the product mark and the large tendency word): **Fraunces**, optical size on, weights 500 and 600.
- Body, labels, and controls: **Source Sans 3**, 18px body, weights 400 and 600.
- Figures (pressure, scale): tabular numbers, same body family.
- Type scale: 0.72rem scale ticks, 0.95rem chips and quiet actions, 1rem body, clamp 2–3.15rem for the page title, clamp 1.6–2.2rem for the pressure, clamp 3.4–7rem for Falling / Rising / Steady.
- Line length for supporting copy is about 60–75 characters.

## Spacing, shape, depth

- 4/8 spacing scale: 4, 8, 16, 24, 40, 64.
- Content width: 1040px.
- Tight radius (4px) on fields and the main button. Place chips are pills. The housing is 18px, because it is a physical case, not a card grid.
- One soft drop shadow under the housing, plus a faint brass inset edge. No glassmorphism on the page.

## Components

- Primary button: ink background, paper text, 44px minimum height.
- Place chips: paper-white, pressed state inks the chip.
- Text field: paper-white, 44px height, labeled.
- Quiet text button for the failed-read path, brass, underlined.
- Visible 3px brass focus ring.
- The instrument is the product: a vertical cistern glass with a moving column, not a chart or a metric grid.

## Motion

The column eases to its new height in about a second. Loading may pulse the empty tube. Both stop under `prefers-reduced-motion`. Motion never carries a number the public record did not provide.

## Imagery

No stock photos, no weather icons, no emoji. The only picture is the glass itself.
