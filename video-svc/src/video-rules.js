const { BlobKeys } = require('./blob-keys')

const MAX_TITLE = 80
const MAX_TAGS = 5
const MAX_SIZE_MB = 60
const ALLOWED_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']

function cleanText (value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Checks a new clip's details before it goes into Cosmos. */
function checkNewVideo (body, chefId) {
  const errors = []
  const title = cleanText(body.title, MAX_TITLE)
  if (title.length < 3) errors.push('title needs at least 3 characters')

  const blobName = String(body.blobName || '')
  // must be a blob this chef was given a SAS for
  if (!blobName.startsWith(`raw/${BlobKeys.slug(chefId)}/`)) errors.push('blobName does not belong to this chef')

  const contentType = String(body.contentType || 'video/mp4')
  if (!ALLOWED_TYPES.includes(contentType)) errors.push('only mp4, webm or mov clips')

  const sizeMb = Number(body.sizeMb || 0)
  if (sizeMb > MAX_SIZE_MB) errors.push(`clip is over ${MAX_SIZE_MB} MB`)

  const tags = (Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(','))
    .map(t => cleanText(t, 24).toLowerCase().replace(/^#/, ''))
    .filter(Boolean)
    .slice(0, MAX_TAGS)

  if (errors.length) return { ok: false, errors }

  return {
    ok: true,
    clean: {
      title,
      dish: cleanText(body.dish, 40),
      city: cleanText(body.city, 40),
      credit: cleanText(body.credit, 80), // Pexels creator name for the licence credit
      tags,
      blobName,
      contentType,
      sizeMb: Math.round(sizeMb * 10) / 10
    }
  }
}

module.exports = { checkNewVideo, cleanText, MAX_TITLE, MAX_SIZE_MB, ALLOWED_TYPES }
