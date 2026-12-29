const express = require('express')
const { checkNewVideo } = require('./video-rules')

// internal ingress is the main boundary, the shared key is a second check
function internalOnly (key) {
  return (req, res, next) => {
    if (!key || req.get('x-internal-key') === key) return next()
    res.status(403).json({ error: 'internal only' })
  }
}

function needUser (req, res, next) {
  const user = req.get('x-plateful-user')
  if (!user) return res.status(401).json({ error: 'sign in first' })
  req.user = user
  next()
}

/** Builds the video-svc Express app around the given services. */
function createApp ({ feed, blobKeys, internalKey }) {
  const app = express()
  app.use(express.json({ limit: '32kb' }))

  app.get('/health', (req, res) => res.json({ ok: true, svc: 'video-svc', cache: feed.cache.stats() }))

  app.use('/api/videos', internalOnly(internalKey))

  app.get('/api/videos/feed', async (req, res, next) => {
    try {
      const out = await feed.latest(req.query.limit)
      res.set('x-cache', out.cache).set('x-ru', String(out.ru))
      res.json({ items: out.items })
    } catch (err) { next(err) }
  })

  app.post('/api/videos/upload-url', needUser, (req, res) => {
    const ext = String(req.body.ext || 'mp4').toLowerCase()
    res.json(blobKeys.uploadUrl(req.user, ext))
  })

  app.post('/api/videos', needUser, async (req, res, next) => {
    try {
      const check = checkNewVideo(req.body, req.user)
      if (!check.ok) return res.status(400).json({ errors: check.errors })
      const { vid, ru } = await feed.add(req.user, check.clean)
      res.set('x-ru', String(ru)).status(201).json(vid)
    } catch (err) { next(err) }
  })

  app.get('/api/videos/:vid', async (req, res, next) => {
    try {
      const vid = await feed.byId(req.params.vid)
      if (!vid) return res.status(404).json({ error: 'not found' })
      res.json(vid)
    } catch (err) { next(err) }
  })

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const code = err.code === 429 ? 429 : 500
    console.error('video-svc error', err.code || '', err.message)
    res.status(code).json({ error: code === 429 ? 'busy, try again' : 'server error' })
  })

  return app
}

module.exports = { createApp }
