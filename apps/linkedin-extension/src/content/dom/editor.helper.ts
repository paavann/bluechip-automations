import { sleep } from '../../shared/timing.js';

export function isElementVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function findVisibleElement(selectors: readonly string[], root: ParentNode = document): HTMLElement | null {
  for (const selector of selectors) {
    const matches = Array.from(root.querySelectorAll<HTMLElement>(selector));
    for (const el of matches) {
      if (isElementVisible(el)) return el;
    }
  }
  return null;
}

export function readEditorText(el: HTMLElement): string {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return el.value ?? '';
  }
  return el.innerText || el.textContent || '';
}

/**
 * Populates a LinkedIn <textarea>, <input>, or contenteditable rich-text composer
 * while triggering native/framework events so Ember/React enables the submit CTA.
 */
export async function populateEditorElement(el: HTMLElement, rawText: string): Promise<void> {
  const normalized = rawText.replace(/\r\n/g, '\n');
  el.scrollIntoView({ block: 'nearest' });
  el.click();
  el.focus();
  await sleep(250);

  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) {
      nativeSetter.call(el, normalized);
    } else {
      el.value = normalized;
    }
  } else {
    populateContentEditable(el, normalized);
  }

  dispatchEditorEvents(el, normalized);
  await sleep(300);
}

function populateContentEditable(el: HTMLElement, normalized: string): void {
  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  const isMultiline = normalized.includes('\n');
  const insertedSingle = !isMultiline && document.execCommand('insertText', false, normalized);

  if (!insertedSingle || (el.textContent ?? '').trim().length === 0) {
    el.replaceChildren(...buildParagraphNodes(normalized));
  }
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

function dispatchEditorEvents(el: HTMLElement, data: string): void {
  try {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, cancelable: true, data }));
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, cancelable: true, data }));
  } catch {
    // Some browsers disallow synthetic CompositionEvent constructors in certain contexts.
  }

  try {
    el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data }));
  } catch {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function setNativeInputValue(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  const proto =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  dispatchEditorEvents(input, value);
}
