# Integration flow visualizer

An animated, non-technical view of how data moves between applications during an
integration. It plays a flow like a live sequence diagram and, in step with it, shows:

- **How the data moves**: people and systems on a map, with each message traveling between them,
  colored by what it carries.
- **Inside each system**: that system's schema filling in as records are created and updated,
  including the relationships between its entities.
- **Same thing, different systems**: entities that represent the same concept (Person, Company,
  Deal, Agreement) share a color and icon across systems, with a tie that is solid when the
  systems store each other's ids and dashed when they don't.

Playback works like a CD transport: play or pause (Space), rewind (R), step back and forward
(arrow keys), reset (Home), jump to the end (End), change speed, or scrub the timeline.

**Export** records the whole flow as an MP4 video or an animated GIF, either the data journey
alone or all three panes, at the speed set in the player. It films the app frame by frame
(`src/export/exporter.ts`), so the result is smooth however long each frame takes to capture.
MP4 needs a browser with WebCodecs (current Chrome, Edge, Safari or Firefox).

The theme toggle switches between light, dark, and matching the device.

This is the first prototype. The scenario is hand-written; importers for sequence diagrams and
ERDs, AI-assisted mapping, and scenario comparison come next.

## Run it

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # engine tests
npm run build    # static site in dist/
```

## How it works

A scenario (`src/model/types.ts`) is a set of participants, each system's entities, shared
concepts, and an ordered list of steps. Each step is a message plus the record changes it causes.

`src/engine/timeline.ts` replays the steps into one snapshot per step. Playback time `t` runs from
0 to the number of steps; step `i`'s message travels during `[i, i + 0.6)` and its changes land at
`i + 0.6`. Every pane reads the snapshot for the current time, so rewinding or jumping is just
reading an earlier or later snapshot, and a future design scenario is just another step list.

The example scenario is in `src/model/leadConversion.ts`. Product names in it are examples of each
system type, and all values are made up.
