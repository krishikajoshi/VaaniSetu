import { createHash } from "node:crypto";
import sharp from "sharp";
import exifr from "exifr";
import { coordinates } from "@/lib/location/model";
import { maxPhotoBytes } from "./model";

export class InvalidPhoto extends Error {}

export async function inspectImage(bytes: Buffer, mime: string) {
  const format = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "jpeg"
    : bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "png"
    : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  if (bytes.length > maxPhotoBytes || !format || (mime && mime !== `image/${format}`)) throw new InvalidPhoto();

  try {
    const image = sharp(bytes, { limitInputPixels: 32_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    if (metadata.format !== format || !metadata.width || !metadata.height ||
      metadata.width < 64 || metadata.height < 64 || (metadata.pages ?? 1) !== 1) throw new InvalidPhoto();

    // Re-encode the decoded pixels. The stored preview carries no original metadata or trailing data.
    const output = await image.autoOrient().resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
    const gray = await sharp(output).resize(9, 8, { fit: "fill" }).greyscale().raw().toBuffer();
    const contrast = Math.max(...gray) - Math.min(...gray);
    let bits = 0n;
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 8; column++) {
        const offset = row * 9 + column;
        bits = (bits << 1n) | BigInt(gray[offset] > gray[offset + 1]);
      }
    }
    let geo = null;
    if (metadata.exif) {
      const gps = await exifr.gps(bytes).catch(() => undefined);
      geo = coordinates(gps?.latitude, gps?.longitude);
    }
    return {
      bytes: output, hash: createHash("sha256").update(bytes).digest("hex"),
      visualHash: contrast >= 24 ? bits.toString(16).padStart(16, "0") : null,
      width: metadata.width, height: metadata.height, format, exif: Boolean(metadata.exif), geo,
    };
  } catch {
    throw new InvalidPhoto();
  }
}

