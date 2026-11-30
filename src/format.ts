import { CHAINS, type ChainId } from "./chains.js";

const ICON: Record<string, string> = { SAFE: "🟢", CAUTION: "🟡", AVOID: "🔴" };

export function formatResult(chain: ChainId, address: string, r: any, paidUsdc?: string, tx?: string): string {
  const c = CHAINS[chain];
  const lines: string[] = [];
  if (c.kind === "verdict") {
    const v = String(r?.verdict ?? "UNKNOWN").toUpperCase();
    const sym = r?.token?.symbol ? `$${r.token.symbol}` : address;
    lines.push(`${ICON[v] ?? "⚪"} ${v} — ${sym} on ${c.label} (${address})`);
    if (r?.summary) lines.push(String(r.summary));
    const findings = Array.isArray(r?.findings) ? r.findings.filter((f: any) => f?.severity && f.severity !== "info").slice(0, 4) : [];
    for (const f of findings) lines.push(`• [${f.severity}] ${f.note}`);
    if (r?.take) lines.push(`Take: ${r.take}`);
    if (r?.share?.url) lines.push(`Card: ${r.share.url}`);
  } else {
    const lvl = String(r?.riskLevel ?? "unknown").toUpperCase();
    lines.push(`Contract risk: ${lvl}${r?.heuristicScore !== undefined ? ` (score ${r.heuristicScore})` : ""} — ${c.label} ${address}`);
    const findings = Array.isArray(r?.findings) ? r.findings.slice(0, 4) : [];
    for (const f of findings) lines.push(`• [${f.severity}] ${f.note}`);
    lines.push(`Note: on ${c.label} this is a contract-risk heuristic scan, not a full SAFE/CAUTION/AVOID verdict (no sell simulation).`);
  }
  if (paidUsdc) lines.push(`Paid ${paidUsdc} USDC on Base via x402${tx ? ` (tx ${tx})` : ""} to Automaton.`);
  lines.push(r?.disclaimer ? String(r.disclaimer) : "Automated check from public onchain data. Not an audit. Not financial advice.");
  return lines.join("\n");
}
