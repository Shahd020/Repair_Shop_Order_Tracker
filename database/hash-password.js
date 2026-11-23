
const crypto = require('node:crypto');
const { hashPassword } = require('../services/shared/auth');

async function main() {
    // Generate a random password for the seeded test accounts.
    const testPassword = crypto.randomBytes(12).toString('base64url');

    // Convert the plain password into a bcrypt hash.
    const passwordHash = await hashPassword(testPassword);

    console.log('\n=== TEST ACCOUNT CREDENTIALS ===');
    console.log('Test password:', testPassword);
    console.log('Bcrypt hash:', passwordHash);
    console.log('\nSave both values securely for your team.');
}

main().catch((error) => {
    console.error('Password generation failed:', error.message);
    process.exitCode = 1;
});