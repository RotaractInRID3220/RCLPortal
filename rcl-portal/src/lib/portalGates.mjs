// Council portal pages that stay hidden until a date set by the super admin (read from /api/public/event-info).
// An unset date keeps the page hidden.
const AFTER_REGISTRATION = { date: 'registrationCloseAt', when: 'after registration closes' }
const AFTER_EVENT_START = { date: 'eventStartAt', when: 'when the first event day starts' }

export const PORTAL_GATES = {
  '/portal/dashboard/club-registrations': AFTER_REGISTRATION,
  '/portal/dashboard/replacements': AFTER_REGISTRATION,
  '/portal/dashboard/swaps': AFTER_REGISTRATION,
  '/portal/dashboard/track-events': AFTER_EVENT_START,
  '/portal/dashboard/bracket': AFTER_EVENT_START,
  '/portal/dashboard/leaderboard': AFTER_EVENT_START,
}

export function gateFor(pathname) {
  const key = Object.keys(PORTAL_GATES).find((p) => pathname === p || pathname?.startsWith(`${p}/`))
  return key ? PORTAL_GATES[key] : null
}

/** `info` is the event-info payload, or null while it loads (gated pages stay hidden meanwhile). */
export function isPageOpen(pathname, info, now = Date.now()) {
  const gate = gateFor(pathname)
  if (!gate) return true
  const at = Date.parse(info?.[gate.date] ?? '')
  return Number.isFinite(at) && now >= at
}
