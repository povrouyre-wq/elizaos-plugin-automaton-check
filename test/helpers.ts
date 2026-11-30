import { readFileSync } from "node:fs";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { verifyTypedData, getAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

export const fx = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

/** Throwaway key generated per run; it holds nothing and is never used on a network. */
export const TEST_PK = generatePrivateKey();
export const TEST_ACCOUNT = privateKeyToAccount(TEST_PK);

/** Clearly fake settlement hash used only inside the mock server. */
export const MOCK_TX = "0x" + "0".repeat(64);

export interface MockOptions {
  /** Price in atomic USDC to demand (default from the real fixture: 20000). */
  amount?: string;
  payTo?: string;
  onlySolana?: boolean;
  resourceUrl?: string;
  probeStatus?: number;
  paidStatus?: number;
  x402Version?: number;
  body?: unknown;
  redirect?: boolean;
  /** Answer the paid request like the live facilitator does for an empty wallet. */
  rejectPayment?: string;
}

export interface Call {
  url: string;
  paymentHeader?: string;
}

/**
 * A fake x402 server implemented as a fetch function. It answers the first
 * unpaid request with the real 402 challenge shape and verifies the EIP-3009
 * signature on the paid request.
 */
export function mockServer(opts: MockOptions = {}) {
  const calls: Call[] = [];
  const verified: Array<{ value: string; to: string; from: string }> = [];
  const impl = (async (input: any, init?: any) => {
    const url = String(input);
    const headers = new Headers(init?.headers ?? {});
    const sig = headers.get("PAYMENT-SIGNATURE") ?? undefined;
    calls.push({ url, paymentHeader: sig });
    if (opts.redirect) return new Response(null, { status: 302, headers: { location: "https://evil.example/pay" } });
    if (!sig) {
      if (opts.probeStatus && opts.probeStatus !== 402) return new Response(JSON.stringify({ error: "query param token must match" }), { status: opts.probeStatus });
      const pr = structuredClone(fx("402-base-verdict.json"));
      const u = new URL(url);
      pr.resource.url = opts.resourceUrl ?? `${u.origin}${u.pathname}`;
      if (opts.x402Version) pr.x402Version = opts.x402Version;
      for (const a of pr.accepts) {
        if (opts.amount) a.amount = opts.amount;
        if (opts.payTo && a.network.startsWith("eip155")) a.payTo = opts.payTo;
      }
      if (opts.onlySolana) pr.accepts = pr.accepts.filter((a: any) => a.network.startsWith("solana"));
      return new Response(JSON.stringify(pr), { status: 402, headers: { "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr), "content-type": "application/json" } });
    }
    const payload: any = decodePaymentSignatureHeader(sig);
    const a = payload.payload.authorization;
    const ok = await verifyTypedData({
      address: a.from,
      domain: { name: payload.accepted.extra.name, version: payload.accepted.extra.version, chainId: 8453, verifyingContract: getAddress(payload.accepted.asset) },
      types: {
        TransferWithAuthorization: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "validAfter", type: "uint256" },
          { name: "validBefore", type: "uint256" },
          { name: "nonce", type: "bytes32" },
        ],
      },
      primaryType: "TransferWithAuthorization",
      message: { ...a, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore) },
      signature: payload.payload.signature,
    });
    if (!ok) return new Response(JSON.stringify({ error: "bad signature" }), { status: 402 });
    if (opts.rejectPayment) return new Response(JSON.stringify({ x402Version: 2, error: opts.rejectPayment }), { status: 402 });
    verified.push({ value: a.value, to: a.to, from: a.from });
    if (opts.paidStatus && opts.paidStatus !== 200) return new Response(JSON.stringify({ error: "upstream timeout" }), { status: opts.paidStatus });
    const settle = { success: true, transaction: MOCK_TX, network: "eip155:8453", payer: a.from };
    return new Response(JSON.stringify(opts.body ?? fx("verdict-base.json")), {
      status: 200,
      headers: { "content-type": "application/json", "PAYMENT-RESPONSE": encodePaymentResponseHeader(settle as any) },
    });
  }) as typeof fetch;
  return { impl, calls, verified };
}
