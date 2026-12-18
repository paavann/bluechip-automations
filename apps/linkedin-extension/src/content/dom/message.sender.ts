import { sleep } from '../../shared/timing.js';
import { LINKEDIN_SELECTORS } from './selectors.js';

export async function sendMessageInActiveThread(message: string): Promise<boolean> {
  const input = findVisibleComposer();
  if (!input) return false;

  input.click();
  input.focus();
  await sleep(400);

  // Select existing editor content without destroying LinkedIn's internal <p> node.
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(input);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  const inserted = document.execCommand('insertText', false, message);
  if (!inserted || (input.textContent ?? '').trim().length === 0) {
    const p = input.querySelector('p') ?? document.createElement('p');
    p.textContent = message;
    if (!p.isConnected) {
      input.replaceChildren(p);
    }
  }

  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: message }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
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
