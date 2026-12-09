# Player reports → GitHub issue → dstack

Players report a bug or wish for a feature from inside the game; it becomes a GitHub issue; when you add
the `ai-fix` label, dstack's issue playbook (Claude Code in GitHub Actions) tries it and opens a PR.
You check it and merge. Nothing merges or deploys unless a person with write access says so.

**Testing stage:** the first 5 reports of each UTC day get `ai-fix` automatically, so the AI starts on them
with no triage (`REPORT_AUTO_AI_FIX`, set it to `0` in Vercel to go back to manual triage).

```mermaid
flowchart LR
    P["Player: 回報 button<br/>/ (home page)"] -->|POST /api/report| F["Vercel Function<br/>api/report.ts"]
    F -->|"checks: origin, honeypot,<br/>limits, daily cap"| I["GitHub issue<br/>player-report + bug/enhancement"]
    I --> T{"first 5 today?<br/>else Ding reads it"}
    T -- "ai-fix (auto or by hand)" --> A["ai-issue.yml<br/>dstack issue playbook<br/>(conflict check, browser check, review)"]
    T -- "unclear / spam" --> X["comment or close"]
    A --> B["ai/ branch + PR<br/>+ evidence on the issue"]
    B --> R{"Ding checks CI<br/>+ Vercel preview"}
    R -- merge --> M["main → production"]
    R -- "@claude change X" --> A
```

## Pieces

| Piece            | File                              | What it does                                                                                  |
| ---------------- | --------------------------------- | --------------------------------------------------------------------------------------------- |
| Form             | `apps/web/src/report/dialog.ts`   | 回報 button + dialog; snapshots game state when opened; keys typed in it never reach the game |
| Shared checks    | `apps/web/src/report/protocol.ts` | Report shape and limits, used by both the form and the function                               |
| Intake           | `apps/web/src/report/intake.ts`   | Origin check, daily cap (counted on GitHub), builds and files the issue; breaks `@mentions`   |
| Function         | `api/report.ts`                   | Vercel Function wiring the environment into the intake                                        |
| AI run           | `.github/workflows/ai-issue.yml`  | calls dstack's reusable workflow (author + verify jobs); `ai-fix` label or `@claude` comment  |
| Forms for people | `.github/ISSUE_TEMPLATE/`         | Bug and feature forms for issues filed on GitHub directly                                     |

## Setup (once)

1. **Labels**: `gh label create player-report --color fbca04` and
   `gh label create ai-fix --color 7057ff --description "Let the AI try this"` (`bug` and `enhancement`
   exist by default).
2. **Report token**: GitHub → Settings → Developer settings → Fine-grained tokens → only
   `isometric-arena`, permission **Issues: Read and write**, nothing else. Save it in the Vercel project as
   `GITHUB_REPORT_TOKEN` (Production and Preview), then redeploy. Without it the form answers
   "reports are not configured yet".
3. **AI runner**: install https://github.com/apps/claude on the repo, run `claude setup-token` locally and
   save the result as the repo secret `CLAUDE_CODE_OAUTH_TOKEN`.
4. **dstack read token** (dstack is private): fine-grained token, only `dstack`, **Contents: Read-only**.
   Save it as the repo secret `DSTACK_READ_TOKEN`. Without it the run fails at "checkout dstack" with
   "repository not found".
5. Optional: `REPORT_AUTO_AI_FIX` (default 5; `0` = manual triage).
6. Check everything with `/dx:doctor` (dstack 0.2.0+) from the project's root.
7. Optional env: `REPORT_DAILY_LIMIT` (default 30 per UTC day), `GITHUB_REPORT_REPO`.

## Independent check (dstack 0.3.2)

After the AI opens a PR, the workflow's `verify` job checks it without trusting the author: it runs the
browser tests itself, a read-only Claude reviews the diff and walks the game with screenshots, then comments
`## AI verify` with a `VERDICT`. A plain-shell gate labels the PR **`needs-human-check`** (and says why) when
the tests failed, the verdict is missing or asks for changes, or `apps/web` changed with no screenshot.
Screenshots show up in the PR (`### 📸 AI screenshots`, stored on the `ai-screenshots` branch); a copy stays in
the run's artifacts. The verifier uses `?timescale=0.1` to catch short effects.

## The AI's browser

Since dstack 0.3.0 the AI runs the e2e specs that cover its change and walks the page itself through the
Playwright MCP server (Chrome with software WebGL, `?quality=test`). Its screenshots are in the run's
`ai-browser` artifact: Actions → the AI issue run → Artifacts.

## Safety

- Anyone can submit (first version). The function only accepts posts from the game's own pages, drops
  forms with the hidden honeypot filled, caps text sizes and stops at the daily limit.
- The report token can only open issues. It cannot push code or read secrets.
- Player text is marked as untrusted in the issue, and `@` is broken so it can't ping people or `@claude`.
- Testing stage: the first `REPORT_AUTO_AI_FIX` (default 5) reports per UTC day start the AI by themselves,
  which spends your Claude allowance on anonymous text. The playbook still treats the text as data, the run
  has no production secrets and cannot merge. Beyond that number, a person adds `ai-fix`.

## Not yet

Screenshots, a replay of the last seconds for combat bugs, limiting who can submit, Jira.
