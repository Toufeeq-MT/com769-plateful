const request = require('supertest')
const { readCsv } = require('../src/csv-reader')
const { SpamFilter, evaluate } = require('../src/spam-filter')
const { MoodMeter } = require('../src/mood-meter')
const { LanguageClient } = require('../src/language-client')
const { CommentService } = require('../src/comment-service')
const { createApp } = require('../src/app')
const model = require('../model/spam-model.json')

// stands in for SQL so the tests run anywhere
function memoryStore () {
  const rows = []
  const likes = new Set()
  return {
    rows,
    async addComment (c) { rows.push({ id: rows.length + 1, createdAt: new Date(), ...c }); return rows[rows.length - 1] },
    async visibleComments (vid) { return rows.filter(r => r.vid === vid && !r.isSpam) },
    async moodRows (vid) { return { rows: rows.filter(r => r.vid === vid && !r.isSpam), hidden: rows.filter(r => r.vid === vid && r.isSpam).length } },
    async moodTotals (vid) {
      const mine = rows.filter(r => r.vid === vid && !r.isSpam && r.posScore != null)
      return { n: mine.length, sum: mine.reduce((s, r) => s + r.posScore - r.negScore, 0), hidden: rows.filter(r => r.vid === vid && r.isSpam).length }
    },
    async toggleLike (vid, login) {
      const k = `${vid}:${login}`
      likes.has(k) ? likes.delete(k) : likes.add(k)
      return { liked: likes.has(k), likes: [...likes].filter(x => x.startsWith(`${vid}:`)).length }
    },
    async likeCounts () { return {} },
    async follow () {},
    async trending () { return [] },
    async spamStats () { return { total: rows.length, hidden: rows.filter(r => r.isSpam).length } }
  }
}

describe('csv reader', () => {
  test('handles quoted commas, quotes and newlines', () => {
    const out = readCsv('A,B\n"x, y","he said ""hi""\nthere"\n1,2\n')
    expect(out).toHaveLength(2)
    expect(out[0].A).toBe('x, y')
    expect(out[0].B).toBe('he said "hi"\nthere')
  })
})

describe('spam filter', () => {
  const filter = SpamFilter.fromJSON(model)

  test('obvious channel promo is spam and food talk is not', () => {
    expect(filter.isSpam('Check out my channel and subscribe!!! http://bit.ly/abc')).toBe(true)
    expect(filter.isSpam('this song is so good, love it')).toBe(false)
  })

  test('tokeniser maps links and numbers to shared tokens', () => {
    expect(SpamFilter.tokenise('Visit www.example.com 100 times')).toEqual(['visit', 'xurlx', 'xnumx', 'times'])
  })

  test('evaluate gives correct precision and recall on a toy set', () => {
    const toy = new SpamFilter().train([
      { text: 'subscribe to my channel', spam: true },
      { text: 'free money click here', spam: true },
      { text: 'great tune', spam: false },
      { text: 'nice video love it', spam: false }
    ])
    const m = evaluate(toy, [{ text: 'subscribe free channel', spam: true }, { text: 'love this tune', spam: false }])
    expect(m.precision).toBe(1)
    expect(m.recall).toBe(1)
  })
})

describe('mood meter', () => {
  test('all positive comments sit near the top', () => {
    const m = MoodMeter.from([{ posScore: 0.95, negScore: 0.02 }, { posScore: 0.9, negScore: 0.05 }])
    expect(m.moodScore).toBeGreaterThan(90)
    expect(m.label).toBe('loving it')
  })

  test('no scored comments gives an empty gauge', () => {
    expect(MoodMeter.from([]).moodScore).toBeNull()
  })

  test('running totals give the same gauge as the full scan', () => {
    const rows = [{ posScore: 0.8, negScore: 0.1 }, { posScore: 0.2, negScore: 0.7 }, { posScore: 0.6, negScore: 0.3 }]
    const sum = rows.reduce((s, r) => s + r.posScore - r.negScore, 0)
    expect(MoodMeter.fromTotals({ n: 3, sum })).toEqual(MoodMeter.from(rows))
  })
})

describe('language client', () => {
  test('falls back to the local guess and cools off after a 429', async () => {
    let calls = 0
    const fake = async () => { calls++; return { status: 429, ok: false } }
    const lang = new LanguageClient({ endpoint: 'https://x', key: 'k', fetchImpl: fake, clock: () => 0 })
    const first = await lang.analyse('so delicious and fresh #fuchka')
    expect(first.source).toBe('local')
    expect(first.sentiment).toBe('positive')
    expect(first.phrases).toEqual(['fuchka'])
    await lang.analyse('another one')
    // second call skipped the api because of the cool-off
    expect(calls).toBe(2)
    expect(lang.stats.throttled).toBe(1)
  })

  test('reads sentiment and key phrases from the api reply', async () => {
    const fake = async (url, opts) => {
      const kind = JSON.parse(opts.body).kind
      const doc = kind === 'SentimentAnalysis'
        ? { id: '1', sentiment: 'positive', confidenceScores: { positive: 0.9, neutral: 0.08, negative: 0.02 } }
        : { id: '1', keyPhrases: ['Beef Tehari', 'old Dhaka'] }
      return { status: 200, ok: true, json: async () => ({ results: { documents: [doc] } }) }
    }
    const lang = new LanguageClient({ endpoint: 'https://x', key: 'k', fetchImpl: fake })
    const out = await lang.analyse('Beef tehari in old Dhaka is unreal')
    expect(out.source).toBe('language')
    expect(out.posScore).toBe(0.9)
    expect(out.phrases).toEqual(['beef tehari', 'old dhaka'])
  })
})

describe('social-svc routes', () => {
  function build () {
    const store = memoryStore()
    const language = new LanguageClient({ mode: 'local' })
    const comments = new CommentService({ store, filter: SpamFilter.fromJSON(model), language })
    return { app: createApp({ comments, store, language, internalKey: 'k1' }), store, language }
  }

  test('spam comment is stored hidden and never sent for sentiment', async () => {
    const { app, store, language } = build()
    const res = await request(app).post('/api/social/videos/v1/comments')
      .set('x-internal-key', 'k1').set('x-plateful-user', 'yt:bot')
      .send({ body: 'CHECK OUT MY CHANNEL subscribe please http://spam.example.com' })
    expect(res.status).toBe(201)
    expect(res.body.hidden).toBe(true)
    expect(store.rows[0].isSpam).toBe(true)
    expect(language.stats.local).toBe(0)
  })

  test('normal comment shows up with a mood score', async () => {
    const { app } = build()
    await request(app).post('/api/social/videos/v1/comments')
      .set('x-internal-key', 'k1').set('x-plateful-user', 'toufeeq-mt')
      .send({ body: 'The fuchka looks delicious, so crispy' })
    const res = await request(app).get('/api/social/videos/v1/comments').set('x-internal-key', 'k1')
    expect(res.body.comments).toHaveLength(1)
    expect(res.body.mood.moodScore).toBe(100)
  })

  test('comment read sends the RU it cost and both mood modes agree', async () => {
    const { app, store } = build()
    await request(app).post('/api/social/videos/v1/comments')
      .set('x-internal-key', 'k1').set('x-plateful-user', 'toufeeq-mt')
      .send({ body: 'tasty and fresh, love it' })
    const summary = await request(app).get('/api/social/videos/v1/comments').set('x-internal-key', 'k1')
    expect(summary.headers['x-ru']).toBe('0')
    expect(summary.body.ru).toBeUndefined()
    const scan = new CommentService({ store, filter: SpamFilter.fromJSON(model), language: new LanguageClient({ mode: 'local' }), moodMode: 'scan' })
    expect((await scan.forVideo('v1')).mood).toEqual(summary.body.mood)
  })

  test('like toggles on and off', async () => {
    const { app } = build()
    const send = () => request(app).post('/api/social/videos/v1/likes').set('x-internal-key', 'k1').set('x-plateful-user', 'toufeeq-mt')
    expect((await send()).body).toEqual({ liked: true, likes: 1 })
    expect((await send()).body).toEqual({ liked: false, likes: 0 })
  })

  test('posting without a user is refused', async () => {
    const { app } = build()
    const res = await request(app).post('/api/social/videos/v1/comments').set('x-internal-key', 'k1').send({ body: 'hi' })
    expect(res.status).toBe(401)
  })
})

describe('cosmos store helpers', () => {
  const { SocialStore } = require('../src/cosmos-store')

  test('trending counts phrases and drops very short ones', () => {
    const tags = SocialStore.countTags(['Biryani', 'biryani ', 'ok', 'street food', 'biryani'], 5)
    expect(tags[0]).toEqual({ tag: 'biryani', uses: 3 })
    expect(tags.find(t => t.tag === 'ok')).toBeUndefined()
  })

  test('mood doc is built once from a scan, then patched on each new comment', async () => {
    const docs = new Map()
    const patches = []
    const nf = () => { const e = new Error('nf'); e.code = 404; return e }
    const social = {
      item: (id, pk) => ({
        read: async () => { if (!docs.has(id)) throw nf(); return { resource: docs.get(id), requestCharge: 1 } },
        patch: async ops => { if (!docs.has(id)) throw nf(); patches.push(ops) }
      }),
      items: {
        create: async () => ({}),
        upsert: async d => { docs.set(d.id, d); return { requestCharge: 10 } },
        query: ({ query }) => ({
          fetchAll: async () => query.includes('COUNT')
            ? { resources: [2], requestCharge: 3 }
            : { resources: [{ posScore: 0.9, negScore: 0.1 }, { posScore: null, negScore: null }], requestCharge: 5 }
        })
      }
    }
    const store = new SocialStore({ social, follows: {} })
    const ru = { total: 0 }
    expect(await store.moodTotals('v1', ru)).toEqual({ n: 1, sum: 0.8, hidden: 2 })
    expect(ru.total).toBe(18)

    // spam only bumps hidden, scored comments bump n and sum
    await store.addComment({ vid: 'v1', login: 'a', body: 'x', isSpam: true })
    await store.addComment({ vid: 'v1', login: 'b', body: 'y', isSpam: false, posScore: 0.7, negScore: 0.2 })
    expect(patches[0]).toEqual([{ op: 'incr', path: '/hidden', value: 1 }])
    expect(patches[1][0]).toEqual({ op: 'incr', path: '/n', value: 1 })
    expect(patches[1][1].value).toBeCloseTo(0.5)

    const ru2 = { total: 0 }
    await store.moodTotals('v1', ru2)
    expect(ru2.total).toBe(1)
  })

  test('toggleLike creates then deletes the like doc', async () => {
    const docs = new Map()
    const social = {
      item: (id, pk) => ({
        delete: async () => {
          if (!docs.delete(`${pk}/${id}`)) { const e = new Error('nf'); e.code = 404; throw e }
        }
      }),
      items: {
        create: async d => { docs.set(`${d.vid}/${d.id}`, d) },
        query: () => ({ fetchAll: async () => ({ resources: [[...docs.keys()].filter(k => k.startsWith('v1/')).length] }) })
      }
    }
    const store = new SocialStore({ social, follows: null })
    expect(await store.toggleLike('v1', 'toufeeq-mt')).toEqual({ liked: true, likes: 1 })
    expect(await store.toggleLike('v1', 'toufeeq-mt')).toEqual({ liked: false, likes: 0 })
  })
})
