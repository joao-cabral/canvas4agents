# Waitlist

The early-access form of canvas4agents.dev posts to `https://api.canvas4agents.dev/waitlist`, this
Cloudflare Worker (`worker.js`), which stores the sign-ups in a D1 database (`schema.sql`, binding
`DB`). It accepts only the site's origins (and localhost for development) and keeps the e-mail, the
interests ticked, the agent used and an optional note.

Deploy with Wrangler: a `wrangler.jsonc` with `"main": "worker.js"`, the D1 binding `DB` and the
custom domain `api.canvas4agents.dev`, then `wrangler deploy`.
