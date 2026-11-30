import { useState } from 'react';

/** Editable controls also match :focus-visible on clicks; keep those from drawing a ring. */
export function useTextFieldFocus() {
  const [pointerFocus, setPointerFocus] = useState(false);

  return {
    'data-pointer-focus': pointerFocus ? true : undefined,
    onPointerDown: () => setPointerFocus(true),
    onBlur: () => setPointerFocus(false),
  };
}
