export function findHitTarget(targets, x, y) {
  let closest = null
  let distance = Infinity
  for (const target of targets) {
    const dx = Math.abs(target.x - x)
    const dy = Math.abs(target.y - y)
    if (dx > 14 || dy > 12) continue
    const candidate = dx * dx + dy * dy
    if (candidate < distance) {
      closest = target
      distance = candidate
    }
  }
  return closest?.id || ''
}

export function selectAtEvent(event, container, targets, onSelect) {
  const svg = container?.querySelector('svg')
  if (!svg || !onSelect) return
  const point = svg.createSVGPoint()
  point.x = event.clientX
  point.y = event.clientY
  const matrix = svg.getScreenCTM()
  if (!matrix) return
  const local = point.matrixTransform(matrix.inverse())
  const groupId = event.target.closest?.('[data-notation-id]')?.getAttribute('data-notation-id')
  if (groupId) {
    const groupTargets = targets.filter((target) => target.groupId === groupId)
    if (groupTargets.length) {
      groupTargets.sort((a, b) => Math.abs(a.y - local.y) - Math.abs(b.y - local.y))
      onSelect(groupTargets[0].id)
      return
    }
  }
  onSelect(findHitTarget(targets, local.x, local.y))
}

export function showSelection(container, targets, selectedId) {
  const svg = container?.querySelector('svg')
  if (!svg) return
  svg.querySelector('[data-selection-highlight]')?.remove()
  const target = targets.find((item) => item.id === selectedId)
  if (!target) return
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  rect.setAttribute('data-selection-highlight', '')
  rect.setAttribute('x', String(target.x - 11))
  rect.setAttribute('y', String(target.y - 10))
  rect.setAttribute('width', '22')
  rect.setAttribute('height', '20')
  rect.setAttribute('rx', '5')
  rect.setAttribute('fill', 'rgba(124, 92, 255, 0.18)')
  rect.setAttribute('stroke', '#7c5cff')
  rect.setAttribute('stroke-width', '1.6')
  rect.setAttribute('pointer-events', 'none')
  svg.appendChild(rect)
}

export function createRenderStage() {
  const stage = document.createElement('div')
  Object.assign(stage.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    visibility: 'hidden',
    pointerEvents: 'none',
  })
  document.body.appendChild(stage)
  return stage
}

export function commitRender(container, stage) {
  const { scrollLeft, scrollTop } = container
  container.replaceChildren(...stage.childNodes)
  container.scrollLeft = scrollLeft
  container.scrollTop = scrollTop
}
