import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/i18n/useT';
import type { Feedback } from '@/lib/feedback';
import { FeedbackDialog } from './FeedbackDialog';

function open(send: (f: Feedback) => Promise<boolean>, onClose = () => undefined) {
  render(
    <I18nProvider initialLocale="en">
      <FeedbackDialog
        title="Report this question"
        subject="einbt.de – Question F042"
        prompt="What is wrong?"
        details={['Question: F042']}
        onClose={onClose}
        send={send}
      />
    </I18nProvider>,
  );
}

describe('FeedbackDialog', () => {
  it('sends the message with the details and the optional reply address, then thanks', async () => {
    const send = vi.fn(() => Promise.resolve(true));
    open(send);
    const sendButton = screen.getByTestId('feedback-send');
    expect(sendButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText('What is wrong?'), { target: { value: 'Answer b is outdated.' } });
    fireEvent.change(screen.getByLabelText('Email address for a reply (optional)'), {
      target: { value: 'me@example.org' },
    });
    fireEvent.click(sendButton);
    expect(await screen.findByTestId('feedback-sent')).toHaveTextContent('Thank you');
    const sent = (send.mock.calls[0] as unknown as [Feedback])[0];
    expect(sent.subject).toBe('einbt.de – Question F042');
    expect(sent.message).toBe('Answer b is outdated.');
    expect(sent.replyTo).toBe('me@example.org');
    expect(sent.details).toEqual(['Question: F042']);
  });

  it('will not send an empty message or a malformed reply address', () => {
    const send = vi.fn(() => Promise.resolve(true));
    open(send);
    fireEvent.change(screen.getByLabelText('What is wrong?'), { target: { value: '   ' } });
    expect(screen.getByTestId('feedback-send')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('What is wrong?'), { target: { value: 'Typo' } });
    fireEvent.change(screen.getByLabelText('Email address for a reply (optional)'), {
      target: { value: 'not-an-address' },
    });
    expect(screen.getByTestId('feedback-send')).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the message after a failure, offers email instead, and lets Send try again', async () => {
    const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    open(send);
    fireEvent.change(screen.getByLabelText('What is wrong?'), { target: { value: 'Typo in option c' } });
    fireEvent.click(screen.getByTestId('feedback-send'));
    expect(await screen.findByTestId('feedback-failed')).toHaveTextContent('could not be sent');
    expect(screen.getByLabelText('What is wrong?')).toHaveValue('Typo in option c');
    const byEmail = screen.getByRole('link', { name: 'Send by email' });
    expect(byEmail.getAttribute('href')).toMatch(/^mailto:/);
    expect(decodeURIComponent(byEmail.getAttribute('href') ?? '')).toContain('Typo in option c');
    fireEvent.click(screen.getByTestId('feedback-send'));
    await waitFor(() => expect(screen.getByTestId('feedback-sent')).toBeInTheDocument());
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    open(() => Promise.resolve(true), onClose);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
