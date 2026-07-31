# Code Context

## Files Retrieved
1. `manifest.json` (lines 1-35) - MV3 permissions, all-site injection, and extension entry points.
2. `background.js` (lines 1-95, 98-163, 169-259, 264-345) - context-menu construction, tab/page operations, arbitrary script execution, editable writeback, and action handoff.
3. `content.js` (lines 1-7) - all-frame, all-site right-click target capture.
4. `sidebar.js` (lines 1-218, 221-559, 560-858, 860-1033) - tab/session state, rendering, streaming API calls, skills UI, and context-action consumption.
5. `sidebar.html` (lines 1-65) - side-panel controls and ARIA surface.
6. `styles.css` (lines 70-169, 460-505, 700-964) - control focus, animation, code/table, and slash-menu styling.
7. `options.js` (lines 1-490) - configuration persistence, model picker, connection testing, and skills CRUD.
8. `options.html` (lines 1-9, 585-638, 680-775) - remote font dependency, model picker, status regions, and modal markup.
9. `skills.js` (lines 1-40) - canonical shared built-in skill definitions.
10. `offscreen.html` (lines 1-2) and `offscreen.js` (lines 1-20) - currently unregistered alternate side-panel opener.

## Key Code

### Concrete findings

- **High — streaming response can be committed to the wrong tab/session.** `sendMessage()` captures `s` for the starting tab, but after the stream completes calls `saveSession(currentTabId)` and keeps rendering into the old DOM node (`sidebar.js:560-630`). Tab changes remain enabled and call `switchToTab()` during streaming (`sidebar.js:125-149`). If the active tab changes mid-response, history is appended to the original in-memory session but the *new* tab is persisted, potentially losing the completed response after restart and showing output in the wrong UI. Capture the originating tab ID, render only while it remains current, and persist that ID; alternatively explicitly bind/cancel a request on tab switch.

- **High — AI output can execute arbitrary JavaScript in every permitted page with no confirmation or trust boundary.** The system prompt advertises executable page scripts (`sidebar.js:1-7`); every AI fenced `js` block receives a “Run on page” button (`sidebar.js:394-423`), which sends raw code (`sidebar.js:455-476`) to `eval` in the page’s main execution target (`background.js:151-163`). Combined with `<all_urls>`, `tabs`, and `scripting` (`manifest.json:6-17`), a malicious page/prompt-injection response can induce destructive authenticated actions. At minimum require a clear confirmation showing origin/code, deny sensitive schemes/origins, prefer a constrained command API, and narrow host access.

- **High — API credentials are stored in Chrome sync storage.** Options load and save `apiKey` in `chrome.storage.sync` (`options.js:65-85`), and the sidebar later sends it as a bearer token (`sidebar.js:574-584`). Sync extends credential exposure across the user’s signed-in browsers and storage quota/history. Store secrets locally (or use a native/identity-backed mechanism), keep non-secret preferences syncable, and document migration/removal of the synced value.

- **Medium — context actions use a lossy single-slot mailbox.** Every click overwrites `fairy_context_action` without awaiting the write (`background.js:303-340`); the panel listener removes the key before asynchronous handling finishes (`sidebar.js:1008-1017`). Rapid clicks can overwrite actions, and `sendMessage()` silently returns while `isStreaming` (`sidebar.js:555-557`), so actions disappear without user feedback. Use uniquely keyed/queued messages with acknowledgements, or runtime messaging plus durable pending action IDs; expose busy/queued state.

- **Medium — context-menu rebuilding is asynchronous and can interleave.** Each skills change invokes `buildMenus()` (`background.js:96-103`), which starts `removeAll`, then independently performs async sync-storage lookup before creating skill entries (`background.js:10-44,49-84`). Multiple rapid skill saves can overlap: a later `removeAll` may erase menus created by an earlier build, while stale async callbacks recreate duplicates and stale prompt maps. Serialize/debounce rebuilds and discard stale generations; await/check `chrome.runtime.lastError` for menu operations.

- **Medium — custom slash commands become stale until the panel reloads.** `refreshSkillRegistry()` reads custom skills (`sidebar.js:47-59`) but is called only during initialization (`sidebar.js:1019-1025`). The sync change listener reloads config only and ignores `SKILLS_KEY` (`sidebar.js:1029-1032`), although the background rebuilds context menus. Refresh the registry (and any open skills UI) on `fairy_skills` changes.

- **Medium — built-in skills have two sources of truth.** Shared definitions live in `skills.js:1-40`, while a second nearly identical `BUILT_IN_SKILLS` array lives in `options.js:31-61`. The background/sidebar use the former, but options renders the latter (`options.js:323-347`), allowing labels/prompts/IDs to drift. Load `skills.js` in options and render `FAIRY_BUILTIN_SKILLS` everywhere.

- **Medium — all-site/all-frame content injection is broader than the implemented feature needs.** `manifest.json:7,15-20` injects `content.js` at `document_start` in every frame on every site; that script only stores the latest right-clicked DOM element in a page global (`content.js:1-7`). Together with broad host permission this creates avoidable privacy/review surface and possible page-global collisions. Prefer on-demand scripting for context clicks, use an isolated closure/WeakRef strategy, restrict matches, and request optional host permissions when needed.

- **Medium — options combobox and modal are not accessible widgets.** The model suggestions are plain divs (`options.html:697-704`) despite keyboard navigation in `options.js:174-203`; there is no combobox/listbox/option state (`aria-expanded`, `aria-controls`, `aria-activedescendant`). The skill overlay/modal lacks `role="dialog"`, `aria-modal`, labelled-by wiring, Escape handling, focus trap, and focus restoration (`options.html:747-773`; `options.js:401-489`). Add semantic patterns and test keyboard/screen-reader operation.

- **Medium — important status changes are not announced.** `#status`, `#test-result`, chat `#messages`, and insert results have no live-region semantics (`options.html:727-731`; `sidebar.html:45-58`). Streaming/errors/saves are therefore visual-only. Use appropriately scoped `role="status"`/`aria-live` (avoid announcing every stream token), and give icon-only controls explicit accessible names (`sidebar.html:17-34,56-61`).

- **Low — focus and motion support is incomplete.** The stylesheet defines a custom focus treatment only for the textarea (`styles.css:466-490`); searches found no general `:focus-visible` and no `prefers-reduced-motion`, while panels/dropdowns use transitions/animations (`styles.css:70-139,700-964`). Add consistent visible keyboard focus for buttons/links/options and disable nonessential animation for reduced-motion users.

- **Low — remote Google Fonts are unsuitable for a self-contained MV3 extension.** Both extension pages request Google Fonts (`sidebar.html:7-9`; `options.html:7-9`). This adds a network/privacy dependency and may be blocked by extension-page CSP, producing inconsistent typography. Bundle fonts or rely on the existing system fallback stack.

- **Low — offscreen implementation is dead/unregistered.** `offscreen.js:1-20` listens for the same action and opens the panel, but `manifest.json:1-35` neither declares offscreen permission/document nor creates it; `offscreen.html`/`offscreen.js` are also untracked in current Git status. Remove the abandoned path or explicitly integrate it; retaining a second opener obscures the already race-sensitive gesture flow.

- **Low — project tooling and documentation are absent.** Root inspection found only extension assets: no `package.json`, test suite, linter/formatter config, CI workflow, README, or build/package validation. The largest files are `sidebar.js` (1,033 lines), `styles.css` (964), and inline-styled `options.html` (775), increasing regression risk. Add a minimal manifest/schema check, ESLint/formatting, unit tests for SSE/markdown/session transitions, browser integration tests for context menus/writeback/accessibility, CI, and packaging instructions before refactoring into focused modules.

### Smaller maintainability signals

- `MAX_CONTENT` is declared but unused (`background.js:8`), while the same literal `8000` is embedded inside the injected function (`background.js:136-143`). Keep one effective limit passed as an argument.
- `switchToTab(tabId, currentTabInfo)` from the session list reuses metadata from the currently active tab (`sidebar.js:254-267`), so selecting another in-memory session can display the wrong title/favicon and triggers page extraction against a possibly inactive/closed tab. Store metadata per session or query the selected tab and handle closure explicitly.
- `refreshPageContent()` and `loadSession()` have no stale-operation/generation guard (`sidebar.js:138-174,193-203`). Their asynchronous completion can race tab switches; identity-check before applying/rendering results.
- Configuration/network error handling frequently exposes raw upstream response bodies (`options.js:260-265`; `sidebar.js:589`) and has no sidebar request timeout. Bound/sanitize displayed errors and add timeout/retry/cancel UX.

## Architecture

`background.js` is the MV3 service worker. It imports shared `skills.js`, owns tab metadata in session storage, builds context menus, injects page extraction/eval/writeback functions via `chrome.scripting`, and writes a single context action to session storage. `content.js` runs on every matching frame solely to remember the right-clicked element.

`sidebar.js` is a monolithic panel controller: it reads synced endpoint/model/API configuration, maintains per-tab histories in memory plus session storage, obtains page text through background messages, sends OpenAI-compatible streaming requests directly from the panel, renders lightweight markdown, and consumes the context-action storage mailbox. `options.js` directly manages synced configuration and custom skills. Data coupling is predominantly implicit string storage keys and untyped message `type` values; there is no shared contract/validation layer.

A practical decomposition would first centralize storage/message constants and schemas, then isolate API streaming/SSE parsing, session coordination, rendering, and skills repositories. This should follow regression tests rather than precede them because the current behavior spans service-worker suspension, storage events, tabs, and asynchronous streams.

## Start Here

Open `sidebar.js` first, especially lines 125-218 and 555-630. It contains the highest-impact state/race issue and is the central integration point for tab tracking, persistence, network streaming, and UI rendering. Then inspect the matching privileged bridge in `background.js:98-163,264-340`.

## Residual Risks

- This was static/read-only inspection; the extension was not loaded in Chrome, so service-worker suspension, CSP behavior, keyboard/screen-reader output, and timing races were not dynamically reproduced.
- The working tree already contains user modifications to `sidebar.html`, `sidebar.js`, and `styles.css`, plus untracked offscreen files. Findings describe the current filesystem, not only committed code.
- No automated checks exist to establish behavioral coverage; malformed SSE edge cases, framework-controlled editable writeback, iframe selection behavior, sync quotas, and context-menu ID collisions remain unverified.

```acceptance-report
{
  "criteriaSatisfied": [
    {
      "id": "criterion-1",
      "status": "satisfied",
      "evidence": "review-findings: 13 severity-ranked findings and 4 smaller signals cite exact current file paths and line ranges; residual-risks: static-runtime and working-tree limitations are documented."
    }
  ],
  "changedFiles": [],
  "testsAddedOrUpdated": [],
  "commandsRun": [
    {
      "command": "wc -l background.js content.js offscreen.js options.js sidebar.js skills.js styles.css manifest.json *.html && git status --short && git log -1 --oneline",
      "result": "passed",
      "summary": "Measured file sizes and captured current working-tree state and revision."
    },
    {
      "command": "git ls-files && git diff --stat && git diff -- sidebar.js | head -120",
      "result": "passed",
      "summary": "Confirmed tracked files and distinguished current user modifications."
    },
    {
      "command": "find . -maxdepth 1 -type f -printf '%f\\n' | sort; git ls-files | sort; git status --short",
      "result": "passed",
      "summary": "Verified root tooling absence and repository status."
    }
  ],
  "validationOutput": [
    "Static inspection covered all runtime JavaScript, manifest, both extension-page HTML files, shared CSS, and repository/tooling inventory.",
    "No package.json, automated tests, lint/format configuration, CI workflow, or README was present at repository root/current tracked-file inventory."
  ],
  "residualRisks": [
    "Extension behavior was not dynamically tested in Chrome; races, CSP behavior, and accessibility findings require browser verification.",
    "Current filesystem includes pre-existing modified and untracked files, so findings may include work in progress."
  ],
  "noStagedFiles": true,
  "diffSummary": "Read-only review; no project files were edited. Only the required external review artifact was written.",
  "reviewFindings": [
    "high: sidebar.js:560-630 - tab changes during streaming can render/persist a response against the wrong current tab.",
    "high: background.js:151-163 and sidebar.js:394-476 - AI-produced JavaScript can be eval'd on broadly permitted pages without confirmation.",
    "high: options.js:65-85 - API credentials are persisted in chrome.storage.sync.",
    "medium: background.js:303-340 and sidebar.js:1008-1017 - a single storage mailbox can overwrite or silently drop context actions.",
    "medium: background.js:10-84,96-103 - asynchronous context-menu rebuilds are not serialized.",
    "medium: sidebar.js:47-59,1019-1032 - custom slash-command registry is not refreshed on skill changes.",
    "medium: options.js:31-61 and skills.js:1-40 - built-in skill definitions are duplicated.",
    "medium: manifest.json:7,15-20 and content.js:1-7 - all-site/all-frame injection is broader than the implemented capture feature requires.",
    "medium: options.html:697-704,747-773 - custom combobox and modal lack required accessible semantics/focus behavior.",
    "medium: options.html:727-731 and sidebar.html:45-58 - dynamic status and chat updates lack live-region semantics.",
    "low: repository root - no tests, package scripts, lint/format config, CI, or README were found."
  ],
  "manualNotes": "Review was intentionally read-only; runtime reproduction in a Chrome extension test profile is the recommended next validation step."
}
```
