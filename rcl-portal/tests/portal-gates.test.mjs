import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPageOpen } from '../src/lib/portalGates.mjs'

const info = { registrationCloseAt: '2026-12-14T23:59:00+05:30', eventStartAt: '2027-01-09T08:00:00+05:30' }
const at = (s) => Date.parse(s)
const P = '/portal/dashboard'

test('registration-gated pages open when registration closes; event pages when the first day starts', () => {
  const during = at('2026-12-10T12:00:00+05:30'), between = at('2026-12-15T00:00:00+05:30'), eventDay = at('2027-01-09T08:00:00+05:30')
  for (const p of ['club-registrations', 'swaps', 'replacements', 'club-registrations/12']) {
    assert.equal(isPageOpen(`${P}/${p}`, info, during), false, p); assert.equal(isPageOpen(`${P}/${p}`, info, between), true, p)
  }
  for (const p of ['track-events', 'bracket', 'leaderboard', 'leaderboard/5']) {
    assert.equal(isPageOpen(`${P}/${p}`, info, between), false, p); assert.equal(isPageOpen(`${P}/${p}`, info, eventDay), true, p)
  }
})

test('other pages are always open; unset or not-yet-loaded dates keep gated pages hidden', () => {
  for (const p of [P, `${P}/registration`, `${P}/registration/3`, `${P}/players`, `${P}/payment`]) assert.equal(isPageOpen(p, null), true, p)
  assert.equal(isPageOpen(`${P}/swaps`, null), false)
  assert.equal(isPageOpen(`${P}/bracket`, { eventStartAt: null }), false)
})
