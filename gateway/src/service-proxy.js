// forwards /api calls to an internal service over the environment's private network
// social-svc can take a while if the SQL free offer db was paused, hence the long timeout

const PASS_BACK = ['x-cache', 'x-ru', 'content-type']
const TIMEOUT_MS = 45000

class ServiceProxy {
  constructor (baseUrl, { internalKey, fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
    this.baseUrl = String(baseUrl || '').replace(/\/$/, '')
    this.internalKey = internalKey
    this.fetch = fetchImpl
    this.timeoutMs = timeoutMs
  }

  async forward (req, res) {
    const headers = { 'content-type': 'application/json' }
    if (req.user) headers['x-plateful-user'] = req.user.login
    if (this.internalKey) headers['x-internal-key'] = this.internalKey

    const hasBody = !['GET', 'HEAD'].includes(req.method)
    let upstream
    try {
      upstream = await this.fetch(this.baseUrl + req.originalUrl, {
        method: req.method,
        headers,
        body: hasBody ? JSON.stringify(req.body || {}) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs)
      })
    } catch (err) {
      console.error('upstream failed', this.baseUrl, err.name, err.message)
      return res.status(502).json({ error: 'service unavailable' })
    }

    for (const h of PASS_BACK) {
      const v = upstream.headers.get(h)
      if (v) res.set(h, v)
    }
    res.status(upstream.status)
    if (upstream.status === 204) return res.end()
    res.send(Buffer.from(await upstream.arrayBuffer()))
  }
}

module.exports = { ServiceProxy }
