// k6 comment-heavy test, meant to push social-svc while video-svc stays quiet
// writes go through the gateway with the seed key, and social-svc should be in
// SENTIMENT_MODE=local for the run so the Language F0 quota is left alone
import http from 'k6/http'
import { check, sleep } from 'k6'

const BASE = __ENV.BASE_URL
const SEED_KEY = __ENV.SEED_KEY
const VIDS = (__ENV.VIDS || '').split(',').filter(Boolean)
const LINES = [
  'that tehari looks unreal',
  'too much oil for me',
  'need to try this in Dhaka',
  'crispy and fresh, love it',
  'bit overpriced but tasty',
  'what sauce is that?'
]

export const options = {
  stages: [{ duration: '20s', target: 60 }, { duration: '80s', target: 60 }, { duration: '20s', target: 0 }],
  thresholds: { http_req_failed: ['rate<0.05'] }
}

export default function () {
  const vid = VIDS[Math.floor(Math.random() * VIDS.length)]
  const read = http.get(`${BASE}/api/social/videos/${vid}/comments`, { tags: { name: 'comments-read' } })
  check(read, { 'read 200': r => r.status === 200 })

  const body = JSON.stringify({ body: LINES[Math.floor(Math.random() * LINES.length)] })
  const write = http.post(`${BASE}/api/social/videos/${vid}/comments`, body, {
    headers: { 'content-type': 'application/json', 'x-seed-key': SEED_KEY, 'x-seed-author': `k6user${__VU}` },
    tags: { name: 'comments-write' }
  })
  check(write, { 'write 201': r => r.status === 201 })
  sleep(Number(__ENV.THINK || 0.5)) // THINK=3 keeps a run to roughly 2,000 writes
}
