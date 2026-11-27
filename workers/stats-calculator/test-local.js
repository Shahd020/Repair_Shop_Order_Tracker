
const { handler } = require('./index');

async function main() {
  console.log('Starting technician statistics calculation...\n');

  try {
    const result = await handler();

    console.log('\nStatistics calculation completed successfully.');
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error('\nStatistics calculation failed.');
    console.error(error.message);

    process.exitCode = 1;
  }
}

main();
