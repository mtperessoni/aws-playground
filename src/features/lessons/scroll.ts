function scrollParent(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if (overflowY === 'auto' || overflowY === 'scroll') return p
  }
  return null
}

/**
 * Brings `el` to the top of the panel's own scroll area, below the sticky bars. It scrolls that one
 * container only: `scrollIntoView` also moves every ancestor, which pushes the whole app shell up
 * when the panel sits in a clipped layout.
 */
export function scrollToElement(el: Element, behavior: ScrollBehavior): void {
  const box = scrollParent(el)
  if (!box) {
    // No scrolling ancestor (or no layout engine, as in unit tests): the browser decides.
    el.scrollIntoView({ block: 'start', behavior })
    return
  }
  const stuck = [...box.querySelectorAll<HTMLElement>('[data-sticky-bar]')].reduce(
    (sum, bar) => sum + bar.offsetHeight,
    0,
  )
  const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
  box.scrollTo({ top: Math.max(0, top - stuck), behavior })
}
