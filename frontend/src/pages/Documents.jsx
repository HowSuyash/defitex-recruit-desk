import { useState } from 'react'
import { api } from '../api'
import useApi from '../useApi'

export default function Documents({ user, dataVersion, onChanged }) {
  const { data, error } = useApi('/assistant/documents/', null, dataVersion)
  const [file, setFile] = useState(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [openDoc, setOpenDoc] = useState(null)
  const chunks = useApi(openDoc ? `/assistant/documents/${openDoc}/chunks/` : null, null, openDoc)
  const canUpload = user.role !== 'viewer'

  async function upload(e) {
    e.preventDefault()
    setBusy(true)
    setUploadError('')
    const form = new FormData()
    form.append('file', file)
    form.append('title', title)
    try {
      await api('/assistant/documents/', { method: 'POST', form })
      setFile(null)
      setTitle('')
      e.target.reset()
      onChanged()
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(doc) {
    if (!window.confirm(`Delete "${doc.title}"? The assistant will no longer use it.`)) return
    try {
      await api(`/assistant/documents/${doc.id}/`, { method: 'DELETE' })
      if (openDoc === doc.id) setOpenDoc(null)
      onChanged()
    } catch (err) {
      setUploadError(err.message)
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Documents</h1>
          <p className="muted">
            Policies the assistant can search. It splits each file into sections and cites the exact section it used.
          </p>
        </div>
      </header>

      {canUpload && (
        <form className="inline-form" onSubmit={upload}>
          <input type="file" accept=".pdf,.docx,.md,.txt" onChange={(e) => setFile(e.target.files[0] ?? null)} required />
          <input placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className="primary" disabled={!file || busy}>
            {busy ? 'Uploading…' : 'Upload'}
          </button>
          <span className="muted small">PDF, Word (.docx), Markdown or text, up to 5 MB.</span>
        </form>
      )}
      {(error || uploadError) && <p className="error banner">{error || uploadError}</p>}

      <div className="docs">
        <ul className="doc-list">
          {(data ?? []).map((d) => (
            <li key={d.id} className={openDoc === d.id ? 'active' : ''}>
              <button className="link" onClick={() => setOpenDoc(d.id)}>
                <strong>{d.title}</strong>
              </button>
              <span className="muted small">
                {d.filename} · {d.chunk_count} sections · by {d.uploaded_by ?? 'unknown'}
              </span>
              {user.role === 'admin' && (
                <button className="link danger small" onClick={() => remove(d)}>
                  Delete
                </button>
              )}
            </li>
          ))}
          {data?.length === 0 && <li className="muted">No documents yet.</li>}
        </ul>

        <div className="doc-view">
          {!openDoc && <p className="muted">Pick a document to see how it was split for search.</p>}
          {openDoc &&
            (chunks.data ?? []).map((c) => (
              <section key={c.index} className="chunk">
                <span className="chunk-id">
                  doc:{openDoc}:{c.index}
                </span>
                {c.heading && <h4>{c.heading}</h4>}
                <p>{c.text}</p>
              </section>
            ))}
        </div>
      </div>
    </>
  )
}
