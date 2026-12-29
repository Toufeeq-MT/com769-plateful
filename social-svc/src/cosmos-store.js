const crypto = require('crypto')

// social data lives in Cosmos after the SQL free offer turned out to be blocked
// in every allowed region (fallback rung 3). Comments and likes share the
// 'social' container, partitioned by /vid, so one clip's reads stay in one partition
const TRENDING_TTL_MS = 60000

class SocialStore {
  constructor ({ social, follows, clock = Date.now }) {
    this.social = social
    this.follows = follows
    this.clock = clock
    this.trendCache = null
  }

  async query (container, query, parameters = []) {
    const res = await container.items.query({ query, parameters }).fetchAll()
    return res.resources
  }

  async addComment (cmt) {
    const doc = {
      id: crypto.randomUUID(),
      type: 'comment',
      vid: cmt.vid,
      login: cmt.login,
      body: cmt.body,
      isSpam: Boolean(cmt.isSpam),
      spamScore: cmt.spamScore,
      sentiment: cmt.sentiment || null,
      posScore: cmt.posScore ?? null,
      negScore: cmt.negScore ?? null,
      sentSource: cmt.sentSource || null,
      phrases: (cmt.phrases || []).slice(0, 5),
      createdAt: new Date(this.clock()).toISOString()
    }
    await this.social.items.create(doc)
    return { id: doc.id, createdAt: doc.createdAt }
  }

  visibleComments (vid, limit = 50) {
    return this.query(this.social,
      `SELECT TOP @n c.id, c.login, c.body, c.sentiment, c.posScore, c.negScore, c.sentSource, c.phrases, c.createdAt
       FROM c WHERE c.vid = @vid AND c.type = 'comment' AND c.isSpam = false ORDER BY c.createdAt DESC`,
      [{ name: '@vid', value: vid }, { name: '@n', value: limit }])
  }

  async moodRows (vid) {
    const [rows, hidden] = await Promise.all([
      this.query(this.social,
        "SELECT c.posScore, c.negScore FROM c WHERE c.vid = @vid AND c.type = 'comment' AND c.isSpam = false",
        [{ name: '@vid', value: vid }]),
      this.query(this.social,
        "SELECT VALUE COUNT(1) FROM c WHERE c.vid = @vid AND c.type = 'comment' AND c.isSpam = true",
        [{ name: '@vid', value: vid }])
    ])
    return { rows, hidden: hidden[0] || 0 }
  }

  /** Like if not liked yet, otherwise unlike. One like doc per user per clip. */
  async toggleLike (vid, login) {
    const id = `like:${login}`
    let liked
    try {
      await this.social.item(id, vid).delete()
      liked = false
    } catch (err) {
      if (err.code !== 404) throw err
      await this.social.items.create({ id, type: 'like', vid, login, createdAt: new Date(this.clock()).toISOString() })
      liked = true
    }
    const count = await this.query(this.social,
      "SELECT VALUE COUNT(1) FROM c WHERE c.vid = @vid AND c.type = 'like'", [{ name: '@vid', value: vid }])
    return { liked, likes: count[0] || 0 }
  }

  async likeCounts (vids) {
    if (!vids.length) return {}
    const rows = await this.query(this.social,
      "SELECT c.vid FROM c WHERE c.type = 'like' AND ARRAY_CONTAINS(@vids, c.vid)",
      [{ name: '@vids', value: vids }])
    // counted here rather than GROUP BY, simpler across partitions
    const out = {}
    for (const r of rows) out[r.vid] = (out[r.vid] || 0) + 1
    return out
  }

  async follow (follower, chef) {
    await this.follows.items.upsert({ id: `${follower}:${chef}`, follower, chef, createdAt: new Date(this.clock()).toISOString() })
  }

  // trending is a cross-partition read, so it is cached for a minute per replica
  async trending (days = 7, top = 10) {
    if (this.trendCache && this.trendCache.expires > this.clock()) return this.trendCache.tags
    const since = new Date(this.clock() - days * 86400000).toISOString()
    const phrases = await this.query(this.social,
      "SELECT VALUE p FROM c JOIN p IN c.phrases WHERE c.type = 'comment' AND c.isSpam = false AND c.createdAt > @since",
      [{ name: '@since', value: since }])
    const tags = SocialStore.countTags(phrases, top)
    this.trendCache = { tags, expires: this.clock() + TRENDING_TTL_MS }
    return tags
  }

  static countTags (phrases, top) {
    const counts = new Map()
    for (const p of phrases) {
      const tag = String(p).toLowerCase().trim()
      if (tag.length > 2) counts.set(tag, (counts.get(tag) || 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([tag, uses]) => ({ tag, uses }))
  }

  async spamStats () {
    const [total, hidden] = await Promise.all([
      this.query(this.social, "SELECT VALUE COUNT(1) FROM c WHERE c.type = 'comment'"),
      this.query(this.social, "SELECT VALUE COUNT(1) FROM c WHERE c.type = 'comment' AND c.isSpam = true")
    ])
    return { total: total[0] || 0, hidden: hidden[0] || 0 }
  }
}

module.exports = { SocialStore, TRENDING_TTL_MS }
