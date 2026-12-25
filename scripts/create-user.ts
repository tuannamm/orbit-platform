import { createDefaultCategories } from "../src/lib/categories.ts";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { betterAuth } from "better-auth";
import { db } from "../src/db/index.ts";
import { authOptions } from "../src/lib/auth.ts";

const email = process.argv[2];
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
  await createDefaultCategories(user.id);
  console.log(`Created ${email}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
