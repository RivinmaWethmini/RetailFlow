import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import type { Response } from "express";
import type { RequestWithId } from "../middleware/request-id.middleware";
import { StructuredLogger } from "../logger/structured-logger.service";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: StructuredLogger) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithId>();
    const requestId = req.requestId ?? "unknown";

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = "INTERNAL_SERVER_ERROR";
    let message = "An unexpected error occurred";
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === "string") {
        message = body;
      } else if (body && typeof body === "object") {
        const rec = body as Record<string, unknown>;
        if (Array.isArray(rec.message)) {
          code = "VALIDATION_ERROR";
          message = "Request validation failed";
          details = rec.message;
        } else if (typeof rec.message === "string") {
          message = rec.message;
        }
        if (typeof rec.error === "string" && code === "INTERNAL_SERVER_ERROR") {
          code = rec.error.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
        }
      }
      if (code === "INTERNAL_SERVER_ERROR") {
        code = HttpStatus[status] ?? "HTTP_ERROR";
      }
    } else {
      // Log sanitized summary internally; NEVER leak raw DB errors, stack traces, or env secrets to clients
      this.logger.error(
        `Unhandled error [${requestId}] on ${req.method} ${req.originalUrl}`,
        exception instanceof Error ? exception.message : undefined,
        "ExceptionFilter",
      );
    }

    res.status(status).json({
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
        apiVersion: "v1",
      },
    });
  }
}
