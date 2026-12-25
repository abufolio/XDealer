/**
 * Opt-in Relay test client: one synthetic routed request.
 *
 * Consent: Relay is a gateway. When this script sends a request, Relay receives
 * the synthetic prompt and the provider API key in the Authorization header.
 * Relay uses that key to forward the request to the model provider. Use only a
 * dedicated, restricted provider test key. Do not use production credentials.
 * This script is separate from the XDealer app and does not change any agent
 * settings or credentials.
 *
 * Before running:
 *   RELAY_KEY=<Relay key from https://trynavix.com/dashboard>
 *   OPENAI_API_KEY=<dedicated restricted provider test key>
 *   Optional: RELAY_MODEL (default: gpt-4o-mini)
 *
 * Run only with explicit consent:
 *   pnpm relay:test -- --yes
 *
 * After the request, verify the routed model and the cost of the request in the
 * Relay dashboard (https://trynavix.com/dashboard).
 *
 * No secrets are printed. Missing variables are named, never their values.
 */

const RELAY_BASE_URL = 'https://api.trynavix.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const SYNTHETIC_PROMPT = 'Reply with the single word: pong.';

const CONSENT_NOTE = [
  'This opt-in test client sends ONE synthetic request through Relay.',
  'Relay receives the synthetic prompt and the provider API key, and forwards',
  'them to the model provider. Use a dedicated, restricted provider test key.',
  'No request was sent. Re-run with --yes to consent:',
  '  pnpm relay:test -- --yes',
].join('\n');

async function main() {
  if (!process.argv.includes('--yes')) {
    console.log(CONSENT_NOTE);
    return;
  }

  const relayKey = process.env.RELAY_KEY?.trim();
  const providerKey = process.env.OPENAI_API_KEY?.trim();
  const missing = [];
  if (!relayKey) missing.push('RELAY_KEY');
  if (!providerKey) missing.push('OPENAI_API_KEY');
  if (missing.length > 0) {
    console.error(`Missing required environment variable(s): ${missing.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  const model = process.env.RELAY_MODEL?.trim() || DEFAULT_MODEL;
  const response = await fetch(`${RELAY_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Relay-Key': relayKey,
      Authorization: `Bearer ${providerKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: SYNTHETIC_PROMPT }],
      max_tokens: 16,
    }),
  });

  const text = await response.text();
  if (!response.ok) {
    console.error(`Relay request failed with HTTP ${response.status}.`);
    console.error(text.slice(0, 500));
    process.exitCode = 1;
    return;
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    console.error('Relay returned a response that is not JSON.');
    process.exitCode = 1;
    return;
  }

  const answer = body?.choices?.[0]?.message?.content ?? '(no content)';
  console.log(`HTTP ${response.status}`);
  console.log(`Answer: ${String(answer).trim()}`);
  console.log(`Requested model: ${model}`);
  console.log(`Routed model: ${body?.model ?? '(not reported)'}`);
  console.log(`Usage: ${JSON.stringify(body?.usage ?? null)}`);
  if (body?.cost !== undefined) {
    console.log(`Cost: ${JSON.stringify(body.cost)}`);
  }
  console.log(
    'Verify the routed model and cost in the Relay dashboard: https://trynavix.com/dashboard',
  );
}

await main();
