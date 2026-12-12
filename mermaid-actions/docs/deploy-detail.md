---
title: Deploy to Vercel
vars: { scope: xoriors-staging }
---

# Deploy to Vercel

This document is opened from the Deployment detail node in `deploy-flow.md`.

```mermaid
flowchart LR
  pull[vercel pull] --> build[vercel build --prod]
  build --> deploy[vercel deploy --prebuilt --prod]
  deploy --> alias[Alias to weather-voodoo.vercel.app]

  click pull href "action:copy?text=vercel%20pull%20--environment%20production%20--scope%20%24%7Bscope%7D" "Copy the pull command"
  click build href "action:copy?text=vercel%20build%20--prod" "Copy the build command"
  click deploy href "action:copy?text=vercel%20deploy%20--prebuilt%20--prod" "Copy the deploy command"
```

Every step copies its command. `action:diagram?f=./file.md` opens a Markdown diagram in this
folder; the viewer adds a breadcrumb and a back button so you can return to this flow.
