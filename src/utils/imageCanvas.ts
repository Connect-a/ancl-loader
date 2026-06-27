export type WebpThumbnailOptions = { maxSide: number; quality: number };

export const mergeImageLayers = async (layers: ReadonlyArray<ImageBitmap>): Promise<Blob | null> => {
  const base = layers[0];
  if (!base) return null;
  const canvas = new OffscreenCanvas(base.width, base.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (const layer of layers) ctx.drawImage(layer, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
};

export const toWebpThumbnail = async (blob: Blob, { maxSide, quality }: WebpThumbnailOptions): Promise<Blob> => {
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('サムネイルの描画先を作れません');
    ctx.drawImage(bmp, 0, 0, w, h);
    return await canvas.convertToBlob({ type: 'image/webp', quality });
  } finally {
    bmp.close();
  }
};
