/**
 * Opt-in live smoke test that CANNOT spend money: it signs with a freshly
 * generated wallet holding 0 USDC, so the facilitator must reject it.
 * It proves the plugin's 402 parsing and payload format are accepted by the
 * live service up to the balance check.  Run: npx tsx scripts/smoke-empty-wallet.ts
 */
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { DEFAULT_PAY_TO } from "../src/config.js";
import { paidGet } from "../src/x402.js";

const signer = privateKeyToAccount(generatePrivateKey());
const url = "https://automaton-tx-explainer.vercel.app/v1/base/verdict?token=0x532f27101965dd16442E59d40670FaF5eBB142E4";
try {
  await paidGet(url, { signer: signer as any, capAtomic: 20_000n, expectedPayTo: DEFAULT_PAY_TO });
  console.log("UNEXPECTED: an empty wallet got a result");
} catch (e: any) {
  console.log(e.name, "-", e.message);
}
