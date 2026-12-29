# Plateful

Street-food clip sharing with a lively, self-moderating comments community. COM769 Coursework 2 (Ulster University), Mohammed Toufeeq, 20243746.

Every clip has a live **mood meter** built from comment sentiment, spam comments are hidden automatically, and trending tags come from what people write.

## Architecture

Three Node 22 microservices on one Azure Container Apps environment (italynorth):

| Service | Ingress | Job | Data |
|---|---|---|---|
| `gateway` | external | serves the HTML, reads the GitHub sign-in (Container Apps built-in auth), routes `/api/videos/*` and `/api/social/*` | none |
| `video-svc` | internal only | clip metadata, Blob SAS links (valet key), feed with in-memory cache-aside (60 s) | Cosmos `videos` (`/chefId`), Blob `videos` |
| `social-svc` | internal only | comments, likes, follows, naive Bayes spam filter, Azure AI Language (F0) sentiment and key phrases | Cosmos `social` (`/vid`), `follows` (`/follower`) |

Images are built by GitHub Actions and pushed to ghcr.io. CI runs the tests on every push, pull request and nightly, and only the services whose folders changed are rebuilt and redeployed.

## Run the tests

```bash
for s in gateway video-svc social-svc; do (cd $s && npm ci && npm test); done
```

## Spam filter

```bash
node scripts/train-spam.js
```

Trains on four UCI YouTube Spam Collection files and tests on the fifth (Shakira): precision 91.6%, recall 87.9%, F1 89.7%.

## Credits and licences

- Clips: Pexels (https://www.pexels.com/license/), creator credited on each clip.
- Comments: UCI YouTube Spam Collection, Alberto, Lochter and Almeida, CC BY 4.0 (`data/uci`).
