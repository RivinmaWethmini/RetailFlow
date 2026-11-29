import { Injectable } from "@nestjs/common";
import { Algorithm, hash, verify } from "@node-rs/argon2";

const ARGON2_OPTS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456, // 19 MiB (OWASP minimum recommendation for Argon2id)
  timeCost: 2,
  parallelism: 1,
} as const;

// Precomputed valid Argon2id hash used when an email is not found,
// keeping login response timing consistent to mitigate user enumeration.
const DUMMY_HASH_PROMISE = hash("velnora-dummy-timing-guard-not-a-real-password", ARGON2_OPTS);

@Injectable()
export class PasswordService {
  async hash(plaintext: string): Promise<string> {
    return hash(plaintext, ARGON2_OPTS);
  }

  async verify(encodedHash: string, plaintext: string): Promise<boolean> {
    try {
      return await verify(encodedHash, plaintext);
    } catch {
      return false;
    }
  }

  async verifyOrDummy(encodedHash: string | null | undefined, plaintext: string): Promise<boolean> {
    if (!encodedHash) {
      const dummy = await DUMMY_HASH_PROMISE;
      await this.verify(dummy, plaintext);
      return false;
    }
    return this.verify(encodedHash, plaintext);
  }
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}
