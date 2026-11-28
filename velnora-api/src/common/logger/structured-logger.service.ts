import { Injectable, LoggerService } from "@nestjs/common";

const SENSITIVE_KEYS = /password|secret|token|authorization|cookie|database_url|apikey|api_key/i;

export function redactMetadata(obj: unknown): unknown {
  if (obj === null || obj === undefined || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(redactMetadata);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.test(k) ? "[REDACTED]" : redactMetadata(v);
  }
  return out;
}

@Injectable()
export class StructuredLogger implements LoggerService {
  private write(level: "info" | "warn" | "error" | "debug", message: unknown, context?: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === "test" && level !== "error") return;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: "velnora-api",
      context: context ?? "Application",
      message: typeof message === "string" ? message : JSON.stringify(redactMetadata(message)),
      ...(meta ? { meta: redactMetadata(meta) } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  }

  log(message: unknown, context?: string) {
    this.write("info", message, context);
  }
  error(message: unknown, trace?: string, context?: string) {
    this.write("error", message, context, trace && process.env.NODE_ENV !== "production" ? { trace } : undefined);
  }
  warn(message: unknown, context?: string) {
    this.write("warn", message, context);
  }
  debug(message: unknown, context?: string) {
    this.write("debug", message, context);
  }
  info(message: string, meta?: Record<string, unknown>, context?: string) {
    this.write("info", message, context, meta);
  }
}
