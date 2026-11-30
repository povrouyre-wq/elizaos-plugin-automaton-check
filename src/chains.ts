/**
 * Chains covered by Automaton's x402 service and which endpoint the plugin
 * buys for each. Prices are the live OpenAPI 1.21.0 prices
 * (https://automaton-tx-explainer.vercel.app/openapi.json).
 */
export type ChainId =
  | "base"
  | "ethereum"
  | "bsc"
  | "solana"
  | "arbitrum"
  | "optimism"
  | "polygon"
  | "avalanche";

export type CheckKind = "verdict" | "contract-risk";

export interface ChainInfo {
  id: ChainId;
  label: string;
  family: "evm" | "solana";
  kind: CheckKind;
  /** Path on the service, without the query string. */
  path: string;
  /** Query parameter the endpoint expects. */
  param: "token" | "address";
  /** Listed price in USD (informational; the 402 challenge is what is enforced). */
  listPriceUsd: number;
}

export const CHAINS: Record<ChainId, ChainInfo> = {
  base: { id: "base", label: "Base", family: "evm", kind: "verdict", path: "/v1/base/verdict", param: "token", listPriceUsd: 0.02 },
  ethereum: { id: "ethereum", label: "Ethereum", family: "evm", kind: "verdict", path: "/v1/ethereum/verdict", param: "token", listPriceUsd: 0.02 },
  bsc: { id: "bsc", label: "BNB Chain", family: "evm", kind: "verdict", path: "/v1/bsc/verdict", param: "token", listPriceUsd: 0.02 },
  solana: { id: "solana", label: "Solana", family: "solana", kind: "verdict", path: "/v1/solana/verdict", param: "token", listPriceUsd: 0.02 },
  arbitrum: { id: "arbitrum", label: "Arbitrum", family: "evm", kind: "contract-risk", path: "/v1/arbitrum/contract-risk", param: "address", listPriceUsd: 0.005 },
  optimism: { id: "optimism", label: "Optimism", family: "evm", kind: "contract-risk", path: "/v1/optimism/contract-risk", param: "address", listPriceUsd: 0.005 },
  polygon: { id: "polygon", label: "Polygon", family: "evm", kind: "contract-risk", path: "/v1/polygon/contract-risk", param: "address", listPriceUsd: 0.005 },
  avalanche: { id: "avalanche", label: "Avalanche C-Chain", family: "evm", kind: "contract-risk", path: "/v1/avalanche/contract-risk", param: "address", listPriceUsd: 0.005 },
};

export const EVM_CHAINS: ChainId[] = ["base", "ethereum", "bsc", "arbitrum", "optimism", "polygon", "avalanche"];

const ALIASES: Record<string, ChainId> = {
  base: "base",
  "base-mainnet": "base",
  "8453": "base",
  ethereum: "ethereum",
  eth: "ethereum",
  mainnet: "ethereum",
  "1": "ethereum",
  bsc: "bsc",
  bnb: "bsc",
  "bnb-chain": "bsc",
  bnbchain: "bsc",
  binance: "bsc",
  "56": "bsc",
  solana: "solana",
  sol: "solana",
  arbitrum: "arbitrum",
  arb: "arbitrum",
  "arbitrum-one": "arbitrum",
  "42161": "arbitrum",
  optimism: "optimism",
  op: "optimism",
  "10": "optimism",
  polygon: "polygon",
  matic: "polygon",
  "137": "polygon",
  avalanche: "avalanche",
  avax: "avalanche",
  "43114": "avalanche",
};

/** Normalise a user/planner supplied chain name. Returns undefined if unknown. */
export function parseChain(raw: unknown): ChainId | undefined {
  if (typeof raw !== "string") return undefined;
  const key = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
  return ALIASES[key];
}
