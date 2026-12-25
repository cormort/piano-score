# 聽音寫鋼琴譜

錄一段彈奏、上傳音檔或影片（mp3、wav、m4a、mp4、mov、webm），或直接彈畫面上的 88 鍵鋼琴，在瀏覽器裡排成鋼琴大譜表（右手高音譜、左手低音譜），可直接列印成 A4、匯出 MusicXML／MIDI，或一鍵切換至**瀑布流與和弦小節循環練琴模式**。聲音只在你的瀏覽器裡處理，不會上傳到任何伺服器。

網頁：https://cormort.github.io/piano-score/

## 使用方式

1. 按「錄音」彈一段，或「上傳音檔 / 影片」，也可先按「範例：小星星」或「示範曲：Merry Christmas Mr. Lawrence」。
2. 在 **五線譜・寫譜** 模式調整速度、拍號、調號、最短音符、右手分界與每行小節數，樂譜會立刻重排，並可列印 A4 或匯出 MusicXML／MIDI。
3. 切換到 **瀑布流・循環練琴** 模式（或按「練這首 ↗」）：
   - 自動依每小節音符估算和弦與左右手指法，點選任一小節即可單段循環，`Shift + 點選` 可設多小節區間循環。
   - 支援 25%–125% 變速、預備拍、每輪自動漸進加速 +5%、雙手／只練左手／只練右手、等待按鍵模式（Wait Mode）、移調與外接電鋼琴。
   - **電鋼琴硬體整合（如 NUX NPK-10）**：
     - **USB / 藍牙 MIDI**：頂部點「連接 MIDI 琴」一次連線，寫譜（含即時／逐音寫譜與 CC64 延音踏板）與瀑布流練琴（含等待按鍵）共用；可開啟「電鋼琴發聲（網頁靜音）」避免雙重回音。
     - **Line-In 音訊輸入**：支援選擇錄音介面／Line-In 裝置與即時輸入電平表（含爆音提醒），練琴模式亦可開啟「Line-In 偵測」即時辨識單音與雙手目標和弦。
   - 若上傳的是鋼琴教學影片，練琴模式右側會同步顯示原始參考影片。
4. 已有樂譜時，同一個上傳鈕也能匯入 MusicXML（`.musicxml`、`.xml`、`.mxl`）：反覆記號會展開，可有不等長小節；裝飾音、中途變速與轉調不會套用，三連音會對齊到十六分音符。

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
