import { blake2b } from "@noble/hashes/blake2";
import type { Holding } from "./index";

// Read-only Nano (XNO) holdings from a public address (any wallet: Natrium, Nault, …),
// using a node's JSON-RPC with `account_balance`. Counts the balance plus receivable
// (sent to the address but not yet pocketed). Amounts come back in raw
// (1 XNO = 10^30 raw), so sums stay in BigInt until the final conversion.

const RPC_URL = process.env.NANO_RPC_URL ?? "https://node.somenano.com/proxy";

const ALPHABET = "13456789abcdefghijkmnopqrstuwxyz";
const ADDRESS = /^(nano_|xrb_)[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/;

/** 300 bits (5 per character) from the 60 base32 characters after the prefix. */
const toBits = (s: string) => [...s].flatMap((c) => Array.from({ length: 5 }, (_, i) => (ALPHABET.indexOf(c) >> (4 - i)) & 1));
const toBytes = (bits: number[]) => Uint8Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((b, v) => (b << 1) | v, 0));

/**
 * Nano address syntax plus its checksum: 60 base32 characters carry a 256-bit public
 * key (after 4 zero bits) and a 5-byte BLAKE2b checksum of that key, written reversed.
 */
export function isNanoAddress(input: string): boolean {
  const s = input.trim();
  if (!ADDRESS.test(s)) return false;
  const bits = toBits(s.slice(s.indexOf("_") + 1));
  const key = toBytes(bits.slice(4, 260));
  const want = toBytes(bits.slice(260, 300));
  const digest = blake2b(key, { dkLen: 5 });
  return want.every((b, i) => b === digest[4 - i]);
}

/** Raw amounts as XNO: the decimal point is placed in the integer string, so the result is correctly rounded. */
export function rawToXno(raw: string | bigint): number {
  const s = BigInt(raw).toString().padStart(31, "0");
  return Number(`${s.slice(0, -30)}.${s.slice(-30)}`);
}

/** XNO held, from a node's `account_balance` reply (older nodes say `pending`). */
export const xnoHeld = (d: { balance?: string; receivable?: string; pending?: string }) =>
  rawToXno(BigInt(d.balance ?? "0") + BigInt(d.receivable ?? d.pending ?? "0"));

export async function getNanoHoldings(address: string): Promise<Holding[]> {
  const a = address.trim();
  if (!isNanoAddress(a)) throw new Error("That doesn't look like a Nano address (nano_… or xrb_…)");
  let body: { balance?: string; receivable?: string; pending?: string; error?: string };
  try {
    const res = await fetch(RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "account_balance", account: a }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`node ${res.status}`);
    body = await res.json();
  } catch (e) {
    throw new Error(`Couldn't reach the Nano network (${(e as Error).message}). Try again in a moment.`);
  }
  if (body.error) {
    if (/account not found/i.test(body.error)) return [];
    throw new Error(`Nano node: ${body.error}`);
  }
  const xno = xnoHeld(body);
  return xno > 0 ? [{ asset: "XNO", quantity: xno, source: "nano", detail: "XNO at a Nano address" }] : [];
}
