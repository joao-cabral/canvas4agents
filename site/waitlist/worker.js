// The early-access waitlist of canvas4agents.dev: a Cloudflare Worker at api.canvas4agents.dev
// that stores sign-ups in a D1 database (binding DB, schema in schema.sql). It keeps the e-mail,
// what the person wants and which agent they use; nothing else about them.

const ORIGINS = new Set(['https://canvas4agents.dev', 'https://www.canvas4agents.dev'])
const INTERESTS = new Set(['chat', 'review', 'cloud', 'design-pro'])
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/

function allowed(origin) {
  return ORIGINS.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '')
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...(allowed(origin) ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}),
    },
  })
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin')
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: allowed(origin) ? 204 : 403,
        headers: allowed(origin)
          ? {
              'access-control-allow-origin': origin,
              'access-control-allow-methods': 'POST',
              'access-control-allow-headers': 'content-type',
              'access-control-max-age': '86400',
              vary: 'Origin',
            }
          : {},
      })
    }
    if (url.pathname !== '/waitlist' || request.method !== 'POST') {
      return json({ error: 'not found' }, 404, origin)
    }
    if (!allowed(origin)) return json({ error: 'origin' }, 403, origin)

    let body
    try {
      body = await request.json()
    } catch {
      return json({ error: 'invalid body' }, 400, origin)
    }
    // A field people never see: bots fill it.
    if (text(body.website, 200)) return json({ ok: true }, 200, origin)
    const email = text(body.email, 254).toLowerCase()
    if (!EMAIL.test(email)) return json({ error: 'email' }, 400, origin)
    const interests = Array.isArray(body.interests)
      ? [...new Set(body.interests.filter((value) => INTERESTS.has(value)))]
      : []

    await env.DB.prepare(
      `INSERT INTO waitlist (email, interests, agent, note, page, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(email) DO UPDATE SET interests = excluded.interests, agent = excluded.agent,
         note = excluded.note, page = excluded.page, updated_at = excluded.created_at`,
    )
      .bind(
        email,
        interests.join(','),
        text(body.agent, 60),
        text(body.note, 500),
        text(body.page, 40),
        new Date().toISOString(),
      )
      .run()
    return json({ ok: true }, 200, origin)
  },
}
