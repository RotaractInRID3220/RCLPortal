// Bib numbers: club short code + 3 digits (WEST001), numbered per club, one per player, for players registered in an event that needs a bib
// (events.bib_required: track and field events and the road race, not swimming). Assigned by an admin with one button
// ("assign missing numbers"); a number never changes and is never reused. When a player is
// replaced or swapped out of every bib event, their number is handed to the player who takes over.
import { query, tx } from '../db.mjs'

const fail = (status, code, message) => ({ ok: false, status, code, message })
const LOCK_KEY = 4_20_001                                   // advisory lock: one assignment/transfer at a time

/** "WEST001": the club's short code (letters of its members' RMIS IDs) + the club's running number. */
export const formatBib = (code, seq) => (code == null || seq == null ? null : `${code}${String(seq).padStart(3, '0')}`)

/** SQL: a club's short code = the most common letter prefix of its players' membership IDs. */
const CLUB_CODE_SQL = `(SELECT upper(regexp_replace(q.membership_id, '[0-9]+$', '')) FROM players q WHERE q.club_id = $1 AND q.membership_id IS NOT NULL
   GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1)`

/** Players with at least one registration in a bib event. */
const NEEDS_SQL = `EXISTS (SELECT 1 FROM registrations r JOIN events e USING (sport_id) WHERE r.member_id = p.member_id AND e.bib_required)`

export async function bibStatus(db = { query }) {
  const { rows: [r] } = await db.query(
    `SELECT (SELECT count(*)::int FROM bib_numbers) AS assigned,
            (SELECT count(*)::int FROM players p WHERE ${NEEDS_SQL} AND NOT EXISTS (SELECT 1 FROM bib_numbers b WHERE b.member_id = p.member_id)) AS missing,
            (SELECT count(*)::int FROM players p JOIN bib_numbers b USING (member_id) WHERE NOT ${NEEDS_SQL}) AS unused,
            (SELECT count(*)::int FROM events WHERE bib_required) AS bib_events`)
  return r
}

/** Give every player who needs a number and has none the next free number (never reusing old ones). Idempotent. */
export async function assignMissingBibs({ actor }) {
  return tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY])
    const { rows: need } = await c.query(
      `SELECT p.member_id, p.club_id, cl.club_name FROM players p LEFT JOIN clubs cl USING (club_id)
       WHERE ${NEEDS_SQL} AND NOT EXISTS (SELECT 1 FROM bib_numbers b WHERE b.member_id = p.member_id)
       ORDER BY cl.club_name, p.name, p.member_id`)
    if (!need.length) return { ok: true, assigned: 0, first: null, last: null }
    const { rows: [{ start }] } = await c.query('SELECT coalesce(max(bib_number), 0) AS start FROM bib_numbers')
    if (Number(start) + need.length > 9999) return fail(409, 'bib_range_exhausted', 'There are not enough bib numbers left (maximum 9999).')
    const codes = new Map(), next = new Map()
    for (const clubId of new Set(need.map((n) => n.club_id))) {
      const { rows: [r] } = await c.query(`SELECT ${CLUB_CODE_SQL} AS code`, [clubId])
      if (!r?.code) return fail(409, 'club_code_missing', `Club ${need.find((n) => n.club_id === clubId)?.club_name ?? clubId} has no short code (its players have no RMIS membership IDs).`)
      const { rows: [m] } = await c.query('SELECT coalesce(max(club_seq), 0) AS m FROM bib_numbers WHERE club_code = $1', [r.code])
      codes.set(clubId, r.code); next.set(clubId, Number(m.m))
    }
    const rows = need.map((n, i) => {
      const seq = next.get(n.club_id) + 1; next.set(n.club_id, seq)
      return { num: Number(start) + i + 1, member: n.member_id, code: codes.get(n.club_id), seq }
    })
    if (rows.some((r) => r.seq > 999)) return fail(409, 'bib_range_exhausted', 'A club has more than 999 bib numbers.')
    await c.query(
      `INSERT INTO bib_numbers (bib_number, member_id, assigned_by, club_code, club_seq)
       SELECT n, m, $5, cc, sq FROM unnest($1::int[], $2::int[], $3::text[], $4::int[]) AS t(n, m, cc, sq)`,
      [rows.map((r) => r.num), rows.map((r) => r.member), rows.map((r) => r.code), rows.map((r) => r.seq), actor.member_id])
    await c.query('INSERT INTO audit_log (actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)',
      [actor.member_id, 'bib.assign', 'bib', formatBib(rows[0].code, rows[0].seq), JSON.stringify({ count: rows.length, first: formatBib(rows[0].code, rows[0].seq), last: formatBib(rows.at(-1).code, rows.at(-1).seq) })])
    return { ok: true, assigned: rows.length, first: formatBib(rows[0].code, rows[0].seq), last: formatBib(rows.at(-1).code, rows.at(-1).seq) }
  })
}

/**
 * Inside the caller's transaction, after registrations changed for `memberIds` (replacement or swap):
 * a player who now has a number but no bib event left hands the number to a player (from the same
 * list) who now needs one and has none. Pairs in list order. Returns the transfers made.
 */
export async function handBibsOver(c, memberIds) {
  const ids = [...new Set(memberIds.filter(Boolean))]
  if (ids.length < 2) return []
  await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY])
  const { rows } = await c.query(
    `SELECT p.member_id,
            (SELECT bib_number FROM bib_numbers b WHERE b.member_id = p.member_id) AS bib,
            ${NEEDS_SQL} AS needs
     FROM players p WHERE p.member_id = ANY($1)`, [ids])
  const byId = new Map(rows.map((r) => [r.member_id, r]))
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean)
  const givers = ordered.filter((r) => r.bib != null && !r.needs)
  const takers = ordered.filter((r) => r.bib == null && r.needs)
  const done = []
  for (let i = 0; i < Math.min(givers.length, takers.length); i++) {
    await c.query('UPDATE bib_numbers SET member_id = $2, transferred_from = $3, transferred_at = now() WHERE bib_number = $1', [givers[i].bib, takers[i].member_id, givers[i].member_id])
    done.push({ bib: givers[i].bib, from: givers[i].member_id, to: takers[i].member_id })
  }
  return done
}

/** Players holding a number, or needing one. filter: all | assigned | missing | unused. */
export async function listBibs({ filter = 'all', search = '', page = 1, limit = 25, all = false } = {}) {
  const term = String(search ?? '').trim()
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`
  const where = `(b.member_id IS NOT NULL OR ${NEEDS_SQL})
    AND ($1 = 'all' OR ($1 = 'assigned' AND b.member_id IS NOT NULL) OR ($1 = 'missing' AND b.member_id IS NULL)
         OR ($1 = 'unused' AND b.member_id IS NOT NULL AND NOT ${NEEDS_SQL}))
    AND ($2 = '' OR p.name ILIKE $3 OR p.membership_id ILIKE $3 OR cl.club_name ILIKE $3 OR upper(b.club_code || lpad(b.club_seq::text, 3, '0')) = upper($2))`
  const base = `FROM players p LEFT JOIN bib_numbers b USING (member_id) LEFT JOIN clubs cl ON cl.club_id = p.club_id WHERE ${where}`
  const params = [filter, term, like]
  const sel = `SELECT p.member_id, p.membership_id, p.name, p.club_id, cl.club_name, b.bib_number, b.club_code, b.club_seq, b.assigned_at, b.transferred_from,
      (${NEEDS_SQL}) AS in_bib_event,
      (SELECT coalesce(json_agg(e.sport_name ORDER BY e.sport_day, e.sport_name), '[]') FROM registrations r JOIN events e USING (sport_id) WHERE r.member_id = p.member_id AND e.bib_required) AS events
    ${base} ORDER BY b.bib_number NULLS LAST, cl.club_name, p.name, p.member_id`
  const [{ rows }, { rows: [cnt] }] = await Promise.all([
    all ? query(sel, params) : query(`${sel} LIMIT $4 OFFSET $5`, [...params, limit, (page - 1) * limit]),
    query(`SELECT count(*)::int AS n ${base}`, params),
  ])
  return { rows: rows.map((r) => ({ ...r, bib: formatBib(r.club_code, r.club_seq) })), total: cnt.n }
}

export async function getBibForMember(memberId, db = { query }) {
  const { rows: [r] } = await db.query('SELECT club_code, club_seq FROM bib_numbers WHERE member_id = $1', [memberId])
  return r ? formatBib(r.club_code, r.club_seq) : null
}
