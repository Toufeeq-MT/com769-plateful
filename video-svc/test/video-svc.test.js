const request = require('supertest')
const { FeedCache } = require('../src/feed-cache')
const { FeedService } = require('../src/feed-service')
const { BlobKeys } = require('../src/blob-keys')
const { checkNewVideo } = require('../src/video-rules')
const { createApp } = require('../src/app')

// throwaway account details, only used to sign SAS strings locally
const FAKE_CONN = 'DefaultEndpointsProtocol=https;AccountName=stfake;AccountKey=' +
  Buffer.from('not-a-real-key-not-a-real-key-00').toString('base64') + ';EndpointSuffix=core.windows.net'

function fakeContainer (docs) {
  const calls = { query: 0, create: 0 }
  return {
    calls,
    items: {
      query: () => ({
        fetchAll: async () => { calls.query++; return { resources: docs, requestCharge: 3.2 } }
      }),
      create: async (doc) => { calls.create++; docs.unshift(doc); return { requestCharge: 6.1 } }
    }
  }
}

describe('FeedCache', () => {
  test('second read within ttl is a hit', async () => {
    let now = 0
    const cache = new FeedCache(1000, () => now)
    const loader = jest.fn(async () => 'rows')
    expect((await cache.get('k', loader)).hit).toBe(false)
    now = 500
    expect((await cache.get('k', loader)).hit).toBe(true)
    now = 1500
    expect((await cache.get('k', loader)).hit).toBe(false)
    expect(loader).toHaveBeenCalledTimes(2)
  })

  test('parallel misses share one load', async () => {
    const cache = new FeedCache(1000)
    const loader = jest.fn(() => new Promise(resolve => setTimeout(() => resolve('rows'), 20)))
    await Promise.all([cache.get('k', loader), cache.get('k', loader), cache.get('k', loader)])
    expect(loader).toHaveBeenCalledTimes(1)
  })

  test('a failed load is not cached', async () => {
    const cache = new FeedCache(1000)
    await expect(cache.get('k', async () => { throw new Error('429') })).rejects.toThrow('429')
    expect((await cache.get('k', async () => 'ok')).value).toBe('ok')
  })

  test('ttl 0 turns the cache off', async () => {
    const cache = new FeedCache(0)
    const loader = jest.fn(async () => 'rows')
    await cache.get('k', loader)
    await cache.get('k', loader)
    expect(loader).toHaveBeenCalledTimes(2)
  })
})

describe('BlobKeys and rules', () => {
  const keys = new BlobKeys(FAKE_CONN)

  test('upload SAS is write only and scoped to the chef folder', () => {
    const out = keys.uploadUrl('Toufeeq-MT', 'mp4')
    expect(out.blobName).toMatch(/^raw\/toufeeq-mt\/[0-9a-f-]{36}\.mp4$/)
    expect(out.uploadUrl).toContain('sp=cw')
    expect(out.uploadUrl).toContain('spr=https')
  })

  test('metadata check rejects a blob from another chef', () => {
    const bad = checkNewVideo({ title: 'Kacchi biryani', blobName: 'raw/someone-else/x.mp4' }, 'toufeeq-mt')
    expect(bad.ok).toBe(false)
    const good = checkNewVideo({ title: '  Kacchi   biryani ', blobName: 'raw/toufeeq-mt/x.mp4', tags: '#Rice, spicy' }, 'toufeeq-mt')
    expect(good.ok).toBe(true)
    expect(good.clean.title).toBe('Kacchi biryani')
    expect(good.clean.tags).toEqual(['rice', 'spicy'])
  })
})

describe('video-svc routes', () => {
  function build () {
    const docs = [{ id: 'v1', chefId: 'toufeeq-mt', title: 'Fuchka', blobName: 'raw/toufeeq-mt/a.mp4' }]
    const container = fakeContainer(docs)
    const blobKeys = new BlobKeys(FAKE_CONN)
    const feed = new FeedService({ container, cache: new FeedCache(60000), blobKeys })
    return { app: createApp({ feed, blobKeys, internalKey: 'k1' }), container }
  }

  test('feed is served from cache on the second call', async () => {
    const { app, container } = build()
    const first = await request(app).get('/api/videos/feed').set('x-internal-key', 'k1')
    const second = await request(app).get('/api/videos/feed').set('x-internal-key', 'k1')
    expect(first.headers['x-cache']).toBe('miss')
    expect(second.headers['x-cache']).toBe('hit')
    expect(second.body.items[0].playUrl).toContain('sp=r')
    expect(container.calls.query).toBe(1)
  })

  test('calls without the internal key are refused', async () => {
    const { app } = build()
    const res = await request(app).get('/api/videos/feed')
    expect(res.status).toBe(403)
  })

  test('upload-url needs a signed in user', async () => {
    const { app } = build()
    const res = await request(app).post('/api/videos/upload-url').set('x-internal-key', 'k1').send({})
    expect(res.status).toBe(401)
  })

  test('posting metadata stores the clip and clears the cache', async () => {
    const { app, container } = build()
    const res = await request(app).post('/api/videos')
      .set('x-internal-key', 'k1').set('x-plateful-user', 'toufeeq-mt')
      .send({ title: 'Jhal muri', blobName: 'raw/toufeeq-mt/b.mp4', contentType: 'video/mp4', sizeMb: 12 })
    expect(res.status).toBe(201)
    expect(res.body.chefId).toBe('toufeeq-mt')
    expect(container.calls.create).toBe(1)
  })
})
