// social-svc entry point
if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) {
  require('applicationinsights').setup().setAutoCollectConsole(true).start()
}

const path = require('path')
const { CosmosClient } = require('@azure/cosmos')
const { createApp } = require('./app')
const { SocialStore } = require('./cosmos-store')
const { SpamFilter } = require('./spam-filter')
const { LanguageClient } = require('./language-client')
const { CommentService } = require('./comment-service')

const PORT = process.env.PORT || 3000

const filter = SpamFilter.fromJSON(require(path.join(__dirname, '..', 'model', 'spam-model.json')))
const language = new LanguageClient({
  endpoint: process.env.LANGUAGE_ENDPOINT,
  key: process.env.LANGUAGE_KEY,
  mode: process.env.SENTIMENT_MODE || 'api'
})

const db = new CosmosClient(process.env.COSMOS_CONN).database(process.env.COSMOS_DB || 'appdb')
const store = new SocialStore({ social: db.container('social'), follows: db.container('follows') })
const comments = new CommentService({ store, filter, language, moodMode: process.env.MOOD_MODE || 'summary' })

createApp({ comments, store, language, internalKey: process.env.INTERNAL_KEY })
  .listen(PORT, () => console.log(`social-svc on ${PORT}, sentiment mode ${language.mode}`))
