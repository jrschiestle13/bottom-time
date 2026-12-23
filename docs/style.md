# Style

**Fathom**, chosen by the owner in December 2026: colour means depth, and type is huge. A well-made
instrument, not a beach shop.

Values live in `src/web/tokens.css`. Components use those variables, never raw values.

## Reference screens

These are the approved mock-ups, on made-up dives. Build from them; where a real screen needs
something they don't show, follow the rules below. Each was designed in both light and dark.

| Screen | Desktop, dark | Phone, light |
| --- | --- | --- |
| Globe (home) | [globe-desktop-dark](design/globe-desktop-dark.webp) | [globe-phone-light](design/globe-phone-light.webp) |
| Dives | [dives-desktop-dark](design/dives-desktop-dark.webp) | [dives-phone-light](design/dives-phone-light.webp) |
| Dive | [dive-desktop-dark](design/dive-desktop-dark.webp) | [dive-phone-light](design/dive-phone-light.webp) |

The mock-ups leave out two things the app needs: the globe page must lead to the dives at the chosen
place, and the globe must turn into a flat map as you zoom in.

## Colour

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `--bg` | `#061a2b` | `#eef9f6` | Page |
| `--ink` | `#eefaf8` | `#06263c` | Text |
| `--muted` | `#9fbecb` | `#456674` | Secondary text |
| `--line` | `--ink` at 36% | `#06263c` | Rules |
| `--signal` | `#ffe45c` | `#06263c` | The one accent: main action, selection, "you are here" |
| `--on-signal` | `#061a2b` | `#eef9f6` | Text on the accent |

Yellow is only ever used on dark, where it reads. The **deep** surface (`.deep`, `#040f1a`) is the
seabed under a depth profile and behind the dial. It stays dark in both themes, so it always uses the
dark column.

### Depth bands

Blue means depth and nothing else. The bands are fixed, so the same colour is the same depth on every
screen and every dive.

| Token | Metres | Colour | Text on it |
| --- | --- | --- | --- |
| `--depth-0` | 0 to 5 | `#c9efe6` | Navy |
| `--depth-1` | 5 to 10 | `#7fd3d2` | Navy |
| `--depth-2` | 10 to 16 | `#38a9bd` | Navy |
| `--depth-3` | 16 to 22 | `#157a9b` | White |
| `--depth-4` | 22 to 28 | `#0e527a` | White |
| `--depth-5` | over 28 | `#0b355a` | White |

The last bands sink into the dark background. Thin marks there, such as the dial's, use
`--depth-3-thin` to `--depth-5-thin`. Colour never carries a depth alone: the number is always beside it.

There is no error red. An error is said in words, next to what caused it.

## Type

Inter Tight throughout, served by the app itself. Weight 500 for text, 600 for headings and big
numbers. Numbers line up in columns.

| Token | Size | Spacing | Use |
| --- | --- | --- | --- |
| `--text-giant` | 150 to 350 px | -0.06em | The dive count on the globe page |
| `--text-title` | 80 to 224 px | -0.06em | Page titles and dive names |
| `--text-reading` | 72 to 136 px | -0.06em | The live depth on the profile |
| `--text-stat` | 40 to 52 px | -0.05em | Headline measurements |
| `--text-name` | 34 to 44 px | -0.045em | Site names in the list |
| `--text-quote` | 27 to 32 px | -0.03em | Notes |
| `--text-body` | 16 px | 0 | Everything else |
| `--text-small` | 14 px | 0 | Captions. Nothing is smaller |

One giant thing per screen; everything around it is small. The jump in size is the style, so avoid
sizes in between. Long names step down to `--text-stat`, then wrap. They are never cut off.

## Shape and layout

- Square corners. Solid 1 px rules between rows. No cards, shadows, gradients or rounded pills.
- Side margin `--gutter`: 28 px, or 16 px on a phone. Water, seabed and columns run edge to edge.
- Touch targets at least 44 px. One layout change, at 700 px.
- Nothing recorded looks like a dashed outline or a dash, never like zero. A section with nothing in it
  isn't shown.

## The instruments

- **Water columns:** each dive hangs from the surface, as deep as it went.
- **Profile:** water coloured by depth above a black seabed, full width, with the live depth over it.
- **Dial:** once round is the whole dive, longer marks are deeper, and the estimated route is in the
  middle. Moving along the profile, slider or dial moves all three.
- **Globe:** land in dots, places as solid pins.

These are the nautical part, and they are enough. No anchors, ropes, ship's wheels, decorative waves,
cartoon fish or "Ahoy".

## Motion

Slow and slight, like something under water, and off when reduced motion is requested.

## Words

Plain, short, sentence case. Diver's terms are fine. An empty state says what to do next.
