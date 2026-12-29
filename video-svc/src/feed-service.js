const crypto = require('crypto')

const FEED_LIMIT = 20

// projection keeps the RU cost down, no SELECT *
const FEED_QUERY = 'SELECT TOP @n c.id, c.chefId, c.title, c.dish, c.city, c.tags, c.blobName, c.credit, c.createdAt FROM c ORDER BY c._ts DESC'

class FeedService {
  constructor ({ container, cache, blobKeys }) {
    this.container = container
    this.cache = cache
    this.blobKeys = blobKeys
    this.lastRu = 0
  }

  async loadFeed (limit) {
    const res = await this.container.items
      .query({ query: FEED_QUERY, parameters: [{ name: '@n', value: limit }] })
      .fetchAll()
    this.lastRu = Number(res.requestCharge || 0)
    return { items: res.resources, ru: this.lastRu }
  }

  /** Latest clips with fresh play links. Only the Cosmos part is cached. */
  async latest (limit = FEED_LIMIT) {
    const n = Math.min(Math.max(parseInt(limit, 10) || FEED_LIMIT, 1), 50)
    const { value, hit } = await this.cache.get(`feed:${n}`, () => this.loadFeed(n))
    const items = value.items.map(vid => ({ ...vid, playUrl: this.blobKeys.readUrl(vid.blobName) }))
    return { items, cache: hit ? 'hit' : 'miss', ru: hit ? 0 : value.ru }
  }

  async add (chefId, clean) {
    const vid = {
      id: crypto.randomUUID(),
      chefId,
      ...clean,
      status: 'ready',
      createdAt: new Date().toISOString()
    }
    const res = await this.container.items.create(vid)
    // new clip should show straight away on this replica at least
    this.cache.clear()
    return { vid, ru: Number(res.requestCharge || 0) }
  }

  async byId (id) {
    const res = await this.container.items
      .query({ query: 'SELECT * FROM c WHERE c.id = @id', parameters: [{ name: '@id', value: id }] })
      .fetchAll()
    const vid = res.resources[0]
    if (!vid) return null
    return { ...vid, playUrl: this.blobKeys.readUrl(vid.blobName) }
  }
}

module.exports = { FeedService, FEED_LIMIT, FEED_QUERY }
