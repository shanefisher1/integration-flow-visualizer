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

## Editing

**Edit** opens a side panel; every change shows in the panes straight away, with undo and redo,
and is saved in the browser as you go.

- **Flow steps**: sender, receiver, how data moves, label, narration, and the records each step
  creates or updates (including references to earlier records).
- **Systems & people**: add, rename, re-icon or delete; drag them on the map to rearrange.
- **Schemas**: each system's entities and fields, with types, primary keys, references within the
  system, and ids held from other systems. Renaming a field updates every step and mapping that uses it.
- **Mappings**: field-level source-to-target mappings with a transformation rule and the step that
  performs them. "Suggest by matching names" proposes mappings between same-concept entities.
- **Concepts & icons**: the shared ideas that tie entities across systems, with color and icon.
  Concepts, entities and systems can each take any icon from the built-in library (Lucide, ISC license).
- **Scenario**: name and summary, save or open a scenario `.json` file, or reset to the sample.

**Import** reads a Mermaid or PlantUML sequence diagram (pasted, or a .md, .mmd or .puml file) and
turns it into the flow: participants become people or systems (actors are people; names like
"hub", "ESB" or "Kafka" become integration hubs; you can change any guess in the preview), and
each message becomes a step. You can replace the flow in the current scenario, keeping the schemas,
icons and positions of systems whose names match, or start a new scenario. `alt`, `opt`, `loop`
and `par` blocks are played in order, with the block label in the narration. Diagrams exported
by this app round-trip, including the records each step creates.

**Import → ERD or data dictionary** (also under Edit → Schemas) fills in the schemas from DBML,
SQL `CREATE TABLE` scripts (Postgres, MySQL, SQL Server, including `pg_dump` output with keys added by
`ALTER TABLE`), a Mermaid `erDiagram`, or a data dictionary as CSV, tab-separated text or an Excel
workbook with Entity and Field columns. Schema names (or a System column) decide which system each
table belongs to; you can send them to an existing system or a new one. Tables whose names match an
entity in that system update it (new fields are added, types and keys follow the ERD; removing
unlisted fields is optional), others are added. Foreign keys become links, and a key to another
system's table becomes a cross-system id. Database types are simplified to string, email, number,
currency, date, datetime and boolean, and each table gets a concept guess you can change. The app's
own ERD and data dictionary exports round-trip.

**Export → Diagrams and mappings** produces a sequence diagram (Mermaid or PlantUML), an ERD
(Mermaid, DBML or SQL DDL), and the source-to-target mapping (Excel with a data dictionary sheet, or CSV).

AI-assisted mapping and scenario comparison come next.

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
