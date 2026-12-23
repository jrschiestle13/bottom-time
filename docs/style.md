# Style

Quiet, precise and a little nautical: a well-made instrument, not a beach shop. The reference is
[Taste Labs](https://tastelabs.com): near-black and warm off-white, light sans-serif type, small
monospaced labels, hairline outlines, lots of space, one bright colour.

This is the starting direction. Exact values are settled in the design issue and then live as CSS
variables; components never use raw values.

## Colour

| Role | Start from | Use |
| --- | --- | --- |
| Ink | `#11191D` | Dark background, or text on light. Charcoal with a little deep water in it |
| Chart paper | `#F4F5EF` | Light background, or text on dark |
| Slate | `#7E8A8E` on ink, `#56636A` on paper | Secondary text and lines |
| Signal | `#1C9CEB` on ink, `#0A6CAB` on paper | The one accent: links, selection, the route. Sparingly |
| Depth ramp | pale aqua to deep navy | Data only: depth charts, the route, the globe |

Signal orange may mark a warning. No other colours without a reason. Light and dark are both designed,
not inverted.

## Type

- **Sans:** Geist or a similar open-licence grotesque, light and regular weights. Large headings, never
  heavy.
- **Mono:** Geist Mono or similar, for numbers, units, coordinates and small labels, like the markings
  on an instrument. Numbers line up in columns.

## Shape and motion

- Hairline borders rather than shadows. Corners about 6 px. Generous space.
- Motion is slow and slight, like something under water, and off when reduced motion is requested.

## The nautical part

Borrow from charts and instruments: depth contours, sounding numbers, degrees and minutes, tick marks,
the shape of a depth gauge. One such touch per screen is plenty.

Avoid anchors, ropes, ship's wheels, waves as decoration, cartoon fish, "Ahoy", and blue gradients
everywhere.

## Words

Plain, short, sentence case. Diver's terms are fine. An empty state says what to do next.
