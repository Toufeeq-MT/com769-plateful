// Plateful front end, plain JS so there is no build step
const GAUGE_LEN = 158 // length of the semicircle path, roughly pi * 50
const REFRESH_MS = 15000

const $ = id => document.getElementById(id)

async function api (path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || (data.errors || []).join(', ') || `request failed (${res.status})`)
  return data
}

function esc (text) {
  const d = document.createElement('div')
  d.textContent = text == null ? '' : String(text)
  return d.innerHTML
}

class MoodGauge {
  show (mood, hidden) {
    const score = mood.moodScore
    const fill = $('gaugeFill')
    if (score == null) {
      fill.style.strokeDasharray = `0 ${GAUGE_LEN}`
      $('gaugeNum').textContent = '--'
    } else {
      fill.style.strokeDasharray = `${(score / 100) * GAUGE_LEN} ${GAUGE_LEN}`
      fill.style.stroke = score >= 65 ? '#4F772D' : score >= 45 ? '#F2A541' : '#B23A48'
      $('gaugeNum').textContent = score
    }
    $('gaugeLabel').textContent = mood.label
    $('spamNote').textContent = hidden ? `${hidden} spam comment${hidden === 1 ? '' : 's'} hidden automatically` : ''
  }
}

class PlatefulPage {
  constructor () {
    this.me = { signedIn: false }
    this.clips = []
    this.current = null
    this.gauge = new MoodGauge()
  }

  async start () {
    this.bind()
    await this.loadMe()
    await Promise.all([this.loadFeed(), this.loadTrending()])
    // keeps the gauge moving while people comment
    setInterval(() => { if (this.current) this.loadComments() }, REFRESH_MS)
  }

  bind () {
    $('uploadBtn').onclick = () => $('uploadModal').classList.add('is-active')
    document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => $('uploadModal').classList.remove('is-active') })
    $('uploadForm').onsubmit = e => { e.preventDefault(); this.upload() }
    $('commentForm').onsubmit = e => { e.preventDefault(); this.postComment() }
  }

  async loadMe () {
    try { this.me = await api('/api/me') } catch (err) { this.me = { signedIn: false } }
    if (this.me.signedIn) {
      $('authBox').innerHTML = `<span class="mr-2">@${esc(this.me.login)}</span><a class="button is-light is-small" href="/.auth/logout?post_logout_redirect_uri=/">Sign out</a>`
      $('uploadBtn').classList.remove('is-hidden')
    }
  }

  async loadFeed () {
    try {
      const { items } = await api('/api/videos/feed')
      this.clips = items
      $('feedNote').textContent = `${items.length} clips`
      this.renderFeed()
      if (items.length) this.loadLikes()
    } catch (err) {
      $('feedNote').textContent = 'feed unavailable, try again shortly'
    }
  }

  renderFeed () {
    $('feed').innerHTML = this.clips.map(c => `
      <article class="pf-card" data-vid="${esc(c.id)}">
        <video src="${esc(c.playUrl)}" preload="metadata" muted loop playsinline controls></video>
        <div class="pf-card-body">
          <div class="pf-card-title">${esc(c.title)}</div>
          <div class="pf-chef">@${esc(c.chefId)}${c.city ? ' in ' + esc(c.city) : ''}</div>
          <div>${(c.tags || []).map(t => `<span class="pf-pill">#${esc(t)}</span>`).join('')}</div>
          <button class="pf-like" data-like="${esc(c.id)}">&#9829; <span id="likes-${esc(c.id)}">0</span></button>
          ${c.credit ? `<div class="is-size-7 has-text-grey">Video: ${esc(c.credit)} (Pexels)</div>` : ''}
        </div>
      </article>`).join('')

    $('feed').querySelectorAll('.pf-card').forEach(card => {
      card.onclick = e => { if (!e.target.closest('[data-like]')) this.select(card.dataset.vid) }
    })
    $('feed').querySelectorAll('[data-like]').forEach(b => { b.onclick = () => this.like(b.dataset.like) })
  }

  async loadLikes () {
    try {
      const counts = await api('/api/social/likes?vids=' + this.clips.map(c => c.id).join(','))
      for (const c of this.clips) {
        const el = $(`likes-${c.id}`)
        if (el) el.textContent = counts[c.id] || 0
      }
    } catch (err) { /* likes are nice to have, the feed still works without them */ }
  }

  async like (vid) {
    if (!this.me.signedIn) return alertSignIn()
    try {
      const out = await api(`/api/social/videos/${vid}/likes`, { method: 'POST' })
      $(`likes-${vid}`).textContent = out.likes
    } catch (err) { console.warn(err.message) }
  }

  select (vid) {
    this.current = this.clips.find(c => c.id === vid)
    document.querySelectorAll('.pf-card').forEach(c => c.classList.toggle('is-active', c.dataset.vid === vid))
    $('panelTitle').textContent = this.current ? this.current.title : 'Comments'
    $('commentForm').classList.toggle('is-hidden', !this.me.signedIn)
    this.loadComments()
  }

  async loadComments () {
    if (!this.current) return
    try {
      const out = await api(`/api/social/videos/${this.current.id}/comments`)
      this.gauge.show(out.mood, out.hiddenAsSpam)
      $('comments').innerHTML = out.comments.map(c => `
        <li><span class="pf-dot ${esc(c.sentiment || 'neutral')}"></span><span class="who">@${esc(c.login)}</span>
        <div>${esc(c.body)}</div></li>`).join('') || '<li class="has-text-grey">No comments yet</li>'
    } catch (err) {
      $('comments').innerHTML = '<li class="has-text-grey">Comments are waking up, try again in a moment</li>'
    }
  }

  async postComment () {
    const input = $('commentInput')
    $('commentMsg').textContent = 'checking...'
    try {
      const out = await api(`/api/social/videos/${this.current.id}/comments`, { method: 'POST', body: { body: input.value } })
      $('commentMsg').textContent = out.hidden
        ? 'That looked like spam, so it was hidden.'
        : `Posted (${out.sentiment || 'neutral'}).`
      input.value = ''
      await Promise.all([this.loadComments(), this.loadTrending()])
    } catch (err) {
      $('commentMsg').textContent = err.message
    }
  }

  async loadTrending () {
    try {
      const { tags } = await api('/api/social/trending')
      $('trending').innerHTML = tags.slice(0, 8).map(t => `<span class="tag">#${esc(t.tag.replace(/\s+/g, ''))}</span>`).join('')
    } catch (err) { $('trending').innerHTML = '' }
  }

  // upload goes browser -> Blob directly with the SAS, then the details go to video-svc
  async upload () {
    const file = $('fileInput').files[0]
    const msg = $('uploadMsg')
    if (!file) return
    if (file.size > 60 * 1024 * 1024) { msg.textContent = 'Clip is over 60 MB'; return }
    try {
      msg.textContent = 'getting an upload link...'
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase()
      const sas = await api('/api/videos/upload-url', { method: 'POST', body: { ext } })
      await putBlob(sas.uploadUrl, file, pct => {
        $('uploadBar').classList.remove('is-hidden')
        $('uploadBar').value = pct
        msg.textContent = `uploading ${pct}%`
      })
      msg.textContent = 'saving details...'
      await api('/api/videos', {
        method: 'POST',
        body: {
          title: $('titleInput').value,
          dish: $('dishInput').value,
          city: $('cityInput').value,
          tags: $('tagsInput').value,
          credit: $('creditInput').value,
          blobName: sas.blobName,
          contentType: file.type || 'video/mp4',
          sizeMb: file.size / 1024 / 1024
        }
      })
      msg.textContent = 'Done!'
      $('uploadForm').reset()
      $('uploadBar').classList.add('is-hidden')
      $('uploadModal').classList.remove('is-active')
      await this.loadFeed()
    } catch (err) {
      msg.textContent = err.message
    }
  }
}

// XHR rather than fetch, fetch has no upload progress
function putBlob (url, file, onPct) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('x-ms-blob-type', 'BlockBlob')
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4')
    xhr.upload.onprogress = e => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)) }
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`blob upload failed (${xhr.status})`)))
    xhr.onerror = () => reject(new Error('blob upload failed, check CORS on the storage account'))
    xhr.send(file)
  })
}

function alertSignIn () {
  window.location.href = '/.auth/login/github?post_login_redirect_uri=/'
}

new PlatefulPage().start()
