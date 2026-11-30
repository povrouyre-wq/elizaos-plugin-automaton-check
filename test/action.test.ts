import { beforeEach, describe, expect, it } from "vitest";
import plugin, { checkTokenAction } from "../src/index.js";
import { deps } from "../src/action.js";
import { DailyBudget } from "../src/budget.js";
import { fx, mockServer, TEST_PK } from "./helpers.js";

const runtime = (settings: Record<string, string>) => ({ getSetting: (k: string) => settings[k] ?? null }) as any;
const msg = (text: string) => ({ content: { text } }) as any;
const KEYED = { AUTOMATON_PAYER_PRIVATE_KEY: TEST_PK };

describe("plugin shape", () => {
  it("exports one action named CHECK_TOKEN with a RUG_CHECK simile", () => {
    expect(plugin.name).toBe("automaton-check");
    expect(plugin.actions?.map((a) => a.name)).toEqual(["CHECK_TOKEN"]);
    expect(checkTokenAction.similes).toContain("RUG_CHECK");
    expect(checkTokenAction.examples?.length).toBeGreaterThan(0);
  });
});

describe("CHECK_TOKEN", () => {
  beforeEach(() => {
    deps.budget = new DailyBudget();
    deps.fetchImpl = undefined;
  });

  it("validate fires only when the message has a contract address", async () => {
    expect(await checkTokenAction.validate(runtime({}), msg("gm"))).toBe(false);
    expect(await checkTokenAction.validate(runtime({}), msg("0x532f27101965dd16442E59d40670FaF5eBB142E4"))).toBe(true);
    expect(await checkTokenAction.validate(runtime({}), msg("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"))).toBe(true);
  });

  it("buys a Base verdict and reports it", async () => {
    const s = mockServer();
    deps.fetchImpl = s.impl;
    const out: string[] = [];
    const r: any = await checkTokenAction.handler(runtime(KEYED), msg("is 0x532f27101965dd16442E59d40670FaF5eBB142E4 on base safe?"), undefined, {}, async (c: any) => {
      out.push(c.text);
      return [];
    });
    expect(r.success).toBe(true);
    expect(r.data.verdict).toBe("CAUTION");
    expect(r.data.payment).toMatchObject({ paid: true, amountUsdc: "0.02", network: "eip155:8453" });
    expect(s.calls[0].url).toBe("https://automaton-tx-explainer.vercel.app/v1/base/verdict?token=0x532f27101965dd16442E59d40670FaF5eBB142E4");
    expect(out[0]).toMatch(/🟡 CAUTION — \$BRETT on Base/);
    expect(out[0]).toMatch(/Paid 0.02 USDC on Base via x402/);
  });

  it("routes Solana mints to /v1/solana/verdict", async () => {
    const s = mockServer({ body: fx("verdict-solana.json") });
    deps.fetchImpl = s.impl;
    const r: any = await checkTokenAction.handler(runtime(KEYED), msg("rug check DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"));
    expect(r.success).toBe(true);
    expect(s.calls[0].url).toContain("/v1/solana/verdict?token=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");
  });

  it("routes L2 addresses to the $0.005 contract-risk scan", async () => {
    const s = mockServer({ amount: "5000", body: fx("contract-risk-arbitrum.json") });
    deps.fetchImpl = s.impl;
    const r: any = await checkTokenAction.handler(runtime(KEYED), msg("arbitrum 0x912CE59144191C1204E64559FE8253a0e49E6548 ok?"));
    expect(r.success).toBe(true);
    expect(s.calls[0].url).toContain("/v1/arbitrum/contract-risk?address=0x912CE59144191C1204E64559FE8253a0e49E6548");
    expect(r.data.payment.amountUsdc).toBe("0.005");
    expect(r.text).toMatch(/Contract risk: MEDIUM/);
    expect(r.text).toMatch(/not a full SAFE\/CAUTION\/AVOID verdict/);
  });

  it("fails closed with no network call when the chain is unclear", async () => {
    const s = mockServer();
    deps.fetchImpl = s.impl;
    const r: any = await checkTokenAction.handler(runtime(KEYED), msg("is 0x532f27101965dd16442E59d40670FaF5eBB142E4 safe?"));
    expect(r.success).toBe(false);
    expect(r.data).toMatchObject({ code: "chain-unclear", paid: false });
    expect(r.text).toMatch(/No payment was made/);
    expect(s.calls).toHaveLength(0);
  });

  it("fails closed without a key, and with an invalid cap", async () => {
    const s = mockServer();
    deps.fetchImpl = s.impl;
    const t = "0x532f27101965dd16442E59d40670FaF5eBB142E4 on base";
    expect(((await checkTokenAction.handler(runtime({}), msg(t))) as any).data.code).toBe("missing-key");
    expect(((await checkTokenAction.handler(runtime({ ...KEYED, AUTOMATON_MAX_PAYMENT_USDC: "abc" }), msg(t))) as any).data.code).toBe("auto-pay-disabled");
    expect(s.calls).toHaveLength(0);
  });

  it("fails closed when the price is above the configured cap", async () => {
    const s = mockServer();
    deps.fetchImpl = s.impl;
    const r: any = await checkTokenAction.handler(runtime({ ...KEYED, AUTOMATON_MAX_PAYMENT_USDC: "0.01" }), msg("0x532f27101965dd16442E59d40670FaF5eBB142E4 on base"));
    expect(r.data.code).toBe("over-cap");
    expect(r.text).toMatch(/Nothing was paid/);
    expect(s.verified).toHaveLength(0);
  });
});
