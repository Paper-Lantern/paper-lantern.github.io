# Paper Lantern

Field logs, open-source tools, and essays on building with AI agents and designing undefined experiences.

- **Site:** https://paper-lantern.github.io/
- **Tools:** [`harness-maze`](https://github.com/Paper-Lantern/harness-maze)

## Local Build & Checks

Requires Node.js 18+ (zero runtime dependencies).

```bash
node tools/security-gate.mjs
node tools/build.mjs
node tools/post-bsky.mjs social/<thread>.json --dry-run
node tools/post-devto.mjs posts/<post>.md --dry-run
node tools/post-x.mjs social/<thread>.json --dry-run   # optional
```
