# FreqUI zh-TW (繁體中文)

FreqUI 的繁體中文版。**原始碼保持英文不動**，翻譯在建置階段（build time）套用。

## 原理

一個 Vite plugin（`plugins/zh-tw.mjs`）在 `enforce: 'pre'` 階段拿到 `.vue` / `.ts` 的原始碼，
把「會被使用者看到的英文」換成中文，然後才交給 Vue plugin 編譯。

- **runtime 零改動**：沒有 `vue-i18n`、沒有 `$t()`、瀏覽器不載入任何訊息目錄。
  產出的 JS 直接內含中文。
- **原始碼零改動**：`git status` 只會看到 `vite.config.ts` 加了 plugin 註冊，
  所有 `.vue` / `.ts` 檔保持原樣 → 上游 FreqUI 更新後可以直接 rebase。
- **翻譯表是純資料**：`i18n/zh-TW.json`，`英文原文: 中文`。

## 檔案

| 檔案 | 用途 |
|---|---|
| `plugins/zh-tw.mjs` | Vite plugin：翻譯 + 安全規則 |
| `plugins/zh-tw.d.mts` | 型別宣告 |
| `i18n/zh-TW.json` | 翻譯表，723 條 |
| `tools/zh-tw.test.cjs` | 自測（18 項） |
| `tools/find-missing.cjs` | 掃描未翻譯的顯示字串（直接 import plugin 的規則） |
| `tools/audit-bundle.py` | 審計 build 產物中殘留的英文（可傳產物目錄） |

## 建置

```bash
pnpm install
pnpm build          # 產物在 dist/
pnpm preview        # http://127.0.0.1:4173
```

`dist/` 被其他行程（watcher、索引工具）持住而清不掉時，改輸出到別目錄即可：

```bash
pnpm build --outDir dist2
python tools/audit-bundle.py dist2/assets
```

## 測試

```bash
node tools/zh-tw.test.cjs          # 18 項：翻譯正確 + 邏輯值不被破壞
pnpm test:unit                     # 上游既有測試
pnpm typecheck                     # TypeScript 型別檢查
python tools/audit-bundle.py       # 產物殘留英文審計
node tools/find-missing.cjs        # 找出還沒翻的顯示字串
```

`find-missing` 直接 import plugin 的 `translateVue`，所以「掃描器看到的」與
「建置時真的會翻的」是同一套規則，不會一邊報告完整、另一邊漏翻。

## 翻譯規則（安全邊界）

會被翻：

- 文字節點 `>Some text<`（含跨行）
- 與 mustache 相鄰的靜態文字節點：`UI Version: {{ v }}` → `UI 版本： {{ v }}`
- 靜態屬性 `title=` / `placeholder=` / `label=` / `aria-label=` / `alt=` /
  `description=` / `help=` / `header=` / `text=` / `confirmText=` / `cancelText=`
- kebab-case 寫法 `empty-text=` / `confirm-text=` / `cancel-text=`（Vue 兩種都收）
- `{{ cond ? 'A' : 'B' }}` 裡的引號字面值
- 綁定顯示屬性 `:title="cond ? 'A' : 'B'"`、`header: cond ? 'A' : 'B'`
- script 內 `label:` / `title:` / `placeholder:` / `description:` / `text:` /
  `emptyText:` / `botName:` 等「顯示用」屬性的值
- 樣板字串 **靜態前綴**：`` header: `Profit over time ${x}` `` → `` `獲利隨時間變化 ${x}` ``
- script 內的常數賦值 `const CHART_PROFIT = 'Profit'`
- 物件字串鍵 `{'Enable protections': value}`（策略參數摘要表）
- CSS `content: 'Drag pairlist here'`
- **@nuxt/ui 的英文 locale 模組**（`No data`、`Search…`、分頁、開關等元件庫字串）

**不會**被翻（翻了會壞掉）：

- 綁定值 `:value="'Spot'"` — API 回傳的識別碼
- class / style 綁定 — `'text-green-500'` 是 CSS token
- `'true'` / `'false'` / `'spot'` / `'dark'` 等邏輯值
- `metric:` / `key:` / `accessorKey:` — 表格欄位識別碼，後端要對得上
- `param.name` / `job.job_id` 等變數名
- `.d.ts` 產生的型別宣告檔
- `text: this.chartTitle` / `header: someVar` — 值不是字面值，查不到表也不動

## 已知限制

| 項目 | 說明 |
|---|---|
| `Config` / `Results` 分頁 | `PairlistConfigurator.vue` 用 `{ value: 'Config' }`，value 同時是綁定值與顯示文字（`v-model` 綁到 `ref<'Config' \| 'Results'>`）。翻譯會破壞綁定比對，故保留英文。 |
| 配對清單方法名 | `CrossMarketPairList` / `PercentChangePairList` 等方法名與說明来自 **freqtrade 後端 API**，不在 UI 原始碼內。 |
| 日誌內容 | `/logs` 頁顯示的是 freqtrade 後端 log，屬後端範圍。 |
| `Heikin Ashi` | 專有名詞，保留原文 |
| `Freqtrade` / `FreqUI` / `FreqAI` / `SQL` | 產品名，保留原文 |
| `spot` / `futures` | 交易模式是**資料值**（`{{ tradingMode }}`），不是標籤；要中文化需要 formatter。 |
| 圖表組態名 `default` | 同上，`plotConfigName` 的值直接渲染，屬資料值。 |
| `in undefined` | `/balance` 的欄位標題插值 `in ${balance.stake}`，機器人未連線時值是 `undefined` — 屬資料缺陷，非文案。 |
| `Freqtrade UI not installed` 頁 | freqtrade 後端的 fallback 頁，屬後端範圍。 |

## 部署到 Freqtrade

Freqtrade 的 `deploy-ui` 會從 GitHub releases 下載官方版本覆蓋已安裝的 UI。
要用手工部署（UI 實際服務目錄在套件內，**不是** `user_data/ui`）：

```bash
cp -r dist/* ~/freqtrade/freqtrade/rpc/api_server/ui/installed/
printf '2026.11-zhTW' > ~/freqtrade/freqtrade/rpc/api_server/ui/installed/.uiversion
```

之後 `freqtrade webserver` 啟動，開 `http://127.0.0.1:8080` 就是中文介面。
`curl http://127.0.0.1:8080/ui_version` 會回 `{"version":"2026.11-zhTW"}`。

注意：之後若執行 `freqtrade deploy-ui`，官方版本會覆蓋中文版，需重新複製。

## 上游更新後

```bash
git pull                       # 只會碰到 vite.config.ts 的 plugin 註冊
pnpm install
pnpm build
```

翻譯表可能需要補新字串：

```bash
node tools/find-missing.cjs    # 列出還沒翻的顯示字串
```

然後在 `i18n/zh-TW.json` 加一筆 `"English text": "中文"`，
再 `pnpm build && python tools/audit-bundle.py` 確認產物沒有殘留。

`find-missing` 的輸出含誤報（CSS class、識別碼、後端資料值），
逐筆確認是否真的看得見再進表 — 只加確定是使用者文字的字串。

## 協作產出的第二份翻譯（實測紀錄）

小清以外的第二份獨立翻譯，由 **小晴派工 → 12 個 Claude Code worker** 各自分片獨立完成：

| 檔案 | 內容 |
|---|---|
| `i18n/zh-TW.fleet.json` | worker 版全表（727 條） |
| `i18n/zh-TW.fleet-diff.json` | 與 `zh-TW.json` 的逐條差異 |

流程（實測，非模擬）：

1. 小清切 12 片輸入（每行 `src/相對路徑:行號<TAB>英文`），寫任務卡
2. A2A 交給小晴 → 小晴寫 `tasks.json`、啟動 `llm-fleet/mcp/fanout.py`（board `zhtw-fleet-727`）
3. 12 個 worker 各自讀輸入、必要時回讀原始碼取上下文、寫 `wNN/table.json`
4. 小清跑獨立探針驗收（不採信 worker 自述、不採信 board 狀態）

結果：

- 12/12 片產出，合併 key 聯集 = 727，無重複，無缺漏
- 與小清版**完全相同 386 條**、不同 341 條
- worker 版被獨立探針判為「未翻」14 條 → 其中 13 條是刻意保留的識別碼（`Calmar`/`Sharpe`/`SQN`/`ID`/`UI`…），1 條是真漏翻（`(&sum;`）
- 小晴隨後又跑了 **3 輪 repair 派工**修自己的表（`repair_tasks.json` / `repair2` / `repair3`），
  獨立探針的「未翻」從 14 條降到 8 條；並用本機模型做分歧覆核，分成
  **worker 較佳 17 / 小清較佳 44 / 語意等價 287**
- 小晴的驗收報告寫在 workdir 的 `verify_report.json`、`mismatch_review.json`、`classify_report.json`
- **worker 版找出小清版的 3 個實質錯誤**（已修）：
  1. `Avg./Max./Min. Duration` 六條殘留英文 `duration` → 改為「時長／持續時間」
  2. `AppText.vue` 的 logo `UI` 被翻成「介面」→ 顯示成「Freqtrade介面」，應為「FreqtradeUI」
  3. `Auto refresh for` 缺冒號 → 模板字串讀成「自動更新間隔local」
- worker 版也有 3 條更差（不採用）：把 `${...}` 佔位符帶進譯文，會在渲染時重複

**教訓**：兩份獨立產出的差異是免費的審查。分歧點恰好落在人工版最容易犯的錯（半翻、忽略品牌、忽略佔位符）。

**逾時**：小晴這次的回覆沒有回來（`agent did not reply in time`，peer 端 1800 s 上限，
它單回合已燒掉 85+ 次模型呼叫）。但它的工作**全部落地**：board、12 份 artifact、3 輪 repair、
驗收報告都在磁碟上。A2A 回覆遺失不等於工作遺失 —— 交付看磁碟，不看回覆。
