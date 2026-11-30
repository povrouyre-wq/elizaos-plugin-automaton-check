import { type ChainId, parseChain, CHAINS } from "./chains.js";

export const DEFAULT_BASE_URL = "https://automaton-tx-explainer.vercel.app";
/** Automaton's Base USDC receiving address, as published in the service's 402 challenges. */
export const DEFAULT_PAY_TO = "0x679af3a893eDd0AeF4ac4c7776Ba581b238C0717";
export const BASE_NETWORK = "eip155:8453";
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/** Default per-call cap: exactly the $0.02 verdict price. x402 "exact" on Base has no payer-side fee (the facilitator pays gas). */
export const DEFAULT_MAX_PAYMENT_USDC = 0.02;
/** Absolute ceiling no configuration can raise the per-call cap above. */
export const HARD_CEILING_USDC = 0.1;
export const DEFAULT_DAILY_BUDGET_USDC = 1.0;

export interface PluginConfig {
  payerPrivateKey?: string;
  maxPaymentUsdc: number;
  dailyBudgetUsdc: number;
  baseUrl: string;
  expectedPayTo: string;
  defaultEvmChain?: ChainId;
  /** Human-readable configuration problems. Any problem disables auto-pay. */
  problems: string[];
}

type GetSetting = (key: string) => unknown;

function str(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s === "" ? undefined : s;
}

/** Parse a USDC amount. Invalid input returns NaN so the caller can fail closed. */
export function parseUsdc(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  if (!/^\d+(\.\d{1,6})?$/.test(raw)) return Number.NaN;
  return Number(raw);
}

export function usdcToAtomic(usd: number): bigint {
  // 6 decimals; round down so the cap never grows from float error.
  return BigInt(Math.floor(usd * 1e6 + 1e-9));
}

export function atomicToUsdc(atomic: bigint | string): string {
  const n = BigInt(atomic);
  const whole = n / 1_000_000n;
  const frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function readConfig(getSetting: GetSetting): PluginConfig {
  const problems: string[] = [];

  const rawCap = str(getSetting("AUTOMATON_MAX_PAYMENT_USDC"));
  let maxPaymentUsdc = parseUsdc(rawCap, DEFAULT_MAX_PAYMENT_USDC);
  if (Number.isNaN(maxPaymentUsdc)) {
    problems.push(`AUTOMATON_MAX_PAYMENT_USDC="${rawCap}" is not a USDC amount; auto-pay is disabled.`);
    maxPaymentUsdc = 0;
  } else if (maxPaymentUsdc > HARD_CEILING_USDC) {
    problems.push(`AUTOMATON_MAX_PAYMENT_USDC=${rawCap} is above the hard ceiling of ${HARD_CEILING_USDC}; using ${HARD_CEILING_USDC}.`);
    maxPaymentUsdc = HARD_CEILING_USDC;
  }

  const rawBudget = str(getSetting("AUTOMATON_DAILY_BUDGET_USDC"));
  let dailyBudgetUsdc = parseUsdc(rawBudget, DEFAULT_DAILY_BUDGET_USDC);
  if (Number.isNaN(dailyBudgetUsdc)) {
    problems.push(`AUTOMATON_DAILY_BUDGET_USDC="${rawBudget}" is not a USDC amount; auto-pay is disabled.`);
    dailyBudgetUsdc = 0;
  }

  const baseUrl = (str(getSetting("AUTOMATON_BASE_URL")) ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const expectedPayTo = str(getSetting("AUTOMATON_EXPECTED_PAY_TO")) ?? DEFAULT_PAY_TO;
  if (!/^0x[0-9a-fA-F]{40}$/.test(expectedPayTo)) problems.push("AUTOMATON_EXPECTED_PAY_TO is not a 0x address; auto-pay is disabled.");

  const rawDefault = str(getSetting("AUTOMATON_DEFAULT_EVM_CHAIN"));
  let defaultEvmChain: ChainId | undefined;
  if (rawDefault) {
    const c = parseChain(rawDefault);
    if (c && CHAINS[c].family === "evm") defaultEvmChain = c;
    else problems.push(`AUTOMATON_DEFAULT_EVM_CHAIN="${rawDefault}" is not a supported EVM chain; bare 0x addresses will need a chain.`);
  }

  return {
    payerPrivateKey: str(getSetting("AUTOMATON_PAYER_PRIVATE_KEY")),
    maxPaymentUsdc,
    dailyBudgetUsdc,
    baseUrl,
    expectedPayTo,
    defaultEvmChain,
    problems,
  };
}
