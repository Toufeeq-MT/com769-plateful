const express = require('express')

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

const wrap = fn => (req, res, next) => fn(req, res).catch(next)

/** Builds the social-svc Express app. */
function createApp ({ comments, store, language, internalKey }) {
  const app = express()
  app.use(express.json({ limit: '16kb' }))

  // health does not touch Cosmos, probes would only burn RU
  app.get('/health', (req, res) => res.json({ ok: true, svc: 'social-svc', language: language.stats }))

  app.use('/api/social', internalOnly(internalKey))

  app.get('/api/social/videos/:vid/comments', wrap(async (req, res) => {
    const { ru, ...out } = await comments.forVideo(req.params.vid)
    res.set('x-ru', String(Math.round(ru * 100) / 100))
    res.json(out)
  }))

  app.post('/api/social/videos/:vid/comments', needUser, wrap(async (req, res) => {
    const out = await comments.post({ vid: req.params.vid, login: req.user, body: req.body.body })
    if (out.error) return res.status(400).json(out)
    res.status(201).json(out)
  }))

  app.post('/api/social/videos/:vid/likes', needUser, wrap(async (req, res) => {
    res.json(await store.toggleLike(req.params.vid, req.user))
  }))

  app.get('/api/social/likes', wrap(async (req, res) => {
    const vids = String(req.query.vids || '').split(',').map(v => v.trim()).filter(Boolean).slice(0, 50)
    res.json(await store.likeCounts(vids))
  }))

  app.post('/api/social/follows/:chef', needUser, wrap(async (req, res) => {
    await store.follow(req.user, req.params.chef)
    res.status(204).end()
  }))

  app.get('/api/social/trending', wrap(async (req, res) => {
    res.json({ tags: await store.trending(7, 10) })
  }))

  app.get('/api/social/stats', wrap(async (req, res) => {
    res.json({ comments: await store.spamStats(), language: language.stats })
  }))

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('social-svc error', err.number || err.code || '', err.message)
    res.status(500).json({ error: 'server error' })
  })

  return app
}

module.exports = { createApp }
