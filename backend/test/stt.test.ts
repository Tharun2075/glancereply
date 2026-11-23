import { describe, expect, it } from 'vitest';
import { stripAnnotations } from '../src/stt.js';

const tidy = (s: string) => stripAnnotations(s).replace(/\s+/g, ' ').trim();

describe('stt stripAnnotations', () => {
  it('drops whisper sound tags in [], () and **', () => {
    expect(tidy('[BLANK_AUDIO]')).toBe('');
    expect(tidy('(wind blowing) Send the invoice [MUSIC] today *coughs*')).toBe('Send the invoice today');
    expect(tidy(' [ Silence ] ok ')).toBe('ok');
  });

  it('keeps plain speech, numbers and punctuation', () => {
    expect(tidy("Running late, see you at 7:30. Can't wait!")).toBe("Running late, see you at 7:30. Can't wait!");
  });

  it('leaves an unclosed bracket alone rather than eating the rest', () => {
    expect(tidy('call me (later today')).toBe('call me (later today');
  });
});
