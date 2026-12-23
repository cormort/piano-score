# 聽音寫鋼琴譜

錄一段彈奏或上傳音檔（mp3、wav、m4a），在瀏覽器裡自動辨識音符，排成鋼琴大譜表（右手高音譜、左手低音譜），可直接列印成 A4，也能匯出 MusicXML 和 MIDI 到 MuseScore 修改。聲音只在你的瀏覽器裡處理，不會上傳到任何伺服器。

網頁：https://cormort.github.io/piano-score/

## 使用方式

1. 按「錄音」彈一段，或「上傳音檔」，也可先按「用範例旋律試試」。
2. 依需要調整速度、拍號、調號、最短音符、右手分界與每行小節數，樂譜會立刻重排。
3. 按「列印」印出 A4（可在列印視窗另存 PDF），或下載 MusicXML／MIDI。

自動轉譜是初稿：單獨鋼琴、少踏板、錄音乾淨時最準。速度可能估成實際的一半或兩倍，請對照修正。

## 使用的開源元件

- [basic-pitch](https://github.com/spotify/basic-pitch-ts)（Spotify，Apache-2.0）：音轉譜模型。`basic-pitch.js` 與 `model/` 取自其 npm 套件 1.0.1 版，改成可直接在瀏覽器以全域 `tf` 執行，未附 MIDI 寫檔部分。
- [TensorFlow.js](https://github.com/tensorflow/tfjs) 3.21.0（Apache-2.0）
- [abcjs](https://github.com/paulrosen/abcjs) 6.7.3（MIT）：畫五線譜
