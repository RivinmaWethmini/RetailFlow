import zlib from "node:zlib";
import { validateAndSanitizeImage } from "../src/modules/media/image-security.util";

function makeTinyPng(includeTextChunk = false): Buffer {
  function crc32(buf: Buffer) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type: string, data: Buffer) {
    const t = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((2 * 4 + 1) * 2, 200);
  raw[0] = 0;
  raw[9] = 0;
  const chunks = [
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    ...(includeTextChunk ? [chunk("tEXt", Buffer.from("Comment\0GPS_SECRET_COORD"))] : []),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ];
  return Buffer.concat(chunks);
}

describe("Image Upload Security Utility", () => {
  it("validates genuine PNG magic bytes, reads dimensions, and strips ancillary tEXt/EXIF metadata", () => {
    const pngWithMeta = makeTinyPng(true);
    expect(pngWithMeta.toString("latin1")).toContain("GPS_SECRET_COORD");

    const res = validateAndSanitizeImage(pngWithMeta);
    expect(res.mimeType).toBe("image/png");
    expect(res.width).toBe(2);
    expect(res.height).toBe(2);
    expect(res.sanitizedBuffer.toString("latin1")).not.toContain("GPS_SECRET_COORD");
  });

  it("rejects spoofed non-image executables and SVG XSS payloads", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(() => validateAndSanitizeImage(svg)).toThrow(/Unsupported file type/i);

    const exe = Buffer.from("MZ\x90\x00\x03\x00\x00\x00fake-executable-payload");
    expect(() => validateAndSanitizeImage(exe)).toThrow(/Unsupported file type/i);
  });

  it("blocks decompression bombs exceeding resolution limit", () => {
    const bomb = makeTinyPng(false);
    // Overwrite PNG IHDR width to 20000 x 20000
    bomb.writeUInt32BE(20000, 16);
    bomb.writeUInt32BE(20000, 20);
    expect(() => validateAndSanitizeImage(bomb)).toThrow(/dimensions are too large/i);
  });
});
