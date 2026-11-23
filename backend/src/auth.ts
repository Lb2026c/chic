import { betterAuth } from "better-auth";
import { eq } from "drizzle-orm";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { anonymous } from "better-auth/plugins";
import { db } from "./db/index.js";
import * as schema from "./db/schema.js";
import { env } from "./env.js";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: [env.FRONTEND_ORIGIN],
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: { enabled: env.NODE_ENV !== "test", window: 60, max: 60 },
  plugins: [anonymous({
    onLinkAccount: async ({ anonymousUser, newUser }) => {
      const previousId = anonymousUser.user.id;
      const nextId = newUser.user.id;
      if (previousId === nextId || newUser.user.isAnonymous) return;
      db.transaction((tx) => {
        for (const table of [schema.clothingItem, schema.outfit, schema.outfitScore, schema.uploadAsset]) {
          tx.update(table).set({ userId: nextId }).where(eq(table.userId, previousId)).run();
        }
      });
    },
  })],
});

export type Session = typeof auth.$Infer.Session;