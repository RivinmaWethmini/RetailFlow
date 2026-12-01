import { BadRequestException } from "@nestjs/common";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_IMAGE_DIMENSION = 6000;
export const MAX_IMAGE_PIXELS = 25_000_000; // Decompression-bomb guard

export type AllowedImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface ValidatedImage {
  mimeType: AllowedImageMime;
  extension: "jpg" | "png" | "webp";
  width: number;
  height: number;
  sanitizedBuffer: Buffer;
}

function detectMimeFromMagicBytes(buf: Buffer): AllowedImageMime | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: RIFF....WEBP
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length < 24 || buf.toString("ascii", 12, 16) !== "IHDR") {
    throw new BadRequestException("Invalid PNG image header.");
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { width, height };
    }
    offset += segLen;
  }
  throw new BadRequestException("Could not read JPEG image dimensions.");
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length < 30) throw new BadRequestException("Invalid WebP image header.");
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8 " && buf.length >= 30) {
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === "VP8X" && buf.length >= 30) {
    const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width: w, height: h };
  }
  throw new BadRequestException("Unsupported WebP image format.");
}

/** Strips EXIF, GPS, XMP, and comment segments from JPEG buffers cleanly without re-encoding. */
function stripJpegMetadata(buf: Buffer): Buffer {
  const parts: Buffer[] = [buf.subarray(0, 2)]; // SOI
  let offset = 2;
  while (offset + 2 <= buf.length) {
    if (buf[offset] !== 0xff) {
      parts.push(buf.subarray(offset));
      break;
    }
    const markerStart = offset;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset++];

    // SOS (Start of Scan): copy remainder verbatim (entropy-coded image data + EOI)
    if (marker === 0xda) {
      parts.push(buf.subarray(markerStart));
      break;
    }
    if (marker === 0xd9) {
      parts.push(buf.subarray(markerStart, offset));
      break;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      parts.push(buf.subarray(markerStart));
      break;
    }
    // Strip APP1..APP15 (EXIF/GPS/XMP/IPTC/ICC) and COM (0xFE); retain APP0 (JFIF)
    const shouldStrip = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!shouldStrip) {
      parts.push(buf.subarray(markerStart, offset + segLen));
    }
    offset += segLen;
  }
  return Buffer.concat(parts);
}

/** Strips ancillary EXIF and text metadata chunks (eXIf, tEXt, zTXt, iTXt) from PNG buffers. */
function stripPngMetadata(buf: Buffer): Buffer {
  const parts: Buffer[] = [buf.subarray(0, 8)]; // PNG signature
  const stripTypes = new Set(["eXIf", "tEXt", "zTXt", "iTXt"]);
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const dataLen = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const chunkTotal = 12 + dataLen;
    if (offset + chunkTotal > buf.length) break;
    if (!stripTypes.has(type)) {
      parts.push(buf.subarray(offset, offset + chunkTotal));
    }
    offset += chunkTotal;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

export function validateAndSanitizeImage(buffer: Buffer): ValidatedImage {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestException("Please select an image file to upload.");
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new BadRequestException("Image file exceeds the 8 MB size limit.");
  }

  const mimeType = detectMimeFromMagicBytes(buffer);
  if (!mimeType) {
    throw new BadRequestException("Unsupported file type. Please upload a JPEG, PNG, or WebP photograph.");
  }

  let dims: { width: number; height: number };
  let sanitizedBuffer: Buffer;
  let extension: "jpg" | "png" | "webp";

  if (mimeType === "image/png") {
    dims = parsePngDimensions(buffer);
    sanitizedBuffer = stripPngMetadata(buffer);
    extension = "png";
  } else if (mimeType === "image/jpeg") {
    dims = parseJpegDimensions(buffer);
    sanitizedBuffer = stripJpegMetadata(buffer);
    extension = "jpg";
  } else {
    dims = parseWebpDimensions(buffer);
    sanitizedBuffer = buffer;
    extension = "webp";
  }

  if (
    dims.width <= 0 ||
    dims.height <= 0 ||
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION ||
    dims.width * dims.height > MAX_IMAGE_PIXELS
  ) {
    throw new BadRequestException("Image dimensions are too large. Maximum allowed resolution is 6000 × 6000 pixels.");
  }

  return {
    mimeType,
    extension,
    width: dims.width,
    height: dims.height,
    sanitizedBuffer,
  };
}
