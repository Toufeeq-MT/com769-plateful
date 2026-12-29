// posts real YouTube comments (UCI, CC BY 4.0) onto each clip through the live gateway
// so they go through the same spam check and sentiment as a user's comment
// needs BASE_URL and SEED_KEY, and SEED_KEY has to be set on the gateway for the run
// node scripts/seed-comments.js

const fs = require('fs')
const path = require('path')
const { readCsv } = require('../social-svc/src/csv-reader')

const BASE_URL = String(process.env.BASE_URL || '').replace(/\/$/, '')
const SEED_KEY = process.env.SEED_KEY
const PER_CLIP = Number(process.env.PER_CLIP || 30)
const PAUSE_MS = 400 // keeps us under the Language F0 rate limit
const SOURCE = 'Youtube05-Shakira.csv' // the held-out file, so seeding doubles as a live test

if (!BASE_URL || !SEED_KEY) {
  console.error('set BASE_URL and SEED_KEY first')
  process.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function main () {
  const rows = readCsv(fs.readFileSync(path.join(__dirname, '..', 'data', 'uci', SOURCE), 'utf8'))
  const feed = await fetch(`${BASE_URL}/api/videos/feed?limit=50`).then(r => r.json())
  const vids = feed.items.map(v => v.id)
  if (!vids.length) throw new Error('no clips in the feed yet, upload some first')

  let n = 0
  let hidden = 0
  let caughtRight = 0
  for (const [i, vid] of vids.entries()) {
    const slice = rows.slice(i * PER_CLIP, (i + 1) * PER_CLIP)
    for (const row of slice) {
      // header values must be latin1, the gateway keeps a-z0-9 only anyway
      const author = String(row.AUTHOR || '').normalize('NFKD').replace(/[^\x20-\x7e]/g, '').trim() || 'anon'
      const res = await fetch(`${BASE_URL}/api/social/videos/${vid}/comments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-seed-key': SEED_KEY, 'x-seed-author': author },
        body: JSON.stringify({ body: row.CONTENT })
      })
      if (!res.ok) { console.warn('failed', res.status, await res.text()); continue }
      const out = await res.json()
      n++
      if (out.hidden) hidden++
      if (out.hidden === (row.CLASS === '1')) caughtRight++
      await sleep(PAUSE_MS)
    }
    console.log(`clip ${i + 1}/${vids.length}: ${slice.length} comments posted`)
  }
  console.log(`posted ${n}, hidden as spam ${hidden}, filter agreed with the UCI label on ${caughtRight} (${((caughtRight / (n || 1)) * 100).toFixed(1)}%)`)
}

main().catch(err => { console.error(err.message); process.exit(1) })
