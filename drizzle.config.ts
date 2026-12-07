import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

// Credentials come from the environment so no database password is committed.
const url = process.env.DATABASE_URL;

if (!url) {
  throw new Error('DATABASE_URL is required. Add it to your local .env file before running drizzle-kit.');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  dbCredentials: { url },
});
