# Fileply

[日本語で開く](https://fileply.kr/?lang=ja) · [한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md)

[リリース](https://github.com/WEB-0/fileply/releases) · [開発への参加](CONTRIBUTING.md) · [MIT](LICENSE) · [外部ライセンス](THIRD_PARTY_NOTICES.md)

Fileply にファイルをドラッグすると、そのファイルに使えるツールが表示されます。ブラウザ上で PDF や韓国語文書（HWP・HWPX）、写真、動画を編集できます。インストールも会員登録も不要です。日本語版はベータ版で、一部の詳細設定やヘルプは英語で表示されます。

## 操作動画を見る（英語）

各動画ではサンプルファイルを使います。手順の番号を選ぶとその場面で一時停止します。再生バーをドラッグすると、見たい場面に戻れます。

- **[ショートカットで開く](https://fileply.kr/about/#shortcut)**　デスクトップアプリを起動し、エクスプローラーか Finder で `Report.pdf` を選びます。<kbd>/</kbd> を押して「PDFを編集」を選びます。
- **[電話番号を黒く塗りつぶす](https://fileply.kr/about/#redact)**　[PDFを墨消し](https://fileply.kr/?lang=ja#/redact)で申込書の電話番号全体をドラッグして覆います。保存した PDF と原本を見比べて、隠し忘れがないか確認します。
- **[全60ページから5ページを抜き出す](https://fileply.kr/about/#pdf-split)**　[ページを抽出](https://fileply.kr/?lang=ja#/extract-pages)で12、15、28、43、57ページを選び、この5ページだけを新しい PDF に保存します。
- **[案内文の出発時刻を直す](https://fileply.kr/about/#pdf-edit)**　[PDF 本文を編集](https://fileply.kr/?lang=ja#/pdf-text-edit)で青い枠の **14:00** を選び、**15:00** と入力して「適用」を押します。時刻を確認して「コピーを保存」を選びます。
- **[写真3枚をまとめて圧縮する](https://fileply.kr/about/#compress)**　[画像を圧縮](https://fileply.kr/?lang=ja#/image-compress)で1枚あたりの目標サイズを **500 KB** に設定します。圧縮後に各ファイルのサイズを確認し、ZIP でダウンロードします。

## 文書の整理と写真の活用

Web 版の[すべてのツール](https://fileply.kr/?lang=ja#/tools)では、ファイル形式や作業内容からツールを探せます。

- [HWP・HWPX を編集](https://fileply.kr/?lang=ja#/hwp-edit)で、Hangul をインストールせずに文字、書式、表を編集し、HWP または HWPX のコピーを保存できます。
- [HWP・HWPX の整理](https://fileply.kr/?lang=ja#/hwp-manage)で、目標サイズを指定した圧縮、文字列の一括置換、画像と表の抽出、文書の分割ができます。HWP を編集すると HWPX に変換されるため、改ページや表の配置を確認してください。
- [PDFのページ整理](https://fileply.kr/?lang=ja#/organize)で白紙や重複の候補を確認して削除し、[PDFを分割](https://fileply.kr/?lang=ja#/split)で氏名や学籍番号ごとに保存できます。[PDF 本文を編集](https://fileply.kr/?lang=ja#/pdf-text-edit)ではスキャン画像内の文字は変更できません。置換後はフォントが変わる場合があります。
- [写真台帳](https://fileply.kr/?lang=ja#/photo-report)で写真と説明を並べて HWPX や PDF に保存できます。[AI 背景削除](https://fileply.kr/?lang=ja#/ai-cutout)と[AI 画質改善](https://fileply.kr/?lang=ja#/ai-enhance)で、背景の透明化や縦横3倍の拡大ができます。Web 版では初回にモデルをダウンロードし、端末内で写真を処理します。
- [3D ビューア](https://fileply.kr/?lang=ja#/model-viewer)でモデルの距離を測り、断面や三面図 PDF、ゲーム用素材を保存できます。
- ループ GIF を作成 · [画像](https://fileply.kr/?lang=ja#/image-gif) · [動画](https://fileply.kr/?lang=ja#/video-gif)

## 変換と文字認識

- [ファイル名を一括変更](https://fileply.kr/?lang=ja#/batch-rename)では、複数のファイル名に共通する文字列をまとめて置き換えられます。[公文書のファイル名を整理](https://fileply.kr/?lang=ja#/official-rename)では、韓国の公文書のファイル名から送信元と文書番号を削除できます。元のファイルはそのまま残ります。
- [複数の操作をまとめて実行](https://fileply.kr/?lang=ja#/workflow)では、集約印刷やページ番号の追加、写真の圧縮などの順番を指定できます。[ファイルの一括変換](https://fileply.kr/?lang=ja#/batch-convert)ではファイルごとに保存形式を選べます。
- [PDFをExcelに変換](https://fileply.kr/?lang=ja#/pdf-to-xlsx)では罫線付きの表を検出できます。金額や日付の自動変換をオフにすると、セルの値を文字列として保存できます。
- [PDFをPowerPointに変換](https://fileply.kr/?lang=ja#/pdf-to-pptx)では単純な表や画像を個別に編集できる場合があります。複雑な図や背景は画像として残ります。
- [画像から文字を抽出](https://fileply.kr/?lang=ja#/image-ocr)とスキャン PDF の[文字認識（OCR）](https://fileply.kr/?lang=ja#/ocr)は日本語と中国語（簡体字・繁体字）に対応しています。検索できる PDF の作成には言語別のフォントもダウンロードします。認識結果は原本と照合してください。

## ファイルを選んで `/` で開く

デスクトップアプリの起動中に、エクスプローラーまたは Finder でファイルを選んで `/` を押すと、作業スペースが開きます。ブラウザや Web アプリでは、作業スペースで `/` を押すとツールを検索できます。

- Windows では [Microsoft Store](https://apps.microsoft.com/detail/9P96N0CDM12D) から Fileply をインストールし、スタートメニューから一度起動してください。[Web アプリ](https://fileply.kr/?lang=ja)では、ファイルを作業スペースにドラッグしてください。
- HOX・ODT ファイルを `/` で開いて名前を一括変更するには、ストア版 2.2.2.0 以降が必要です。
- [Mac 版](https://fileply.kr/?lang=ja&install=mac)は macOS 15 以降に対応し、まだ Apple の公証を受けていません。ショートカットにはアクセシビリティの許可が必要です。Finder の制御を求められたら、目的を確認してください。[初回起動時のご案内](https://fileply.kr/?lang=ja&install=mac&help=open)

## 保存とプライバシー

変換と編集は端末内で行い、元のファイルや結果を Fileply のサーバーに保存しません。ツールや認識データの取得、回線速度テストには通信が必要です。端末間の共有では、選んだファイルとその名前、または入力した文章が相手に届きます。[共有前の確認](https://fileply.kr/?lang=ja#/share-check)で写真の位置情報や PDF 内の個人情報を確認してください。

左メニュー下部で言語を変更すると処理が中断されます。切り替えたりタブを閉じたりする前に結果を保存してください。保存したメモや添付ファイルはタブを閉じても端末に残ります。

[プライバシーのご案内（英語）](https://fileply.kr/about/#privacy) · [プライバシーポリシー（韓国語）](https://fileply.kr/about/privacy.html)
