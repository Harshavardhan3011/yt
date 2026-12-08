// Creates (or promotes) the Owner account.
// Usage: npm run db:owner -- --email you@example.com --username ashu --name "Ashu"
// A random temporary password is printed once; you must change it and set up 2FA at first login.
import postgres from "postgres";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);
if (!args.email || !args.username) {
  console.error('Usage: npm run db:owner -- --email you@example.com --username ashu --name "Ashu"');
  process.exit(1);
}
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#%";
const bytes = randomBytes(16);
const temp = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
const hash = await bcrypt.hash(temp, 12);

try {
  const [user] = await sql`
    insert into pavani.users (email, username, display_name, password_hash, must_change_password, email_verified_at, fan_active, fan_deactivated_at, fan_deactivated_reason)
    values (${args.email}, ${args.username}, ${args.name || args.username}, ${hash}, true, now(), false, now(), 'Owner bootstrap account')
    on conflict (email) do update set password_hash = excluded.password_hash, must_change_password = true, fan_active = false, fan_deactivated_at = coalesce(pavani.users.fan_deactivated_at, now()), fan_deactivated_reason = coalesce(pavani.users.fan_deactivated_reason, 'Owner bootstrap account')
    returning id`;
  await sql`delete from pavani.user_roles where user_id = ${user.id} and role_key = 'fan'`;
  await sql`insert into pavani.user_roles (user_id, role_key) values (${user.id}, 'owner') on conflict do nothing`;
  await sql`insert into pavani.audit_log (action, target, meta) values ('owner.bootstrap', ${user.id}, ${sql.json({ email: args.email })})`;
  console.log("\nOwner account ready.");
  console.log(`  Login:              ${args.email}  (or username: ${args.username})`);
  console.log(`  Temporary password: ${temp}`);
  console.log("  You will be asked to change it and enable 2FA when you sign in.\n");
} catch (err) {
  console.error("Failed:", err.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
