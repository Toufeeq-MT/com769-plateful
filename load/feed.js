// k6 read test on the feed, run through the gateway (the only public endpoint)
// PROFILE=baseline: 20 users with think time, about 4 minutes
// PROFILE=burst: 100 users, no think time, 20 s up, 80 s hold, 20 s down
import http from 'k6/http'
import { check, sleep } from 'k6'
import { Counter } from 'k6/metrics'

const BASE = __ENV.BASE_URL
const PROFILE = __ENV.PROFILE || 'baseline'
const cacheHits = new Counter('feed_cache_hits')

const PROFILES = {
  baseline: [{ duration: '30s', target: 20 }, { duration: '3m', target: 20 }, { duration: '30s', target: 0 }],
  burst: [{ duration: '20s', target: 100 }, { duration: '80s', target: 100 }, { duration: '20s', target: 0 }]
}

export const options = {
  stages: PROFILES[PROFILE],
  thresholds: { http_req_failed: ['rate<0.05'] }
}

export default function () {
  const res = http.get(`${BASE}/api/videos/feed`, { tags: { name: 'feed' } })
  check(res, {
    'status 200': r => r.status === 200,
    'has items': r => Array.isArray(r.json('items'))
  })
  if (res.headers['X-Cache'] === 'hit') cacheHits.add(1)
  if (PROFILE === 'baseline') sleep(1)
}
