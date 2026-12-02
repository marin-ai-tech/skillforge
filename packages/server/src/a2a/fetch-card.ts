/**
 * a2a-agent-type: the registry fetches an agent card itself. One GET to an address the A2A policy already allowed,
 * without credentials, cookies or redirects, within a time and size limit. The answer is kept byte for byte (its digest
 * is the version's); a failure carries a reason and never the agent's body.
 */

export const CARD_FETCH_TIMEOUT_MS = 10_000;
export const CARD_MAX_BYTES = 256 * 1024;

export type CardFetch = { ok: true; bytes: Uint8Array } | { ok: false; reason: string };

async function readCapped(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function fetchAgentCard(
  url: string,
  limits: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<CardFetch> {
  const timeoutMs = limits.timeoutMs ?? CARD_FETCH_TIMEOUT_MS;
  const maxBytes = limits.maxBytes ?? CARD_MAX_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      return { ok: false, reason: "the agent answered with a redirect, which is not followed" };
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      return { ok: false, reason: `the agent answered ${res.status}` };
    }
    const bytes = await readCapped(res.body, maxBytes);
    if (bytes === null)
      return { ok: false, reason: `the card is too large (over ${maxBytes} bytes)` };
    return { ok: true, bytes };
  } catch {
    return {
      ok: false,
      reason: controller.signal.aborted
        ? `the agent did not answer within ${timeoutMs / 1000} s`
        : "the agent could not be reached",
    };
  } finally {
    clearTimeout(timer);
  }
}
