import { sleep } from '../../shared/timing.js';
import { LINKEDIN_SELECTORS } from './selectors.js';

export async function sendMessageInActiveThread(message: string): Promise<boolean> {
  const input = findVisibleComposer();
  if (!input) return false;

  input.click();
  input.focus();
  await sleep(400);

  insertMultilineComposerText(input, message);
  await sleep(800);

  const sendBtn = await waitForEnabledSendButton(5000);
  if (sendBtn) {
    sendBtn.click();
    await sleep(1500);
    if (isComposerEmpty(input)) return true;
  }

  // Fallback for LinkedIn Enter-to-send mode.
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
  );
  input.dispatchEvent(
    new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
  );
  await sleep(1500);
  return isComposerEmpty(input);
}

function insertMultilineComposerText(input: HTMLElement, rawMessage: string): void {
  const normalized = rawMessage.replace(/\r\n/g, '\n');
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(input);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  // For single-line messages try execCommand first; for multi-paragraph messages write <p> blocks
  // so LinkedIn's rich-text composer preserves blank lines and bullet points without early send.
  const isMultiline = normalized.includes('\n');
  const insertedSingle = !isMultiline && document.execCommand('insertText', false, normalized);

  if (!insertedSingle || (input.textContent ?? '').trim().length === 0) {
    const nodes = buildParagraphNodes(normalized);
    input.replaceChildren(...nodes);
  }

  input.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertText', data: normalized })
  );
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function buildParagraphNodes(text: string): HTMLElement[] {
  return text.split('\n').map((line) => {
    const p = document.createElement('p');
    if (line.length === 0) {
      p.appendChild(document.createElement('br'));
    } else {
      p.textContent = line;
    }
    return p;
  });
}

function findVisibleComposer(): HTMLElement | null {
  for (const selector of LINKEDIN_SELECTORS.composerInputs) {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) continue;
    const style = window.getComputedStyle(el);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      return el;
    }
  }
  return null;
}

async function waitForEnabledSendButton(timeoutMs: number): Promise<HTMLButtonElement | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    for (const selector of LINKEDIN_SELECTORS.sendButtons) {
      const btn = document.querySelector<HTMLButtonElement>(selector);
      if (!btn) continue;
      const disabled =
        btn.disabled || btn.getAttribute('aria-disabled') === 'true';
      const rect = btn.getBoundingClientRect();
      if (!disabled && rect.width > 0 && rect.height > 0) {
        return btn;
      }
    }
    await sleep(300);
  }
  return null;
}

function isComposerEmpty(input: HTMLElement): boolean {
  return (input.textContent ?? '').trim().length === 0;
}
