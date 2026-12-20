export default function renderClamp(THREE, label) {
  const css = `
html,body{margin:0;width:1600px;height:1000px;overflow:hidden}
body{position:relative;background:radial-gradient(ellipse at 74% 44%,#222833,transparent 58%),linear-gradient(160deg,#14161c,#0b0c10);color:#fff;font-family:Arial,sans-serif}
h1{position:absolute;left:128px;top:50%;transform:translateY(-50%);margin:0;font-size:96px;font-weight:700;line-height:1}
`
  const title = '<h1>3D Model<br>Viewer</h1>'
  const part = window.__h.parts.find(part => part.kind === 'mesh')
  part.obj.updateWorldMatrix(true, false)
  const geometry = part.obj.geometry.clone().applyMatrix4(part.obj.matrixWorld)
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  const diameter = bounds.getSize(new THREE.Vector3()).length()
  geometry.translate(...bounds.getCenter(new THREE.Vector3()).negate().toArray())
  geometry.scale(3 / diameter, 3 / diameter, 3 / diameter)
  geometry.computeBoundingSphere()

  const scene = new THREE.Scene()
  const model = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xa5bdce, roughness: 0.53, metalness: 0.19,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
  }))
  scene.add(model)
  const wireGeometry = new THREE.WireframeGeometry(geometry)
  const wire = new THREE.LineSegments(wireGeometry, new THREE.LineBasicMaterial({
    color: 0x285e9a, opacity: 0.4, transparent: true, depthWrite: false, toneMapped: false
  }))
  wire.renderOrder = 1
  scene.add(wire)
  scene.add(new THREE.HemisphereLight(0xe4f6ff, 0x5c6980, 2.4))
  for (const [color, power, pos] of [
    [0xf4fbff, 2.65, [-3, 5, 5]], [0xa1d3fc, 1.65, [4, 3, -3]]
  ]) {
    const lamp = new THREE.DirectionalLight(color, power)
    lamp.position.set(...pos)
    scene.add(lamp)
  }

  const width = 895, height = 720, left = 643, top = 108
  const camera = new THREE.OrthographicCamera(-1.60, 1.60, 1.60 * height / width, -1.60 * height / width, 0.1, 30)
  camera.position.set(-4.3, 3.65, 6)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const render = new THREE.WebGLRenderer({alpha: true, antialias: true, preserveDrawingBuffer: true})
  render.toneMapping = THREE.ACESFilmicToneMapping
  render.setSize(width, height)
  render.render(scene, camera)

  const ray = new THREE.Raycaster()
  let anchor
  for (const x of [0.41, 0.34, 0.27, 0.2]) {
    ray.setFromCamera(new THREE.Vector2(x, -0.02), camera)
    const hit = ray.intersectObject(model)[0]
    if (hit) {
      const p = hit.point.project(camera)
      anchor = [left + width * (p.x + 1) / 2, top + height * (1 - p.y) / 2]
      break
    }
  }
  if (!anchor) throw new Error('Callout must touch a visible triangle')
  const [x, y] = anchor
  const page = document.implementation.createHTMLDocument('Catalog cover')
  page.body.innerHTML = `<style>${css}
    body{background:radial-gradient(ellipse at 74% 44%,#233447,transparent 58%),linear-gradient(160deg,#14161c,#0b0c10)}
    .shadow{position:absolute;left:705px;top:633px;width:760px;height:176px;background:radial-gradient(ellipse,#050609aa,transparent 71%)}
    canvas{position:absolute;left:${left}px;top:${top}px}
    svg{position:absolute;inset:0}
    .result{font:bold 51px Arial,sans-serif;fill:#9eead8;letter-spacing:-.3px}
    </style>${title}<div class="shadow"></div>
    <svg width="1600" height="1000" role="img" aria-label="${label}">
      <path d="M${x},${y} L${x},729 L1118,729" fill="none" stroke="#7edacb" stroke-width="4" stroke-linejoin="round"/>
      <circle cx="${x}" cy="${y}" r="8" fill="#9eead8" stroke="#19262c" stroke-width="3"/>
      <path d="M1072,773 l11,12 22,-26" fill="none" stroke="#9eead8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="1120" y="790" class="result">${label}</text>
    </svg>`
  // Detach the viewer's live document before composition. The only canvas is this render.
  document.head.replaceChildren()
  document.body.replaceChildren(...page.body.childNodes)
  document.body.insertBefore(render.domElement, document.querySelector('svg'))
  if (document.querySelectorAll('canvas').length !== 1) throw new Error('Exactly one motif is required')
  return {wireSegments: wireGeometry.attributes.position.count / 2, projectedAnchor: anchor}
}
