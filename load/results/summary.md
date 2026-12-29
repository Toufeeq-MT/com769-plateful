# Load test results (k6 v2.4.0 from Azure Cloud Shell, 29 Dec 2026, UTC)

Raw k6 summaries stayed in Cloud Shell (`~/res/*.json`); these are the numbers taken from them.
Replicas come from the Azure Monitor `Replicas` metric, RU from Cosmos `TotalRequestUnits`.

| Run | Window (UTC) | Profile | Requests | Rate | p50 | p95 | Max | Failed |
|---|---|---|---|---|---|---|---|---|
| baseline | 17:33:27 to 17:37:29 | feed, 20 users, 1 s think, cache on | 3,723 | 15.5/s | 121 ms | 188 ms | 829 ms | 0% |
| burst | 17:38:52 to 17:40:52 | feed, 100 users, no think, cache on | 11,936 | 99.4/s | 399 ms | 2,337 ms | 30,462 ms | 0% |
| nocache | 17:42:20 to 17:46:22 | feed, 20 users, FEED_CACHE_TTL_MS=0 | 3,670 | 15.2/s | 133 ms | 181 ms | 758 ms | 0% |
| burst2 | 18:01:57 to 18:03:57 | as burst, gateway 20 conc / max 8, video-svc 15 conc / max 6 | 10,969 | 91.4/s | 300 ms | 2,393 ms | 28,503 ms | 0% |
| comments | 18:09:43 to 18:11:45 | 60 users, read + write, THINK=3, SENTIMENT_MODE=local | 3,070 | 25/s | 170 ms | 1,893 ms | 6,480 ms | 0% |

- Cosmos RU, baseline with cache: 33 RU in 4 minutes. Same profile without cache: 11,902 RU.
- Replicas per minute, burst: gateway 1,1,1,1,4,4 (cap 4). burst2: gateway 1,1,1,1,5,8,8, video-svc 1,1,1,1,3,6,6.
- burst2, App Insights per 20 s: video-svc p95 2 to 3 ms all the way through; gateway p50 700 to 1,000 ms on one replica, 7 ms once 5 to 7 were up.
- comments: social-svc scaled 0,1,1,2,2,2; Cosmos peaked at 18,700 RU/min (about 312 RU/s), no 429s. The 1,536 test comments were deleted afterwards.

## Optimisation results (30 Dec 2026, early hours Dhaka; times UTC 29 Dec)

| Run | Window (UTC) | Change | Requests | Rate | p50 | p95 | Max | Failed |
|---|---|---|---|---|---|---|---|---|
| burst3 | 18:28:46 to 18:30:46 | gateway 0.5 vCPU / 1 GiB (was 0.25 / 0.5), same scale rules as burst2 | 41,644 | 347/s | 122 ms | 673 ms | 4,267 ms | 0% |

- burst3 replicas per minute: gateway 1,1,1,8,8; video-svc 0,0,1,6,6.
- Comment read RU per clip (x-ru header, 10 clips, same build b7d08f8):
  - MOOD_MODE=scan: 9.33 to 10.99 RU per read.
  - summary doc (default): 17.76 to 19.42 RU on the first read (builds the doc once), then 4.09 to 5.16 RU per read. Mood scores identical in both modes.
