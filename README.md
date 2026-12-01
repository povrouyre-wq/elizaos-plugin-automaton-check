# elizaos-plugin-automaton-check

A pre-trade token check for [ElizaOS](https://github.com/elizaOS/eliza) agents. When a chat contains a token contract address, the agent can buy Automaton's **SAFE / CAUTION / AVOID** verdict for it and pay per call over [x402](https://x402.org) in USDC on Base. You don't need an account or an API key. The agent's wallet authorizes each payment, and a hard cap limits what any one call can cost.

| Chain | What you get | Endpoint | Price |
|---|---|---|---|
| Base, Ethereum, BNB Chain | Verdict, sell simulation (buy/sell tax, honeypot), owner/proxy/mint/pause/blacklist, LP burned or locked %, top-10 holders, copycat flag | `GET /v1/{base\|ethereum\|bsc}/verdict?token=0x…` | $0.02 |
| Solana (SPL, Token-2022, pump.fun) | Verdict, mint/freeze authority, mutable metadata, Token-2022 traps, holders, liquidity, copycat flag (no sell simulation) | `GET /v1/solana/verdict?token=<mint>` | $0.02 |
| Arbitrum, Optimism, Polygon, Avalanche | Contract-risk heuristics: Sourcify verification, proxy/admin, owner type, mint/pause/blacklist/fee functions, copycat flag. **Not** a full verdict | `GET /v1/{chain}/contract-risk?address=0x…` | $0.005 |

Service: `https://automaton-tx-explainer.vercel.app` ([OpenAPI](https://automaton-tx-explainer.vercel.app/openapi.json)). You pay for all checks in USDC on Base, including the Solana ones. The service doesn't charge when the input isn't a token, has no pool, or the simulation is inconclusive.

## Install

```bash
npm i elizaos-plugin-automaton-check
```

Until the npm release is out, install straight from GitHub (it builds on install):

```bash
npm i github:povrouyre-wq/elizaos-plugin-automaton-check
```

Add the plugin to your character and give it a Base wallet that holds a little USDC. The facilitator pays the gas, so the wallet only needs USDC. One dollar covers 50 verdicts.

```jsonc
{
  "name": "MyTrader",
  "plugins": ["elizaos-plugin-automaton-check"],
  "settings": {
    "AUTOMATON_MAX_PAYMENT_USDC": "0.02",
    "AUTOMATON_DAILY_BUDGET_USDC": "1.00",
    "AUTOMATON_DEFAULT_EVM_CHAIN": "base",
    "secrets": { "AUTOMATON_PAYER_PRIVATE_KEY": "0x…" }
  }
}
```

You can also register the plugin in code:

```ts
import automatonCheck from "elizaos-plugin-automaton-check";
// character.plugins / runtime plugins: [automatonCheck]
```

Use a separate hot wallet that holds only what you're willing to spend. Don't use your main wallet.

## Configuration

| Setting | Default | Meaning |
|---|---|---|
| `AUTOMATON_PAYER_PRIVATE_KEY` | (required) | Private key of the Base wallet that pays. Without it, the action refuses and makes no network call. |
| `AUTOMATON_MAX_PAYMENT_USDC` | `0.02` | **Hard per-call cap.** If the 402 quote is higher, the plugin refuses before signing anything. The value can't go above **0.10** (anything higher is clamped). An invalid value (`abc`, `-1`) **turns auto-pay off**; it never removes the limit. |
| `AUTOMATON_DAILY_BUDGET_USDC` | `1.00` | Maximum USDC the plugin will sign in one UTC day, per process. `0` turns auto-pay off. |
| `AUTOMATON_DEFAULT_EVM_CHAIN` | (unset) | Chain to assume for a bare `0x…` address when the message doesn't name one. If you leave it unset, the agent asks which chain instead of paying. |
| `AUTOMATON_BASE_URL` | `https://automaton-tx-explainer.vercel.app` | Service URL. Must be https. Plain http is allowed only on localhost. |
| `AUTOMATON_EXPECTED_PAY_TO` | `0x679af3a893eDd0AeF4ac4c7776Ba581b238C0717` | The only Base address the plugin will pay. A 402 that asks for payment to any other address is refused. |

The default cap equals the $0.02 price exactly. On Base, x402 `exact` payments carry no fee for the payer (the facilitator sponsors gas), so you don't need a buffer. If the price ever goes up, checks fail closed until you raise the cap yourself.

## What the action does

**`CHECK_TOKEN`** (similes: `RUG_CHECK`, `TOKEN_VERDICT`, `IS_THIS_TOKEN_SAFE`, `HONEYPOT_CHECK`, `SCAM_CHECK`, `AUTOMATON_CHECK_TOKEN`)

1. `validate` returns true when the message contains an EVM address (`0x` + 40 hex) or a Solana mint (base58 that decodes to 32 bytes). Tx hashes and ordinary words don't count.
2. It picks exactly one address and one chain:
   - Planner parameters `address` and `chain` come first (ElizaOS 2.x). After that, explorer links (basescan, etherscan, bscscan, arbiscan, polygonscan, snowtrace, dexscreener/geckoterminal) decide the chain. Then phrases like "on base". Then chain words. Last comes `AUTOMATON_DEFAULT_EVM_CHAIN`.
   - Solana mints always go to Solana.
   - **It fails closed:** no address, more than one address, conflicting chains, or an unknown chain all produce a question back to the user, with no request and no payment.
3. It sends an unpaid `GET` and reads the x402 v2 `PAYMENT-REQUIRED` challenge. Before signing, it checks all of the following:
   - x402 version 2
   - the challenge's `resource.url` matches the requested endpoint
   - scheme `exact` on `eip155:8453`
   - the asset is Base USDC
   - `payTo` equals `AUTOMATON_EXPECTED_PAY_TO`
   - the amount is a positive integer no higher than the cap
   - the daily budget has room for it
4. It signs one EIP-3009 `TransferWithAuthorization` using the official `@x402/evm` client, with the SDK's own spend control set to the same cap. It then confirms that the signed amount and recipient match what step 3 approved before sending anything.
5. It sends the paid request once:
   - It never follows redirects and never retries a paid request.
   - If the service answers with a second 402, the payment was rejected and nothing was charged.
6. It replies with the verdict, the top findings, the one-line take and the share-card link, plus `Paid 0.02 USDC on Base via x402 (tx …)`. The `ActionResult` carries `data.verdict`, `data.riskLevel`, the full `data.result` and `data.payment`, so a trading loop can gate buys on it:

```ts
if (result.data?.verdict !== "SAFE") skipTrade();
```

Example reply:

```
🟡 CAUTION — $BRETT on Base (0x532f27101965dd16442E59d40670FaF5eBB142E4)
BRETT on Base: CAUTION because LP burn/lock share could not be determined.
• [medium] LP burn/lock share could not be determined.
Take: $BRETT: no obvious traps, but nobody can prove the liquidity is locked.
Paid 0.02 USDC on Base via x402 (tx 0x…) to Automaton.
Automated verdict from public onchain data. SAFE is not an audit. Not financial or security advice.
```

## Compatibility

The plugin targets ElizaOS 2.x (`@elizaos/core` 2.0.5). It uses only type imports from core, a standard `Plugin` and `Action`, and the 2.x planner fields (`parameters`, `routingHint`). The 1.x handler signature is the same.

## Development

```bash
npm install
npm run typecheck
npm test            # offline: a mock x402 server verifies real EIP-3009 signatures; nothing is paid
npm run build
npm run smoke:empty-wallet   # optional live check with a fresh 0-USDC wallet: the service must reject it, so it can't spend
```

## Disclaimer

These are automated checks built from public onchain data. SAFE is not an audit. This is not financial or security advice.

## License

MIT
