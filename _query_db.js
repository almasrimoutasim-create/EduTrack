import { neon } from '@neondatabase/serverless';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('Set DATABASE_URL in the environment before running this script.');
}

const sql = neon(databaseUrl);
const [teachers] = await sql`SELECT COUNT(*)::int AS count FROM teachers`;
const [students] = await sql`SELECT COUNT(*)::int AS count FROM students`;

console.log(JSON.stringify({
  teachers: teachers.count,
  students: students.count,
}, null, 2));
