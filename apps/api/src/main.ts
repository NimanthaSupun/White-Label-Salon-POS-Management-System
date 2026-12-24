import type { Request, Response, NextFunction } from 'express';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import type { ApiEnvironment } from './config/environment';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.removeHeader('X-Powered-By');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  const config = app.get<ConfigService<ApiEnvironment, true>>(ConfigService);
  app.enableCors({
    origin: config.get('APP_ORIGIN', { infer: true }),
    credentials: true,
  });

  const port = config.get('API_PORT', { infer: true });

  await app.listen(port, '127.0.0.1');

  console.log(`API running at http://localhost:${port}/api/v1`);
}

void bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Could not start the API',
  );
  process.exitCode = 1;
});
