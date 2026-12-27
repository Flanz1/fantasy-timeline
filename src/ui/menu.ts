// A menu button: the menu is a popover the button opens (the browser handles Escape, clicks outside and returning the
// focus). This adds what a menu needs on top: its place under the button, arrow keys, and closing after a choice.

export function wireMenu(button: HTMLButtonElement, menu: HTMLElement): void {
  const items = () => [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled, [hidden])")];

  menu.addEventListener("toggle", (e) => {
    const isOpen = (e as ToggleEvent).newState === "open";
    button.setAttribute("aria-expanded", String(isOpen));
    if (!isOpen) return;
    const r = button.getBoundingClientRect();
    const w = menu.offsetWidth;
    menu.style.top = `${Math.round(r.bottom + 4)}px`;
    menu.style.left = `${Math.round(Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)))}px`;
    items()[0]?.focus();
  });

  // In the capture phase: the menu closes (and the focus is back on its button) before the choice itself runs, so a
  // dialog the choice opens returns the focus to the menu button.
  menu.addEventListener(
    "click",
    (e) => {
      if ((e.target as HTMLElement).closest("button")) menu.hidePopover();
    },
    true,
  );

  menu.addEventListener("keydown", (e) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === "ArrowDown") next = (at + 1) % list.length;
    else if (e.key === "ArrowUp") next = (at - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else if (e.key === "Tab") menu.hidePopover();
    if (next < 0) return;
    e.preventDefault();
    list[next]?.focus();
  });
}
