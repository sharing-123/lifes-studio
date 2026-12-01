import { describe, expect, it } from 'vitest';
import { advise, NO_CLINIC } from './advice';

const en = (_: string, text: string) => text;

describe('next-step rules', () => {
  it('escalates referral timing with NT-proBNP', () => {
    expect(advise('reduced', 30, { symptoms: 'yes', ntprobnp: '2500' }, en).steps[0]).toContain('2 weeks');
    expect(advise('reduced', 30, { symptoms: 'yes', ntprobnp: '600' }, en).steps[0]).toContain('6 weeks');
  });
  it('never rules out heart failure on preserved EF with symptoms or raised peptide', () => {
    expect(advise('preserved', 62, { symptoms: 'yes', ntprobnp: '' }, en).headline).toContain('not excluded');
    expect(advise('preserved', 62, { symptoms: 'no', ntprobnp: '300' }, en).headline).toContain('not excluded');
    expect(advise('preserved', 62, { symptoms: 'no', ntprobnp: '60' }, en).headline).toContain('< 125');
  });
  it('flags estimates near a cut-off and ignores unreadable peptide values', () => {
    expect(advise('mildly_reduced', 48, NO_CLINIC, en).steps.join(' ')).toContain('close to a decision cut-off');
    expect(advise('preserved', 70, { symptoms: 'no', ntprobnp: 'abc' }, en).headline).toContain('No reduced-EF signal');
  });
});
