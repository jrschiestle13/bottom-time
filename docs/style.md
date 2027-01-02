# Style

**Fathom**, chosen by the owner in December 2026: colour means depth, and type is huge. A well-made
instrument, not a beach shop. In January 2027 the owner asked for soft, round shapes in place of blocky ones.

Values live in `src/web/tokens.css`. Components use those variables for every colour, size and space,
never raw values. (`index.html` repeats the two page colours for the browser's own bar, and `manifest.webmanifest` the dark one.)

## Reference screens

These are the approved mock-ups, on made-up dives. Take the layout and the feel from them. **Where a
picture and a rule below disagree, the rule wins.** Known differences:

- The header has only the name, from before there was a logo.
- They are from before the corners were round: buttons, fields, pictures, columns and bars are drawn square.
- "Add dive" is drawn too short for the touch rule, and "Send to SSI" as the main button, which it isn't.
- The dial's deepest blues are brighter in the app: the drawn ones were too faint on black.
- The live depth is drawn over the profile. It goes under it, where it never hides the water.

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
| `--air` | `--bg` of the page | the same | Above the water, also on the dark ground of a dive |
| `--ink` | `#eefaf8` | `#06263c` | Text |
| `--muted` | `#9fbecb` | `#456674` | Secondary text |
| `--line` | `--ink` at 36% | `--ink` at 50% | Rules, and the outline of a field |
| `--soft` | `--ink` at 14% | `--ink` at 10% | Under a button that isn't the main one, a group of choices, and a chosen filter |
| `--soft-solid` | `#273a48` | `#d6e4e3` | The same where a map is behind it |
| `--signal` | `#ffe45c` | `#06263c` | The one accent: main action, chosen place, "you are here", the route swum on a map, the flag of the boat, and this month and certifications on the calendar |
| `--on-signal` | `#061a2b` | `#eef9f6` | Text on the accent |
| `--land` | `#7fd3d2` | `#38a9bd` | Land on the globe, and bubbles |
| `--shade` | `#0c2b43` | `#c8e2e0` | What passes by behind the globe page |
| `--sun` | `#ffe45c` | the same | The sun and the torch in the theme switch |
| `--map-land` | `#0c2a3f` | `#d5e9e4` | Closer in: laid over soft pictures of land |
| `--map-coast` | `#7fd3d2` | `#eef9f6` | Closer in: the coast line |
| `--map-text`, `--map-halo` | `#eefaf8`, `#061a2b` at 80% | the same | Closer in: names, and the edge around them |

The theme follows the device until the other one is chosen with the switch in the header. Choosing what the device has anyway
makes the app follow it again, so there is no third setting. The choice stays on the device. `theme.ts` decides, and sets
`data-theme` on the page: use that, never `prefers-color-scheme`. Paper is always light.

Yellow needs dark around it to read, so a yellow marker over water always has a ring in the deep
colour. The **deep** surface (`.deep`, `#040f1a`) is the seabed under a depth profile and behind the
dial. It stays dark in both themes, so it always uses the dark column.

### Depth bands

Bands of blue mean depth and nothing else, except in the logo, in bubbles, in the theme switch and on the globe: its land, and its sea and
coast closer in. The bands are fixed, so the same colour is the same depth on every screen and every dive.
A depth exactly on a boundary belongs to the shallower band.

| Token | Metres | Colour | Text on it |
| --- | --- | --- | --- |
| `--depth-0` | 0 to 5 | `#c9efe6` | `--on-shallow` |
| `--depth-1` | 5 to 10 | `#7fd3d2` | `--on-shallow` |
| `--depth-2` | 10 to 16 | `#38a9bd` | `--on-shallow` |
| `--depth-3` | 16 to 22 | `#157a9b` | `--on-deep` |
| `--depth-4` | 22 to 28 | `#0e527a` | `--on-deep` |
| `--depth-5` | over 28 | `#0b355a` | `--on-deep` |

The last bands sink into the dark background. Thin marks there, such as the dial's, use
`--depth-3-thin` to `--depth-5-thin`. Colour never carries a depth alone: the number is always beside it.

## Type

Inter Tight throughout, served by the app itself. Weight 500 for text, 600 for headings and big
numbers. Numbers line up in columns.

| Token | Size | Spacing | Use |
| --- | --- | --- | --- |
| `--text-giant` | 150 to 350 px | -0.06em | The dive count on the globe page. Smaller from 100 dives on, so that it stays on one line |
| `--text-title` | 80 to 224 px | -0.06em | A dive's name on its own page |
| `--text-title-long` | 40 to 96 px | -0.06em | The same, over 12 characters or with a word over 9, or on a phone with a word over 6 |
| `--text-heading` | 92 to 150 px | -0.06em | Titles of other pages, such as "14 dives" |
| `--text-reading` | 72 to 136 px | -0.06em | The live depth on the profile |
| `--text-stat` | 40 to 52 px | -0.05em | Headline measurements |
| `--text-name` | 34 to 44 px | -0.05em | Site names in the list |
| `--text-quote` | 27 to 32 px | -0.03em | Notes |
| `--text-lead` | 18 to 28 px | -0.02em | The line beside a giant number, and depths under the columns |
| `--text-body` | 16 px | 0 | Everything else |
| `--text-small` | 14 px | 0 | Captions. Nothing is smaller |

Spacing between letters comes from `--track-tight` (-0.06em), `--track-name` (-0.05em),
`--track-quote` (-0.03em) and `--track-lead` (-0.02em).

One giant thing per screen; everything around it is small. The jump in size is the style, so use no
other sizes. Long names step down, then wrap, with a line height of 1. They are never cut off,
except in suggestions while typing, which mustn't push the form away.
The names under the columns on a training's page keep their size: a column there is as wide as the longest word in its name, up to 320 px.
From `--text-name` up, text is large as it is and doesn't grow with a phone's larger text (`text-size-adjust: 100%`). Larger, it would
break within a word.

## Logo

The dial of a dive: 24 spaced ticks, one of them yellow, that stop short of a B with a diver in it. The files are
the source: `public/logo.svg`, and `public/logo-small.svg` with fewer ticks below 48 px.

- Header: logo and name, or the logo alone on a phone. Browser tab: the small logo.
- Home screen: `apple-touch-icon.png`, the large logo at 180 px. `icon-192.png` and
  `icon-512.png` are the same, and `icon-maskable.png` has room around it for Android to cut. Render them again when it changes.
- Page titles and running text: the name alone.
- Always on its own dark square, in light and dark, with its corners rounded by `--round-small` in the header. Never redraw it in other colours.

## Shape and layout

- Round corners, from the tokens below, on everything that can be pressed or typed in, and on pictures and instruments. What runs to the
  edge of the window stays square there. Solid 1 px rules between rows. No cards, shadows or gradients. One exception:
  a dark glow around words that may have to lie on the water, so that they hide none of it.
- Side margin `--gutter`: 28 px, or 16 px on a phone. Water, seabed and columns run edge to edge.
- Touch targets at least `--touch`, 44 px. One layout change, at 700 px, except
  that the rows of the dive list only become one line at 1000 px, where the names have room, as do the rows of the training page, and that the
  header is more tightly spaced up to 430 px, and its theme switch smaller up to 358 px, so that it stays on one line at the normal text size.

| Token | Size | Use |
| --- | --- | --- |
| `--round-button` | half of `--touch` | Buttons, choices, search fields and the map's buttons: their ends are half circles |
| `--round-box` | 14 px | Fields, pictures, the outline of the water columns, names on the map |
| `--round-small` | 8 px | A month of the calendar, bars, the logo in the header, and credits on the map |
| `--round-tiny` | 4 px | A month on a phone, and small marks: half of it for a photo on the profile |

| Token | Size | Use |
| --- | --- | --- |
| `--space-1` | 8 px | Between a label and its value, or a number and its bar |
| `--space-2` | 12 px | Above and below a table row; under a rule |
| `--space-3` | 20 px | Between items in a line; inside a button, left and right |
| `--space-4` | 28 px | Between blocks that belong together |
| `--space-5` | 48 px | Between sections, and at the end of a page |

## States

- **Main button:** solid `--signal`. One per screen. **Other buttons:** filled with `--soft`, no outline. Over a map
  it is `--soft-solid`.
- **Back button:** an ordinary button with an arrow before the words, above the title of every page that is opened from another one, and of forms.
  The globe, the dives and the pages in the footer have none. It says where it leads: "All dives", "Back to the map". On the map it is at the
  top, between the other two. On a phone it isn't repeated below the map.
- **Current page or filter:** `--ink` and weight 600, among others in `--muted`. A filter also gets `--soft` under it.
- **A few choices, such as Metric and Imperial:** together on one ground of `--soft`, where the chosen one has `--bg` under it. So none of
  them looks like a button beside it.
- **Nothing recorded:** a dashed outline, a dash, or "Not recorded" in words. Never zero. A section
  with nothing in it isn't shown.
- **Loading:** the page's rules and headings at once, with the values left blank. No spinner.
- **Error:** said in words, next to what caused it, with what to do. There is no error red.
- **The log can't be reached, or the login has run out:** a bar at the foot of the screen on every page, so
  that it moves nothing while someone reads or types. The enlarged map covers it until it is closed.

## Forms

- A label above a box with a 1 px outline in `--line` and nothing in it. That tells it from a button, which is filled and has no outline.
  `--field-edge` is the room inside it, left and right: 12 px, or 8 px on a phone. The site name is typed at `--text-name`.
- Nothing is marked "optional", because everything is. The page says so once, at the top.
- The unit is in the label. A hint or an error sits under the field; the outline of a field with an error is
  thicker.
- Several to pick from a list: the browser's own checkboxes, ticked in `--signal`, each row at least `--touch` high.

## The instruments

- **Water columns:** each dive hangs from the surface, as deep as it went. Columns that touch are softened as one piece of water:
  its outline is round where it turns, outwards and inwards, and nowhere else. A column without a depth stays square.
- **Profile:** water coloured by depth above a black seabed, full width, with the live depth under it, where
  it never hides the water. A safety stop is a line on the seabed under it. Its name is under the line. On a phone it hangs lower, clear of the water.
  A photo is a small, nearly square mark in `--ink` with a ring in the deep colour, at the depth where it was taken. The nearest one is shown under the
  slider, below its moment, so that pictures never hide the water.
- **Dial:** once round is the whole dive, longer marks are deeper, and the estimated route is in the
  middle. Moving along the profile, slider or dial moves all three.
- **Calendar of training:** a row for each year and a rounded square for each month, in the colour of its deepest dive with the depth in
  it. A solid frame in `--signal` is a certification, a dashed one a plan (with both, the solid one), and a line under the number, inside the square, says that it is this month. A month without dives is a small dot, and one
  with dives but no depth a dash.
- **Theme switch:** a slide switch in the header of every page, as high as the button beside it. Its knob is the sun, over a day dive, or the
  moon, over a night dive. Press it or slide it: the knob stays under the finger, and crosses from a third of the way on.
  Then the diver swims the other way, turning on a torch at night. It takes about a second, and the
  page itself changes at once.
- **Progress to a goal:** a thin bar with an outline, filled in `--ink`, never in blue. The numbers are above it.
- **Globe:** land in dots, places as solid pins. Zooming in, it becomes a map: satellite pictures, toned
  down, with `--depth-4` (light: `--depth-2`) over the sea so that it is the app's water and reefs still
  show. Where the pictures go soft, the coast, piers and roads are drawn over them.

These are the nautical part, with what moves under [Motion](#motion), and they are enough. No anchors,
ropes, ship's wheels, waves that aren't the surface of a dive, cartoon fish or "Ahoy".

## Motion

Slow and slight, like something under water: `--drift` (400 ms, easing out). Anything following a finger
moves at once. All of it is off when reduced motion is requested.

The owner chose these in January 2027, from options seen in motion. Only the way into a dive makes a page wait, for about half a second. They never take a press, and screen
readers don't hear of what moves. They stop when out of sight.

The same thing moves the same way on every page. Water that hangs from a surface has a waterline, water of one dive has life in it,
a page that lists dives leads to them through the water, and whatever adds dives has bubbles. Something new that fits one of these
gets its motion too. What has no surface stays still: the months of the training calendar and the bars on the globe page.

- **Waterline:** wherever dives are columns (the dives page, and the page of a training), they pour down from the surface once, when the
  page opens. Then the surface swells by a few pixels, and ripples where it is touched. Pouring takes 1.1 s for each column, one shortly
  after the other. What is under them comes along: the depths on the dives page fade in, as the list below has them at once, and the names on the
  page of a training can be read all the time.
- **Surface of a profile, or of the water of a dive without one:** swells and ripples in the same way. A wave is never higher than the water under it is deep, so that it ends
  gently on a slope. In a trough the page above shows (`--air`), not the dark ground.
- **Life in the water:** fish and other animals cross the water of a dive, with a profile or without, from out of sight on one side to out of sight on the other. Water less than
  60 px deep has no room for them.
  They come in groups of changing size, a few seconds to half a minute apart or only after the last have left, with at most three groups at once (two on a phone) and
  moments without any. Apart from plain small fish, only what the dive has under Seen comes by, told by its name or its species:
  turtles, sharks, rays, eels, jellyfish, angelfish and more, one of which is always the first. What was seen but has no drawing, such as
  a crab, stays away. Plain silhouettes in `--on-shallow`, seen through. They shy from a pointer, and swim around the depths written on
  the water.
- **The way into a dive:** from any page that lists dives (dives, globe, wildlife, photos, training) to a dive, the window goes down through water as deep as the dive, with the depth
  in figures, and comes up on the way back. It takes 1.15 s, and the page changes as soon as the water covers it. The dive's readings
  load meanwhile. A dive without a depth opens at once.
- **Bubbles:** after saving, importing or putting back a backup, bubbles in `--land` rise from where the button was to the number of dives in the log,
  which goes up as they arrive. They rise from the foot of the window if the button was out of view or
  close to the number.
- **Passing visitor:** a turtle, ray or shark, seen from above in `--shade`, glides by behind the globe page and all its text. It
  comes on one visit in ten. After that there is a one in four chance for each minute that the page is in view. A few small fish cross about once a minute.

- **The dive boat:** when another place is chosen, a boat sails there while the globe turns. The boat and its wake are drawn in dots
  like the land, in `--ink` with a flag in `--signal`. It keeps to the sea, and fades as the dots do when the map comes close. There is no
  boat to a lake, unless it is close to the coast and not recorded as fresh water, and none to a place less than 400 km away. The map takes 6 s with it. It can be moved meanwhile,
  and then the boat goes on by itself.

![The waterline on the dives page](design/motion-waterline.webp)
![The same on the page of a training](design/motion-training.webp)
![The surface and the life in the water of a profile](design/motion-fish.webp)
![Down into a dive](design/motion-descent.webp)
![Bubbles after saving a dive](design/motion-bubbles.webp)
![The dive boat on its way](design/motion-boat.webp)
![A ray behind the globe page](design/motion-visitor.webp)

## Words

Plain, short, sentence case. Diver's terms are fine. An empty state says what to do next.
