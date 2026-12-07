// pnpm admin:setup [username] — creates the owner's admin login: a random password (shown once) and an
// authenticator-app key, and writes their ADMIN_* settings into apps/server/.env. Re-run it to rotate both.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hashPassword, newTotpSecret, randomPassword } from './auth/crypto.js';

const username = process.argv[2]?.trim() || 'admin';
if (!/^[\w.@-]{1,64}$/.test(username)) {
  console.error('Username: 1-64 letters, digits, or . _ @ -');
  process.exit(1);
}
const password = randomPassword(20);
const secret = newTotpSecret();
const settings = {
  ADMIN_USERNAME: username,
  ADMIN_PASSWORD_HASH: await hashPassword(password),
  ADMIN_TOTP_SECRET: secret,
};

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
const kept = existsSync(envFile)
  ? readFileSync(envFile, 'utf8')
      .split(/\r?\n/)
      .filter((line) => !/^ADMIN_(USERNAME|PASSWORD_HASH|TOTP_SECRET)=/.test(line))
  : [];
while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
const lines = Object.entries(settings).map(([k, v]) => `${k}=${v}`);
writeFileSync(envFile, [...kept, ...lines, ''].join('\n'));

const otpauth = `otpauth://totp/WatchParty:${encodeURIComponent(username)}?secret=${secret}&issuer=WatchParty`;
console.log(`
Admin login created and saved to ${envFile}

  Username:  ${username}
  Password:  ${password}

Save this password in a password manager now; it is not stored anywhere in readable form.

Two-factor code: in Google Authenticator / Microsoft Authenticator / 1Password, choose
"Enter a setup key" and type:

  Key:   ${secret}
  (Account: WatchParty, time based)

or open this link on the phone:  ${otpauth}

Restart the server, then sign in at /admin/login.
Hosting with Docker? Put these three lines in the root .env instead:
${lines.join('\n')}
`);
