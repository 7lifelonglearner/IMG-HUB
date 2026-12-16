/**
 * Petit générateur de PDF : des photos JPEG et une ligne de texte par page.
 * Les JPEG sont recopiés tels quels, sans perte ni recompression.
 */
export interface PdfPhoto {
  jpeg: Uint8Array;
  width: number;
  height: number;
  caption: string;
}
export interface PdfOptions {
  title: string;
  subtitle: string;
  perPage: 1 | 2;
}

// Caractères de Windows-1252 utiles en français, absents de Latin-1
const CP1252: Record<string, number> = { '€': 0x80, '…': 0x85, 'Œ': 0x8c, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, 'œ': 0x9c };

/** Chaîne PDF : police standard, donc caractères hors Windows-1252 remplacés par « ? ». */
function text(s: string): string {
  let out = '';
  for (const c of s.normalize('NFC')) {
    const n = CP1252[c] ?? c.codePointAt(0)!;
    const code = n < 256 && n >= 32 && !(n > 126 && n < 160 && !(c in CP1252)) ? n : 63;
    out += code === 40 || code === 41 || code === 92 ? '\\' + String.fromCharCode(code) : String.fromCharCode(code);
  }
  return `(${out})`;
}
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + '…' : s);
const n = (x: number) => x.toFixed(2);

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 34;

export function buildPdf(photos: PdfPhoto[], o: PdfOptions): Blob {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const write = (d: string | Uint8Array) => {
    const b = typeof d === 'string' ? bytes(d) : d;
    parts.push(b as BlobPart);
    length += b.length;
  };
  const object = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length;
    write(`${id} 0 obj\n${body}\n`);
    if (stream) {
      write('stream\n');
      write(stream);
      write('\nendstream\n');
    }
    write('endobj\n');
  };

  write('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const pages: PdfPhoto[][] = [];
  for (let i = 0; i < photos.length; i += o.perPage) pages.push(photos.slice(i, i + o.perPage));

  // 1 catalogue, 2 pages, 3-4 polices, 5 informations, puis page + contenu + images
  let id = 6;
  const pageIds: number[] = [];
  pages.forEach((group, index) => {
    const pageId = id++, contentId = id++;
    pageIds.push(pageId);
    // Une photo par page : la page prend le sens de la photo
    const wide = o.perPage === 1 && group[0].width > group[0].height;
    const W = wide ? A4.h : A4.w, H = wide ? A4.w : A4.h;
    const ink = '0.114 0.145 0.314 rg';
    let c = `BT ${ink} /F2 12 Tf ${MARGIN} ${n(H - 36)} Td ${text(clip(o.title, 70))} Tj ET\n`
      + `BT ${ink} /F1 9 Tf ${MARGIN} ${n(H - 50)} Td ${text(clip(o.subtitle, 100))} Tj ET\n`
      + `BT ${ink} /F1 9 Tf ${n(W - MARGIN - 34)} ${n(H - 36)} Td ${text(`${index + 1} / ${pages.length}`)} Tj ET\n`;
    const top = H - 60, slot = (top - MARGIN + 10) / o.perPage;
    const images = group.map((p, i) => {
      const boxW = W - 2 * MARGIN, boxH = slot - 24;
      const k = Math.min(boxW / p.width, boxH / p.height);
      const w = p.width * k, h = p.height * k;
      const yTop = top - i * slot;
      c += `q ${n(w)} 0 0 ${n(h)} ${n(MARGIN + (boxW - w) / 2)} ${n(yTop - h)} cm /I${i} Do Q\n`
        + `BT ${ink} /F1 8 Tf ${MARGIN} ${n(yTop - h - 11)} Td ${text(clip(p.caption, 110))} Tj ET\n`;
      return id++;
    });
    object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(W)} ${n(H)}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${images.map((x, i) => `/I${i} ${x} 0 R`).join(' ')} >> >> >>`);
    const content = bytes(c);
    object(contentId, `<< /Length ${content.length} >>`, content);
    group.forEach((p, i) => object(images[i],
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /${components(p.jpeg) === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg));
  });
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] >>`);
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  object(5, `<< /Title ${text(o.title)} /Creator (IMG-HUB) >>`);

  const start = length;
  write(`xref\n0 ${id}\n0000000000 65535 f \n`);
  for (let i = 1; i < id; i++) write(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${id} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

/** Nombre de couleurs du JPEG (1 = gris, 3 = couleur), lu dans son en-tête. */
function components(j: Uint8Array): number {
  for (let p = 2; p + 9 < j.length;) {
    const m = j[p + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return j[p + 9];
    p += 2 + (j[p + 2] << 8 | j[p + 3]);
  }
  return 3;
}
