import './test-environment';
import { loadTestDatabaseUrl } from '../../src/prisma/test-database-url';

const testDatabaseUrl = loadTestDatabaseUrl();
process.env.TEST_DATABASE_URL = testDatabaseUrl;
// Prisma's default datasource also stays on the validated test target.
process.env.DATABASE_URL = testDatabaseUrl;
