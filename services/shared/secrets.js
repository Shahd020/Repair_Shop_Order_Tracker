// =====================================================================
// Secrets loader (Lab 8 pattern) — used by every lambda.js (Team 02)
//
// In AWS/Floci the Lambda only gets SECRETS_ID (e.g. "repair-shop/config") as a plain
// environment variable. loadConfig() reads that secret from Secrets Manager ONCE per
// container and copies its JSON keys (DATABASE_URL, JWT_SECRET, ...) into process.env.
//   - Keys already in process.env are NOT overwritten (the Lambda config wins).
//   - No SECRETS_ID (local dev with .env) → does nothing.
//   - Values are never logged.
// db.js / auth.js / cors.js / events.js read process.env lazily, so calling loadConfig()
// before the first request is enough.
// =====================================================================
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

let loading = null; // the one Promise per container (cache)

async function fetchAndApply(secretId) {
  const client = new SecretsManagerClient({
    region: process.env.AWS_REGION || 'us-east-1',
    endpoint: process.env.AWS_ENDPOINT_URL || undefined, // Floci; unset in real AWS
  });
  const result = await client.send(new GetSecretValueCommand({ SecretId: secretId }));

  let values;
  try {
    values = JSON.parse(result.SecretString || '{}');
  } catch {
    throw new Error(`Secret ${secretId} is not valid JSON.`); // never include the value
  }

  let added = 0;
  for (const [key, value] of Object.entries(values)) {
    if (process.env[key] === undefined && value !== null && value !== undefined) {
      process.env[key] = String(value);
      added += 1;
    }
  }
  console.log(JSON.stringify({ level: 'info', msg: 'config loaded', secretId, keys: added }));
}

/** Load the secret into process.env once. Safe to call on every invocation. */
function loadConfig() {
  const secretId = process.env.SECRETS_ID;
  if (!secretId) return Promise.resolve(); // local dev: .env is already loaded
  if (!loading) {
    loading = fetchAndApply(secretId).catch((err) => {
      loading = null; // let the next invocation try again
      throw err;
    });
  }
  return loading;
}

module.exports = { loadConfig };
