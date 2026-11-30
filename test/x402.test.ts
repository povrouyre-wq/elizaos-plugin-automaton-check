import { describe, expect, it } from "vitest";
import { DailyBudget } from "../src/budget.js";
import { DEFAULT_PAY_TO } from "../src/config.js";
import { NoPaymentError, paidGet, PaymentRejectedError, PaymentSentError } from "../src/x402.js";
import { MOCK_TX, mockServer, TEST_ACCOUNT } from "./helpers.js";

const URL_ = "https://automaton-tx-explainer.vercel.app/v1/base/verdict?token=0x532f27101965dd16442E59d40670FaF5eBB142E4";
const base = (fetchImpl: typeof fetch, cap = 20_000n) => ({ signer: TEST_ACCOUNT as any, capAtomic: cap, expectedPayTo: DEFAULT_PAY_TO, fetchImpl });

async function noPay(p: Promise<unknown>, code: string) {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(NoPaymentError);
  expect((e as NoPaymentError).code).toBe(code);
}

describe("paidGet", () => {
  it("pays exactly the quoted 0.02 USDC to Automaton with a valid EIP-3009 signature", async () => {
    const s = mockServer();
    const r = await paidGet<any>(URL_, base(s.impl));
    expect(r.paid).toBe(true);
    expect(r.amountAtomic).toBe(20_000n);
    expect(r.data.verdict).toBe("CAUTION");
    expect(r.settlement?.transaction).toBe(MOCK_TX);
    expect(s.calls).toHaveLength(2);
    expect(s.verified).toEqual([{ value: "20000", to: DEFAULT_PAY_TO, from: TEST_ACCOUNT.address }]);
  });

  it("refuses a quote above the cap without signing", async () => {
    const s = mockServer({ amount: "20001" });
    await noPay(paidGet(URL_, base(s.impl)), "over-cap");
    expect(s.calls).toHaveLength(1);
    expect(s.verified).toHaveLength(0);
  });

  it("refuses a different recipient", async () => {
    const s = mockServer({ payTo: "0x000000000000000000000000000000000000dEaD" });
    await noPay(paidGet(URL_, base(s.impl)), "no-acceptable-option");
    expect(s.calls).toHaveLength(1);
  });

  it("refuses when only a non-Base option is offered", async () => {
    const s = mockServer({ onlySolana: true });
    await noPay(paidGet(URL_, base(s.impl)), "no-acceptable-option");
  });

  it("refuses a challenge for a different resource", async () => {
    const s = mockServer({ resourceUrl: "https://automaton-tx-explainer.vercel.app/v1/token/deep-scan" });
    await noPay(paidGet(URL_, base(s.impl)), "resource-mismatch");
  });

  it("refuses redirects, non-https URLs, x402 v1 and a zero cap", async () => {
    await noPay(paidGet(URL_, base(mockServer({ redirect: true }).impl)), "redirect");
    await noPay(paidGet(URL_.replace("https:", "http:"), base(mockServer().impl)), "insecure-url");
    await noPay(paidGet(URL_, base(mockServer({ x402Version: 1 }).impl)), "bad-challenge");
    const s = mockServer();
    await noPay(paidGet(URL_, base(s.impl, 0n)), "auto-pay-disabled");
    expect(s.calls).toHaveLength(0);
  });

  it("does not pay when the service rejects the input", async () => {
    const s = mockServer({ probeStatus: 400 });
    await noPay(paidGet(URL_, base(s.impl)), "input-rejected");
  });

  it("never retries a failed paid request", async () => {
    const s = mockServer({ paidStatus: 504 });
    const e = await paidGet(URL_, base(s.impl)).catch((x) => x);
    expect(e).toBeInstanceOf(PaymentSentError);
    expect(s.calls).toHaveLength(2);
  });

  it("reports a rejected payment (second 402) as not charged, without retrying", async () => {
    const s = mockServer({ rejectPayment: "invalid_exact_evm_insufficient_balance" });
    const e = await paidGet(URL_, base(s.impl)).catch((x) => x);
    expect(e).toBeInstanceOf(PaymentRejectedError);
    expect(e.message).toMatch(/Nothing was charged/);
    expect(s.calls).toHaveLength(2);
  });

  it("a rejected payment does not use up the daily budget", async () => {
    const budget = new DailyBudget();
    const s = mockServer({ rejectPayment: "invalid_exact_evm_insufficient_balance" });
    await paidGet(URL_, { ...base(s.impl), budget, dailyBudgetAtomic: 20_000n }).catch(() => null);
    expect(budget.spentToday()).toBe(0n);
  });

  it("enforces the daily budget before signing", async () => {
    const budget = new DailyBudget(() => new Date("2026-11-30T12:00:00Z"));
    const s = mockServer();
    const o = { ...base(s.impl), budget, dailyBudgetAtomic: 30_000n };
    await paidGet(URL_, o);
    await noPay(paidGet(URL_, o), "over-budget");
    expect(s.verified).toHaveLength(1);
  });

  it("the daily budget resets on a new UTC day", () => {
    let now = new Date("2026-11-30T23:59:00Z");
    const b = new DailyBudget(() => now);
    expect(b.tryReserve(20_000n, 20_000n)).toBe(true);
    expect(b.tryReserve(1n, 20_000n)).toBe(false);
    now = new Date("2026-12-01T00:01:00Z");
    expect(b.tryReserve(20_000n, 20_000n)).toBe(true);
  });
});
