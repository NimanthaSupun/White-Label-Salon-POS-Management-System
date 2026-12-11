import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { AuthService } from '../auth/auth.service';
import { maxPasswordBytes } from '../auth/credentials';

async function ownerPassword(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new Error(
      'Pass the owner password on stdin from a masked prompt or a secret file',
    );
  }

  let password = '';
  process.stdin.setEncoding('utf8');
  for await (const part of process.stdin) {
    password += String(part);
    if (Buffer.byteLength(password) > maxPasswordBytes + 2) {
      throw new Error('The owner password is too long');
    }
  }
  // Accept a line ending from a secure input pipe without trimming password spaces.
  return password.replace(/\r?\n$/, '');
}

async function run(): Promise<void> {
  const email = process.argv[2];
  if (!email || process.argv.length !== 3) {
    throw new Error(
      'Usage: pnpm run owner:bootstrap owner@example.com < password-file',
    );
  }
  const password = await ownerPassword();
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    await app.get(AuthService).bootstrapOwner(email, password);
    console.log('Owner account created');
  } finally {
    await app.close();
  }
}

void run().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Could not create the owner account',
  );
  process.exitCode = 1;
});
