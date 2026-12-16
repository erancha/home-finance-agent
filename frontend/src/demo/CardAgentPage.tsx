/**
 * A card agent's statements page as the demo draws it: the agent's only screen, a file picker,
 * an upload button and the statements the agent holds. It stands for the agent's own page, which
 * lives in the agent's own repository; nothing of a card provider's design is drawn.
 */
import { useState } from 'react'
import { DEMO_TEXT } from './strings.ts'

const TEXT = DEMO_TEXT.agentPage

export function CardAgentPage({
  agent,
  fileName,
  rows,
  loaded,
  read,
  onLoaded,
}: {
  agent: string
  fileName: string
  /** How many charges the statement holds, listed once it is loaded. */
  rows: number
  loaded: boolean
  /** Waits for the agent to read the statement, on the demo clock. */
  read: () => Promise<void>
  onLoaded: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)

  async function upload() {
    setReading(true)
    try {
      await read()
      onLoaded()
    } finally {
      setReading(false)
      setFile(null)
    }
  }

  return (
    <section className="agent-page" aria-label={TEXT.title(agent)}>
      <h2>{TEXT.title(agent)}</h2>
      <p className="muted">{TEXT.lead}</p>
      <label className="agent-page-file">
        {TEXT.file}
        <input
          type="file"
          accept="application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <button type="button" disabled={file === null || reading} onClick={() => void upload()}>
        {TEXT.upload}
      </button>
      {reading && <p className="muted">{TEXT.reading}</p>}
      <h3>{TEXT.loaded}</h3>
      {loaded ? (
        <ul className="agent-page-list">
          <li>
            <bdi>{fileName}</bdi> · {TEXT.rows(rows)}
          </li>
        </ul>
      ) : (
        <p className="muted">{TEXT.none}</p>
      )}
    </section>
  )
}
