import { describe, expect, it } from 'vitest';
import { REPORT_EMAIL, reportMailto, type ReportContext } from './problemReport';

const CTX: ReportContext = {
  build: 'abc1234',
  uiLocale: 'de',
  translation: 'ar',
  state: 'BY',
  userAgent: 'Mozilla/5.0 (iPhone)',
  screen: '390×844',
};

describe('the problem-report email', () => {
  const href = reportMailto('einbt.de: Problem melden', 'Bitte beschreibe das Problem:', CTX);
  const query = href.slice(href.indexOf('?') + 1);

  it('goes to the maintainer with the subject and the prompt first', () => {
    expect(href.startsWith(`mailto:${REPORT_EMAIL}?`)).toBe(true);
    const params = new URLSearchParams(query);
    expect(params.get('subject')).toBe('einbt.de: Problem melden');
    expect(params.get('body')?.split('\n')[0]).toBe('Bitte beschreibe das Problem:');
  });

  it('carries the context below the visitor’s text', () => {
    const body = new URLSearchParams(query).get('body') ?? '';
    for (const line of [
      'Version: abc1234',
      'Language: de, translation: ar',
      'Bundesland: BY',
      'Screen: 390×844',
      'Browser: Mozilla/5.0 (iPhone)',
    ]) {
      expect(body).toContain(line);
    }
  });

  it('encodes spaces as %20, never +, which mail apps show literally', () => {
    expect(query).not.toContain('+');
    expect(query).toContain('Problem%20melden');
  });

  it('says so when no Bundesland is chosen yet', () => {
    const body = new URLSearchParams(reportMailto('s', 'p', { ...CTX, state: null }).split('?')[1]).get('body');
    expect(body).toContain('Bundesland: –');
  });

  it('puts the details of what is reported first under the line', () => {
    const body =
      new URLSearchParams(reportMailto('s', 'p', CTX, ['Question: F042', '“Was ist …”']).split('?')[1]).get('body') ??
      '';
    const lines = body.split('\n');
    const rule = lines.indexOf('———');
    expect(lines.slice(rule + 1, rule + 3)).toEqual(['Question: F042', '“Was ist …”']);
    expect(lines[rule + 3]).toBe('Version: abc1234');
  });
});
