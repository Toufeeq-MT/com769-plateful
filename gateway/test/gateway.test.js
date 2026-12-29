const request = require('supertest')
const { createApp } = require('../src/app')
const { readPrincipal } = require('../src/auth-principal')

function principal (claims) {
  return Buffer.from(JSON.stringify({ auth_typ: 'github', claims })).toString('base64')
}

// records what reached each service instead of making real calls
function fakeProxy (name) {
  const seen = []
  return {
    seen,
    forward: async (req, res) => {
      seen.push({ method: req.method, url: req.originalUrl, user: req.user && req.user.login })
      res.json({ from: name })
    }
  }
}

function build (opts = {}) {
  const videoProxy = fakeProxy('video')
  const socialProxy = fakeProxy('social')
  return { app: createApp({ videoProxy, socialProxy, ...opts }), videoProxy, socialProxy }
}

describe('principal header', () => {
  test('github login claim is used for the user name', () => {
    const req = { get: h => (h === 'x-ms-client-principal' ? principal([{ typ: 'urn:github:id', val: '123' }, { typ: 'urn:github:login', val: 'Toufeeq-MT' }]) : undefined) }
    expect(readPrincipal(req)).toEqual({ login: 'toufeeq-mt', provider: 'github' })
  })

  test('no header and no dev user means signed out', () => {
    expect(readPrincipal({ get: () => undefined })).toBeNull()
  })
})

describe('gateway routing', () => {
  test('video and social paths go to the right service', async () => {
    const { app, videoProxy, socialProxy } = build()
    expect((await request(app).get('/api/videos/feed')).body.from).toBe('video')
    expect((await request(app).get('/api/social/trending')).body.from).toBe('social')
    expect(videoProxy.seen).toHaveLength(1)
    expect(socialProxy.seen).toHaveLength(1)
  })

  test('writes are blocked when signed out', async () => {
    const { app, socialProxy } = build()
    const res = await request(app).post('/api/social/videos/v1/comments').send({ body: 'hi' })
    expect(res.status).toBe(401)
    expect(socialProxy.seen).toHaveLength(0)
  })

  test('signed in user is passed on to the service', async () => {
    const { app, socialProxy } = build()
    await request(app).post('/api/social/videos/v1/likes')
      .set('x-ms-client-principal', principal([{ typ: 'urn:github:login', val: 'Toufeeq-MT' }]))
    expect(socialProxy.seen[0].user).toBe('toufeeq-mt')
  })

  test('/api/me reports the sign in state', async () => {
    const { app } = build({ devUser: 'tester' })
    const res = await request(app).get('/api/me')
    expect(res.body).toEqual({ signedIn: true, login: 'tester', provider: 'dev' })
  })

  test('seed key only works when it matches', async () => {
    const { app, socialProxy } = build({ seedKey: 's3' })
    const bad = await request(app).post('/api/social/videos/v1/comments').set('x-seed-key', 'nope').set('x-seed-author', 'Bob')
    expect(bad.status).toBe(401)
    await request(app).post('/api/social/videos/v1/comments').set('x-seed-key', 's3').set('x-seed-author', 'Bob Smith')
    expect(socialProxy.seen[0].user).toBe('yt:bobsmith')
  })

  test('the page itself is served', async () => {
    const { app } = build()
    const res = await request(app).get('/')
    expect(res.status).toBe(200)
    expect(res.text).toContain('Plateful')
  })
})
