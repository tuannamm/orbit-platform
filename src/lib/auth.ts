import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { formatLogError } from "./tasks.ts";
import { db, redactFailure } from "../db/index.ts";
import * as schema from "../db/schema.ts";

export const authOptions = {
  logger: {
    log(level, message, ...args) {
      for (const value of [message, ...args]) console.error(formatLogError(`auth.${level}`, value));
    },
  },
  database: drizzleAdapter(db, { provider: "pg", schema }),
  // Accounts are created with `npm run user:create`, never over the internet.
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: { expiresIn: 60 * 60 * 24 * 30 },
  // Serverless instances do not share memory, so attempts are counted in the database.
  rateLimit: { storage: "database" },
} satisfies BetterAuthOptions;

const instance = betterAuth(authOptions);

export const auth = {
  handler: (request: Request) => instance.handler(request).catch(redactFailure),
  api: {
    getSession: (input: { headers: Headers }) =>
      instance.api.getSession(input).catch((error) => {
        if (error?.statusCode === 401 || error?.status === "UNAUTHORIZED") return null;
        return redactFailure(error);
      }),
  },
};
