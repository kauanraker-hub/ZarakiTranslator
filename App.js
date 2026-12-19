import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as FileSystem from 'expo-file-system';
import TextRecognition, { TextRecognitionScript } from '@react-native-ml-kit/text-recognition';
import TranslateText, { TranslateLanguage } from '@react-native-ml-kit/translate-text';
import { FONTS, loadImage, prepareForOcr, renderPage } from './render';

const LANGS = [
  ['Português', TranslateLanguage.PORTUGUESE],
  ['English', TranslateLanguage.ENGLISH],
  ['Español', TranslateLanguage.SPANISH],
  ['Français', TranslateLanguage.FRENCH],
  ['Italiano', TranslateLanguage.ITALIAN],
  ['Deutsch', TranslateLanguage.GERMAN],
  ['Indonesia', TranslateLanguage.INDONESIAN],
];

// Idioma do texto da imagem: [nome, idioma do tradutor, alfabeto da leitura, escreve sem espaços?]
const T = TextRecognitionScript;
const SOURCES = [
  ['Japonês', TranslateLanguage.JAPANESE, T.JAPANESE, true],
  ['Chinês', TranslateLanguage.CHINESE, T.CHINESE, true],
  ['Coreano', TranslateLanguage.KOREAN, T.KOREAN, false],
  ['Inglês', TranslateLanguage.ENGLISH, T.LATIN, false],
  ['Espanhol', TranslateLanguage.SPANISH, T.LATIN, false],
  ['Francês', TranslateLanguage.FRENCH, T.LATIN, false],
  ['Alemão', TranslateLanguage.GERMAN, T.LATIN, false],
  ['Italiano', TranslateLanguage.ITALIAN, T.LATIN, false],
  ['Português', TranslateLanguage.PORTUGUESE, T.LATIN, false],
  ['Indonésio', TranslateLanguage.INDONESIAN, T.LATIN, false],
  ['Hindi', TranslateLanguage.HINDI, T.DEVANAGARI, false],
];

// ignora trechos que são só símbolos ou números
function hasText(t) {
  for (const ch of t) {
    const c = ch.codePointAt(0);
    if (
      (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0xc0 && c <= 0x24f) ||
      (c >= 0x900 && c <= 0x97f) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x9fff) ||
      (c >= 0xac00 && c <= 0xd7af) || (c >= 0xff66 && c <= 0xff9f)
    ) return true;
  }
  return false;
}

// Traduz todos os trechos de uma vez (uma chamada só é bem mais rápida que uma por trecho).
// Se o tradutor devolver um número de linhas diferente, traduz um por um, em paralelo.
async function translateAll(texts, from, to) {
  const one = async (text) =>
    String(
      (await TranslateText.translate({ text, sourceLanguage: from, targetLanguage: to, downloadModelIfNeeded: true })) || ''
    );
  if (texts.length === 1) return [await one(texts[0])];
  const whole = await one(texts.join('\n'));
  const parts = whole.split('\n');
  if (parts.length === texts.length) return parts.map((p) => p.trim());
  const out = new Array(texts.length);
  let next = 0;
  const worker = async () => {
    while (next < texts.length) {
      const i = next++;
      out[i] = await one(texts[i]);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

const C = { bg: '#101116', card: '#191a21', line: '#2c2e38', ink: '#f1f2f6', mute: '#a0a4b2', acc: '#ff5a4d', accInk: '#1a0705', soft: '#2a1715' };

function Btn({ title, onPress, disabled, kind }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[s.btn, kind === 'sec' && s.btnSec, disabled && { opacity: 0.45 }]}
      accessibilityRole="button"
    >
      <Text style={[s.btnTxt, kind === 'sec' && { color: C.ink }]}>{title}</Text>
    </Pressable>
  );
}

function Stepper({ label, text, onMinus, onPlus }) {
  return (
    <View style={s.stepRow}>
      <Text style={s.stepLabel}>{label}</Text>
      <View style={s.step}>
        <Pressable style={s.stepBtn} onPress={onMinus} accessibilityLabel={label + ' menos'}>
          <Text style={s.stepBtnTxt}>−</Text>
        </Pressable>
        <Text style={s.stepVal}>{text}</Text>
        <Pressable style={s.stepBtn} onPress={onPlus} accessibilityLabel={label + ' mais'}>
          <Text style={s.stepBtnTxt}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Arrow({ label, onPress }) {
  return (
    <Pressable style={s.stepBtn} onPress={onPress} accessibilityLabel={'Mover ' + label}>
      <Text style={s.stepBtnTxt}>{label}</Text>
    </Pressable>
  );
}

export default function App() {
  const [img, setImg] = useState(null); // { uri, sk }
  const [blocks, setBlocks] = useState([]);
  const [lang, setLang] = useState(LANGS[0]);
  const [src, setSrc] = useState(SOURCES[0]);
  const [fontId, setFontId] = useState(FONTS[0].id);
  const [scale, setScale] = useState(100);
  const [stroke, setStroke] = useState(55);
  const [upper, setUpper] = useState(true);
  const [invert, setInvert] = useState(false);
  const [fast, setFast] = useState(true);
  const [showOrig, setShowOrig] = useState(false);
  const [result, setResult] = useState(null); // { uri, width, height }
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [err, setErr] = useState(false);
  const [sel, setSel] = useState(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [pw, setPw] = useState(0);
  const tick = useRef(0);
  const blocksRef = useRef([]);
  const sRef = useRef(1);
  const hitRef = useRef(null);
  const panRef = useRef(null);

  blocksRef.current = blocks;
  sRef.current = img && pw ? pw / img.sk.width() : 1;

  const say = (t, bad) => {
    setStatus(t);
    setErr(!!bad);
  };

  // arrastar o texto na página: toque num texto e arraste
  if (!panRef.current) {
    const hitTest = (e) => {
      const sc = sRef.current;
      const tx = e.nativeEvent.locationX / sc;
      const ty = e.nativeEvent.locationY / sc;
      const m = 28 / sc;
      let best = null;
      let area = Infinity;
      blocksRef.current.forEach((b, i) => {
        const x = b.x + (b.dx || 0);
        const y = b.y + (b.dy || 0);
        if (tx >= x - m && tx <= x + b.w + m && ty >= y - m && ty <= y + b.h + m && b.w * b.h < area) {
          best = i;
          area = b.w * b.h;
        }
      });
      return best;
    };
    const finish = (g) => {
      const i = hitRef.current;
      hitRef.current = null;
      setDragging(false);
      setDrag({ x: 0, y: 0 });
      if (i != null && (Math.abs(g.dx) > 1 || Math.abs(g.dy) > 1)) {
        const sc = sRef.current;
        setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, dx: (b.dx || 0) + g.dx / sc, dy: (b.dy || 0) + g.dy / sc } : b)));
      }
    };
    panRef.current = PanResponder.create({
      onStartShouldSetPanResponder: (e) => {
        hitRef.current = hitTest(e);
        return hitRef.current != null;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        setSel(hitRef.current);
        setDragging(true);
        setDrag({ x: 0, y: 0 });
      },
      onPanResponderMove: (e, g) => setDrag({ x: g.dx, y: g.dy }),
      onPanResponderRelease: (e, g) => finish(g),
      onPanResponderTerminate: (e, g) => finish(g),
    });
  }

  const pick = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 1 });
      if (r.canceled || !r.assets?.length) return;
      const uri = r.assets[0].uri;
      const sk = await loadImage(uri);
      setImg({ uri, sk });
      setBlocks([]);
      setResult(null);
      setSel(null);
      setShowOrig(false);
      say('Página carregada. Toque em Traduzir.');
    } catch (e) {
      say('Não consegui abrir essa imagem.', true);
    }
  };

  const translate = async () => {
    if (!img || busy) return;
    if (src[1] === lang[1]) return say('O idioma do texto e o da tradução são o mesmo. Escolha idiomas diferentes.', true);
    setBusy(true);
    say('Lendo o texto da página…');
    try {
      const t0 = Date.now();
      const prep = await prepareForOcr(img.sk, img.uri, fast ? 1500 : 2400);
      let rec;
      try {
        rec = await TextRecognition.recognize(prep.uri, src[2]);
      } finally {
        if (prep.temp) FileSystem.deleteAsync(prep.uri, { idempotent: true }).catch(() => {});
      }
      const t1 = Date.now();
      const inv = prep.inv;
      const found = (rec.blocks || []).filter((b) => b.frame && hasText(b.text));
      if (!found.length) {
        setBlocks([]);
        setResult(null);
        say('Não encontrei texto nessa página. Confira se o idioma do texto da imagem está certo.');
        return;
      }
      say(`Traduzindo ${found.length} trecho(s)…`);
      const sep = src[3] ? '' : ' ';
      const originals = found.map((b) => (b.lines?.length ? b.lines.map((l) => l.text).join(sep) : b.text.replace(/\s+/g, sep)).replace(/\n/g, sep));
      const trs = await translateAll(originals, src[1], lang[1]);
      const t2 = Date.now();
      const out = found.map((b, i) => ({
        original: originals[i],
        tr: trs[i] || '',
        x: b.frame.left * inv,
        y: b.frame.top * inv,
        w: b.frame.width * inv,
        h: b.frame.height * inv,
        dx: 0,
        dy: 0,
        bs: 1,
      }));
      setSel(null);
      setBlocks(out);
      const sec = (a, b) => ((b - a) / 1000).toFixed(1) + ' s';
      say(`${out.length} trecho(s) traduzido(s). Leitura ${sec(t0, t1)}, tradução ${sec(t1, t2)}.`);
    } catch (e) {
      say(
        'Não consegui traduzir. Na primeira vez para cada idioma é preciso internet para baixar o pacote (cerca de 30 MB). Depois funciona offline.',
        true
      );
    } finally {
      setBusy(false);
    }
  };

  // redesenha a página quando algo muda (versão menor, para responder rápido)
  useEffect(() => {
    if (!img || !blocks.length) return;
    const my = ++tick.current;
    const id = setTimeout(async () => {
      try {
        const font = FONTS.find((f) => f.id === fontId);
        const r = await renderPage(img.sk, blocks, font, { scale: scale / 100, stroke: stroke / 100, upper, invert }, 1600, 85);
        if (my !== tick.current) {
          FileSystem.deleteAsync(r.uri, { idempotent: true }).catch(() => {});
          return;
        }
        setResult((old) => {
          if (old) FileSystem.deleteAsync(old.uri, { idempotent: true }).catch(() => {});
          return r;
        });
      } catch (e) {
        say('Não consegui desenhar a tradução.', true);
      }
    }, 200);
    return () => clearTimeout(id);
  }, [img, blocks, fontId, scale, stroke, upper, invert]);

  // salva na galeria em tamanho cheio
  const save = async () => {
    if (!img || !blocks.length) return;
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) return say('Sem permissão para salvar na galeria.', true);
      say('Preparando a imagem para salvar…');
      const font = FONTS.find((f) => f.id === fontId);
      const full = await renderPage(img.sk, blocks, font, { scale: scale / 100, stroke: stroke / 100, upper, invert }, 2400, 93);
      await MediaLibrary.saveToLibraryAsync(full.uri);
      FileSystem.deleteAsync(full.uri, { idempotent: true }).catch(() => {});
      say('Imagem salva na galeria.');
    } catch (e) {
      say('Não consegui salvar na galeria.', true);
    }
  };

  const edit = (i, text) => setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, tr: text } : b)));
  const patchSel = (fn) => {
    if (sel == null) return;
    setBlocks((bs) => bs.map((b, j) => (j === sel ? fn(b) : b)));
  };
  const step = img ? img.sk.width() * 0.004 : 4;
  const nudge = (ax, ay) => patchSel((b) => ({ ...b, dx: (b.dx || 0) + ax * step, dy: (b.dy || 0) + ay * step }));
  const resize = (d) => patchSel((b) => ({ ...b, bs: Math.min(3, Math.max(0.4, (b.bs || 1) + d)) }));

  const shown = showOrig || !result ? img?.uri : result.uri;
  const ratio = result ? result.width / result.height : img ? img.sk.width() / img.sk.height() : 1;
  const sb = sel != null ? blocks[sel] : null;
  const sc = sRef.current;

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}>
        <Text style={s.h1}>Tradutor de doujinshi</Text>
        <Text style={s.sub}>Funciona offline: lê o texto da imagem e traduz no próprio celular.</Text>

        <View style={s.card}>
          <Btn title={img ? 'Trocar página' : 'Escolher página'} onPress={pick} kind={img ? 'sec' : undefined} />
          <Text style={s.label}>Idioma do texto da imagem</Text>
          <View style={s.chips}>
            {SOURCES.map((l) => (
              <Pressable key={l[1]} onPress={() => setSrc(l)} style={[s.chip, src[1] === l[1] && s.chipOn]}>
                <Text style={[s.chipTxt, src[1] === l[1] && { color: C.ink }]}>{l[0]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.label}>Traduzir para</Text>
          <View style={s.chips}>
            {LANGS.map((l) => (
              <Pressable key={l[1]} onPress={() => setLang(l)} style={[s.chip, lang[1] === l[1] && s.chipOn]}>
                <Text style={[s.chipTxt, lang[1] === l[1] && { color: C.ink }]}>{l[0]}</Text>
              </Pressable>
            ))}
          </View>
          <View style={s.sw}>
            <Text style={s.stepLabel}>Leitura rápida (página reduzida)</Text>
            <Switch value={fast} onValueChange={setFast} trackColor={{ true: C.acc, false: C.line }} />
          </View>
          <Btn title={busy ? 'Traduzindo…' : 'Traduzir'} onPress={translate} disabled={!img || busy} />
          {busy ? <ActivityIndicator color={C.acc} style={{ marginTop: 10 }} /> : null}
          {status ? <Text style={[s.status, err && { color: C.acc }]}>{status}</Text> : null}
        </View>

        {img ? (
          <View style={s.card}>
            <View
              onLayout={(e) => setPw(e.nativeEvent.layout.width)}
              style={{ width: '100%' }}
              {...(result && !showOrig ? panRef.current.panHandlers : {})}
            >
              <View pointerEvents="none">
                <Image source={{ uri: shown }} style={{ width: '100%', aspectRatio: ratio, borderRadius: 8, backgroundColor: '#000' }} resizeMode="contain" />
              </View>
              {result && !showOrig && sb ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: (sb.x + (sb.dx || 0)) * sc + (dragging ? drag.x : 0),
                    top: (sb.y + (sb.dy || 0)) * sc + (dragging ? drag.y : 0),
                    width: sb.w * sc,
                    height: sb.h * sc,
                    borderWidth: 2,
                    borderColor: C.acc,
                    borderStyle: 'dashed',
                    borderRadius: 4,
                  }}
                />
              ) : null}
            </View>
            {result ? (
              <View style={s.row}>
                <View style={s.seg}>
                  <Pressable style={[s.segBtn, !showOrig && s.segOn]} onPress={() => setShowOrig(false)}>
                    <Text style={[s.segTxt, !showOrig && { color: C.accInk }]}>Traduzida</Text>
                  </Pressable>
                  <Pressable style={[s.segBtn, showOrig && s.segOn]} onPress={() => setShowOrig(true)}>
                    <Text style={[s.segTxt, showOrig && { color: C.accInk }]}>Original</Text>
                  </Pressable>
                </View>
                <Btn title="Salvar na galeria" onPress={save} />
              </View>
            ) : null}
          </View>
        ) : null}

        {blocks.length ? (
          <View style={s.card}>
            <Text style={s.h2}>Mover e centralizar</Text>
            <Text style={s.note}>Na página, toque num texto e arraste para o lugar que quiser. A moldura tracejada mostra qual está selecionado.</Text>
            {sb ? (
              <View style={{ gap: 10 }}>
                <Text style={s.orig} numberOfLines={2}>Selecionado: {sb.tr}</Text>
                <View style={{ alignItems: 'center', gap: 6 }}>
                  <Arrow label="↑" onPress={() => nudge(0, -1)} />
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    <Arrow label="←" onPress={() => nudge(-1, 0)} />
                    <Pressable style={[s.stepBtn, { width: 120 }]} onPress={() => patchSel((b) => ({ ...b, dx: 0, dy: 0 }))}>
                      <Text style={s.stepLabel}>Centralizar</Text>
                    </Pressable>
                    <Arrow label="→" onPress={() => nudge(1, 0)} />
                  </View>
                  <Arrow label="↓" onPress={() => nudge(0, 1)} />
                </View>
                <Stepper label="Tamanho deste texto" text={Math.round((sb.bs || 1) * 100) + '%'} onMinus={() => resize(-0.1)} onPlus={() => resize(0.1)} />
              </View>
            ) : (
              <Text style={s.status}>Nenhum texto selecionado.</Text>
            )}
          </View>
        ) : null}

        {blocks.length ? (
          <View style={s.card}>
            <Text style={s.h2}>Fonte da tradução</Text>
            <View style={s.chips}>
              {FONTS.map((f) => (
                <Pressable key={f.id} onPress={() => setFontId(f.id)} style={[s.chip, fontId === f.id && s.chipOn]}>
                  <Text style={[s.chipTxt, fontId === f.id && { color: C.ink }]}>{f.name}</Text>
                </Pressable>
              ))}
            </View>
            <Stepper label="Tamanho das letras" text={scale + '%'} onMinus={() => setScale((v) => Math.max(60, v - 10))} onPlus={() => setScale((v) => Math.min(220, v + 10))} />
            <Stepper label="Grossura do contorno" text={stroke + '%'} onMinus={() => setStroke((v) => Math.max(0, v - 10))} onPlus={() => setStroke((v) => Math.min(100, v + 10))} />
            <View style={s.sw}>
              <Text style={s.stepLabel}>Tudo em maiúsculas</Text>
              <Switch value={upper} onValueChange={setUpper} trackColor={{ true: C.acc, false: C.line }} />
            </View>
            <View style={s.sw}>
              <Text style={s.stepLabel}>Letras brancas, contorno preto</Text>
              <Switch value={invert} onValueChange={setInvert} trackColor={{ true: C.acc, false: C.line }} />
            </View>
          </View>
        ) : null}

        {blocks.length ? (
          <View style={s.card}>
            <Text style={s.h2}>Textos da página</Text>
            <Text style={s.note}>Corrija qualquer fala aqui e a página se atualiza.</Text>
            {blocks.map((b, i) => (
              <View key={i} style={[s.item, sel === i && { borderLeftWidth: 3, borderLeftColor: C.acc, paddingLeft: 8 }]}>
                <Text style={s.orig}>{b.original}</Text>
                <TextInput
                  style={s.input}
                  multiline
                  value={b.tr}
                  onFocus={() => setSel(i)}
                  onChangeText={(t) => edit(i, t)}
                  placeholderTextColor={C.mute}
                />
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 16, paddingBottom: 48, gap: 14 },
  h1: { color: C.ink, fontSize: 26, fontWeight: '800' },
  sub: { color: C.mute, fontSize: 14, marginTop: -8 },
  h2: { color: C.ink, fontSize: 16, fontWeight: '700', marginBottom: 8 },
  card: { backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  label: { color: C.mute, fontSize: 13 },
  note: { color: C.mute, fontSize: 13, marginTop: -4 },
  btn: { backgroundColor: C.acc, borderRadius: 10, minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnSec: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.line },
  btnTxt: { color: C.accInk, fontWeight: '800', fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 2, borderColor: C.line, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 },
  chipOn: { borderColor: C.acc, backgroundColor: C.soft },
  chipTxt: { color: C.mute, fontWeight: '600' },
  status: { color: C.mute, fontSize: 14 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' },
  seg: { flexDirection: 'row', borderWidth: 1, borderColor: C.line, borderRadius: 10, overflow: 'hidden' },
  segBtn: { paddingVertical: 11, paddingHorizontal: 14 },
  segOn: { backgroundColor: C.acc },
  segTxt: { color: C.mute, fontWeight: '700' },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepLabel: { color: C.ink, fontSize: 15, flexShrink: 1 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  stepBtnTxt: { color: C.ink, fontSize: 22, fontWeight: '700' },
  stepVal: { color: C.ink, minWidth: 56, textAlign: 'center', fontWeight: '700' },
  sw: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  item: { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, gap: 6 },
  orig: { color: C.mute, fontSize: 13 },
  input: { color: C.ink, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 10, minHeight: 44, fontSize: 15 },
});
