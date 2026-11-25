
 // Runs portal-service locally on your laptop.
const app = require('./app');

const port = Number(process.env.PORTAL_PORT) || 3002;

app.listen(port, () => {
  console.log(`portal-service listening on http://localhost:${port}`);
});
