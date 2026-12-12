import { useMemo, useRef, useState } from 'react'
import type { Scenario } from '../model/types'
import {
  NEW_CONCEPT, NEW_SYSTEM, applyErd, defaultChoices, parseErd, planErd, sameName, xlsxToText,
  type ErdChoices, type ErdFormat, type ParsedErd,
} from '../import/erd'

const EXAMPLE = `-- Subscription billing, as a database script would describe it
CREATE TABLE billing.customer_accounts (
  id            bigint PRIMARY KEY,
  name          varchar(255) NOT NULL,
  billing_email varchar(255),
  crm_account_id varchar(18), -- id of CRM Account
  erp_customer_no varchar(20) -- id of ERP Customer
);

CREATE TABLE billing.subscriptions (
  id          bigint PRIMARY KEY,
  account_id  bigint NOT NULL REFERENCES billing.customer_accounts (id),
  plan        varchar(40),
  mrr         numeric(12,2),
  starts_on   date,
  auto_renew  boolean DEFAULT true
);

CREATE TABLE billing.invoices (
  id          bigint PRIMARY KEY,
  account_id  bigint NOT NULL,
  subscription_id bigint,
  total       numeric(12,2),
  due_on      date,
  FOREIGN KEY (account_id) REFERENCES billing.customer_accounts (id),
  FOREIGN KEY (subscription_id) REFERENCES billing.subscriptions (id)
);
`

const FORMAT_LABEL: Record<ErdFormat, string> = { dbml: 'DBML', sql: 'SQL', mermaid: 'Mermaid ERD', dictionary: 'Data dictionary' }

/**
 * Paste or open an ERD, check which system each table lands in and which concept it stands for,
 * then merge it into the schemas. Matching entities gain the new fields; others are added.
 */
export function ErdImport({ scenario, onClose, onImport, preferSystem }: {
  scenario: Scenario
  onClose: () => void
  onImport: (s: Scenario, message: string, focusSystem?: string) => void
  /** Where tables without a schema go by default, such as the system open in the schema editor. */
  preferSystem?: string
}) {
  const [text, setText] = useState('')
  const [fileNote, setFileNote] = useState('')
  const [sysOver, setSysOver] = useState<ErdChoices['systems']>({})
  const [conOver, setConOver] = useState<ErdChoices['concepts']>({})
  const [removeMissing, setRemoveMissing] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const parsed = useMemo((): { d?: ParsedErd; error?: string } => {
    if (!text.trim()) return {}
    try { return { d: parseErd(text) } } catch (e) { return { error: (e as Error).message } }
  }, [text])
  const plan = useMemo(() => (parsed.d ? planErd(scenario, parsed.d) : undefined), [parsed.d, scenario])

  const systems = scenario.participants.filter((p) => p.kind !== 'person')
  const base = plan ? defaultChoices(plan) : undefined
  if (base && preferSystem && base.systems[''] && systems.some((p) => p.id === preferSystem)) {
    base.systems[''] = { target: preferSystem, name: '' }
  }
  const choices: ErdChoices | undefined = base && {
    systems: { ...base.systems, ...sysOver },
    concepts: { ...base.concepts, ...conOver },
    removeMissing,
  }

  const setSource = (t: string, note = '') => { setText(t); setFileNote(note); setSysOver({}); setConOver({}) }

  const openFile = async (f: File) => {
    try {
      if (/\.xlsx$/i.test(f.name)) setSource(xlsxToText(new Uint8Array(await f.arrayBuffer())), `Read ${f.name} as a data dictionary.`)
      else setSource(await f.text())
    } catch (e) {
      setSource('', `Couldn't read ${f.name}: ${(e as Error).message}`)
    }
  }

  const run = () => {
    if (!parsed.d || !choices || !parsed.d.tables.length) return
    const { scenario: next, summary } = applyErd(scenario, parsed.d, choices)
    const touched = [...new Set(Object.values(choices.systems).map((c) =>
      c.target === NEW_SYSTEM ? c.name.trim() || 'Imported system' : scenario.participants.find((p) => p.id === c.target)?.name ?? ''))].filter(Boolean)
    const parts = [`Imported ${summary.tables} table${summary.tables === 1 ? '' : 's'} into ${touched.join(' and ')}`]
    if (summary.merged.length) parts.push(`updated ${summary.merged.length}${summary.fieldsAdded ? ` (${summary.fieldsAdded} new field${summary.fieldsAdded === 1 ? '' : 's'})` : ''}`)
    if (summary.added.length) parts.push(`added ${summary.added.length} new`)
    if (summary.links) parts.push(`${summary.links} link${summary.links === 1 ? '' : 's'}${summary.crossLinks ? `, ${summary.crossLinks} across systems` : ''}`)
    if (summary.fieldsRemoved) parts.push(`removed ${summary.fieldsRemoved} field${summary.fieldsRemoved === 1 ? '' : 's'}`)
    let msg = parts.join(', ') + '.'
    if (summary.unresolved.length) msg += ` Couldn't find what ${summary.unresolved.slice(0, 3).join(', ')}${summary.unresolved.length > 3 ? '…' : ''} point${summary.unresolved.length === 1 ? 's' : ''} to.`
    // Show the schema of the first system the tables went to.
    const first = choices.systems[plan!.groups[0].key]
    const focus = first.target !== NEW_SYSTEM ? first.target
      : next.participants.find((p) => !scenario.participants.some((x) => x.id === p.id))?.id
    onImport(next, `${msg} Undo reverts it.`, focus)
    setSource('')
  }

  const d = parsed.d
  const fieldCount = d?.tables.reduce((n, t) => n + t.fields.length, 0) ?? 0
  const linkCount = d?.tables.reduce((n, t) => n + t.fields.filter((f) => f.ref || f.refText).length, 0) ?? 0

  return (
    <>
      <p className="modal-sub">
        Paste DBML, SQL <code>CREATE TABLE</code> statements, a Mermaid erDiagram, or a data dictionary with Entity and Field
        columns. You can also open a file, including an Excel workbook. Tables merge into the schema of the system you pick.
      </p>

      <div className="import-grid">
        <div className="import-src">
          <textarea id="erd-text" className="code" value={text} spellCheck={false} aria-label="ERD source"
            placeholder={'CREATE TABLE crm.account (\n  id varchar(18) PRIMARY KEY,\n  name text\n);'}
            onChange={(e) => setSource(e.target.value)} />
          <div className="btn-row">
            <button type="button" className="btn small" onClick={() => file.current?.click()}>Open file</button>
            <button type="button" className="btn small ghost" onClick={() => setSource(EXAMPLE)}>Try an example</button>
            <input ref={file} id="erd-file" type="file" hidden accept=".dbml,.sql,.ddl,.md,.mmd,.mermaid,.csv,.tsv,.txt,.xlsx"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openFile(f) }} />
          </div>
          {fileNote && <p className="hint">{fileNote}</p>}
        </div>

        <div className="import-preview" aria-live="polite">
          {!text.trim() && <p className="hint">The preview appears here once you paste an ERD.</p>}
          {parsed.error && <p className="note warn">{parsed.error}</p>}
          {d && plan && choices && (
            <>
              <p className="import-stat">
                <b>{FORMAT_LABEL[d.format]}</b><br />
                {d.tables.length} table{d.tables.length === 1 ? '' : 's'}, {fieldCount} fields, {linkCount} link{linkCount === 1 ? '' : 's'}
              </p>
              {plan.groups.map((g) => {
                const c = choices.systems[g.key]
                const target = c.target === NEW_SYSTEM ? undefined : c.target
                return (
                  <div key={g.key} className="erd-group">
                    <div className="erd-sys">
                      <label htmlFor={`erd-sys-${g.key || 'none'}`}>
                        {g.label ? <>Tables of <b>{g.label}</b> go to</> : <>Tables go to</>}
                      </label>
                      <select id={`erd-sys-${g.key || 'none'}`} value={c.target}
                        onChange={(e) => setSysOver({ ...sysOver, [g.key]: { ...c, target: e.target.value } })}>
                        {systems.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        <option value={NEW_SYSTEM}>A new system</option>
                      </select>
                      {c.target === NEW_SYSTEM && (
                        <input id={`erd-name-${g.key || 'none'}`} aria-label="New system name" value={c.name}
                          onChange={(e) => setSysOver({ ...sysOver, [g.key]: { ...c, name: e.target.value } })} />
                      )}
                    </div>
                    <ul className="import-parts">
                      {plan.tables.filter((t) => t.group === g.key).map((t) => {
                        const hit = target ? scenario.entities.find((e) => e.systemId === target && sameName(e.name, t.name)) : undefined
                        const con = choices.concepts[t.index] ?? ''
                        return (
                          <li key={t.index}>
                            <span className="ip-name">
                              {t.name} <small className="muted">{t.fields} field{t.fields === 1 ? '' : 's'}</small>
                              {hit ? <span className="ip-tag ok" title="New fields are added; types and keys follow the ERD">Updates {hit.name}</span>
                                : <span className="ip-tag new">New</span>}
                            </span>
                            <select id={`erd-con-${t.index}`} aria-label={`Concept for ${t.name}`} value={con}
                              onChange={(e) => setConOver({ ...conOver, [t.index]: e.target.value })}>
                              <option value="">No concept</option>
                              {scenario.concepts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                              <option value={NEW_CONCEPT}>New concept</option>
                            </select>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
              {d.warnings.length > 0 && (
                <details className="import-warn">
                  <summary>{d.warnings.length} note{d.warnings.length > 1 ? 's' : ''}</summary>
                  <ul>{d.warnings.slice(0, 20).map((w, i) => <li key={i}>{w}</li>)}</ul>
                </details>
              )}
            </>
          )}
        </div>
      </div>

      <label className="check">
        <input type="checkbox" id="erd-remove" checked={removeMissing} onChange={(e) => setRemoveMissing(e.target.checked)} />
        Remove fields the ERD doesn't list from entities it updates (their mappings and record values go too)
      </label>

      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={!d?.tables.length} onClick={run}>
          Import{d?.tables.length ? ` ${d.tables.length} table${d.tables.length === 1 ? '' : 's'}` : ''}
        </button>
      </div>
    </>
  )
}
