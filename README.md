# Tradutor de Doujinshi (offline)

App Android que lê o texto em japonês de uma página, traduz no próprio celular e desenha a tradução por cima da imagem, com escolha de fonte, tamanho, contorno e botão para salvar na galeria.

- **Leitura:** Google ML Kit (japonês), dentro do app, sem internet.
- **Tradução:** Google ML Kit Translate. O pacote de cada idioma (cerca de 30 MB) é baixado na primeira vez que você usa o idioma. Depois funciona offline.
- **Desenho:** Skia, com as fontes incluídas no app.

## Baixar o APK

Abra a aba **Releases** deste repositório e baixe `tradutor-doujinshi.apk`. No celular, permita instalar apps de fontes desconhecidas quando o Android pedir.

O APK é gerado automaticamente pelo GitHub Actions a cada envio para a branch `main` (ou manualmente em Actions > Gerar APK > Run workflow).

## Limitações conhecidas

- O ML Kit foi feito para texto horizontal. Em texto vertical japonês a leitura erra mais do que a versão online.
- A tradução offline é mais simples que a feita por IA: falas com gírias e contexto saem piores.
- O APK é assinado com a chave de depuração, serve para instalar e testar. Para publicar na Play Store seria preciso uma chave própria.
