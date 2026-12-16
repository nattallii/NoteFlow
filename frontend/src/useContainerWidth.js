import { useEffect, useState } from 'react'

export default function useContainerWidth(ref, enabled = true) {
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const element = ref.current
    if (!element || !enabled) return undefined

    const measure = () => {
      const style = window.getComputedStyle(element)
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      setWidth(Math.max(0, Math.floor(element.clientWidth - padding)))
    }

    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }

    const observer = new ResizeObserver((entries) => {
      setWidth(Math.max(0, Math.floor(entries[0].contentRect.width)))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, enabled])

  return width
}
