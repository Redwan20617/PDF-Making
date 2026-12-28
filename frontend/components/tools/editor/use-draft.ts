"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { apply, isOwn, moved, turning, type Draft, type Item } from "@/lib/editor";
import { changeItem, commit, redo, removeSelected, selectedIn, settle, start, undo } from "@/lib/editing-state";
import type { Actions } from "./sheet-view";

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

type Options = {
  first: () => Draft;
  /** Doesn't listen to the keyboard right now. */
  busy: boolean;
  /** Something was put on the page, and is selected. */
  onPlaced: (then: "select" | "comment") => void;
  /** Something other than a text was opened. */
  onOpen: (item: Item) => void;
  onEscape: () => void;
  onFind?: () => void;
  /** The last touches to something new. */
  finish?: (item: Item, others: Item[]) => Item;
  /** Where a copy goes, and what's different about it. */
  copy?: (item: Item, others: Item[]) => Item;
};

/** Everything placed on the pages, with undo, a selection, and the keys that go with them. */
export function useDraft(options: Options) {
  const [state, setState] = useState(() => start(options.first()));
  const nextId = useRef(state.present.sheets.length + state.present.items.length + 1);
  const latest = useRef(options);
  useEffect(() => void (latest.current = options));
  const selected = selectedIn(state);

  const on = useMemo<Actions>(
    () => ({
      nextId: () => nextId.current++,
      select: (item) => setState((now) => (item && item.id === now.selected && !now.typing ? now : { ...settle(now), selected: item?.id })),
      hold(item, typing, shows) {
        setState((now) => ({ ...settle(now), pending: { item, shows }, selected: item.id, typing }));
        if (!shows) latest.current.onPlaced("select");
      },
      add(item, then) {
        setState((now) => {
          const settled = settle(now);
          const { items } = settled.present;
          return { ...commit(settled, { items: [...items, latest.current.finish?.(item, items) ?? item] }), selected: then && item.id };
        });
        if (then) latest.current.onPlaced(then);
      },
      change: (item, key) => setState((now) => changeItem(now, item, key)),
      open(item) {
        if (item.kind === "text") setState((now) => ({ ...now, selected: item.id, typing: true }));
        else latest.current.onOpen(item);
      },
      // It stays selected, so that its look can still be changed.
      stopTyping: () => setState((now) => {
        const item = selectedIn(now);
        return item?.kind === "text" && item.text.trim() ? { ...now, typing: false, key: undefined } : settle(now);
      }),
    }),
    [],
  );

  function duplicate() {
    if (!selected) return;
    const id = nextId.current++;
    setState((now) => {
      const draft = isOwn(now.pending?.item) ? changeItem(now, selected).present : now.present; // a picture of the PDF, of which there are now two
      const copy = { ...(options.copy?.(selected, draft.items) ?? moved(selected, 12, 12)), id };
      return { ...commit(now, { ...draft, items: [...draft.items, copy] }), pending: undefined, selected: id, typing: false };
    });
  }
  const remove = () => setState(removeSelected);

  const keys = useRef<(event: KeyboardEvent) => void>(undefined);
  useEffect(() => {
    keys.current = (event) => {
      const target = event.target as Element;
      if (options.busy || target.closest("dialog")) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "f" && options.onFind) {
        event.preventDefault();
        return options.onFind();
      }
      if (event.key === "Escape") {
        if (target.closest("[role=search]")) return;
        event.preventDefault();
        if (state.typing || selected) return state.typing ? on.stopTyping() : on.select();
        return options.onEscape();
      }
      if (target.closest("input, textarea, select")) return;
      if (command && (key === "z" || key === "y")) {
        event.preventDefault();
        return setState(key === "y" || event.shiftKey ? redo : undo);
      }
      if (!selected || command) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        remove();
      } else if (event.key === "Enter" && target.closest("[data-item]")) {
        event.preventDefault();
        on.open(selected);
      } else if (ARROWS[event.key] && selected.kind !== "mark" && !target.closest("button")) {
        event.preventDefault();
        const place = state.present.sheets.find(({ id }) => id === selected.sheet)!;
        const [a, b, c, d] = turning(selected.turn - place.turn, 0, 0);
        const [dx, dy] = apply([a, b, c, d, 0, 0], ARROWS[event.key]).map((step) => step * (event.shiftKey ? 10 : 1));
        on.change(moved(selected, dx, dy), `move ${selected.id}`);
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current!(event);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return { state, setState, selected, on, nextId, duplicate, remove };
}
