// turns stored comment sentiment into the 0 to 100 gauge on each clip

const MOOD_LABELS = [
  { min: 65, label: 'loving it' },
  { min: 45, label: 'mixed' },
  { min: 0, label: 'not impressed' }
]

class MoodMeter {
  /** rows: [{ posScore, negScore }] for visible comments only */
  static from (rows) {
    const scored = rows.filter(r => r.posScore != null && r.negScore != null)
    if (!scored.length) return { moodScore: null, label: 'no comments yet', counted: 0 }

    const sum = scored.reduce((total, r) => total + (Number(r.posScore) - Number(r.negScore)), 0)
    return MoodMeter.fromTotals({ n: scored.length, sum })
  }

  /** Same gauge from running totals: n scored comments and the sum of (pos - neg). */
  static fromTotals ({ n, sum }) {
    if (!n) return { moodScore: null, label: 'no comments yet', counted: 0 }
    // avg sits between -1 and 1, shift it onto the gauge
    const moodScore = Math.round((sum / n + 1) * 50)
    const label = MOOD_LABELS.find(m => moodScore >= m.min).label
    return { moodScore, label, counted: n }
  }
}

module.exports = { MoodMeter, MOOD_LABELS }
