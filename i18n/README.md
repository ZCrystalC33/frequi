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
| `i18n/zh-TW.json` | 翻譯表，614 條 |
| `tools/zh-tw.test.cjs` | 自測（18 項） |
| `tools/find-missing.cjs` | 掃描未翻譯的顯示字串 |
| `tools/audit-bundle.py` | 審計 build 產物中殘留的英文 |

## 建置

```bash
pnpm install
pnpm build          # 產物在 dist/
pnpm preview        # http://127.0.0.1:4173
```

## 測試

```bash
node tools/zh-tw.test.cjs          # 18 項：翻譯正確 + 邏輯值不被破壞
pnpm test:unit                     # 上游既有 69 項測試
pnpm typecheck                     # TypeScript 型別檢查
python tools/audit-bundle.py       # 產物殘留英文審計
node tools/find-missing.cjs        # 找出還沒翻的顯示字串
```

## 翻譯規則（安全邊界）

會被翻：

- 文字節點 `>Some text<`（含跨行）
- 靜態屬性 `title=` / `placeholder=` / `label=` / `aria-label=` / `alt=` /
  `description=` / `help=` / `header=` / `text=` / `confirmText=` / `cancelText=`
- `{{ cond ? 'A' : 'B' }}` 裡的引號字面值
- 綁定顯示屬性 `:title="cond ? 'A' : 'B'"`
- script 內 `label:` / `title:` / `placeholder:` / `description:` 等的值
- 物件字串鍵 `{'Enable protections': value}`（策略參數摘要表）
- CSS `content: 'Drag pairlist here'`

**不會**被翻（翻了會壞掉）：

- 綁定值 `:value="'Spot'"` — API 回傳的識別碼
- class / style 綁定 — `'text-green-500'` 是 CSS token
- `'true'` / `'false'` / `'spot'` / `'dark'` 等邏輯值
- `metric:` / `key:` / `accessorKey:` — 表格欄位識別碼，後端要對得上
- `param.name` / `job.job_id` 等變數名
- `.d.ts` 產生的型別宣告檔

## 已知限制

| 項目 | 說明 |
|---|---|
| `Config` / `Results` 分頁 | `PairlistConfigurator.vue` 用 `{ value: 'Config' }`，value 同時是綁定值與顯示文字（`v-model` 綁到 `ref<'Config' \| 'Results'>`）。翻譯會破壞綁定比對，故保留英文。 |
| `Heikin Ashi` | 專有名詞，保留原文 |
| `Freqtrade` / `FreqUI` / `SQL` | 產品名，保留原文 |
| 配對清單說明 | `CrossMarketPairList` 等說明文字來自 **freqtrade 後端 API**，不在 UI 範圍內 |
| 日誌內容 | 來自 freqtrade 後端 log，屬後端範圍 |
| `Freqtrade UI not installed` 頁 | freqtrade 後端的 fallback 頁，屬後端範圍 |

## 部署到 Freqtrade

Freqtrade 的 `deploy-ui` 會從 GitHub releases 下載官方版本覆蓋已安裝的 UI。
要用手工部署：

```bash
# FreqUI 實際的 UI 目錄在套件內，不是 user_data/ui
cp -r dist/* ~/freqtrade/freqtrade/rpc/api_server/ui/installed/
printf '2026.11-zhTW' > ~/freqtrade/freqtrade/rpc/api_server/ui/installed/.uiversion
```

之後 `freqtrade webserver` 啟動，開 `http://127.0.0.1:8080` 就是中文介面。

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
