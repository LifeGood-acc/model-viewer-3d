// The scene of the catalog cover (dev/make-cover.mjs, docs/COVER.md): the generated table scene (dev/make_samples.py, parts.glb) on the
// dark theme with the Studio look "studio_dark", grid and axes off, the floor part hidden, the ball selected, zoomed in six wheel steps.
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export default {
  async file(dir) {
    execFileSync('python3', [join(here, 'make_samples.py'), '--out', join(dir, 'samples')], { stdio: 'ignore', env: { ...process.env, MAKE_SAMPLES_NO_NPX: '1' } })
    return join(dir, 'samples', 'parts.glb')
  },
  theme: 'dark',
  ready: `document.documentElement.dataset.state === 'ok'`,
  async steps(b, sleep) {
    await b.ev(`document.getElementById('b-studio').click()`); await sleep(300)
    await b.ev(`document.querySelector('#st-tiles [data-preset="studio_dark"]').click()`); await b.ev('document.body.click()'); await sleep(500)
    await b.ev(`document.getElementById('b-grid').click()`); await b.ev(`document.getElementById('b-axes').click()`)
    await b.ev(`(() => { const c = document.querySelector('.part[data-i="0"] input[type=checkbox]'); c.click() })()`)
    await b.ev(`document.querySelector('.part[data-i="4"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`)
    const r = await b.ev(`(() => { const c = window.__h.renderer.domElement.getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2] })()`)
    for (let i = 0; i < 6; i++) { await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r[0], y: r[1], deltaX: 0, deltaY: -120 }); await sleep(60) }
    await sleep(800)
  },
  frame: {
    icon: 'assets/icon.png',
    name: '3D Model Viewer',
    tag: 'View GLB, PLY, OBJ, STL and 3MF with studio lighting, measuring and sections',
    a1: 'rgba(70,110,255,.5)',
    a2: 'rgba(150,80,255,.35)'
  }
}
