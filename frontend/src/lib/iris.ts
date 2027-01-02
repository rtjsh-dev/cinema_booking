const root = document.documentElement

/** Changes the page in a circle around `element`, the way silent films began and ended. Resolves when the page has changed. */
export async function iris(way: 'opens' | 'closes', element: Element | null, change: () => void | Promise<void>) {
  if (!element || !('startViewTransition' in document)) return change()
  const { left, right, top, bottom } = element.getBoundingClientRect()
  root.style.setProperty('--iris', `${(left + right) / 2}px ${(top + bottom) / 2}px`)
  root.classList.add(`iris-${way}`)
  const transition = document.startViewTransition(change)
  // Without the effect, for example in a hidden tab, the page still changes.
  transition.ready.catch(() => undefined)
  transition.finished.catch(() => undefined).finally(() => root.classList.remove(`iris-${way}`))
  return transition.updateCallbackDone
}
