# 聽音寫鋼琴譜

錄一段彈奏、上傳音檔（mp3、wav、m4a），或直接彈畫面上的 88 鍵鋼琴，在瀏覽器裡排成鋼琴大譜表（右手高音譜、左手低音譜），可直接列印成 A4，也能匯出 MusicXML 和 MIDI 到 MuseScore 修改。聲音只在你的瀏覽器裡處理，不會上傳到任何伺服器。

網頁：https://cormort.github.io/piano-score/

## 使用方式

1. 按「錄音」彈一段，或「上傳音檔」，也可先按「用範例旋律試試」。
2. 依需要調整速度、拍號、調號、最短音符、右手分界與每行小節數，樂譜會立刻重排。
3. 按「列印」印出 A4（可在列印視窗另存 PDF），或下載 MusicXML／MIDI。

### 彈琴寫譜

滑鼠、觸控或電腦鍵盤（Z–M、Q–I 兩個八度）都能彈。

- **即時彈奏**：按「開始寫譜」，數一小節預備拍後跟著節拍器彈，停止後寫進譜裡。左右手可分兩次彈：先彈一手，按「回開頭」再彈另一手。
- **逐音輸入**：選好音值再按琴鍵，一次寫一個音；同時按住的鍵是和弦。
- **修改**：點譜上的音符選取，按 Delete／Backspace 或「刪除選取的音」刪掉；「清除音符」清空整份譜，標題和設定保留。都可以復原。

自動轉譜是初稿：單獨鋼琴、少踏板、錄音乾淨時最準。速度可能估成實際的一半或兩倍，請對照修正。

## 使用的開源元件

- [basic-pitch](https://github.com/spotify/basic-pitch-ts)（Spotify，Apache-2.0）：音轉譜模型。`basic-pitch.js` 與 `model/` 取自其 npm 套件 1.0.1 版，改成可直接在瀏覽器以全域 `tf` 執行，未附 MIDI 寫檔部分。
- [TensorFlow.js](https://github.com/tensorflow/tfjs) 3.21.0（Apache-2.0）
- [abcjs](https://github.com/paulrosen/abcjs) 6.7.3（MIT）：畫五線譜
- 鋼琴音色：[chiptune-audio](https://github.com/cormort/chiptune-audio) 的取樣引擎，執行時從 `cormort.github.io/chiptune-audio/` 載入（約 8 MB）。錄音是 Salamander Grand Piano V3，Alexander Holm（CC BY 3.0）
