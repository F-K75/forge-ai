/**
 * Test-only gallery: every core A2UI component sample rendered with the real
 * registry, served by the Vite dev server at /tests/a11y/gallery.html and
 * scanned by tests/a11y.spec.ts. Not part of the production build.
 * ?theme=dark|light|high-contrast, ?only=Name,Name to render a subset,
 * ?confirm=1 to also mount the shell's confirm dialog (opened by a button).
 */
import React, { useState, type ReactNode } from 'react'
import ReactDOM from 'react-dom/client'
import type { A2UIComponent, JsonObject } from '../../src/os/contracts'
import { setAt } from '../../src/os/genui/binding'
import { createRenderContext } from '../../src/os/genui/renderContext'
import { resolveComponent } from '../../src/os/genui/registry'
import { CORE_SAMPLES, type ComponentSample } from '../../src/os/genui/registry/samples'
import { applyTheme } from '../../src/lib/theme'
import { ConfirmDialogHost, requestConfirm } from '../../src/os/shell/ConfirmDialog'
import '../../src/index.css'

const params = new URLSearchParams(location.search)
const theme = params.get('theme')
applyTheme(theme === 'light' || theme === 'high-contrast' ? theme : 'dark')
const only = params.get('only')?.split(',').filter(Boolean)

function Sample({ name, sample }: { name: string; sample: ComponentSample }) {
  const [model, setModel] = useState<JsonObject>(sample.dataModel ?? {})
  const byId = Object.fromEntries(sample.components.map((c) => [c.id, c]))
  const renderNode = (id: string, scope: string | null, key: string): ReactNode => {
    const node = byId[id] as A2UIComponent | undefined
    const entry = node ? resolveComponent(node.component) : null
    if (!node || !entry || entry.kind !== 'core') return null
    const ctx = createRenderContext({
      surfaceId: `gallery-${name}`,
      dataModel: model,
      scope,
      renderChild: renderNode,
      dispatch: () => {},
      write: (pointer, value) => setModel((m) => setAt(m, pointer, value)),
    })
    return <entry.Component key={key} node={node} ctx={ctx} />
  }
  return (
    <section aria-labelledby={`h-${name}`} data-sample={name} className="rounded-lg border border-hairline p-4">
      <h2 id={`h-${name}`} className="mb-3 text-sm font-semibold text-ink">
        {name}
      </h2>
      {renderNode('root', null, 'root')}
    </section>
  )
}

function Gallery() {
  const names = Object.keys(CORE_SAMPLES).filter((n) => !only || only.includes(n))
  return (
    <main className="min-h-screen bg-base p-6 text-ink">
      <h1 className="mb-4 text-lg font-semibold">A2UI components</h1>
      <div className="grid gap-4 md:grid-cols-2">
        {names.map((n) => (
          <Sample key={n} name={n} sample={CORE_SAMPLES[n]} />
        ))}
      </div>
      {params.get('confirm') ? (
        <>
          <button
            type="button"
            className="mt-4 rounded border border-hairline px-3 py-1"
            onClick={() =>
              void requestConfirm({ surfaceId: 's', componentId: 'c', actionName: 'files.delete', label: null, riskLevel: 'high', context: {} })
            }
          >
            Open confirm
          </button>
          <ConfirmDialogHost />
        </>
      ) : null}
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Gallery />
  </React.StrictMode>,
)
