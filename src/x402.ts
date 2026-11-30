import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequired, PaymentRequirements } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { atomicToUsdc, BASE_NETWORK, BASE_USDC } from "./config.js";
import type { DailyBudget } from "./budget.js";

export const PACKAGE_VERSION = "0.1.0";
const USER_AGENT = `elizaos-plugin-automaton-check/${PACKAGE_VERSION}`;
const PROBE_TIMEOUT_MS = 30_000;
const PAID_TIMEOUT_MS = 90_000;

/** Thrown before anything is signed: guaranteed no payment. */
export class NoPaymentError extends Error {
  readonly paid = false as const;
  constructor(
    readonly code:
      | "insecure-url"
      | "redirect"
      | "input-rejected"
      | "unexpected-status"
      | "bad-challenge"
      | "resource-mismatch"
      | "no-acceptable-option"
      | "over-cap"
      | "over-budget"
      | "auto-pay-disabled"
      | "signing-failed",
    message: string,
  ) {
    super(message);
    this.name = "NoPaymentError";
  }
}

/** Thrown after a signed payment was sent: it may or may not have settled. */
export class PaymentSentError extends Error {
  readonly paid = "unknown" as const;
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PaymentSentError";
  }
}

/** The service answered the paid request with another 402: the payment did not settle. */
export class PaymentRejectedError extends Error {
  readonly paid = false as const;
  constructor(
    message: string,
    readonly reason: string,
  ) {
    super(message);
    this.name = "PaymentRejectedError";
  }
}

export interface Signer {
  address: `0x${string}`;
  signTypedData: (args: any) => Promise<`0x${string}`>;
}

export interface PaidGetOptions {
  signer: Signer;
  /** Hard per-call cap in USDC atomic units (6 decimals). */
  capAtomic: bigint;
  /** Only pay this Base address. */
  expectedPayTo: string;
  budget?: DailyBudget;
  dailyBudgetAtomic?: bigint;
  fetchImpl?: typeof fetch;
}

export interface PaidGetResult<T = unknown> {
  data: T;
  /** Atomic USDC amount actually signed, or 0n if the server answered without a 402. */
  amountAtomic: bigint;
  paid: boolean;
  /** Settlement info from the PAYMENT-RESPONSE header, if the server sent one. */
  settlement?: { success?: boolean; transaction?: string; network?: string; payer?: string };
}

export function signerFromPrivateKey(pk: string): Signer {
  const key = (pk.startsWith("0x") ? pk : `0x${pk}`) as `0x${string}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new NoPaymentError("signing-failed", "AUTOMATON_PAYER_PRIVATE_KEY is not a 32-byte hex private key.");
  return privateKeyToAccount(key) as unknown as Signer;
}

export function isSecureUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

async function bodySnippet(res: Response): Promise<string> {
  try {
    const t = (await res.text()).trim();
    return t ? `: ${t.slice(0, 200)}` : "";
  } catch {
    return "";
  }
}

function sameAddress(a: string, b: string): boolean {
  try {
    return getAddress(a) === getAddress(b);
  } catch {
    return false;
  }
}

function parseChallenge(res: Response, bodyText: string): PaymentRequired {
  const header = res.headers.get("payment-required");
  if (header) {
    try {
      return decodePaymentRequiredHeader(header);
    } catch {
      throw new NoPaymentError("bad-challenge", "The 402 PAYMENT-REQUIRED header could not be decoded.");
    }
  }
  try {
    const j = JSON.parse(bodyText);
    if (j && Array.isArray(j.accepts)) return j as PaymentRequired;
  } catch {
    /* fall through */
  }
  throw new NoPaymentError("bad-challenge", "The 402 response carried no x402 payment requirements.");
}

/**
 * Pick the single Base-USDC "exact" option we are willing to pay, or throw.
 * Every check here happens before anything is signed.
 */
export function selectRequirement(pr: PaymentRequired, requestUrl: string, capAtomic: bigint, expectedPayTo: string): PaymentRequirements {
  if (pr.x402Version !== 2) throw new NoPaymentError("bad-challenge", `Unsupported x402 version ${String(pr.x402Version)} (this plugin speaks v2).`);
  const resUrl = pr.resource?.url;
  if (resUrl) {
    const want = new URL(requestUrl);
    let got: URL;
    try {
      got = new URL(resUrl);
    } catch {
      throw new NoPaymentError("resource-mismatch", "The 402 names an invalid resource URL.");
    }
    if (got.origin !== want.origin || got.pathname !== want.pathname)
      throw new NoPaymentError("resource-mismatch", `The 402 is for ${got.origin}${got.pathname}, not the requested ${want.origin}${want.pathname}; refusing to pay.`);
  }
  const candidates = (pr.accepts ?? []).filter(
    (a) => a && a.scheme === "exact" && a.network === BASE_NETWORK && sameAddress(String(a.asset), BASE_USDC) && sameAddress(String(a.payTo), expectedPayTo),
  );
  if (candidates.length === 0)
    throw new NoPaymentError("no-acceptable-option", `No Base USDC "exact" payment to ${expectedPayTo} was offered; refusing to pay anyone else.`);
  const priced = candidates.filter((a) => /^\d+$/.test(String(a.amount)) && BigInt(a.amount) > 0n);
  if (priced.length === 0) throw new NoPaymentError("bad-challenge", "The 402 carries no positive payment amount.");
  priced.sort((a, b) => (BigInt(a.amount) < BigInt(b.amount) ? -1 : 1));
  const cheapest = priced[0];
  if (BigInt(cheapest.amount) > capAtomic)
    throw new NoPaymentError(
      "over-cap",
      `The service asked for ${atomicToUsdc(cheapest.amount)} USDC, above the ${atomicToUsdc(capAtomic)} USDC per-call cap (AUTOMATON_MAX_PAYMENT_USDC). Nothing was paid.`,
    );
  return cheapest;
}

/**
 * GET a paid x402 resource. One unpaid probe, then at most one signed payment.
 * Never retries a paid request, never follows redirects, never pays over the cap.
 */
export async function paidGet<T = unknown>(url: string, opts: PaidGetOptions): Promise<PaidGetResult<T>> {
  const f = opts.fetchImpl ?? fetch;
  if (!isSecureUrl(url)) throw new NoPaymentError("insecure-url", `Refusing to pay over a non-https URL (${url}).`);
  if (opts.capAtomic <= 0n) throw new NoPaymentError("auto-pay-disabled", "Auto-pay is disabled (per-call cap is 0).");

  const probe = await f(url, {
    method: "GET",
    headers: { accept: "application/json", "user-agent": USER_AGENT },
    redirect: "manual",
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (probe.status >= 300 && probe.status < 400) throw new NoPaymentError("redirect", `Server answered HTTP ${probe.status} (redirect); refusing to follow a redirect with a payment.`);
  if (probe.ok) return { data: (await probe.json()) as T, amountAtomic: 0n, paid: false };
  if (probe.status === 400 || probe.status === 404 || probe.status === 422)
    throw new NoPaymentError("input-rejected", `The service rejected the input (HTTP ${probe.status})${await bodySnippet(probe)}. Nothing was paid.`);
  if (probe.status !== 402) throw new NoPaymentError("unexpected-status", `Expected HTTP 402, got ${probe.status}${await bodySnippet(probe)}. Nothing was paid.`);

  const bodyText = await probe.text().catch(() => "");
  const pr = parseChallenge(probe, bodyText);
  const req = selectRequirement(pr, url, opts.capAtomic, opts.expectedPayTo);
  const amount = BigInt(req.amount);

  if (opts.budget && opts.dailyBudgetAtomic !== undefined) {
    if (!opts.budget.tryReserve(amount, opts.dailyBudgetAtomic))
      throw new NoPaymentError(
        "over-budget",
        `Daily budget reached (${atomicToUsdc(opts.budget.spentToday())} of ${atomicToUsdc(opts.dailyBudgetAtomic)} USDC spent today, AUTOMATON_DAILY_BUDGET_USDC). Nothing was paid.`,
      );
  }

  let payload: PaymentPayload;
  try {
    const client = x402Client.fromConfig({
      schemes: [{ network: BASE_NETWORK, client: new ExactEvmScheme(opts.signer as any) }],
      // Second, independent layer: the SDK's own spend control at the same cap.
      spendControls: { maxAmountPerPayment: `$${atomicToUsdc(opts.capAtomic)}` },
    });
    payload = await client.createPaymentPayload({ ...pr, accepts: [req] });
  } catch (e) {
    throw new NoPaymentError("signing-failed", `Could not create the payment: ${e instanceof Error ? e.message : String(e)}. Nothing was paid.`);
  }

  // Post-sign check: the signed authorization must match what we approved. If not, it is never sent.
  const auth = (payload.payload as any)?.authorization;
  if (
    !auth ||
    BigInt(auth.value) !== amount ||
    BigInt(auth.value) > opts.capAtomic ||
    !sameAddress(auth.to, opts.expectedPayTo) ||
    String(payload.accepted?.amount) !== String(req.amount)
  )
    throw new NoPaymentError("signing-failed", "The signed authorization did not match the approved amount/recipient; it was discarded unsent.");

  const paid = await f(url, {
    method: "GET",
    headers: { accept: "application/json", "user-agent": USER_AGENT, "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) },
    redirect: "manual",
    signal: AbortSignal.timeout(PAID_TIMEOUT_MS),
  });
  let settlement: PaidGetResult["settlement"];
  const pResp = paid.headers.get("payment-response");
  if (pResp) {
    try {
      settlement = decodePaymentResponseHeader(pResp) as any;
    } catch {
      /* informational only */
    }
  }
  if (paid.status === 402) {
    // x402: a second 402 means the facilitator rejected the payment, so nothing settled.
    let reason = "payment rejected";
    try {
      const j = JSON.parse(await paid.text());
      if (j?.error) reason = String(j.error).slice(0, 120);
    } catch {
      /* keep default */
    }
    if (opts.budget && opts.dailyBudgetAtomic !== undefined) opts.budget.release(amount);
    throw new PaymentRejectedError(`The service rejected the payment (${reason}). Nothing was charged.`, reason);
  }
  if (!paid.ok)
    throw new PaymentSentError(
      `The paid request failed with HTTP ${paid.status}${await bodySnippet(paid)}. A ${atomicToUsdc(amount)} USDC authorization was sent; x402 settles only on success, so it most likely did not settle.`,
      paid.status,
    );
  return { data: (await paid.json()) as T, amountAtomic: amount, paid: true, settlement };
}
