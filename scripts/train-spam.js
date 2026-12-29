// trains the spam filter on four UCI files and tests on the fifth (Shakira)
// also runs leave-one-file-out so the result is not down to one lucky split
// run from repo root: node scripts/train-spam.js

const fs = require('fs')
const path = require('path')
const { readCsv } = require('../social-svc/src/csv-reader')
const { SpamFilter, evaluate } = require('../social-svc/src/spam-filter')

const DATA_DIR = path.join(__dirname, '..', 'data', 'uci')
const TEST_FILE = 'Youtube05-Shakira.csv'
const MODEL_OUT = path.join(__dirname, '..', 'social-svc', 'model', 'spam-model.json')
const REPORT_OUT = path.join(__dirname, '..', 'data', 'spam-eval.json')

function loadFile (name) {
  return readCsv(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'))
    .map(r => ({ text: r.CONTENT, spam: r.CLASS === '1' }))
}

const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.csv')).sort()
const byFile = Object.fromEntries(files.map(f => [f, loadFile(f)]))
const pct = x => (x * 100).toFixed(1)

const trainRows = files.filter(f => f !== TEST_FILE).flatMap(f => byFile[f])
const filter = new SpamFilter().train(trainRows)
const main = evaluate(filter, byFile[TEST_FILE])

console.log(`trained on ${trainRows.length} comments, tested on ${byFile[TEST_FILE].length} (${TEST_FILE})`)
console.log(`precision ${pct(main.precision)}%  recall ${pct(main.recall)}%  F1 ${pct(main.f1)}%  accuracy ${pct(main.accuracy)}%`)
console.log(`tp ${main.tp} fp ${main.fp} fn ${main.fn} tn ${main.tn}`)

const folds = files.map(held => {
  const f = new SpamFilter().train(files.filter(x => x !== held).flatMap(x => byFile[x]))
  const m = evaluate(f, byFile[held])
  console.log(`  held out ${held.padEnd(26)} P ${pct(m.precision)}  R ${pct(m.recall)}  F1 ${pct(m.f1)}`)
  return { held, ...m }
})
const meanF1 = folds.reduce((s, m) => s + m.f1, 0) / folds.length
console.log(`mean F1 over ${folds.length} folds ${pct(meanF1)}%`)

fs.writeFileSync(MODEL_OUT, JSON.stringify(filter))
fs.writeFileSync(REPORT_OUT, JSON.stringify({ testFile: TEST_FILE, main, folds, meanF1, at: new Date().toISOString() }, null, 2))
console.log(`model written to ${path.relative(process.cwd(), MODEL_OUT)} (${Math.round(fs.statSync(MODEL_OUT).size / 1024)} KB)`)
