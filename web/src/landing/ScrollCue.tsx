import { useText } from '../i18n';
import { scrollToY } from '../motion';

export function toAtlas() {
  const el = document.querySelectorAll<HTMLElement>('.chapter')[1];
  if (el) scrollToY(el.offsetTop + Math.max(0, el.offsetHeight - innerHeight) / 2);
}

export function ScrollCue() {
  const t = useText();
  return <button type="button" className="scroll-cue" data-ui onClick={toAtlas}>
    <span className="cue-mouse" aria-hidden="true"><i /></span>
    <span className="cue-text"><strong>{t('Gulir untuk menjelajah', 'Scroll to explore')}</strong><small>{t('12 bab anatomi 3D', '12 chapters of 3D anatomy')}</small></span>
    <span className="cue-arrows" aria-hidden="true"><i /><i /><i /></span>
  </button>;
}
