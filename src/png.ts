import { convertIndexedToRgb, decode, encode, hasPngSignature, type DecodedPng } from 'fast-png';

import { createRaster, type Raster } from './raster.js';

const acTL = 0x6163544c;
const tRNS = 0x74524e53;

/**
 * Decodes a PNG into straight-alpha RGBA8.
 *
 * @evidence docs/spec.md#png-input Converts every supported PNG layout to RGBA8 and refuses the rest by name.
 * @evidenceReview docs/spec.md#png-input #633e66e Checked palette selection, raw-sample key matching before the depth shift, and RGB keys on images smaller than three pixels.
 */
export function decodePng(bytes: Uint8Array): Raster {
  if (!hasPngSignature(bytes)) {
    throw new Error('Not a PNG file: the signature does not match.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (findChunk(view, acTL) !== undefined) {
    throw new Error('Animated PNG is not supported: slice art must be a single frame.');
  }
  const png = decodeSamples(bytes, view);
  if (png.channels === 1 && png.palette !== undefined) {
    return expandChannels(png, convertIndexedToRgb(png), png.palette[0]?.length ?? 3, 8);
  }
  if (png.depth !== 8 && png.depth !== 16) {
    throw new Error(`Grayscale PNG at ${png.depth} bits is not supported; export at 8 bits.`);
  }
  return expandChannels(png, png.data, png.channels, png.depth);
}

export function encodePng(raster: Raster): Uint8Array {
  return encode({
    width: raster.width,
    height: raster.height,
    data: raster.data,
    depth: 8,
    channels: 4,
  });
}

function decodeSamples(bytes: Uint8Array, view: DataView): DecodedPng {
  // fast-png 8 mistakes the three RGB key samples for three pixels. Read
  // that chunk separately when the IHDR describes fewer than three pixels.
  const truecolor = bytes[25] === 2;
  if (truecolor && view.getUint32(16) * view.getUint32(20) < 3) {
    const key = findChunk(view, tRNS);
    if (key !== undefined && view.getUint32(key) === 6) {
      const transparency = Uint16Array.of(
        view.getUint16(key + 8),
        view.getUint16(key + 10),
        view.getUint16(key + 12),
      );
      const withoutKey = new Uint8Array(bytes.length - 18);
      withoutKey.set(bytes.subarray(0, key));
      withoutKey.set(bytes.subarray(key + 18), key);
      return { ...decode(withoutKey), transparency };
    }
  }
  return decode(bytes);
}

function expandChannels(
  png: DecodedPng,
  data: ArrayLike<number>,
  channels: number,
  depth: 8 | 16,
): Raster {
  const raster = createRaster(png.width, png.height);
  const shift = depth === 16 ? 8 : 0;
  const colorKey = png.transparency?.length === channels ? png.transparency : undefined;
  const pixels = png.width * png.height;
  for (let index = 0; index < pixels; index += 1) {
    const source = index * channels;
    const target = index * 4;
    const read = (offset: number): number => ((data[source + offset] ?? 0) >> shift) & 0xff;
    if (channels === 1 || channels === 2) {
      const gray = read(0);
      raster.data[target] = gray;
      raster.data[target + 1] = gray;
      raster.data[target + 2] = gray;
      raster.data[target + 3] = channels === 2 ? read(1) : 255;
    } else if (channels === 3 || channels === 4) {
      raster.data[target] = read(0);
      raster.data[target + 1] = read(1);
      raster.data[target + 2] = read(2);
      raster.data[target + 3] = channels === 4 ? read(3) : 255;
    } else {
      throw new Error(`PNG with ${channels} channels is not supported.`);
    }
    if (colorKey?.every((sample, offset) => data[source + offset] === sample)) {
      raster.data[target + 3] = 0;
    }
  }
  return raster;
}

function findChunk(view: DataView, type: number): number | undefined {
  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const next = offset + 12 + view.getUint32(offset);
    if (next > view.byteLength) {
      break;
    }
    if (view.getUint32(offset + 4) === type) {
      return offset;
    }
    offset = next;
  }
  return undefined;
}
