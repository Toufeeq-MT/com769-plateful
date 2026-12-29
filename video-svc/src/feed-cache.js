// in-memory cache-aside for the feed, one copy per replica
// a miss that is already loading is shared so a burst only hits Cosmos once

class FeedCache {
  constructor (ttlMs, clock = Date.now) {
    this.ttlMs = ttlMs
    this.clock = clock
    this.entries = new Map()
    this.loading = new Map()
    this.hits = 0
    this.misses = 0
  }

  get enabled () {
    return this.ttlMs > 0
  }

  /** Returns { value, hit } and only calls loader on a miss. */
  async get (key, loader) {
    if (!this.enabled) {
      this.misses++
      return { value: await loader(), hit: false }
    }

    const entry = this.entries.get(key)
    if (entry && entry.expires > this.clock()) {
      this.hits++
      return { value: entry.value, hit: true }
    }

    // someone else is already fetching this key, wait for them
    if (this.loading.has(key)) {
      this.hits++
      return { value: await this.loading.get(key), hit: true }
    }

    this.misses++
    const job = loader()
    this.loading.set(key, job)
    try {
      const value = await job
      this.entries.set(key, { value, expires: this.clock() + this.ttlMs })
      return { value, hit: false }
    } finally {
      // failures are not cached, the next request just tries again
      this.loading.delete(key)
    }
  }

  clear () {
    this.entries.clear()
  }

  stats () {
    return { ttlMs: this.ttlMs, hits: this.hits, misses: this.misses, keys: this.entries.size }
  }
}

module.exports = { FeedCache }
