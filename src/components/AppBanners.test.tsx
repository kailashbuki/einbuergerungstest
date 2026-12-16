import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n/useT';
import { markUpdateReady, resetPwaUpdateForTests } from '@/lib/pwaUpdate';
import { useAppStore } from '@/store';
import { StorageWarning, UpdatePrompt } from './AppBanners';

function renderIn(node: React.ReactNode) {
  return render(<I18nProvider initialLocale="en">{node}</I18nProvider>);
}

describe('StorageWarning', () => {
  beforeEach(() => useAppStore.setState({ persistence: 'ok' }));

  it('is absent while writes reach the disk', () => {
    renderIn(<StorageWarning />);
    expect(screen.queryByTestId('storage-warning')).toBeNull();
  });

  it('says progress cannot be saved when the database will not open', () => {
    useAppStore.setState({ persistence: 'unavailable' });
    renderIn(<StorageWarning />);
    expect(screen.getByRole('alert')).toHaveTextContent("Progress can't be saved in this browser");
  });

  it('says the latest progress was not saved after a refused write', () => {
    useAppStore.setState({ persistence: 'failed' });
    renderIn(<StorageWarning />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be saved');
  });
});

describe('UpdatePrompt', () => {
  beforeEach(() => resetPwaUpdateForTests());

  it('appears once an update is ready, on a safe screen', () => {
    renderIn(<UpdatePrompt pathname="/" />);
    expect(screen.queryByTestId('update-prompt')).toBeNull();
    act(() => markUpdateReady());
    expect(screen.getByTestId('update-prompt')).toHaveTextContent('A new version is ready.');
    expect(screen.getByRole('button', { name: 'Update now' })).toBeInTheDocument();
  });

  it('stays out of the way during a level, a drill or a mock exam', () => {
    markUpdateReady();
    for (const path of ['/level/w1-l1', '/drill/run', '/mock']) {
      const { unmount } = renderIn(<UpdatePrompt pathname={path} />);
      expect(screen.queryByTestId('update-prompt')).toBeNull();
      unmount();
    }
  });
});
