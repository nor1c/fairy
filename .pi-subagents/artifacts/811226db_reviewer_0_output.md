## Review

### Blocker

1. **High — Remote model metadata can execute HTML in the privileged options page**
   - `options.js:148` inserts API-controlled `model.id` and `owned_by` values through `innerHTML`.
   - `highlightMatch()` returns the original model ID without escaping at `options.js:157-161`.
   - A malicious or compromised configured endpoint can return a model such as `<img src=x onerror=...>`. That markup executes in the extension origin and can access extension APIs and synchronized configuration, including the API key stored by `options.js:84`.
   - **Resolution:** construct the dropdown with DOM nodes and `textContent`, or HTML-escape both model ID and owner before insertion.
   - **Missing test:** API responses containing HTML/event-handler payloads in both `id` and `owned_by` should remain inert text.

2. **High — Credentials can be transmitted over plaintext HTTP**
   - `options.js:75-84` accepts any non-empty host URL without validating its scheme.
   - The API key is subsequently sent as a bearer token by `options.js:104-107`, `options.js:235-246`, and `sidebar.js:573-576`.
   - Because `manifest.json:7` grants access to all hosts, a user can configure an ordinary `http://` endpoint and leak the bearer token and page/chat content to network observers.
   - **Resolution:** require HTTPS for non-loopback hosts; explicitly permit only `localhost`, `127.0.0.1`, or `[::1]` over HTTP if local model servers are supported.
   - **Missing test:** reject remote HTTP URLs while accepting HTTPS and explicitly supported loopback URLs.

### Correctness findings

3. **High — Context-menu actions are global and are not bound to the originating tab**
   - Background writes every action to the single global key `fairy_context_action` at `background.js:320-338`, including `action.tabId`.
   - Every live sidebar observes that key at `sidebar.js:1008-1015`; the first observer also removes it globally.
   - `handleContextMenuAction()` ignores `action.tabId` and instead uses each sidebar’s mutable `currentTabId`, including page refresh at `sidebar.js:947-955` and edit writeback through `sidebar.js:512-517`.
   - With multiple side-panel documents or a tab switch during asynchronous capture, an action can be consumed by the wrong panel, run more than once, use the wrong page context, or write AI output into the wrong tab.
   - **Resolution:** key actions by originating tab or route them directly to the intended panel; verify `action.tabId === currentTabId` before handling and use the captured tab ID for refresh/writeback.
   - **Missing tests:** simultaneous sidebars, active-tab changes during capture, and two quick context-menu actions must each be delivered exactly once to their originating tab.

4. **Medium — Slash-command skills become stale after custom skills change**
   - `refreshSkillRegistry()` loads custom skills only when called at initialization (`sidebar.js:47-59`, `sidebar.js:1020-1023`).
   - The sync-storage listener at `sidebar.js:1030-1032` responds only to `fairy_config`, not `fairy_skills`.
   - Adding, editing, or deleting a skill through `options.js:447-477` therefore does not update slash matching or suggestions until the sidebar reloads. The skills panel itself reads storage on each opening, so the two views can disagree.
   - **Resolution:** refresh the registry when `changes[SKILLS_KEY]` is present and update/close the current suggestion menu.
   - **Missing test:** add, rename, and delete a custom skill while the panel remains open and verify matching/suggestions update immediately.

5. **Medium — Custom categories can produce duplicate context-menu IDs**
   - Custom skills are appended as separate category groups at `background.js:55-62`.
   - Category menu IDs are derived solely from the slugged category at `background.js:69-78`.
   - A custom skill categorized as an existing built-in category such as `Analysis`, or categories with equivalent slugs, causes repeated `fairy-skill-cat-analysis` creation. Chrome rejects duplicate context-menu IDs, leaving custom menu construction incomplete or inconsistent.
   - **Resolution:** merge groups by category before menu creation or assign collision-resistant category IDs.
   - **Missing test:** custom skills in built-in categories and distinct category names that slug identically.

### Note

- **Medium security/privacy risk:** `manifest.json:6-20` grants `tabs`, `scripting`, `<all_urls>`, and an all-frame content script on every eligible site. Combined with the options-page injection above and the unrestricted `EXECUTE_SCRIPT` handler at `background.js:282-288`, compromise of an extension page has broad page access. Reducing host permissions or using optional host permissions would limit impact.
- No automated test files were found. The security boundaries, context-action routing, context-menu construction, and new slash-command behavior currently have no regression coverage.
- `plan.md` and `progress.md` were not present at the supplied paths, so their intended requirements could not be audited.
- The inspected uncommitted changes were preserved; no files were edited or staged.

```acceptance-report
{
  "criteriaSatisfied": [
    {
      "id": "criterion-1",
      "status": "satisfied",
      "evidence": "Five ranked findings were verified with file and line references across options.js, background.js, sidebar.js, and manifest.json."
    }
  ],
  "changedFiles": [],
  "testsAddedOrUpdated": [],
  "commandsRun": [
    {
      "command": "git status --short && git diff -- background.js sidebar.js options.js manifest.json && git diff --cached -- background.js sidebar.js options.js manifest.json",
      "result": "passed",
      "summary": "Inspected working-tree changes and confirmed no staged diff in the requested files."
    },
    {
      "command": "node --check background.js && node --check sidebar.js && node --check options.js && node -e \"JSON.parse(require('fs').readFileSync('manifest.json','utf8'))\"",
      "result": "passed",
      "summary": "All focused JavaScript files passed syntax checks and manifest.json parsed successfully."
    },
    {
      "command": "git diff --check; git diff --name-only; git diff --cached --name-only",
      "result": "passed",
      "summary": "No whitespace errors or staged files were reported; existing unstaged files were preserved."
    },
    {
      "command": "find/grep inspection for test files and focused code paths",
      "result": "passed",
      "summary": "No automated test files were found; relevant rendering, storage, messaging, and permission paths were inspected."
    }
  ],
  "validationOutput": [
    "JavaScript syntax checks passed for background.js, sidebar.js, and options.js.",
    "manifest.json is valid JSON.",
    "No staged files were present.",
    "plan.md and progress.md were absent at the requested repository paths."
  ],
  "residualRisks": [
    "No Chrome runtime integration tests were available, so multi-panel delivery and context-menu behavior were established by code-path inspection rather than live browser execution.",
    "Broad scripting, tabs, all-host, and all-frame permissions amplify any extension-page compromise.",
    "API keys are stored in chrome.storage.sync and therefore have a wider persistence/synchronization scope than device-local secret storage."
  ],
  "noStagedFiles": true,
  "diffSummary": "Read-only audit; no files changed. Existing unstaged sidebar slash-menu work and unrelated untracked files were left intact.",
  "reviewFindings": [
    "high/blocker: options.js:148,157-161 - unescaped remote model metadata is inserted with innerHTML in a privileged extension page.",
    "high/blocker: options.js:75-84,104-107 and sidebar.js:573-576 - remote plaintext HTTP endpoints are accepted and may receive bearer credentials.",
    "high: background.js:320-338 and sidebar.js:1008-1015 - context actions use one global storage key and ignore the originating tab during handling.",
    "medium: sidebar.js:47-59,1020-1032 - slash-command registry is not refreshed when custom skills change.",
    "medium: background.js:55-78 - separately grouped categories can generate duplicate Chrome context-menu IDs.",
    "note: no automated tests cover the identified security and routing boundaries."
  ],
  "manualNotes": "plan.md and progress.md could not be read because neither file exists at the supplied paths."
}
```

✅ DONE