const { MoodMeter } = require('./mood-meter')

const MAX_BODY = 500

class CommentService {
  constructor ({ store, filter, language, moodMode = 'summary' }) {
    this.store = store
    this.filter = filter
    this.language = language
    // 'scan' keeps the old read path so both can be measured on one build
    this.moodMode = moodMode
  }

  static cleanBody (text) {
    return String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_BODY)
  }

  /** Spam check first, then sentiment and key phrases, then store. */
  async post ({ vid, login, body }) {
    const text = CommentService.cleanBody(body)
    if (!text) return { error: 'comment is empty' }

    const spamScore = this.filter.score(text)
    const isSpam = spamScore >= 0.5

    // spam never reaches the Language API, which saves the small F0 quota
    const mood = isSpam ? {} : await this.language.analyse(text)

    const saved = await this.store.addComment({
      vid,
      login,
      body: text,
      isSpam,
      spamScore: Math.round(spamScore * 1000) / 1000,
      sentiment: mood.sentiment,
      posScore: mood.posScore,
      negScore: mood.negScore,
      sentSource: mood.source,
      phrases: mood.phrases
    })

    return {
      id: saved.id,
      createdAt: saved.createdAt,
      hidden: isSpam,
      spamScore: Math.round(spamScore * 1000) / 1000,
      sentiment: mood.sentiment || null,
      sentSource: mood.source || null
    }
  }

  async forVideo (vid) {
    const ru = { total: 0 }
    if (this.moodMode === 'scan') {
      const [comments, moodData] = await Promise.all([
        this.store.visibleComments(vid, 50, ru),
        this.store.moodRows(vid, ru)
      ])
      return { comments: tidy(comments), mood: MoodMeter.from(moodData.rows), hiddenAsSpam: moodData.hidden, ru: ru.total }
    }
    const [comments, totals] = await Promise.all([
      this.store.visibleComments(vid, 50, ru),
      this.store.moodTotals(vid, ru)
    ])
    return { comments: tidy(comments), mood: MoodMeter.fromTotals(totals), hiddenAsSpam: totals.hidden, ru: ru.total }
  }
}

function tidy (comments) {
  return comments.map(c => ({ ...c, phrases: c.phrases || [] }))
}

module.exports = { CommentService, MAX_BODY }
