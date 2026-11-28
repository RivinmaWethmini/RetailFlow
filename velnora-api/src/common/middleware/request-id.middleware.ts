import { Injectable, NestMiddleware } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { StructuredLogger } from "../logger/structured-logger.service";

export interface RequestWithId extends Request {
  requestId?: string;
}

const SAFE_REQ_ID = /^[a-zA-Z0-9._-]{8,64}$/;

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  constructor(private readonly logger: StructuredLogger) {}

  use(req: RequestWithId, res: Response, next: NextFunction) {
    const incoming = req.header("x-request-id");
    const requestId = incoming && SAFE_REQ_ID.test(incoming) ? incoming : randomUUID();
    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    const started = Date.now();
    res.on("finish", () => {
      this.logger.info(
        "http_request",
        {
          requestId,
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - started,
        },
        "HTTP",
      );
    });
    next();
  }
}
