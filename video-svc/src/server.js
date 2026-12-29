// video-svc entry point, reads config from env and starts listening
if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) {
  require('applicationinsights').setup().setAutoCollectConsole(true).start()
}

const { CosmosClient } = require('@azure/cosmos')
const { createApp } = require('./app')
const { FeedCache } = require('./feed-cache')
const { FeedService } = require('./feed-service')
const { BlobKeys } = require('./blob-keys')

const PORT = process.env.PORT || 3000
// 60 s by default, FEED_CACHE_TTL_MS=0 turns the cache off for the before test
const CACHE_TTL = Number(process.env.FEED_CACHE_TTL_MS ?? 60000)

const cosmos = new CosmosClient(process.env.COSMOS_CONN)
const container = cosmos.database(process.env.COSMOS_DB || 'appdb').container('videos')
const blobKeys = new BlobKeys(process.env.STORAGE_CONN, 'videos')
const feed = new FeedService({ container, cache: new FeedCache(CACHE_TTL), blobKeys })

createApp({ feed, blobKeys, internalKey: process.env.INTERNAL_KEY })
  .listen(PORT, () => console.log(`video-svc on ${PORT}, cache ttl ${CACHE_TTL} ms`))
