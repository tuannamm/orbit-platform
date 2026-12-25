import { Client, Receiver } from "@upstash/qstash";

const callback = () => new URL("/api/probe", process.env.BETTER_AUTH_URL).href;

export async function verified(
  body: string,
  signature: string,
  currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY,
  nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY,
) {
  if (!signature || !currentSigningKey || !nextSigningKey) return false;
  try {
    return await new Receiver({ currentSigningKey, nextSigningKey, devMode: false }).verify({
      body,
      signature,
      url: callback(),
    });
  } catch {
    return false;
  }
}

export function publish(id: string, date: Date) {
  return new Client({ token: process.env.QSTASH_TOKEN }).publishJSON({
    url: callback(),
    body: { id },
    deduplicationId: id,
    notBefore: Math.ceil(+date / 1000),
  });
}
