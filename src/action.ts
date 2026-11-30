import type { Action, ActionResult, HandlerCallback, IAgentRuntime, Memory, State } from "@elizaos/core";
import { DailyBudget } from "./budget.js";
import { CHAINS } from "./chains.js";
import { atomicToUsdc, readConfig, usdcToAtomic } from "./config.js";
import { findAddresses, resolveTarget } from "./detect.js";
import { formatResult } from "./format.js";
import { NoPaymentError, paidGet, PaymentRejectedError, PaymentSentError, signerFromPrivateKey, type Signer } from "./x402.js";

/** One budget per process (shared by all agents in it). */
export const sharedBudget = new DailyBudget();

/** Test seam: swap fetch / signer without touching the network. */
export const deps: { fetchImpl?: typeof fetch; signerFactory?: (pk: string) => Signer; budget: DailyBudget } = { budget: sharedBudget };

async function reply(callback: HandlerCallback | undefined, text: string): Promise<void> {
  try {
    await callback?.({ text, actions: ["CHECK_TOKEN"] });
  } catch {
    /* a failing chat callback must not change the result */
  }
}

function fail(text: string, code: string, paid: false | "unknown" = false): ActionResult {
  return { success: false, text, error: new Error(code), data: { code, paid } } as ActionResult;
}

export const checkTokenAction: Action = {
  name: "CHECK_TOKEN",
  similes: ["RUG_CHECK", "TOKEN_VERDICT", "AUTOMATON_CHECK_TOKEN", "IS_THIS_TOKEN_SAFE", "HONEYPOT_CHECK", "SCAM_CHECK"],
  description:
    "Buy Automaton's SAFE / CAUTION / AVOID verdict for a token contract address over x402 (USDC on Base, $0.02 per check, hard per-call cap). " +
    "Base, Ethereum and BNB Chain get a sell simulation plus contract, holder and LP checks; Solana gets mint/freeze/Token-2022/holder/liquidity checks; " +
    "Arbitrum, Optimism, Polygon and Avalanche get a $0.005 contract-risk scan. Use before buying, recommending, or swapping into a token.",
  routingHint:
    "token/contract address + buy, safety, rug, scam or honeypot question -> CHECK_TOKEN; wallet balances, tx explanations or sending funds are NOT this action",
  parameters: [
    {
      name: "address",
      description: "The token contract address (0x… EVM address or Solana mint). Omit to use the one in the message.",
      required: false,
      schema: { type: "string" },
    },
    {
      name: "chain",
      description: "Chain the token is on: base, ethereum, bsc, solana, arbitrum, optimism, polygon or avalanche. Required for a 0x address unless the message names the chain.",
      required: false,
      schema: { type: "string", enum: ["base", "ethereum", "bsc", "solana", "arbitrum", "optimism", "polygon", "avalanche"] },
    },
  ] as any,
  validate: async (_runtime: IAgentRuntime, message: Memory): Promise<boolean> => findAddresses(String(message?.content?.text ?? "")).length > 0,
  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state?: State,
    options?: any,
    callback?: HandlerCallback,
  ): Promise<ActionResult> => {
    const cfg = readConfig((k) => runtime.getSetting(k));
    const params = (options && typeof options === "object" && (options as any).parameters) || {};
    const target = resolveTarget({
      text: String(message?.content?.text ?? ""),
      paramAddress: params.address,
      paramChain: params.chain,
      defaultEvmChain: cfg.defaultEvmChain,
    });
    if (!target.ok) {
      const text = `${target.message} No payment was made.`;
      await reply(callback, text);
      return fail(text, target.reason);
    }
    if (!cfg.payerPrivateKey) {
      const text = "AUTOMATON_PAYER_PRIVATE_KEY is not set (a Base wallet holding a little USDC pays for each check). No payment was made.";
      await reply(callback, text);
      return fail(text, "missing-key");
    }
    if (cfg.problems.some((p) => p.includes("auto-pay is disabled"))) {
      const text = `${cfg.problems.join(" ")} No payment was made.`;
      await reply(callback, text);
      return fail(text, "auto-pay-disabled");
    }

    const info = CHAINS[target.chain];
    const url = `${cfg.baseUrl}${info.path}?${info.param}=${encodeURIComponent(target.address)}`;
    try {
      const signer = (deps.signerFactory ?? signerFromPrivateKey)(cfg.payerPrivateKey);
      const res = await paidGet<any>(url, {
        signer,
        capAtomic: usdcToAtomic(cfg.maxPaymentUsdc),
        expectedPayTo: cfg.expectedPayTo,
        budget: deps.budget,
        dailyBudgetAtomic: usdcToAtomic(cfg.dailyBudgetUsdc),
        fetchImpl: deps.fetchImpl,
      });
      const paidUsdc = res.paid ? atomicToUsdc(res.amountAtomic) : undefined;
      const tx = res.settlement?.transaction;
      const text = formatResult(target.chain, target.address, res.data, paidUsdc, tx);
      await reply(callback, text);
      return {
        success: true,
        text,
        values: { automatonVerdict: res.data?.verdict ?? null, automatonRiskLevel: res.data?.riskLevel ?? null },
        data: {
          chain: target.chain,
          address: target.address,
          kind: info.kind,
          endpoint: `${cfg.baseUrl}${info.path}`,
          verdict: res.data?.verdict ?? null,
          riskLevel: res.data?.riskLevel ?? null,
          result: res.data,
          payment: { paid: res.paid, amountUsdc: paidUsdc ?? "0", network: "eip155:8453", transaction: tx ?? null },
        },
      } as ActionResult;
    } catch (e) {
      if (e instanceof NoPaymentError) {
        const text = e.message.includes("Nothing was paid") ? e.message : `${e.message} Nothing was paid.`;
        await reply(callback, text);
        return fail(text, e.code);
      }
      if (e instanceof PaymentRejectedError) {
        const text = /insufficient_balance/.test(e.reason)
          ? `${e.message} The payer wallet needs USDC on Base.`
          : e.message;
        await reply(callback, text);
        return fail(text, "payment-rejected");
      }
      if (e instanceof PaymentSentError) {
        await reply(callback, e.message);
        return fail(e.message, "payment-sent-no-result", "unknown");
      }
      const text = `Check failed before any payment could be confirmed: ${e instanceof Error ? e.message : String(e)}`;
      await reply(callback, text);
      return fail(text, "error", "unknown");
    }
  },
  examples: [
    [
      { name: "{{user1}}", content: { text: "is 0x532f27101965dd16442E59d40670FaF5eBB142E4 on base safe to buy?" } },
      { name: "{{agentName}}", content: { text: "Checking it with Automaton before you buy.", actions: ["CHECK_TOKEN"] } },
    ],
    [
      { name: "{{user1}}", content: { text: "rug check DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" } },
      { name: "{{agentName}}", content: { text: "Running a Solana token verdict.", actions: ["CHECK_TOKEN"] } },
    ],
    [
      { name: "{{user1}}", content: { text: "aping into https://bscscan.com/token/0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82 any red flags?" } },
      { name: "{{agentName}}", content: { text: "Let me check that BNB Chain token first.", actions: ["CHECK_TOKEN"] } },
    ],
  ] as any,
};
