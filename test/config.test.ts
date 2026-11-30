import { describe, expect, it } from "vitest";
import { atomicToUsdc, DEFAULT_PAY_TO, readConfig, usdcToAtomic } from "../src/config.js";

const cfg = (s: Record<string, string>) => readConfig((k) => s[k]);

describe("config", () => {
  it("defaults to a 0.02 USDC cap, 1 USDC/day, Automaton's service and payTo", () => {
    const c = cfg({});
    expect(c.maxPaymentUsdc).toBe(0.02);
    expect(c.dailyBudgetUsdc).toBe(1);
    expect(c.baseUrl).toBe("https://automaton-tx-explainer.vercel.app");
    expect(c.expectedPayTo).toBe(DEFAULT_PAY_TO);
    expect(c.problems).toEqual([]);
  });
  it("an invalid cap disables auto-pay instead of becoming unlimited", () => {
    const c = cfg({ AUTOMATON_MAX_PAYMENT_USDC: "lots" });
    expect(c.maxPaymentUsdc).toBe(0);
    expect(c.problems[0]).toMatch(/auto-pay is disabled/);
    expect(cfg({ AUTOMATON_MAX_PAYMENT_USDC: "-1" }).maxPaymentUsdc).toBe(0);
  });
  it("caps above the hard ceiling are clamped to 0.10", () => {
    expect(cfg({ AUTOMATON_MAX_PAYMENT_USDC: "5" }).maxPaymentUsdc).toBe(0.1);
  });
  it("converts USDC amounts without float drift", () => {
    expect(usdcToAtomic(0.02)).toBe(20_000n);
    expect(usdcToAtomic(0.005)).toBe(5_000n);
    expect(usdcToAtomic(0.1)).toBe(100_000n);
    expect(atomicToUsdc(20_000n)).toBe("0.02");
    expect(atomicToUsdc("5000")).toBe("0.005");
  });
  it("rejects an unknown default chain", () => {
    expect(cfg({ AUTOMATON_DEFAULT_EVM_CHAIN: "solana" }).defaultEvmChain).toBeUndefined();
    expect(cfg({ AUTOMATON_DEFAULT_EVM_CHAIN: "Base" }).defaultEvmChain).toBe("base");
  });
});
