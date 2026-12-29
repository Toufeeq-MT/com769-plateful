const path = require('path')
const express = require('express')
const { readPrincipal } = require('./auth-principal')

/** Gateway app: serves the page, works out who is signed in, routes /api. */
function createApp ({ videoProxy, socialProxy, devUser, seedKey }) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '32kb' }))

  app.get('/health', (req, res) => res.json({ ok: true, svc: 'gateway' }))

  app.use((req, res, next) => {
    req.user = readPrincipal(req, devUser)
    // seed script only, SEED_KEY is removed from the app once seeding is done
    if (!req.user && seedKey && req.get('x-seed-key') === seedKey && req.get('x-seed-author')) {
      req.user = { login: `yt:${String(req.get('x-seed-author')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40)}`, provider: 'seed' }
    }
    next()
  })

  app.get('/api/me', (req, res) => {
    if (!req.user) return res.json({ signedIn: false })
    res.json({ signedIn: true, ...req.user })
  })

  // reading is open to everyone, anything that writes needs a sign in
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && !req.user) return res.status(401).json({ error: 'sign in with GitHub first' })
    next()
  })

  app.use('/api/videos', (req, res) => videoProxy.forward(req, res))
  app.use('/api/social', (req, res) => socialProxy.forward(req, res))
  app.use('/api', (req, res) => res.status(404).json({ error: 'no such route' }))

  app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '5m' }))
  return app
}

module.exports = { createApp }
