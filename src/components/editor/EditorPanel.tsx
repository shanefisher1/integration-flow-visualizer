import { useState } from 'react'
import type { Scenario } from '../../model/types'
import { StepsEditor } from './StepsEditor'
import { ConceptsEditor, MappingsEditor, ScenarioEditor, SchemaEditor, SystemsEditor } from './ModelEditors'

export type EditorTab = 'steps' | 'systems' | 'schemas' | 'mappings' | 'concepts' | 'scenario'
const TABS: [EditorTab, string][] = [
  ['steps', 'Flow steps'], ['systems', 'Systems & people'], ['schemas', 'Schemas'],
  ['mappings', 'Mappings'], ['concepts', 'Concepts & icons'], ['scenario', 'Scenario'],
]

/** The side panel for editing the scenario. Every change shows in the panes straight away. */
export function EditorPanel(p: {
  scenario: Scenario
  edit: (fn: (s: Scenario) => Scenario, mergeKey?: string) => void
  replace: (s: Scenario) => void
  resetToSample: () => void
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean
  onClose: () => void
  onOpenImport: (tab: 'sequence' | 'erd', into?: string) => void
  currentStep: number
  onSelectStep: (i: number) => void
  schemaSystem: string
  onSchemaSystem: (id: string) => void
}) {
  const [tab, setTab] = useState<EditorTab>('steps')
  const [mapFilter, setMapFilter] = useState('all')

  return (
    <aside className="editor no-export" aria-label="Edit scenario">
      <header className="editor-head">
        <h2>Edit</h2>
        <div className="btn-row tight">
          <button type="button" className="btn small" onClick={p.undo} disabled={!p.canUndo} title="Undo (Ctrl or Cmd + Z)">Undo</button>
          <button type="button" className="btn small" onClick={p.redo} disabled={!p.canRedo} title="Redo (Ctrl or Cmd + Shift + Z)">Redo</button>
          <button type="button" className="btn small" onClick={p.onClose}>Done</button>
        </div>
      </header>
      <div className="editor-tabs" role="tablist" aria-label="What to edit">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className="tab" onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="editor-body">
        {tab === 'steps' && (
          <StepsEditor scenario={p.scenario} edit={p.edit} current={p.currentStep} onSelect={p.onSelectStep} onOpenImport={() => p.onOpenImport('sequence')}
            onShowMappings={(id) => { setMapFilter(id); setTab('mappings') }} />
        )}
        {tab === 'systems' && <SystemsEditor scenario={p.scenario} edit={p.edit} />}
        {tab === 'schemas' && <SchemaEditor scenario={p.scenario} edit={p.edit} systemId={p.schemaSystem} onSystem={p.onSchemaSystem}
          onOpenImport={(into) => p.onOpenImport('erd', into)} />}
        {tab === 'mappings' && <MappingsEditor scenario={p.scenario} edit={p.edit} stepFilter={mapFilter} onStepFilter={setMapFilter} />}
        {tab === 'concepts' && <ConceptsEditor scenario={p.scenario} edit={p.edit} />}
        {tab === 'scenario' && <ScenarioEditor scenario={p.scenario} edit={p.edit} replace={p.replace} resetToSample={p.resetToSample} />}
      </div>
    </aside>
  )
}
