const crypto = require('crypto')
const {
  StorageSharedKeyCredential,
  generateBlobSASQueryParameters,
  BlobSASPermissions,
  SASProtocol
} = require('@azure/storage-blob')

const UPLOAD_MINUTES = 10
const READ_MINUTES = 60

// valet key pattern: the browser talks to Blob directly with a short SAS,
// so video bytes never pass through our containers
class BlobKeys {
  constructor (connStr, containerName = 'videos', clock = () => new Date()) {
    const parts = BlobKeys.parseConn(connStr)
    this.account = parts.AccountName
    this.cred = new StorageSharedKeyCredential(parts.AccountName, parts.AccountKey)
    this.baseUrl = `https://${parts.AccountName}.blob.${parts.EndpointSuffix || 'core.windows.net'}`
    this.containerName = containerName
    this.clock = clock
  }

  static parseConn (connStr) {
    const out = {}
    for (const bit of String(connStr || '').split(';')) {
      const at = bit.indexOf('=')
      if (at > 0) out[bit.slice(0, at)] = bit.slice(at + 1)
    }
    if (!out.AccountName || !out.AccountKey) throw new Error('STORAGE_CONN is missing AccountName or AccountKey')
    return out
  }

  static slug (text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chef'
  }

  /** Blob names are tied to the chef so one user cannot claim another's upload. */
  newBlobName (chefId, ext = 'mp4') {
    const safeExt = /^(mp4|webm|mov)$/.test(ext) ? ext : 'mp4'
    return `raw/${BlobKeys.slug(chefId)}/${crypto.randomUUID()}.${safeExt}`
  }

  sign (blobName, perms, minutes) {
    const now = this.clock()
    const startsOn = new Date(now.getTime() - 2 * 60 * 1000) // small skew allowance
    const expiresOn = new Date(now.getTime() + minutes * 60 * 1000)
    const sas = generateBlobSASQueryParameters({
      containerName: this.containerName,
      blobName,
      permissions: BlobSASPermissions.parse(perms),
      startsOn,
      expiresOn,
      protocol: SASProtocol.Https
    }, this.cred).toString()
    return { url: `${this.baseUrl}/${this.containerName}/${blobName}?${sas}`, expiresOn }
  }

  uploadUrl (chefId, ext) {
    const blobName = this.newBlobName(chefId, ext)
    const { url, expiresOn } = this.sign(blobName, 'cw', UPLOAD_MINUTES)
    return { blobName, uploadUrl: url, expiresOn }
  }

  // read links are made per request and never cached
  readUrl (blobName) {
    return this.sign(blobName, 'r', READ_MINUTES).url
  }
}

module.exports = { BlobKeys, UPLOAD_MINUTES, READ_MINUTES }
