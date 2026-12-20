# experimental

A playground for ideas: imagine freely, experiment boldly, learn from every misstep, and simply play.

> [!WARNING]  
> This is just experimental at this point; it is still under development. Please do not use it with sensitive data for now; please wait for a
stable release.  
> It's mostly ideal for experimental and learning projects.**

# Projects

- [`weather-voodoo/`](./weather-voodoo/) — SvelteKit webapp for fused hour-by-hour weather forecasts along a route or at a fixed location, with trip-window scoring, activity recommendations, and shareable URLs. [Live](https://weather-voodoo.vercel.app) · [Docs](./weather-voodoo/README.md)
- [`solar-eclipse-2026/`](./solar-eclipse-2026/) — Interactive guide and physically-accurate simulator for the total solar eclipse of 12 August 2026, with contact times computed in-browser from NASA's Besselian elements for any point on Earth. [Docs](./solar-eclipse-2026/README.md)
- [`screen-narrator-d1/`](./screen-narrator-d1/) — Playground for testing Liquid AI's d1-ultra decision model as the "when to speak" gate of a screen narrator for blind users: synthetic screenshot benchmark, calibration report, live screen-sharing mode. [Results](https://screen-narrator-d1.vercel.app) · [Docs](./screen-narrator-d1/README.md)
- [`mermaid-actions/`](./mermaid-actions/) — Clickable actions declared inside plain Markdown + Mermaid files (open, jump, copy, toggle, reveal, ticket links), executed by a 90-line [Pele](https://pele.run/) viewer; GitHub and Obsidian degrade gracefully. [Docs](./mermaid-actions/README.md)
- [pi-artifacts](https://github.com/radumarias/pi-artifacts) (moved to its own repository) — Claude-style artifacts on Cloudflare: a Pi Durable agent per chat builds live dashboards whose pages pull real-time data through the chat's MCP connections.
- [`app-to-mcp/`](./app-to-mcp/) — Idea: show it a web or desktop app once and it compiles a typed, self-healing MCP server for it, with an MCP App cockpit for recording, review and approvals. [Roadmap](https://github.com/xoriors/experimental/issues?q=label%3Aapp-to-mcp) · [Docs](./app-to-mcp/README.md)
- [`formal-verification/rattle/`](./formal-verification/rattle/) — A cipher and its building blocks in [Rattle](https://github.com/anthropics/rattle), Anthropic's Rust-like verified language: XTEA, stream ciphers, rotations and a tag comparison, with machine-checked theorems (decryption undoes encryption, published test vectors, the two-time-pad leak) and machine-checked proofs that the code computes what they are about. A Rust crate is generated from the Rattle files, and its build fails when they change without it. [Docs](./formal-verification/rattle/README.md)
- [`llm-git-conflict-resolve/`](./llm-git-conflict-resolve/) — Use an LLM to resolve git merge conflicts
- [`llm-linter/`](./llm-linter/) — LLM-driven code linting
- [`llm-password-reset/`](./llm-password-reset/) — LLM password-reset experiment
- [`AI-agents-delegate-actions/`](./AI-agents-delegate-actions/) — Delegating actions across multiple agents
- [`ansible/`](./ansible/) · [`n8n/`](./n8n/) — infra + automation playgrounds

# Ideas

Feel free to add any of these [experimental projects](https://docs.google.com/spreadsheets/d/17baWfQ2YvJUX5tyLfYUYGlfdY7VBcjDA6Eef8oUAUbo/edit?usp=sharing) or propose new ideas.

## Contribute

Feel free to fork, change, and use it however you want. We always appreciate it if you build something interesting and feel like sharing pull requests.

How to contribute:
- Please see [CONTRIBUTING.md](https://github.com/xoriors/rencfs/blob/main/.github/CONTRIBUTING.md)

## Get in touch

- Part of [xorio](https://xorio.rs/)
- [hello@xorio.rs](mailto:hello@xorio.rs)
- [LinkedIn](https://www.linkedin.com/company/xorio)
