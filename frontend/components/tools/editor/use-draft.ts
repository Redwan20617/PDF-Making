"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { isOwn, moved, movedOn, type Draft, type Item } from "@/lib/editor";
import { changeItem, chosenIn, commit, gather, redo, removeSelected, select, selectedIn, settle, start, undo } from "@/lib/editing-state";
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
  const chosen = chosenIn(state);

  const on = useMemo<Actions>(
    () => ({
      nextId: () => nextId.current++,
      select: (item) => setState((now) => (item && item.id === now.selected && !now.typing ? now : select(now, item))),
      gather: (found, more) => setState((now) => gather(now, found, more)),
      hold(item, typing, shows) {
        setState((now) => ({ ...settle(now), pending: [{ item, shows }], selected: item.id, typing }));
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
        if (item.kind === "text") setState((now) => ({ ...select(now, item), typing: true }));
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
    if (!chosen.length) return;
    const ids = chosen.map(() => nextId.current++);
    setState((now) => {
      const draft = changeItem(now, chosen.filter(isOwn)).present; // a picture of the PDF, of which there are now two
      const copies = chosen.map((item, i) => ({ ...(options.copy?.(item, draft.items) ?? moved(item, 12, 12)), id: ids[i] }));
      return gather(commit(now, { ...draft, items: [...draft.items, ...copies] }), copies.map((item) => ({ item })), false);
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
        if (state.typing || chosen.length) return state.typing ? on.stopTyping() : on.select();
        return options.onEscape();
      }
      if (target.closest("input, textarea, select")) return;
      if (command && (key === "z" || key === "y")) {
        event.preventDefault();
        return setState(key === "y" || event.shiftKey ? redo : undo);
      }
      if (!chosen.length || command) return;
      const movable = chosen.filter(({ kind }) => kind !== "mark"); // those belong to their words
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        remove();
      } else if (event.key === "Enter" && selected && target.closest("[data-item]")) {
        event.preventDefault();
        on.open(selected);
      } else if (ARROWS[event.key] && movable.length && !target.closest("button")) {
        event.preventDefault();
        const place = state.present.sheets.find(({ id }) => id === Math.floor(chosen[0].sheet))!; // a page that was added is turned like the one before it
        const [dx, dy] = ARROWS[event.key].map((step) => step * (event.shiftKey ? 10 : 1));
        on.change(movable.map((item) => movedOn(item, place, dx, dy)), `move ${movable.map(({ id }) => id)}`);
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current!(event);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return { state, setState, selected, chosen, on, nextId, duplicate, remove };
}
