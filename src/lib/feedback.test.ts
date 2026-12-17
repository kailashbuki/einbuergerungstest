import { describe, expect, it, vi } from 'vitest';
import { feedbackPayload, isEmailish, sendFeedback, WEB3FORMS_KEY, WEB3FORMS_URL, type Feedback } from './feedback';

const F: Feedback = {
  subject: 'einbt.de – Question F042',
  message: '  Answer b is outdated.  ',
  replyTo: '',
  details: ['Question: F042'],
  ctx: { build: 'abc1234', uiLocale: 'en', translation: 'off', state: 'BW', userAgent: 'UA', screen: '1×1' },
};

describe('the Web3Forms submission', () => {
  it('carries the key, the subject and the message with the details and context below it', () => {
    const p = feedbackPayload(F);
    expect(p.access_key).toBe(WEB3FORMS_KEY);
    expect(p.subject).toBe('einbt.de – Question F042');
    expect(p.botcheck).toBe(false);
    const lines = String(p.message).split('\n');
    expect(lines[0]).toBe('Answer b is outdated.');
    expect(lines).toContain('Question: F042');
    expect(lines).toContain('Version: abc1234');
  });

  it('adds a reply address only when one was given', () => {
    expect('email' in feedbackPayload(F)).toBe(false);
    expect(feedbackPayload({ ...F, replyTo: ' me@example.org ' }).email).toBe('me@example.org');
  });

  it('reports success only when the service says so', async () => {
    const ok = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ success: true }), { status: 200 })));
    expect(await sendFeedback(F, ok as unknown as typeof fetch)).toBe(true);
    expect((ok.mock.calls[0] as unknown as [string])[0]).toBe(WEB3FORMS_URL);
    const refused = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ success: false }), { status: 200 })));
    expect(await sendFeedback(F, refused as unknown as typeof fetch)).toBe(false);
    const offline = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await sendFeedback(F, offline as unknown as typeof fetch)).toBe(false);
  });

  it('accepts an empty or plausible reply address and nothing else', () => {
    expect(isEmailish('')).toBe(true);
    expect(isEmailish('a@b.de')).toBe(true);
    expect(isEmailish('a@b')).toBe(false);
    expect(isEmailish('a b@c.de')).toBe(false);
  });
});
