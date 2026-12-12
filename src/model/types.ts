/**
 * The scenario model. A scenario is a cast of participants (people and systems),
 * each system's schema (its ERD), a set of shared concepts that tie roughly
 * equivalent entities together across systems, and an ordered list of steps.
 *
 * Each step is a message from one participant to another plus the record
 * changes it causes. Every pane in the app is computed by replaying steps.
 */

/** An icon id from the icon library (see components/Icon.tsx). */
export type IconName = string

/** A cross-system idea such as "Company". Entities that represent it share its color and icon. */
export interface Concept {
  id: string
  name: string
  color: string
  icon: IconName
  description?: string
}

export interface Field {
  name: string
  /** Data type for ERD exports, such as string, number, date or currency. Defaults to string. */
  type?: string
  /** Primary key, a reference within the same system, or an id held for another system. */
  key?: 'pk' | 'fk' | 'xref'
  /** For fk and xref fields: the entity the value points to. */
  ref?: string
}

export interface Entity {
  id: string
  systemId: string
  name: string
  conceptId?: string
  /** Overrides the concept's icon for this entity. */
  icon?: IconName
  fields: Field[]
  /** Grid position in the system's relationship map (column, row). */
  pos: [number, number]
}

export interface Participant {
  id: string
  name: string
  /** Short product example shown under the name, such as "Salesforce". */
  detail?: string
  kind: 'person' | 'app' | 'middleware'
  /** Overrides the default icon for the participant's kind. */
  icon?: IconName
  /** Position on the flow map, in a 1000 x 560 coordinate space. */
  at: [number, number]
}

/** A field value: plain text, or a reference to another record by its record id. */
export type Value = string | { ref: string }

export type Op =
  | { op: 'create'; rec: string; entity: string; values: Record<string, Value> }
  | { op: 'update'; rec: string; values: Record<string, Value> }

export interface Step {
  id: string
  from: string
  to: string
  /** Short label shown on the moving packet and in the step list. */
  label: string
  /** One or two plain-English sentences for a non-technical audience. */
  narration: string
  /** How the data moves. Human steps are a person using a screen. */
  via: 'human' | 'api' | 'event' | 'batch' | 'internal'
  ops: Op[]
  /** Concepts the message carries when it changes no records, such as an event. */
  carries?: string[]
}

/** A field-level source-to-target mapping: where a target field's value comes from. */
export interface Mapping {
  id: string
  source: { entity: string; field: string }
  target: { entity: string; field: string }
  /** How the value is transformed, in plain words or a short expression. Empty means copied as is. */
  rule?: string
  /** The step that performs this mapping, if any. */
  stepId?: string
}

export interface Scenario {
  id: string
  name: string
  summary: string
  participants: Participant[]
  concepts: Concept[]
  entities: Entity[]
  steps: Step[]
  mappings: Mapping[]
}
