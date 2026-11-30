import { describe, expect, it } from "vitest";
import { findAddresses, isSolanaAddress, resolveTarget } from "../src/detect.js";

const BRETT = "0x532f27101965dd16442E59d40670FaF5eBB142E4";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

describe("address detection", () => {
  it("finds an EVM address and a Solana mint", () => {
    expect(findAddresses(`check ${BRETT}`)).toEqual([{ address: BRETT, family: "evm" }]);
    expect(findAddresses(`rug check ${BONK} pls`)).toEqual([{ address: BONK, family: "solana" }]);
  });
  it("ignores tx hashes and short hex", () => {
    expect(findAddresses("tx 0x" + "ab".repeat(32))).toEqual([]);
    expect(findAddresses("0xdeadbeef")).toEqual([]);
  });
  it("ignores ordinary words and non-32-byte base58", () => {
    expect(findAddresses("supercalifragilisticexpialidocious is a long word")).toEqual([]);
    expect(isSolanaAddress("1111111111111111111111111111111")).toBe(false); // 31 chars
    expect(isSolanaAddress(BONK)).toBe(true);
    expect(isSolanaAddress("11111111111111111111111111111111")).toBe(true); // system program, 32 zero bytes
  });
  it("dedupes case-insensitively", () => {
    expect(findAddresses(`${BRETT} ${BRETT.toLowerCase()}`)).toHaveLength(1);
  });
});

describe("resolveTarget (fail closed)", () => {
  it("solana mint needs no chain", () => {
    expect(resolveTarget({ text: `is ${BONK} a rug?` })).toEqual({ ok: true, address: BONK, chain: "solana" });
  });
  it("bare EVM address with no chain fails closed", () => {
    const r = resolveTarget({ text: `is ${BRETT} safe?` });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("chain-unclear");
  });
  it("uses the operator default chain for bare EVM addresses", () => {
    expect(resolveTarget({ text: `is ${BRETT} safe?`, defaultEvmChain: "base" })).toMatchObject({ ok: true, chain: "base" });
  });
  it("reads chain words", () => {
    expect(resolveTarget({ text: `is ${BRETT} on base safe?` })).toMatchObject({ ok: true, chain: "base" });
    expect(resolveTarget({ text: `bsc token ${BRETT}` })).toMatchObject({ ok: true, chain: "bsc" });
    expect(resolveTarget({ text: `arbitrum ${BRETT}` })).toMatchObject({ ok: true, chain: "arbitrum" });
  });
  it("prefers an explicit 'on <chain>' phrase over loose words", () => {
    expect(resolveTarget({ text: `bought with 0.1 eth, ${BRETT} on base, safe?` })).toMatchObject({ ok: true, chain: "base" });
  });
  it("fails closed when loose words name two chains", () => {
    const r = resolveTarget({ text: `eth or base? ${BRETT}` });
    expect(r.ok).toBe(false);
  });
  it("reads explorer and dexscreener links", () => {
    expect(resolveTarget({ text: `https://bscscan.com/token/${BRETT}` })).toMatchObject({ ok: true, chain: "bsc" });
    expect(resolveTarget({ text: `https://optimistic.etherscan.io/token/${BRETT}` })).toMatchObject({ ok: true, chain: "optimism" });
    expect(resolveTarget({ text: `https://etherscan.io/token/${BRETT}` })).toMatchObject({ ok: true, chain: "ethereum" });
    expect(resolveTarget({ text: `https://dexscreener.com/base/${BRETT}` })).toMatchObject({ ok: true, chain: "base" });
  });
  it("refuses more than one address", () => {
    const r = resolveTarget({ text: `${BRETT} vs 0x6982508145454Ce325dDbE47a25d4ec3d2311933 on base` });
    expect(r).toMatchObject({ ok: false, reason: "multiple-addresses" });
  });
  it("planner params win and are validated", () => {
    expect(resolveTarget({ text: "whatever", paramAddress: BRETT, paramChain: "ethereum" })).toMatchObject({ ok: true, chain: "ethereum" });
    expect(resolveTarget({ text: "x", paramAddress: "0x123" })).toMatchObject({ ok: false, reason: "invalid-param" });
    expect(resolveTarget({ text: "x", paramAddress: BRETT, paramChain: "fantom" })).toMatchObject({ ok: false, reason: "chain-unclear" });
    expect(resolveTarget({ text: "x", paramAddress: BONK, paramChain: "base" })).toMatchObject({ ok: false, reason: "chain-mismatch" });
    expect(resolveTarget({ text: "x", paramAddress: BRETT, paramChain: "solana" })).toMatchObject({ ok: false, reason: "chain-mismatch" });
  });
  it("no address at all", () => {
    expect(resolveTarget({ text: "gm" })).toMatchObject({ ok: false, reason: "no-address" });
  });
});
