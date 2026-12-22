type Child = Node | string | null;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = v as string;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c !== null) e.append(c);
  return e;
}
/** Writes text only when it changed; the HUD calls this every frame. */
export function text(e: HTMLElement, s: string) { if (e.textContent !== s) e.textContent = s; }
export function cls(e: HTMLElement, c: string, on: boolean) { if (e.classList.contains(c) !== on) e.classList.toggle(c, on); }
export function show(e: HTMLElement, on: boolean) { if (e.hidden === on) e.hidden = !on; }
