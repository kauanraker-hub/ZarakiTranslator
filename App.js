import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { FONTS, loadImage, renderPage } from './render';

const LANGS = [
  ['Português', TranslateLanguage.PORTUGUESE],
  ['English', TranslateLanguage.ENGLISH],
  ['Español', TranslateLanguage.SPANISH],
  ['Français', TranslateLanguage.FRENCH],
  ['Italiano', TranslateLanguage.ITALIAN],
  ['Deutsch', TranslateLanguage.GERMAN],
  ['Indonesia', TranslateLanguage.INDONESIAN],
];
const HAS_JP = /[぀-ヿ㐀-鿿ｦ-ﾟ]/;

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

function Stepper({ label, value, text, onMinus, onPlus }) {
  return (
    <View style={s.stepRow}>
      <Text style={s.stepLabel}>{label}</Text>
      <View style={s.step}>
        <Pressable style={s.stepBtn} onPress={onMinus} accessibilityLabel={label + ' menos'}>
          <Text style={s.stepBtnTxt}>−</Text>
        </Pressable>
        <Text style={s.stepVal}>{text ?? value}</Text>
        <Pressable style={s.stepBtn} onPress={onPlus} accessibilityLabel={label + ' mais'}>
          <Text style={s.stepBtnTxt}>+</Text>
        </Pressable>
      </View>
    </View>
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
  const [showOrig, setShowOrig] = useState(false);
  const [result, setResult] = useState(null); // { uri, width, height }
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [err, setErr] = useState(false);
  const tick = useRef(0);

  const say = (t, bad) => {
    setStatus(t);
    setErr(!!bad);
  };

  const pick = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 1 });
      if (r.canceled || !r.assets?.length) return;
      const uri = r.assets[0].uri;
      const sk = await loadImage(uri);
      setImg({ uri, sk });
      setBlocks([]);
      setResult(null);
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
      const rec = await TextRecognition.recognize(img.uri, src[2]);
      const found = (rec.blocks || []).filter((b) => b.frame && hasText(b.text));
      if (!found.length) {
        setBlocks([]);
        setResult(null);
        say('Não encontrei texto nessa página. Confira se o idioma do texto da imagem está certo.');
        return;
      }
      const out = [];
      for (let i = 0; i < found.length; i++) {
        const b = found[i];
        say(`Traduzindo trecho ${i + 1} de ${found.length}…`);
        const sep = src[3] ? '' : ' ';
        const original = b.lines?.length ? b.lines.map((l) => l.text).join(sep) : b.text.replace(/\s+/g, sep);
        const tr = await TranslateText.translate({
          text: original,
          sourceLanguage: src[1],
          targetLanguage: lang[1],
          downloadModelIfNeeded: true,
        });
        out.push({ original, tr: String(tr || ''), x: b.frame.left, y: b.frame.top, w: b.frame.width, h: b.frame.height });
      }
      setBlocks(out);
      say(`${out.length} trecho(s) traduzido(s).`);
    } catch (e) {
      say(
        'Não consegui traduzir. Na primeira vez para cada idioma é preciso internet para baixar o pacote (cerca de 30 MB). Depois funciona offline.',
        true
      );
    } finally {
      setBusy(false);
    }
  };

  // redesenha a página quando algo muda (com um pequeno atraso para não travar)
  useEffect(() => {
    if (!img || !blocks.length) return;
    const my = ++tick.current;
    const id = setTimeout(async () => {
      try {
        const font = FONTS.find((f) => f.id === fontId);
        const r = await renderPage(img.sk, blocks, font, { scale: scale / 100, stroke: stroke / 100, upper, invert });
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
    }, 250);
    return () => clearTimeout(id);
  }, [img, blocks, fontId, scale, stroke, upper, invert]);

  const save = async () => {
    if (!result) return;
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(true);
      if (!perm.granted) return say('Sem permissão para salvar na galeria.', true);
      await MediaLibrary.saveToLibraryAsync(result.uri);
      say('Imagem salva na galeria.');
    } catch (e) {
      say('Não consegui salvar na galeria.', true);
    }
  };

  const edit = useCallback((i, text) => {
    setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, tr: text } : b)));
  }, []);

  const shown = showOrig || !result ? img?.uri : result.uri;
  const ratio = result ? result.width / result.height : img ? img.sk.width() / img.sk.height() : 1;

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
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
          <Btn title={busy ? 'Traduzindo…' : 'Traduzir'} onPress={translate} disabled={!img || busy} />
          {busy ? <ActivityIndicator color={C.acc} style={{ marginTop: 10 }} /> : null}
          {status ? <Text style={[s.status, err && { color: C.acc }]}>{status}</Text> : null}
        </View>

        {img ? (
          <View style={s.card}>
            <Image source={{ uri: shown }} style={{ width: '100%', aspectRatio: ratio, borderRadius: 8, backgroundColor: '#000' }} resizeMode="contain" />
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
              <View key={i} style={s.item}>
                <Text style={s.orig}>{b.original}</Text>
                <TextInput style={s.input} multiline value={b.tr} onChangeText={(t) => edit(i, t)} placeholderTextColor={C.mute} />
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
