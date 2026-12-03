import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { Toast, ToastAnchor } from './Toast';

afterEach(cleanup);

describe('Toast', () => {
  test('test_10a_toast_announces_one_confirmation', async () => {
    render(<Toast open>대본을 저장했어요</Toast>);

    const toast = screen.getByRole('status');
    expect(toast.textContent).toBe('대본을 저장했어요');
    expect(toast.getAttribute('aria-live')).toBe('polite');
    expect(toast.getAttribute('data-state')).toBe('closed');
    await waitFor(() => expect(toast.getAttribute('data-state')).toBe('open'));
  });

  test('test_10a_toast_is_absent_while_closed', () => {
    render(<Toast open={false}>대본을 저장했어요</Toast>);

    expect(screen.queryByRole('status')).toBeNull();
  });

  test('test_10a_toast_under_its_anchor_hangs_below_it_or_sits_above_the_marked_element', async () => {
    const anchor = document.createElement('div');
    const above = document.createElement('div');
    above.setAttribute('data-toast-above', '');
    anchor.append(above);
    document.body.append(anchor);
    const rect = (top: number, bottom: number) => ({ left: 100, width: 400, top, bottom }) as DOMRect;
    const place = (anchorRect: DOMRect, aboveRect: DOMRect) => {
      vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(anchorRect);
      vi.spyOn(above, 'getBoundingClientRect').mockReturnValue(aboveRect);
      return render(
        <ToastAnchor.Provider value={anchor}>
          <Toast open placement="under">저장했어요</Toast>
        </ToastAnchor.Provider>,
      );
    };

    const roomy = place(rect(100, 300), rect(240, 290));
    await waitFor(() => expect(screen.getByRole('status').style.top).toBe('calc(300px + var(--space-8))'));
    roomy.unmount();

    const full = place(rect(0, window.innerHeight + 32), rect(window.innerHeight - 80, window.innerHeight - 24));
    await waitFor(() => expect(screen.getByRole('status').style.bottom).toBe('calc(80px + var(--space-8))'));
    expect(screen.getByRole('status').style.top).toBe('');
    full.unmount();
    anchor.remove();
  });
});
