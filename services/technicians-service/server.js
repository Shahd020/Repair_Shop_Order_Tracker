const app = require('./app');

const port = Number(process.env.TECHNICIANS_PORT) || 3003;

app.listen(port, () => {
  console.log(`technicians-service listening on http://localhost:${port}`);
});
