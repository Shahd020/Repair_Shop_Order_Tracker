// Runs orders-service on your laptop:  npm run dev   (from services/orders-service)
// .env is loaded by `node --env-file=../../.env` in package.json.
const app = require('./app');

const port = Number(process.env.ORDERS_PORT) || 3001;

app.listen(port, () => {
  console.log(`orders-service listening on http://localhost:${port}`);
});
