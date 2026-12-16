// Entry point of the playable demo page (demo.html): the recorded run, played on load.
import { createRoot } from 'react-dom/client'
import '../i18n/index.ts'
import { DemoApp } from './DemoApp.tsx'
import { assertFixture } from './fixture.ts'
import fixture from './fixture.json'
import { PACE } from './pace.ts'

const root = document.getElementById('root')
if (root === null) throw new Error('missing #root element')
createRoot(root).render(<DemoApp fixture={assertFixture(fixture)} pace={PACE} autoplay />)
