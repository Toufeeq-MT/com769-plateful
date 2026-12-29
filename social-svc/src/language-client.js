// calls Azure AI Language (F0) for sentiment and key phrases
// F0 has a small quota, so there is a local fallback and a cool-off after a 429

const API_VERSION = '2023-04-01'
const COOL_OFF_MS = 60 * 1000
const GOOD_WORDS = ['delicious', 'tasty', 'love', 'loved', 'amazing', 'yummy', 'best', 'great', 'nice', 'fresh', 'perfect', 'wow', 'good', 'crispy', 'juicy', 'awesome']
const BAD_WORDS = ['bad', 'cold', 'bland', 'gross', 'worst', 'awful', 'salty', 'overpriced', 'dirty', 'hate', 'boring', 'soggy', 'stale', 'greasy', 'raw', 'terrible']

class LanguageClient {
  constructor ({ endpoint, key, mode = 'api', fetchImpl = fetch, clock = Date.now }) {
    this.endpoint = String(endpoint || '').replace(/\/$/, '')
    this.key = key
    // mode 'local' is used during load tests so the F0 quota is not burnt
    this.mode = this.endpoint && this.key ? mode : 'local'
    this.fetch = fetchImpl
    this.clock = clock
    this.pausedUntil = 0
    this.stats = { api: 0, local: 0, throttled: 0, failed: 0 }
  }

  async call (kind, text) {
    const res = await this.fetch(`${this.endpoint}/language/:analyze-text?api-version=${API_VERSION}`, {
      method: 'POST',
      headers: { 'Ocp-Apim-Subscription-Key': this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind,
        analysisInput: { documents: [{ id: '1', language: 'en', text }] }
      })
    })
    if (res.status === 429) {
      const err = new Error('language quota hit')
      err.status = 429
      throw err
    }
    if (!res.ok) throw new Error(`language api ${res.status}`)
    const body = await res.json()
    const doc = body.results && body.results.documents && body.results.documents[0]
    if (!doc) throw new Error('language api gave no document')
    return doc
  }

  /** Returns { sentiment, posScore, negScore, phrases, source }. */
  async analyse (text) {
    if (this.mode === 'local' || this.clock() < this.pausedUntil) return this.localGuess(text)
    try {
      const [sent, keys] = await Promise.all([
        this.call('SentimentAnalysis', text),
        this.call('KeyPhraseExtraction', text)
      ])
      this.stats.api++
      return {
        sentiment: sent.sentiment,
        posScore: sent.confidenceScores.positive,
        negScore: sent.confidenceScores.negative,
        phrases: (keys.keyPhrases || []).slice(0, 5).map(p => p.toLowerCase()),
        source: 'language'
      }
    } catch (err) {
      if (err.status === 429) {
        this.stats.throttled++
        this.pausedUntil = this.clock() + COOL_OFF_MS
      } else {
        this.stats.failed++
        console.warn('language call failed, using local guess:', err.message)
      }
      return this.localGuess(text)
    }
  }

  // rough word-list guess, only a fallback, it is not meant to be clever
  localGuess (text) {
    this.stats.local++
    const words = String(text).toLowerCase().match(/[a-z']+/g) || []
    const good = words.filter(w => GOOD_WORDS.includes(w)).length
    const bad = words.filter(w => BAD_WORDS.includes(w)).length
    const total = good + bad
    const posScore = total ? good / total : 0.5
    const negScore = total ? bad / total : 0.5
    const sentiment = posScore > 0.6 ? 'positive' : negScore > 0.6 ? 'negative' : 'neutral'
    const phrases = (String(text).match(/#[a-z0-9_]{2,24}/gi) || []).map(t => t.slice(1).toLowerCase())
    return { sentiment, posScore, negScore, phrases, source: 'local' }
  }
}

module.exports = { LanguageClient, API_VERSION }
