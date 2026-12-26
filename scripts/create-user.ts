import { userSettings } from "../src/db/schema.ts";
import { isLocale } from "../src/lib/i18n/locale.ts";
import { createDefaultCategories } from "../src/lib/categories.ts";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { betterAuth } from "better-auth";
import { db } from "../src/db/index.ts";
import { authOptions } from "../src/lib/auth.ts";

const args = process.argv.slice(2);
const localeIndex = args.indexOf("--locale");
const locale = localeIndex < 0 ? "en" : args[localeIndex + 1];
const email = args[0];
if (!isLocale(locale) || args.length !== (localeIndex < 0 ? 1 : 3) || (localeIndex >= 0 && localeIndex !== 1)) {
  console.error("Usage: node scripts/create-user.ts you@example.com [--locale en|vi]");
  process.exit(1);
}
if (!email) {
  console.error("Usage: npm run user:create -- you@example.com");
  process.exit(1);
}

console.log("Password (at least 12 characters, input is hidden):");
const muted = new Writable({ write: (_chunk, _encoding, done) => done() });
const prompt = createInterface({ input: process.stdin, output: muted, terminal: process.stdin.isTTY });
const password = await prompt.question("");
prompt.close();

const auth = betterAuth({
  ...authOptions,
  emailAndPassword: { ...authOptions.emailAndPassword, disableSignUp: false, autoSignIn: false },
});
try {
  const { user } = await auth.api.signUpEmail({ body: { email, password, name: email.split("@")[0] } });
  await db.insert(userSettings).values({ userId: user.id, locale });
  await createDefaultCategories(user.id, locale);
  console.log(`Created ${email}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
