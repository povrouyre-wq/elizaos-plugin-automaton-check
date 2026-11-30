import { CHAINS, type ChainId, parseChain } from "./chains.js";

const EVM_RE = /(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/g;
const SOL_RE = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export const EVM_ADDRESS_EXACT = /^0x[0-9a-fA-F]{40}$/;

/** Decode base58 and report the byte length, or -1 if invalid. */
export function base58ByteLength(s: string): number {
  const bytes: number[] = [0];
  for (const ch of s) {
    const v = B58.indexOf(ch);
    if (v < 0) return -1;
    let carry = v;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  // strip the leading zero produced by the initial [0] when the value is non-zero
  let len = bytes.length;
  while (len > 1 && bytes[len - 1] === 0) len--;
  if (len === 1 && bytes[0] === 0) len = 0;
  return len + zeros;
}

/** True for a base58 string that decodes to a 32-byte Solana public key. */
export function isSolanaAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) && base58ByteLength(s) === 32;
}

export function isEvmAddress(s: string): boolean {
  return EVM_ADDRESS_EXACT.test(s);
}

export interface FoundAddress {
  address: string;
  family: "evm" | "solana";
}

/** All distinct contract-address candidates in a piece of text, in order. */
export function findAddresses(text: string): FoundAddress[] {
  const out: FoundAddress[] = [];
  const seen = new Set<string>();
  const evm = text.match(EVM_RE) ?? [];
  for (const a of evm) {
    const k = a.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ address: a, family: "evm" });
    }
  }
  // Blank out EVM matches (and anything 0x-hex like tx hashes) before scanning for base58.
  const rest = text.replace(/0x[0-9a-fA-F]+/g, " ");
  for (const a of rest.match(SOL_RE) ?? []) {
    if (!isSolanaAddress(a) || seen.has(a)) continue;
    seen.add(a);
    out.push({ address: a, family: "solana" });
  }
  return out;
}

/** Explorer / DEX URLs that name the chain unambiguously. Checked before keywords. */
const URL_HINTS: Array<[RegExp, ChainId]> = [
  [/optimistic\.etherscan\.io/i, "optimism"],
  [/basescan\.org/i, "base"],
  [/(?<![a-z.])etherscan\.io/i, "ethereum"],
  [/bscscan\.com/i, "bsc"],
  [/arbiscan\.io/i, "arbitrum"],
  [/polygonscan\.com/i, "polygon"],
  [/snowtrace\.io|snowscan\.xyz/i, "avalanche"],
  [/solscan\.io|explorer\.solana\.com|pump\.fun|birdeye\.so/i, "solana"],
];

const DEX_URL = /dexscreener\.com\/([a-z0-9-]+)\//gi;
const GECKO_URL = /geckoterminal\.com\/([a-z0-9-]+)\/pools\//gi;

const KEYWORD_HINTS: Array<[RegExp, ChainId]> = [
  [/\bbase(?:\s*chain|\s*mainnet|\s*network)?\b/i, "base"],
  [/\b(?:ethereum|eth\s*mainnet|eth)\b/i, "ethereum"],
  [/\b(?:bsc|bnb(?:\s*chain|\s*smart\s*chain)?|binance\s*smart\s*chain|pancakeswap|four\.meme)\b/i, "bsc"],
  [/\b(?:solana|sol|pump\.?fun|raydium)\b/i, "solana"],
  [/\b(?:arbitrum|arb)\b/i, "arbitrum"],
  [/\b(?:optimism|op\s*mainnet)\b/i, "optimism"],
  [/\b(?:polygon|matic)\b/i, "polygon"],
  [/\b(?:avalanche|avax|c-chain)\b/i, "avalanche"],
];

function chainsFromUrls(text: string): Set<ChainId> {
  const found = new Set<ChainId>();
  let scrubbed = text;
  for (const [re, id] of URL_HINTS) {
    if (re.test(scrubbed)) {
      found.add(id);
      scrubbed = scrubbed.replace(new RegExp(re.source, "gi"), " ");
    }
  }
  for (const re of [DEX_URL, GECKO_URL]) {
    for (const m of text.matchAll(re)) {
      const slug = m[1].toLowerCase();
      const id = parseChain(slug === "eth" ? "ethereum" : slug === "bsc" ? "bsc" : slug);
      if (id) found.add(id);
    }
  }
  return found;
}

function chainsFromKeywords(text: string): Set<ChainId> {
  // Do not read chain words out of URLs (e.g. "/base/" inside some unrelated link).
  const noUrls = text.replace(/https?:\/\/\S+/gi, " ");
  const found = new Set<ChainId>();
  for (const [re, id] of KEYWORD_HINTS) if (re.test(noUrls)) found.add(id);
  return found;
}

const ON_PHRASE = /\b(?:on|chain[:=]?|network[:=]?)\s+(base|ethereum|eth|bsc|bnb|binance|arbitrum|arb|optimism|polygon|matic|avalanche|avax)\b/gi;

/** "… on base", "chain: bsc": the strongest plain-text signal. */
function chainsFromOnPhrase(text: string): Set<ChainId> {
  const noUrls = text.replace(/https?:\/\/\S+/gi, " ");
  const found = new Set<ChainId>();
  for (const m of noUrls.matchAll(ON_PHRASE)) {
    const id = parseChain(m[1]);
    if (id) found.add(id);
  }
  return found;
}

export type Resolution =
  | { ok: true; address: string; chain: ChainId }
  | { ok: false; reason: "no-address" | "multiple-addresses" | "chain-unclear" | "chain-mismatch" | "invalid-param"; message: string; candidates?: string[] };

export interface ResolveInput {
  text: string;
  /** Planner-extracted parameters, if any. */
  paramAddress?: unknown;
  paramChain?: unknown;
  /** Operator default for bare EVM addresses (AUTOMATON_DEFAULT_EVM_CHAIN). */
  defaultEvmChain?: ChainId;
}

/**
 * Decide exactly one (address, chain) pair to check, or explain why not.
 * Fails closed: anything ambiguous returns ok:false and nothing is paid.
 */
export function resolveTarget(input: ResolveInput): Resolution {
  const { text } = input;
  let address: string | undefined;
  let family: "evm" | "solana" | undefined;

  if (input.paramAddress !== undefined && input.paramAddress !== null && input.paramAddress !== "") {
    const p = String(input.paramAddress).trim();
    if (isEvmAddress(p)) family = "evm";
    else if (isSolanaAddress(p)) family = "solana";
    else return { ok: false, reason: "invalid-param", message: `"${p.slice(0, 60)}" is not a valid EVM (0x…) or Solana token address.` };
    address = p;
  } else {
    const found = findAddresses(text);
    if (found.length === 0) return { ok: false, reason: "no-address", message: "No contract address (0x… or a Solana mint) found in the message." };
    if (found.length > 1)
      return {
        ok: false,
        reason: "multiple-addresses",
        message: `Found ${found.length} addresses; tell me which one to check (one paid check per call).`,
        candidates: found.map((f) => f.address),
      };
    address = found[0].address;
    family = found[0].family;
  }

  if (family === "solana") {
    const explicit = parseChain(input.paramChain);
    if (explicit && explicit !== "solana")
      return { ok: false, reason: "chain-mismatch", message: `${address} is a Solana address but chain "${String(input.paramChain)}" was requested.` };
    return { ok: true, address, chain: "solana" };
  }

  // EVM: the chain must be known.
  if (input.paramChain !== undefined && input.paramChain !== null && input.paramChain !== "") {
    const explicit = parseChain(input.paramChain);
    if (!explicit) return { ok: false, reason: "chain-unclear", message: `Unknown chain "${String(input.paramChain)}". Supported: ${Object.keys(CHAINS).join(", ")}.` };
    if (CHAINS[explicit].family !== "evm")
      return { ok: false, reason: "chain-mismatch", message: `${address} is an EVM address but chain "${explicit}" was requested.` };
    return { ok: true, address, chain: explicit };
  }

  const urlChains = chainsFromUrls(text);
  urlChains.delete("solana");
  if (urlChains.size === 1) return { ok: true, address, chain: [...urlChains][0] };
  if (urlChains.size > 1)
    return { ok: false, reason: "chain-unclear", message: `The links point at more than one chain (${[...urlChains].join(", ")}); which chain is ${address} on?` };

  const onChains = chainsFromOnPhrase(text);
  if (onChains.size === 1) return { ok: true, address, chain: [...onChains][0] };
  if (onChains.size > 1)
    return { ok: false, reason: "chain-unclear", message: `The message names more than one chain (${[...onChains].join(", ")}); which chain is ${address} on?` };

  const kw = chainsFromKeywords(text);
  kw.delete("solana");
  if (kw.size === 1) return { ok: true, address, chain: [...kw][0] };
  if (kw.size > 1)
    return { ok: false, reason: "chain-unclear", message: `The message mentions more than one chain (${[...kw].join(", ")}); which chain is ${address} on?` };

  if (input.defaultEvmChain && CHAINS[input.defaultEvmChain].family === "evm") return { ok: true, address, chain: input.defaultEvmChain };

  return {
    ok: false,
    reason: "chain-unclear",
    message: `Which chain is ${address} on? (base, ethereum, bsc, arbitrum, optimism, polygon or avalanche)`,
  };
}
