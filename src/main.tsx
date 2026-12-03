import { createRoot } from 'react-dom/client';
import App from './App';
import { installAnalytics } from './ui/analytics';
import './styles.css';

installAnalytics();
createRoot(document.getElementById('root')!).render(<App />);
