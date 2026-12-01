import { Injectable } from "@nestjs/common";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Storage abstraction enabling clean swap from local persistent filesystem to S3/GCS/R2 later.
 * Enforces strict tenant-scoped key prefixing and directory-traversal protection.
 */
export interface IStorageAdapter {
  putObject(storageKey: string, data: Buffer): Promise<void>;
  getObject(storageKey: string): Promise<Buffer | null>;
  deleteObject(storageKey: string): Promise<void>;
}

const SAFE_KEY_PATTERN = /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|webp)$/;

@Injectable()
export class LocalStorageAdapter implements IStorageAdapter {
  private readonly rootDir: string;

  constructor() {
    this.rootDir = path.resolve(process.env.MEDIA_STORAGE_DIR ?? path.join(process.cwd(), "storage", "uploads"));
  }

  private resolveSafePath(storageKey: string): string {
    if (!SAFE_KEY_PATTERN.test(storageKey)) {
      throw new Error("Invalid storage key format");
    }
    const target = path.resolve(this.rootDir, storageKey);
    if (!target.startsWith(this.rootDir + path.sep)) {
      throw new Error("Directory traversal attempt blocked");
    }
    return target;
  }

  async putObject(storageKey: string, data: Buffer): Promise<void> {
    const target = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
  }

  async getObject(storageKey: string): Promise<Buffer | null> {
    const target = this.resolveSafePath(storageKey);
    try {
      return await fs.readFile(target);
    } catch {
      return null;
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const target = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(target);
    } catch {
      // Ignore missing file on cleanup
    }
  }
}
