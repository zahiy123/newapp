import { createRoot } from 'react-dom/client';
import '../src/index.css';
import AmputeeRefereeScreen from '../src/components/game/AmputeeRefereeScreen';
createRoot(document.getElementById('root')).render(<div style={{ maxWidth: 900, margin: '0 auto', padding: 12 }}><AmputeeRefereeScreen isHe onExit={() => {}} /></div>);
