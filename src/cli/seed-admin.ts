/**
 * Creates (or promotes) the super admin account from environment variables.
 * This is the ONLY way to create a super admin — there is no public route for it.
 *
 *   SYSTEM_EMAIL=...  SYSTEM_PASSWORD=...  [SYSTEM_NAME=...]  yarn seed:admin
 *   yarn seed:admin --reset-password   # also replaces the password of an existing account
 */
import { PrismaClient } from '@prisma/client';
import { hash } from 'argon2';

async function main() {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* variables may come from the real environment instead */
  }

  const email = process.env.SYSTEM_EMAIL?.trim().toLowerCase();
  const password = process.env.SYSTEM_PASSWORD ?? '';
  const name = process.env.SYSTEM_NAME?.trim() || 'Super Admin';
  const resetPassword = process.argv.includes('--reset-password');

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('SYSTEM_EMAIL must be a valid email address');
  }
  if (password.length < 12) {
    throw new Error('SYSTEM_PASSWORD must be at least 12 characters');
  }

  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          role: 'super_admin',
          status: 'active',
          ...(resetPassword
            ? {
                passwordHash: await hash(password),
                passwordChangedAt: new Date(),
              }
            : {}),
        },
      });
      if (resetPassword)
        await prisma.session.updateMany({
          where: { userId: existing.id },
          data: { revokedAt: new Date() },
        });
      console.log(
        `Super admin ${email} already exists — role ensured${resetPassword ? ', password reset' : ''}.`,
      );
    } else {
      await prisma.user.create({
        data: {
          email,
          name,
          role: 'super_admin',
          passwordHash: await hash(password),
          passwordChangedAt: new Date(),
          settings: { create: {} },
        },
      });
      console.log(`Super admin ${email} created.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
