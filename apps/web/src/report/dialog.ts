// In-game report form: a small "回報" button plus a <dialog> (bug or feature, title, description). It posts
// to /api/report with the game state the page hands over; the function files a GitHub issue. Keys typed in
// the form never reach the game (the dialog stops them), and the page is told to drop held keys on open.

import './report.css';
import { REPORT_LIMITS, type Report, type ReportContext, type ReportKind } from './protocol';

export interface ReportOptions {
  /** Short page name (`play`, `arena`). */
  page: string;
  /** Game state at the moment the form opens. Flat values only. */
  gameState: () => ReportContext['game'];
  /** Called when the form opens: release held keys / mouse so the hero stops. */
  onOpen?: () => void;
  /** Where to post. */
  endpoint?: string;
}

const recentErrors: string[] = [];
function rememberError(msg: string): void {
  recentErrors.push(msg);
  if (recentErrors.length > REPORT_LIMITS.errorsMax) recentErrors.shift();
}
window.addEventListener('error', (e) => rememberError(`${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) =>
  rememberError(`unhandled rejection: ${String(e.reason)}`),
);

export interface ReportHandle {
  open(): void;
  readonly element: HTMLDialogElement;
}

export function mountReport(opts: ReportOptions): ReportHandle {
  const L = REPORT_LIMITS;
  const button = document.createElement('button');
  button.className = 'report-open';
  button.type = 'button';
  button.textContent = '回報';
  button.title = '回報 bug 或許願新功能';

  const dlg = document.createElement('dialog');
  dlg.className = 'report';
  dlg.innerHTML = `<form method="dialog">
  <h2>回報給開發者</h2>
  <fieldset class="kind">
    <label><input type="radio" name="kind" value="bug" checked> 🐞 Bug</label>
    <label><input type="radio" name="kind" value="feature"> ✨ 想要的功能</label>
  </fieldset>
  <label>標題<input name="title" required minlength="${L.titleMin}" maxlength="${L.titleMax}" autocomplete="off"></label>
  <label><span class="desc-label">發生什麼事？怎麼重現？</span>
    <textarea name="description" required minlength="${L.descriptionMin}" maxlength="${L.descriptionMax}" rows="6"></textarea></label>
  <label class="hp-field" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
  <p class="note">會附上目前的遊戲狀態（種子、職業、位置、瀏覽器）。請不要寫個人資料。</p>
  <p class="status" role="status"></p>
  <div class="actions">
    <button type="button" value="cancel" class="cancel">取消</button>
    <button type="submit" class="send">送出</button>
  </div>
</form>`;
  document.body.append(button, dlg);

  const form = dlg.querySelector('form') as HTMLFormElement;
  const status = dlg.querySelector('.status') as HTMLParagraphElement;
  const send = dlg.querySelector('.send') as HTMLButtonElement;
  const descLabel = dlg.querySelector('.desc-label') as HTMLSpanElement;
  let snapshot: ReportContext | null = null;

  // Keep typing out of the game: the page listens for keys on window.
  for (const t of ['keydown', 'keyup'] as const) dlg.addEventListener(t, (e) => e.stopPropagation());
  form.addEventListener('change', () => {
    const kind = (new FormData(form).get('kind') as ReportKind) ?? 'bug';
    descLabel.textContent = kind === 'bug' ? '發生什麼事？怎麼重現？' : '想要什麼？為什麼？';
  });
  dlg.querySelector('.cancel')!.addEventListener('click', () => dlg.close());

  const open = () => {
    opts.onOpen?.();
    snapshot = {
      page: opts.page,
      url: location.href,
      build: __BUILD_SHA__,
      userAgent: navigator.userAgent,
      viewport: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio || 1}`,
      game: opts.gameState(),
      errors: [...recentErrors],
    };
    status.textContent = '';
    send.disabled = false;
    dlg.showModal();
  };
  button.addEventListener('click', open);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body: Report & { website: string } = {
      kind: fd.get('kind') === 'feature' ? 'feature' : 'bug',
      title: String(fd.get('title') ?? ''),
      description: String(fd.get('description') ?? ''),
      website: String(fd.get('website') ?? ''),
      context: snapshot!,
    };
    send.disabled = true;
    status.textContent = '送出中…';
    try {
      const res = await fetch(opts.endpoint ?? '/api/report', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; issue?: number; error?: string };
      if (res.ok && data.ok) {
        status.textContent = `收到了，謝謝！（#${data.issue}）`;
        form.reset();
        dlg.dataset.sent = String(data.issue);
        setTimeout(() => dlg.close(), 1500);
      } else {
        status.textContent = `沒送成功：${data.error ?? res.status}`;
        send.disabled = false;
      }
    } catch {
      status.textContent = '沒送成功：連不上伺服器';
      send.disabled = false;
    }
  });

  return { open, element: dlg };
}
