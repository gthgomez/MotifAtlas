import { createRoot } from 'react-dom/client';
import App from './studio/App';
import './styles.css';
import './studio/studio.css';
import './studio/layout.css';
createRoot(document.getElementById('root')!).render(<App />);

// Keep the portable loopback server available while a studio tab is open.
if (import.meta.env.PROD && location.origin === 'http://127.0.0.1:46127') {
  setInterval(() => {
    void fetch('/', { method: 'HEAD', cache: 'no-store' }).catch(() => {});
  }, 120000);
}
