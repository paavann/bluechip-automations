import { sleep } from '../../shared/timing.js';
import { findVisibleElement, populateEditorElement, readEditorText } from './editor.helper.js';
import { LINKEDIN_SELECTORS } from './selectors.js';

export async function sendMessageInActiveThread(message: string): Promise<boolean> {
  // Scope strictly to the main Messaging thread pane so open bottom-right overlay chat bubbles
  // cannot accidentally intercept composers or Send buttons.
  const activePaneRoot: ParentNode =
    document.querySelector('.msg-thread') ?? document.querySelector('main') ?? document;
  const input = findVisibleElement(LINKEDIN_SELECTORS.composerInputs, activePaneRoot);
  if (!input) return false;

  await populateEditorElement(input, message);
  await sleep(600);

  const formScope: ParentNode =
    input.closest('form, .msg-form, .msg-thread') ?? activePaneRoot;
  const sendBtn = await waitForEnabledSendButton(5000, formScope);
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

async function waitForEnabledSendButton(
  timeoutMs: number,
  root: ParentNode
): Promise<HTMLButtonElement | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    for (const selector of LINKEDIN_SELECTORS.sendButtons) {
      const btn = root.querySelector<HTMLButtonElement>(selector);
      if (!btn) continue;
      const disabled = btn.disabled || btn.getAttribute('aria-disabled') === 'true';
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
  return readEditorText(input).trim().length === 0;
}
