// Container Apps built-in auth sits in front of the gateway and passes the
// signed-in user as a base64 JSON header. GitHub gives no name claim, so the
// login comes from urn:github:login (same issue Sazzad hit with Functions)

const LOGIN_CLAIMS = ['urn:github:login', 'preferred_username', 'name']

function readPrincipal (req, devUser) {
  const raw = req.get('x-ms-client-principal')
  if (raw) {
    try {
      const p = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))
      const claims = p.claims || []
      for (const typ of LOGIN_CLAIMS) {
        const hit = claims.find(c => c.typ === typ && c.val)
        if (hit) return { login: tidyLogin(hit.val), provider: p.auth_typ || 'github' }
      }
    } catch (err) {
      console.warn('bad principal header', err.message)
    }
  }
  const name = req.get('x-ms-client-principal-name')
  if (name) return { login: tidyLogin(name), provider: req.get('x-ms-client-principal-idp') || 'github' }

  // only for running in the codespace, never set in Azure
  if (devUser) return { login: tidyLogin(devUser), provider: 'dev' }
  return null
}

function tidyLogin (val) {
  return String(val).trim().toLowerCase().replace(/[^a-z0-9_.:-]/g, '').slice(0, 64)
}

module.exports = { readPrincipal, tidyLogin }
