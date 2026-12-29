// gateway entry point, the only service with external ingress
if (process.env.APPLICATIONINSIGHTS_CONNECTION_STRING) {
  require('applicationinsights').setup().setAutoCollectConsole(true).start()
}

const { createApp } = require('./app')
const { ServiceProxy } = require('./service-proxy')

const PORT = process.env.PORT || 3000
const KEY = process.env.INTERNAL_KEY

// inside the Container Apps environment the app name works as the host name
const videoProxy = new ServiceProxy(process.env.VIDEO_SVC_URL || 'http://video-svc', { internalKey: KEY })
const socialProxy = new ServiceProxy(process.env.SOCIAL_SVC_URL || 'http://social-svc', { internalKey: KEY })

createApp({ videoProxy, socialProxy, devUser: process.env.DEV_USER, seedKey: process.env.SEED_KEY })
  .listen(PORT, () => console.log(`gateway on ${PORT}`))
