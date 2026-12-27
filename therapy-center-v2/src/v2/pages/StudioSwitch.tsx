import { Link } from 'react-router-dom';
import Icon from '../Icon';
import { useStudioAccess } from '../../hooks/useStudioAccess';
import './cards.css';

// סטודיו קסם: magic from a photo (/studio), printable cards (/studio/cards), help-wanted ads (/studio/ads).
export default function StudioSwitch({ on }: { on: 'magic' | 'cards' | 'ads' }) {
  const { base, ads } = useStudioAccess();
  return (
    <nav className="sw" aria-label="סטודיו קסם">
      <Link to={base} className={on === 'magic' ? 'is-on' : ''}><Icon name="sparkle" size={18} /> קסם מתמונה</Link>
      <Link to={`${base}/cards`} className={on === 'cards' ? 'is-on' : ''}><Icon name="image" size={18} /> כרטיסיות</Link>
      {ads && <Link to={`${base}/ads`} className={on === 'ads' ? 'is-on' : ''}><Icon name="team" size={18} /> מודעות</Link>}
    </nav>
  );
}
