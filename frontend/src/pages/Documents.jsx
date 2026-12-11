import { useState } from 'react'
import { api } from '../api'
import { useFeedback } from '../components/feedbackContext'
import Icon from '../components/Icon'
import { EmptyState, ErrorBanner, Loading, PageHeader, Skeleton } from '../components/ui'
import { formatDate } from '../format'
import useApi from '../useApi'

const EXT_LABEL = { pdf: 'PDF', docx: 'DOCX', md: 'MD', txt: 'TXT' }

export default function Documents({ user, dataVersion, onChanged }) {
  const { data, error, loading, reload } = useApi('/assistant/documents/', null, dataVersion)
  const { toast, confirm } = useFeedback()
  const [file, setFile] = useState(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [openDoc, setOpenDoc] = useState(null)
  const [query, setQuery] = useState('')
  const chunks = useApi(openDoc ? `/assistant/documents/${openDoc}/chunks/` : null, null, openDoc)
  const canUpload = user.role !== 'viewer'
  const current = (data ?? []).find((d) => d.id === openDoc)

  async function upload(e) {
    e.preventDefault()
    setBusy(true)
    setUploadError('')
    const form = new FormData()
    form.append('file', file)
    form.append('title', title)
    try {
      const doc = await api('/assistant/documents/', { method: 'POST', form })
      setFile(null)
      setTitle('')
      e.target.reset()
      onChanged()
      toast(`The assistant can now search “${doc.title}”.`, { title: 'Document added' })
      if (doc.id) setOpenDoc(doc.id)
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(doc) {
    const ok = await confirm({
      title: `Delete “${doc.title}”?`,
      message: 'The assistant will no longer search or cite it. This cannot be undone.',
      confirmLabel: 'Delete document',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await api(`/assistant/documents/${doc.id}/`, { method: 'DELETE' })
      if (openDoc === doc.id) setOpenDoc(null)
      onChanged()
      toast(`“${doc.title}” was deleted.`, { title: 'Deleted' })
    } catch (err) {
      toast(err.message, { tone: 'error', title: 'Could not delete' })
    }
  }

  const q = query.trim().toLowerCase()
  const sections = (chunks.data ?? []).filter((c) => !q || `${c.heading ?? ''} ${c.text}`.toLowerCase().includes(q))

  return (
    <>
      <PageHeader
        title="Policy documents"
        subtitle="Policies the assistant can search. Each file is split into sections, and answers cite the exact section they used."
      />

      {canUpload && (
        <form className="doc-upload" onSubmit={upload}>
          <label className="doc-file">
            <Icon name="upload" size={16} />
            <span className="truncate">{file ? file.name : 'Choose a file'}</span>
            <input type="file" accept=".pdf,.docx,.md,.txt" className="sr-only" onChange={(e) => setFile(e.target.files[0] ?? null)} required />
          </label>
          <input placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Document title" />
          <button className="primary" disabled={!file || busy}>
            {busy ? <Icon name="loader" size={14} className="spin" /> : <Icon name="plus" size={14} />}
            {busy ? 'Uploading…' : 'Add document'}
          </button>
          <span className="hint">PDF, Word (.docx), Markdown or text, up to 5 MB.</span>
        </form>
      )}
      <ErrorBanner error={error || uploadError} onRetry={error ? reload : undefined} />

      <div className="docs">
        <aside className="doc-list">
          <div className="dl-head">
            Library <span className="muted">{data?.length ?? 0}</span>
          </div>
          {loading && !data && (
            <div className="pad">
              <Loading rows={3} />
            </div>
          )}
          {data?.length === 0 && (
            <EmptyState icon="docs" title="No documents yet" compact>
              {canUpload ? 'Add a policy above so the assistant can cite it.' : 'An admin or recruiter can add policies.'}
            </EmptyState>
          )}
          <ul>
            {(data ?? []).map((d) => {
              const ext = d.filename?.split('.').pop()?.toLowerCase()
              return (
                <li key={d.id}>
                  <button className={`doc-item ${openDoc === d.id ? 'active' : ''}`} onClick={() => setOpenDoc(d.id)}>
                    <span className="doc-ext">{EXT_LABEL[ext] ?? 'DOC'}</span>
                    <span className="grow">
                      <strong className="truncate">{d.title}</strong>
                      <span className="doc-meta">
                        {d.chunk_count} sections · {d.uploaded_by ?? 'unknown'}
                        {d.created_at && ` · ${formatDate(d.created_at)}`}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </aside>

        <section className="doc-view">
          {!openDoc ? (
            <EmptyState icon="file" title="Pick a document">
              See exactly how it was split into sections. The assistant cites these by their id.
            </EmptyState>
          ) : (
            <>
              <div className="dv-head">
                <div className="grow">
                  <h2>{current?.title ?? 'Document'}</h2>
                  <span className="xsmall muted">
                    {current?.filename} · {chunks.data?.length ?? '…'} sections
                  </span>
                </div>
                <div className="search dv-search">
                  <Icon name="search" size={14} />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in document" aria-label="Find in document" />
                </div>
                {user.role === 'admin' && current && (
                  <button className="danger sm" onClick={() => remove(current)}>
                    <Icon name="trash" size={13} /> Delete
                  </button>
                )}
              </div>
              <div className="dv-body">
                {chunks.loading && !chunks.data && (
                  <div className="stack">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} height={64} className="block" />
                    ))}
                  </div>
                )}
                <ErrorBanner error={chunks.error} />
                {chunks.data && sections.length === 0 && <p className="muted small">No section contains “{query}”.</p>}
                {sections.map((c) => (
                  <article key={c.index} className="chunk">
                    <div className="chunk-top">
                      <code className="chunk-id">
                        doc:{openDoc}:{c.index}
                      </code>
                      {c.heading && <h3>{c.heading}</h3>}
                    </div>
                    <p>{c.text}</p>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  )
}
