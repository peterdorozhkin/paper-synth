"use client";

import { useRef } from "react";
import { KITS, KIT_LIST, type KitId } from "@/lib/types";

interface Props {
  kit: KitId;
  onKitChange: (kit: KitId) => void;
  className?: string;
}

export function PatchSelect({ kit, onKitChange, className }: Props) {
  const pointerSelection = useRef(false);
  return (
    <select
      className={className}
      aria-label="Sound patch"
      value={kit}
      title={KITS[kit].desc}
      onPointerDown={() => { pointerSelection.current = true; }}
      onKeyDown={() => { pointerSelection.current = false; }}
      onBlur={() => { pointerSelection.current = false; }}
      onChange={(event) => {
        // A pointer choice is finished when native change fires. Return focus
        // to the instrument so its global performance shortcuts work again.
        // Keyboard users keep focus for arrows, typeahead and Tab navigation.
        const releaseFocus = pointerSelection.current;
        pointerSelection.current = false;
        onKitChange(event.currentTarget.value as KitId);
        if (releaseFocus) event.currentTarget.blur();
      }}
    >
      {KIT_LIST.map((item) => (
        <option key={item.id} value={item.id} title={item.desc}>
          {item.letter} · {item.name}
        </option>
      ))}
    </select>
  );
}
