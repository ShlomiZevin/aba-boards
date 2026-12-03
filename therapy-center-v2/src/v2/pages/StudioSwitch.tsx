import { Link } from 'react-router-dom';
import Icon from '../Icon';
import './cards.css';

// The two halves of סטודיו קסם: magic from a photo (/studio) and printable cards (/studio/cards).
export default function StudioSwitch({ on }: { on: 'magic' | 'cards' }) {
  return (
    <nav className="sw" aria-label="סטודיו קסם">
      <Link to="/studio" className={on === 'magic' ? 'is-on' : ''}><Icon name="sparkle" size={18} /> קסם מתמונה</Link>
      <Link to="/studio/cards" className={on === 'cards' ? 'is-on' : ''}><Icon name="image" size={18} /> כרטיסיות</Link>
    </nav>
  );
}
