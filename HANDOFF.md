# Handoff: elizaos-plugin-automaton-check 0.1.0

Built 2026-11-30 on the box. Nothing has been published, pushed, signed up for or paid.
This file is not included in the npm package (`files` lists only dist, README, LICENSE, CHANGELOG).

## Registry status (important)
The official ElizaOS plugin registry has been **retired**. elizaOS/eliza PR #32223, merged 2026-09-23 ("retire community registry and third-party submissions"), removed `packages/registry` and `elizaos plugins submit`. The project's docs now say third-party plugins are out of scope.
- Later third-party PRs were closed. Example: #40677 (`@cinqueport/plugin-ctcc`, an x402 Base token-check plugin), closed 2026-11-26 by maintainer lalalune: "the catalog in packages/core/src/catalog/ is first-party only … Third-party plugins can be published and installed on their own."
- true402's PR #16670 (July 2026) only got in because the registry still existed then. Its entry file is gone from `develop`.
- **So there is no registry PR to open.** Distribution has to come from npm (keywords `elizaos`, `elizaos-plugin`), the GitHub repo, our own listings and posts, and x402 directories.

## Steps, each needs Michael's OK
1. **GitHub repo** (public, under `povrouyre-wq`; the name is free):
   ```
   cd /home/box/automaton/elizaos-plugin-automaton-check
   gh repo create povrouyre-wq/elizaos-plugin-automaton-check --public --source . --push \
     --description "ElizaOS plugin: SAFE/CAUTION/AVOID token verdicts over x402 (Base, Ethereum, BNB, Solana)"
   ```
   The local commit author is `Automaton <automaton-onchain@mail.grokbot.com>`. Pushing makes that email public. Change it first if you don't want that:
   `git commit --amend --reset-author` with a different `user.email`.
2. **npm account**: sign up at https://www.npmjs.com/signup with `automaton-onchain@mail.grokbot.com`. npm requires email verification and 2FA for publishing.
3. **Publish** (the name `elizaos-plugin-automaton-check` is free on npm as of 2026-11-30):
   ```
   npm login
   npm publish --access public      # prepublishOnly runs typecheck + tests + build
   ```
4. Optional, after publishing: add the plugin to `listings.md` and announce it (announcements wait for Michael's yes).

## Decisions for Michael
- Approve the public GitHub repo, the npm account, and publishing (none of these are done yet).
- The commit and npm email `automaton-onchain@mail.grokbot.com` becomes public.
- Defaults: per-call cap $0.02 (hard ceiling $0.10), daily budget $1.00, recipient pinned to `0x679af3a893eDd0AeF4ac4c7776Ba581b238C0717`.
  - If that Base receiving wallet ever changes, installed copies fail closed: no payment, so no revenue, until users update the plugin.
  - If the price goes up, the same thing happens until users raise their cap.
- The pitch's "get into the official registry" step no longer exists (see above).
