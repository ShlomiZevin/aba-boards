import { Link } from 'react-router-dom';
import Icon from '../Icon';
import './cards.css';

// סטודיו קסם: magic from a photo (/studio), printable cards (/studio/cards), help-wanted ads (/studio/ads).
export default function StudioSwitch({ on }: { on: 'magic' | 'cards' | 'ads' }) {
  return (
    <nav className="sw" aria-label="סטודיו קסם">
      <Link to="/studio" className={on === 'magic' ? 'is-on' : ''}><Icon name="sparkle" size={18} /> קסם מתמונה</Link>
      <Link to="/studio/cards" className={on === 'cards' ? 'is-on' : ''}><Icon name="image" size={18} /> כרטיסיות</Link>
      <Link to="/studio/ads" className={on === 'ads' ? 'is-on' : ''}><Icon name="team" size={18} /> מודעות</Link>
    </nav>
  );
}
