// Checks the Neon connection:  npm run db:check   (from services/shared)
// Reads DATABASE_URL from the repo's .env file if it exists (Node 21.7+ has process.loadEnvFile).
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '..', '..', '..', '.env');
if (!process.env.DATABASE_URL && fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

require('../db')
  .checkConnection()
  .then((time) => console.log('Connected to Neon. Server time:', time))
  .catch((err) => {
    console.error('Connection failed:', err.message);
    process.exit(1);
  });
