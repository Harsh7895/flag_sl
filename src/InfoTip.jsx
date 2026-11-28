import { FLAG_INFO } from './flagInfo.js';

/** (i) icon that explains a Flagsmith flag on hover or focus. */
export default function InfoTip({ flag, align = 'left' }) {
  const info = FLAG_INFO[flag];
  if (!info) return null;
  return (
    <span className={'info ' + align} tabIndex={0} aria-label={`About ${flag}`}>
      i
      <span className="info-pop" role="tooltip">
        <b>{flag}</b>
        <em>{info.kind}</em>
        <span><strong>What:</strong> {info.what}</span>
        <span><strong>Why:</strong> {info.why}</span>
      </span>
    </span>
  );
}
