// deletes the comments the k6 comment test leaves behind (authors yt:k6user1, yt:k6user2, ...)
// needs COSMOS_CONN, DRY=1 only counts them
// node scripts/remove-load-comments.js

const { CosmosClient } = require('../social-svc/node_modules/@azure/cosmos')

const PREFIX = 'yt:k6user'

async function main () {
  if (!process.env.COSMOS_CONN) throw new Error('set COSMOS_CONN first')
  const social = new CosmosClient(process.env.COSMOS_CONN).database(process.env.COSMOS_DB || 'appdb').container('social')
  const { resources } = await social.items.query({
    query: 'SELECT c.id, c.vid FROM c WHERE c.type = "comment" AND STARTSWITH(c.login, @prefix)',
    parameters: [{ name: '@prefix', value: PREFIX }]
  }).fetchAll()
  console.log(`found ${resources.length} load-test comments`)
  if (process.env.DRY) return

  let done = 0
  // one at a time on purpose, the SDK retries 429s and the RU budget is shared
  for (const doc of resources) {
    await social.item(doc.id, doc.vid).delete()
    done++
    if (done % 500 === 0) console.log(`deleted ${done}`)
  }
  console.log(`deleted ${done}`)
}

main().catch(err => { console.error(err.message); process.exit(1) })
