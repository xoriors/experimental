---
title: Mermaid Actions demo
vars: { project: mermaid-actions, env: staging, scope: xoriors-staging }
---

# Mermaid Actions demo

Use the diagrams below to try each feature. Click the diagram nodes, not the labels in this prose.

## Copy a command from frontmatter

Click **Deploy**. The copied command should include `xoriors-staging`, taken from the `scope`
frontmatter variable above.

```mermaid
flowchart LR
  start([Start]) --> build[Build] --> deploy[Deploy]
  deploy --> done([Done])
  deploy --> details[Drill down]
  deploy --> source[Open this demo in VS Code]

  click deploy href "action:copy?text=vercel deploy --prod --scope %24%7Bscope%7D" "Copy a templated command"
  click done href "action:highlight?path=start,build,deploy,done" "Highlight the successful route"
  click details href "action:diagram?f=./demo-detail.md" "Open the nested diagram"
  click source href "vscode://file/Users/calinfota/CDL/experimental/mermaid-actions/docs/demo.md" "Open this demo source in VS Code"
```

## Highlight and clear a route

Click **Done** to show the selected path, the `env: staging` badge, and dim the other nodes. Use
**Clear highlight** in the status bar to restore the diagram.

## Drill down and return

Click **Drill down** above. The detail page shows a breadcrumb and a **Back to demo** button.

## Step through items

Click **Advance** repeatedly. The current item gets an outline, completed items dim, and the action
wraps to the first item after the last one.

```mermaid
flowchart LR
  idle[Idle] --> running[Running] --> done[Done]
  click idle href "action:step?path=idle,running,done" "Advance one step"
```

## Step through a state machine

Use the **Advance state machine** link below the diagram to move the highlight across its named states.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> running
  running --> done
```

[Advance state machine](action:step?path=idle,running,done)

For VS Code, the demo link uses this workspace's absolute path. If your checkout is elsewhere,
replace the path in the Mermaid source with your local absolute path.

## Step through sequence messages

Open the **Client** participant menu and choose **Advance messages** repeatedly. The action cycles
the visual highlight through the sequence's message lines and labels.

```mermaid
sequenceDiagram
  participant Client
  participant Server
  link Client: Advance messages @ action:step?path=messageLine0,messageText0,messageLine1,messageText1
  Client->>Server: Request
  Server-->>Client: Response
```
