import { describe, expect, it } from 'vitest'
import { leadConversion as s } from '../model/leadConversion'
import type { Scenario } from '../model/types'
import { DICTIONARY_COLUMNS, dictionaryRows, erdDbml, erdMermaid, erdSql, mappingsXlsx, toCsv } from '../export/documents'
import { validate } from '../engine/timeline'
import { applyErd, defaultChoices, detectErdFormat, normalizeType, parseErd, planErd, xlsxToText } from './erd'

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Systems and concepts of the sample, with no schemas and no flow. */
const empty: Scenario = { ...s, entities: [], steps: [], mappings: [] }

/** Each entity as "System.Entity" with its fields' normalized name, key and target. */
function shape(x: Scenario) {
  const label = (id?: string) => {
    const e = x.entities.find((y) => y.id === id)
    return e ? `${e.systemId}.${norm(e.name)}` : ''
  }
  return x.entities.map((e) => ({
    entity: `${e.systemId}.${norm(e.name)}`,
    concept: e.conceptId,
    fields: e.fields.map((f) => `${norm(f.name)}:${f.key ?? ''}:${label(f.ref)}`).sort(),
  })).sort((a, b) => a.entity.localeCompare(b.entity))
}

function roundTrip(text: string) {
  const d = parseErd(text)
  const plan = planErd(empty, d)
  const { scenario, summary } = applyErd(empty, d, defaultChoices(plan))
  return { d, plan, scenario, summary }
}

describe('ERD import', () => {
  for (const [name, fn] of [['DBML', erdDbml], ['SQL', erdSql], ['Mermaid', erdMermaid]] as const) {
    it(`rebuilds the sample's schemas from our ${name} export`, () => {
      const { d, plan, scenario, summary } = roundTrip(fn(s))
      expect(d.warnings).toEqual([])
      expect(plan.groups.every((g) => g.match)).toBe(true)
      expect(summary.newSystems).toEqual([])
      expect(summary.unresolved).toEqual([])
      expect(shape(scenario)).toEqual(shape(s))
      expect(validate(scenario)).toEqual([])
    })
  }

  it('rebuilds the schemas from our data dictionary as CSV and as Excel', () => {
    const csv = toCsv(DICTIONARY_COLUMNS, dictionaryRows(s))
    expect(detectErdFormat(csv)).toBe('dictionary')
    expect(shape(roundTrip(csv).scenario)).toEqual(shape(s))
    const tsv = xlsxToText(mappingsXlsx(s))
    expect(tsv.split('\n')[0]).toBe(DICTIONARY_COLUMNS.join('\t'))
    expect(shape(roundTrip(tsv).scenario)).toEqual(shape(s))
  })

  it('merges into matching entities without duplicating them', () => {
    const d = parseErd(erdDbml(s))
    const { scenario, summary } = applyErd(s, d, defaultChoices(planErd(s, d)))
    expect(summary.added).toEqual([])
    expect(summary.fieldsAdded).toBe(0)
    expect(scenario.entities.map((e) => e.id)).toEqual(s.entities.map((e) => e.id))
    expect(shape(scenario)).toEqual(shape(s))
    expect(scenario.steps).toBe(s.steps)
  })

  it('reads a pg_dump style script with ALTER TABLE keys into a new system', () => {
    const sql = `
SET statement_timeout = 0;
CREATE TABLE billing.customer_accounts (
    id bigint NOT NULL,
    name character varying(255) NOT NULL,
    billing_email text,
    crm_account_id varchar(18), -- id of CRM Account
    created_at timestamp without time zone DEFAULT now()
);
CREATE TABLE billing.invoices (
    id bigint NOT NULL,
    account_id bigint NOT NULL,
    total numeric(18,2),
    due_on date,
    paid boolean DEFAULT false
);
CREATE INDEX invoices_account_idx ON billing.invoices USING btree (account_id);
ALTER TABLE ONLY billing.customer_accounts ADD CONSTRAINT customer_accounts_pkey PRIMARY KEY (id);
ALTER TABLE ONLY billing.invoices ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);
ALTER TABLE ONLY billing.invoices
    ADD CONSTRAINT invoices_account_fk FOREIGN KEY (account_id) REFERENCES billing.customer_accounts(id);
`
    const d = parseErd(sql)
    expect(d.format).toBe('sql')
    const plan = planErd(s, d)
    expect(plan.groups).toHaveLength(1)
    expect(plan.groups[0].match).toBeUndefined()
    // "customer_accounts" ends in "accounts": a Company. "invoices" is nothing known.
    expect(plan.tables.map((t) => t.conceptGuess)).toEqual(['company', ''])
    const choices = defaultChoices(plan)
    expect(choices.systems.billing.name).toBe('Billing')
    const { scenario, summary } = applyErd(s, d, choices)
    expect(summary.newSystems).toEqual(['Billing'])
    expect(summary.links).toBe(2)
    expect(summary.crossLinks).toBe(1)
    const acct = scenario.entities.find((e) => e.name === 'customer_accounts')!
    const inv = scenario.entities.find((e) => e.name === 'invoices')!
    expect(acct.fields.map((f) => [f.name, f.type, f.key ?? ''])).toEqual([
      ['id', 'number', 'pk'], ['name', 'string', ''], ['billing_email', 'email', ''],
      ['crm_account_id', 'string', 'xref'], ['created_at', 'datetime', ''],
    ])
    expect(acct.fields[3].ref).toBe('crm.Account')
    expect(inv.fields.find((f) => f.name === 'account_id')).toMatchObject({ key: 'fk', ref: acct.id })
    expect(inv.fields.find((f) => f.name === 'total')?.type).toBe('currency')
    expect(inv.pos[0]).toBeGreaterThan(acct.pos[0])
    expect(d.warnings.join(' ')).toMatch(/1 other statement /)
    expect(validate(scenario)).toEqual([])
  })

  it('reads MySQL backticks, SQL Server brackets and inline references', () => {
    const sql = 'CREATE TABLE `orders` (\n `id` int unsigned NOT NULL AUTO_INCREMENT,\n `customer_id` int NOT NULL,\n `amount` decimal(10,2),\n PRIMARY KEY (`id`),\n KEY `idx` (`customer_id`),\n CONSTRAINT `fk1` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`)\n) ENGINE=InnoDB;\n'
      + 'CREATE TABLE [dbo].[customers] ([id] INT IDENTITY(1,1) PRIMARY KEY, [Email Address] NVARCHAR(MAX), [is_active] BIT);\n'
      + 'CREATE TABLE notes (id serial primary key, order_id int references orders(id), body text);'
    const d = parseErd(sql)
    expect(d.tables.map((t) => [t.schema, t.name])).toEqual([[undefined, 'orders'], [undefined, 'customers'], [undefined, 'notes']])
    const { scenario, summary } = applyErd(empty, d, { systems: { '': { target: 'erp', name: '' } }, concepts: {}, removeMissing: false })
    expect(summary.links).toBe(2)
    const cust = scenario.entities.find((e) => e.name === 'customers')!
    expect(cust.systemId).toBe('erp')
    expect(cust.fields.map((f) => [f.name, f.type, f.key ?? ''])).toEqual([['id', 'number', 'pk'], ['Email Address', 'email', ''], ['is_active', 'boolean', '']])
    expect(scenario.entities.find((e) => e.name === 'orders')!.fields[1]).toMatchObject({ key: 'fk', ref: cust.id })
  })

  it('splits SQL Server batches on GO and on a new CREATE without a semicolon', () => {
    const d = parseErd('CREATE TABLE a (id INT PRIMARY KEY)\nGO\nCREATE TABLE b (\n  id INT,\n  a_id INT,\n  CONSTRAINT f FOREIGN KEY (a_id) REFERENCES a (id)\n)\n\nCREATE TABLE c (id int)\nGO\n')
    expect(d.tables.map((t) => `${t.name}:${t.fields.length}`)).toEqual(['a:1', 'b:2', 'c:1'])
    expect(d.tables[1].fields[1].ref).toMatchObject({ table: 'a', field: 'id' })
  })

  it('reads hand-written DBML and Mermaid', () => {
    const dbml = `Project crm { database_type: 'PostgreSQL' }
Enum status { open closed }
Table users as U {
  id integer [primary key]
  email varchar [unique, not null]
  indexes {
    email [unique]
  }
}
Table posts {
  id integer [pk]
  user_id integer [ref: > U.id]
  status status
}
Ref: posts.id - users.id`
    const d = parseErd(dbml)
    expect(d.format).toBe('dbml')
    expect(d.warnings).toEqual([])
    expect(d.tables.map((t) => t.name)).toEqual(['users', 'posts'])
    expect(d.tables[1].fields[1].ref).toMatchObject({ table: 'users', field: 'id' })

    const mm = `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
  CUSTOMER { string name PK }
  ORDER { int orderNumber PK
    string customerName FK }`
    // Mermaid allows attributes on the brace line only in blocks; split them for this reader.
    const md = parseErd(mm.replace('{ string name PK }', '{\n string name PK\n }').replace('{ int orderNumber PK', '{\n int orderNumber PK').replace('FK }', 'FK\n }'))
    expect(md.format).toBe('mermaid')
    expect(md.tables.find((t) => t.name === 'ORDER')!.fields[1].ref).toMatchObject({ table: 'CUSTOMER' })
    expect(md.warnings.join(' ')).toMatch(/contains/)
  })

  it('removes missing fields only when asked', () => {
    const d = parseErd('CREATE TABLE crm."Account" ("Id" text PRIMARY KEY, "Name" text);')
    const plan = planErd(s, d)
    const keep = applyErd(s, d, defaultChoices(plan)).scenario.entities.find((e) => e.id === 'crm.Account')!
    expect(keep.fields.length).toBe(s.entities.find((e) => e.id === 'crm.Account')!.fields.length)
    const { scenario, summary } = applyErd(s, d, { ...defaultChoices(plan), removeMissing: true })
    expect(scenario.entities.find((e) => e.id === 'crm.Account')!.fields.map((f) => f.name)).toEqual(['Id', 'Name'])
    expect(summary.fieldsRemoved).toBeGreaterThan(0)
    expect(validate(scenario)).toEqual([])
  })

  it('normalizes database types', () => {
    expect(normalizeType('character varying(80)', 'Contact Email')).toBe('email')
    expect(normalizeType('money', 'x')).toBe('currency')
    expect(normalizeType('DATETIME2(7)', 'x')).toBe('datetime')
    expect(normalizeType('tinyint(1)', 'x')).toBe('boolean')
    expect(normalizeType('decimal(9,6)', 'x')).toBe('number')
    expect(normalizeType('uuid', 'x')).toBe('string')
  })
})
