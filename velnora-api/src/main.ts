import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { configureApp } from "./app.setup";
import type { AppEnv } from "./config/env.validation";
import { StructuredLogger } from "./common/logger/structured-logger.service";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useBodyParser("json", { limit: "1mb" });
  app.useBodyParser("urlencoded", { extended: true, limit: "1mb" });
  configureApp(app);

  const config = app.get<ConfigService<AppEnv, true>>(ConfigService);
  const logger = app.get(StructuredLogger);
  const port = config.get("PORT", { infer: true });

  await app.listen(port);
  logger.log(`Velnora API listening on http://localhost:${port}/api/v1`, "Bootstrap");
}

void bootstrap();
