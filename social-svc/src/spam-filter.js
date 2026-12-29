// multinomial naive Bayes, trained on four UCI YouTube comment files and tested on the fifth
// small enough to load at start-up from model/spam-model.json

const SPAM_THRESHOLD = 0.5
const MIN_TOKEN = 2

class SpamFilter {
  constructor () {
    this.docs = { spam: 0, ham: 0 }
    this.counts = { spam: {}, ham: {} }
    this.totals = { spam: 0, ham: 0 }
    this.vocab = new Set()
  }

  static tokenise (text) {
    const cleaned = String(text || '')
      .toLowerCase()
      .replace(/<[^>]+>/g, ' ') // UCI text has some html like <br />
      .replace(/https?:\/\/\S+|www\.\S+|\b\S+\.(com|net|org|ly)\b\S*/g, ' xurlx ')
      .replace(/\d+/g, ' xnumx ')
    const words = cleaned.match(/[a-z']+|xurlx|xnumx|[!?$]/g) || []
    return words.filter(w => w.length >= MIN_TOKEN || /[!?$]/.test(w))
  }

  /** rows: [{ text, spam: true|false }] */
  train (rows) {
    for (const { text, spam } of rows) {
      const label = spam ? 'spam' : 'ham'
      this.docs[label]++
      for (const tok of SpamFilter.tokenise(text)) {
        this.counts[label][tok] = (this.counts[label][tok] || 0) + 1
        this.totals[label]++
        this.vocab.add(tok)
      }
    }
    return this
  }

  logLikelihood (tokens, label) {
    const v = this.vocab.size || 1
    const total = this.totals[label]
    let sum = Math.log(this.docs[label] / (this.docs.spam + this.docs.ham))
    for (const tok of tokens) {
      // laplace smoothing so unseen words do not zero everything
      sum += Math.log(((this.counts[label][tok] || 0) + 1) / (total + v))
    }
    return sum
  }

  /** Probability (0 to 1) that a comment is spam. */
  score (text) {
    if (!this.docs.spam || !this.docs.ham) return 0
    const tokens = SpamFilter.tokenise(text)
    const s = this.logLikelihood(tokens, 'spam')
    const h = this.logLikelihood(tokens, 'ham')
    // softmax over the two log scores, written this way to avoid overflow
    return 1 / (1 + Math.exp(h - s))
  }

  isSpam (text) {
    return this.score(text) >= SPAM_THRESHOLD
  }

  toJSON () {
    return { docs: this.docs, counts: this.counts, totals: this.totals, vocab: [...this.vocab] }
  }

  static fromJSON (obj) {
    const f = new SpamFilter()
    f.docs = obj.docs
    f.counts = obj.counts
    f.totals = obj.totals
    f.vocab = new Set(obj.vocab)
    return f
  }
}

/** precision, recall and F1 with spam as the positive class */
function evaluate (filter, rows) {
  let tp = 0; let fp = 0; let fn = 0; let tn = 0
  for (const { text, spam } of rows) {
    const guess = filter.isSpam(text)
    if (guess && spam) tp++
    else if (guess && !spam) fp++
    else if (!guess && spam) fn++
    else tn++
  }
  const precision = tp / ((tp + fp) || 1)
  const recall = tp / ((tp + fn) || 1)
  const f1 = (2 * precision * recall) / ((precision + recall) || 1)
  return { tp, fp, fn, tn, precision, recall, f1, accuracy: (tp + tn) / (rows.length || 1) }
}

module.exports = { SpamFilter, evaluate, SPAM_THRESHOLD }
