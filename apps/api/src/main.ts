import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module';
import { loadCorsOptions } from './cors-options';

async function bootstrap() {
  const cors = loadCorsOptions();
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    cors,
  });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
