import type { Plugin } from "@elizaos/core";
import { checkTokenAction } from "./action.js";

export const automatonCheckPlugin: Plugin = {
  name: "automaton-check",
  description:
    "Pre-trade token check for ElizaOS agents: Automaton's SAFE / CAUTION / AVOID verdict on Base, Ethereum, BNB Chain and Solana (plus contract-risk on Arbitrum, Optimism, Polygon, Avalanche), paid per call over x402 with a hard cap.",
  actions: [checkTokenAction],
};

export default automatonCheckPlugin;
export { checkTokenAction } from "./action.js";
export { resolveTarget, findAddresses, isSolanaAddress, isEvmAddress } from "./detect.js";
export { paidGet, selectRequirement, NoPaymentError, PaymentRejectedError, PaymentSentError } from "./x402.js";
export { readConfig, DEFAULT_BASE_URL, DEFAULT_PAY_TO, DEFAULT_MAX_PAYMENT_USDC, HARD_CEILING_USDC } from "./config.js";
export { CHAINS, type ChainId } from "./chains.js";
