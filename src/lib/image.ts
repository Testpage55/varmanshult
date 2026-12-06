/** Skalar ner och komprimerar en bild i webbläsaren innan uppladdning (WebP, max 1400 px). */
export async function compressImage(file: File, max = 1400, quality = 0.84): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Filen är ingen bild');
  let src: CanvasImageSource; let w: number; let h: number;
  try {
    const bmp = await createImageBitmap(file);
    src = bmp; w = bmp.width; h = bmp.height;
  } catch {
    const url = URL.createObjectURL(file);
    const el = new Image(); el.src = url;
    await el.decode().catch(() => { throw new Error('Bildformatet stöds inte. Prova JPG eller PNG.'); });
    src = el; w = el.naturalWidth; h = el.naturalHeight;
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Kunde inte bearbeta bilden');
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', quality));
  if (out && out.type === 'image/webp') return out;
  // Äldre Safari saknar WebP-export: använd JPEG
  const jpg = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', quality));
  if (!jpg) throw new Error('Kunde inte komprimera bilden');
  return jpg;
}
