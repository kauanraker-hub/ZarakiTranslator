import { Skia, PaintStyle, StrokeJoin, ImageFormat } from '@shopify/react-native-skia';
import * as FileSystem from 'expo-file-system';
import { Asset } from 'expo-asset';

export const FONTS = [
  { id: 'comic', name: 'Quadrinhos', mod: require('./ComicNeue-Bold.ttf') },
  { id: 'bangers', name: 'Impacto', mod: require('./Bangers.ttf') },
  { id: 'hand', name: 'Manuscrita', mod: require('./PatrickHand.ttf') },
  { id: 'marker', name: 'Marcador', mod: require('./PermanentMarker.ttf') },
  { id: 'anton', name: 'Condensada', mod: require('./Anton.ttf') },
  { id: 'caveat', name: 'Cursiva', mod: require('./Caveat-Bold.ttf') },
  { id: 'serif', name: 'Serifada', mod: require('./Merriweather-Bold.ttf') },
  { id: 'sans', name: 'Limpa', mod: require('./Inter-SemiBold.ttf') },
];

const faces = {};
export async function typefaceOf(font) {
  if (!faces[font.id]) {
    const asset = Asset.fromModule(font.mod);
    await asset.downloadAsync();
    const data = await Skia.Data.fromURI(asset.localUri || asset.uri);
    const tf = Skia.Typeface.MakeFreeTypeFaceFromData(data);
    if (!tf) throw new Error('Fonte inválida: ' + font.name);
    faces[font.id] = tf;
  }
  return faces[font.id];
}

export async function loadImage(uri) {
  const data = await Skia.Data.fromURI(uri);
  const img = Skia.Image.MakeImageFromEncoded(data);
  if (!img) throw new Error('Não consegui abrir a imagem.');
  return img;
}

// Reduz páginas muito grandes antes da leitura: o OCR fica bem mais rápido e continua preciso.
export async function prepareForOcr(img, uri, maxSide = 2000) {
  const iw = img.width();
  const ih = img.height();
  const long = Math.max(iw, ih);
  if (long <= maxSide) return { uri, inv: 1, temp: false };
  const k = maxSide / long;
  const W = Math.round(iw * k);
  const H = Math.round(ih * k);
  const surface = Skia.Surface.Make(W, H);
  if (!surface) return { uri, inv: 1, temp: false };
  surface.getCanvas().drawImageRect(img, Skia.XYWHRect(0, 0, iw, ih), Skia.XYWHRect(0, 0, W, H), Skia.Paint());
  surface.flush();
  const b64 = surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, 90);
  const out = FileSystem.cacheDirectory + 'ocr-' + Date.now() + '.jpg';
  await FileSystem.writeAsStringAsync(out, b64, { encoding: FileSystem.EncodingType.Base64 });
  return { uri: out, inv: iw / W, temp: true };
}

function wrapText(font, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (font.getTextWidth(t) <= maxW || !cur) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

const widest = (font, lines) => Math.max(1, ...lines.map((l) => font.getTextWidth(l)));

// Monta a tradução de um bloco: segue a proporção do texto original e fica centralizada nele.
function layout(b, tf, o, W, H) {
  const txt = o.upper ? b.tr.toLocaleUpperCase() : b.tr;
  const asp = Math.min(3.5, Math.max(0.7, b.w / b.h));
  const area = b.w * b.h * 1.6;
  const rw = Math.min(Math.sqrt(area * asp), W * 0.9);
  const rh = Math.min(Math.sqrt(area / asp), H * 0.9);
  const mk = (s) => Skia.Font(tf, s);
  const fits = (s) => {
    const f = mk(s);
    const L = wrapText(f, txt, rw);
    return L.length * s * 1.12 <= rh && widest(f, L) <= rw;
  };
  let lo = 7;
  let hi = Math.max(8, Math.min(rh, H * 0.045));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  let size = lo;
  let font = mk(size);
  let lines = wrapText(font, txt, rw);
  let wrapW = rw;
  const target = rw / rh;
  let best = 1e9;
  for (let t = 1; t >= 0.3; t -= 0.05) {
    const w2 = rw * t;
    const L = wrapText(font, txt, w2);
    const bw = widest(font, L);
    const bh = L.length * size * 1.12;
    if (bh > rh || bw > rw) continue;
    const sc = Math.abs(Math.log(bw / bh) - Math.log(target));
    if (sc < best - 1e-9) {
      best = sc;
      wrapW = w2;
      lines = L;
    }
  }
  const sc = o.scale * (b.bs || 1);
  if (sc !== 1) {
    size = Math.max(7, size * sc);
    font = mk(size);
    lines = wrapText(font, txt, wrapW * sc);
  }
  return { lines, font, size, cx: b.x + b.w / 2 + b.dx, cy: b.y + b.h / 2 + b.dy };
}

// Desenha a página com as traduções por cima (o texto original continua visível por baixo).
export async function renderPage(img, blocks, fontDef, o, maxSide = 2400, quality = 93) {
  const iw = img.width();
  const ih = img.height();
  const k = Math.min(1, maxSide / Math.max(iw, ih));
  const W = Math.round(iw * k);
  const H = Math.round(ih * k);
  const surface = Skia.Surface.Make(W, H);
  if (!surface) throw new Error('Não consegui criar a imagem.');
  const canvas = surface.getCanvas();
  canvas.drawImageRect(img, Skia.XYWHRect(0, 0, iw, ih), Skia.XYWHRect(0, 0, W, H), Skia.Paint());
  const tf = await typefaceOf(fontDef);
  const dark = !o.invert;
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(dark ? '#111111' : '#ffffff'));
  const line = Skia.Paint();
  line.setAntiAlias(true);
  line.setStyle(PaintStyle.Stroke);
  line.setStrokeJoin(StrokeJoin.Round);
  line.setColor(Skia.Color(dark ? '#ffffff' : '#000000'));
  for (const raw of blocks) {
    if (!raw.tr || !raw.tr.trim()) continue;
    const b = {
      tr: raw.tr,
      x: raw.x * k,
      y: raw.y * k,
      w: Math.max(4, raw.w * k),
      h: Math.max(4, raw.h * k),
      dx: (raw.dx || 0) * k,
      dy: (raw.dy || 0) * k,
      bs: raw.bs || 1,
    };
    const { lines, font, size, cx, cy } = layout(b, tf, o, W, H);
    const lh = size * 1.12;
    const top = cy - (lines.length * lh) / 2;
    line.setStrokeWidth(o.stroke * size);
    lines.forEach((l, i) => {
      const x = cx - font.getTextWidth(l) / 2;
      const y = top + i * lh + lh / 2 + size * 0.33;
      if (o.stroke > 0.01) canvas.drawText(l, x, y, line, font);
      canvas.drawText(l, x, y, fill, font);
    });
  }
  surface.flush();
  const snap = surface.makeImageSnapshot();
  const b64 = snap.encodeToBase64(ImageFormat.JPEG, quality);
  const uri = FileSystem.cacheDirectory + 'pagina-' + Date.now() + '.jpg';
  await FileSystem.writeAsStringAsync(uri, b64, { encoding: FileSystem.EncodingType.Base64 });
  return { uri, width: W, height: H };
}
