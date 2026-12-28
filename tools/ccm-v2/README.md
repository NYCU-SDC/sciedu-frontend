# CCM：新版模擬教材

教材 code 為 `ccm-heart-and-blood-v2`。內容沿用 [`tools/ccm`](../ccm/README.md) 的七頁、12 題與流程，只更換三項：

- 第 2–4 頁：新版心臟模擬 `ccm-heart-v2`
- 第 5–7 頁：新版血液模擬 `ccm-blood-v2`
- 第 1 頁預覽圖，以及七頁給 AI 的圖說

原教材 `ccm-heart-and-blood` 保留不動，兩份可以並行比較。資料夾名稱與 code 的 `v2` 指第二版模擬，**與教材 schema version 2 無關**；這份教材目前使用舊格式（`presentation.version: 1`）。

## 檔案

| 檔案                       | 用途                                              |
| -------------------------- | ------------------------------------------------- |
| `prepare_simulations.py`   | 把教材提供者的 HTML 加上播放器溝通程式            |
| `simulation-source.json`   | 原檔、輸出與內嵌資產的雜湊                        |
| `captions/*.md`            | 給 AI 的圖說；`flow-note.md` 是每頁共用的流程說明 |
| `assets/heart-preview.png` | 第 1 頁預覽圖                                     |
| `build_manifest.py`        | 由原教材產生 `manifest.json`，請勿手改產物        |
| `validate.py`              | 檢查與原教材的差異、雜湊、圖說和格式上限          |

預覽圖取自心臟影片第一格，裁切範圍與模擬畫面相同（來源 1920×1080 的 `8,24,1256,1000`），再縮成 960×764。影片右側的說明欄不會出現在模擬中，也不能放進預覽圖，否則學生作答預測前就會看到解說。

## 更新

改圖說或原教材後：

```sh
python3 tools/ccm-v2/build_manifest.py
python3 tools/ccm-v2/validate.py
```

收到新的模擬 HTML 時，先更新 `prepare_simulations.py` 的檔名，再執行：

```sh
python3 tools/ccm-v2/prepare_simulations.py '/path/to/html/folder'
```

找不到或重複出現必要的程式片段時會停止，不會輸出沒接上播放器的檔案。

## 模擬與播放器

模擬只回報目前畫面的名稱 `{ view }`，清單在 `prepare_simulations.py`，並須與 `src/features/courses/player/presentation.ts` 的 `CCM_VIEWS` 相同（`validate.py` 會檢查）。第一次開啟時自動播放；離開頁面再回來會還原畫面並暫停；「重設模擬」回到第一個畫面重新播放。

## 本機預覽

兩個終端機：

```sh
VITE_APP_MODE=dev VITE_CHAT_MODE=real VITE_BACKEND_BASE_URL='' pnpm dev --host 127.0.0.1 --port 5177
python3 tools/ccm/serve.py --material tools/ccm-v2 --state /tmp/sciedu-ccm-v2-preview.json --port 3003 --vite-port 5177 --fixture --chat-fixture
```

開啟 `http://localhost:3003/tools/ccm/preview.html`。使用合成資料與聊天替身，不會呼叫 Dev 或 LLM。

## 上傳到國網

步驟與安全規則同 [`tools/ccm`](../ccm/README.md#國網一次性上傳與發布)，從已提交的版本建立：

```sh
python3 tools/ccm/build_upload.py --material tools/ccm-v2
CCM_MATERIAL=../ccm-v2 node --test tools/ccm/test_upload.mjs
```

產物在 `tools/ccm-v2/build/`（不進 Git）。前端必須先部署認得新模擬的版本，否則學生開啟會看到錯誤。

## 對應教材 schema version 2

`validate.py` 會先檢查 version 2 的長度與引用限制，之後轉換時不需要重寫內容。

| 目前的欄位                                               | version 2                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| `description`（TEXT 0）與圖片或 `simulationId`           | 一張 `reading-group`，`layout.reading: stacked`               |
| `questions[].label`（TEXT 100、110…）與 `prompt`         | `question` node 的 `label` 與題目，`layout.questions: column` |
| `textChoices`                                            | `question` node 的 `text-choice`                              |
| `answerReferences`（頁面、題目索引）                     | `answer-reference` 的 `table`，改用頁面與題目區塊 ID          |
| `imageDescriptionForLLM`（TEXT 200）                     | `contextTextIds`                                              |
| `stage`、`mentalSet`、`notice`、`preview`、`chatEnabled` | 頁面 `presentation` 的同名欄位                                |

產生 version 2 文件（只寫檔案，不上傳）：

```sh
python3 tools/ccm-v2/to_document.py                      # 新版模擬教材
python3 tools/ccm-v2/to_document.py --material tools/ccm # 原教材
```

輸出在各教材的 `build/`（不進 Git）：`document.json` 是 `DocumentInput`，`resources.json` 是要先建立的文字、圖片與題目。文件中的 `resourceId` 是本機代號，上傳時才換成後端的 ID；preset 留空，須在發布前選擇。頁面、區塊與 node 的 ID 由教材 code 推算，重跑結果相同，同一個後端只能存成一份教材。

新模擬的 id 須先加入 `sciedu-api` 與後端的模擬白名單，version 2 教材才能發布。
