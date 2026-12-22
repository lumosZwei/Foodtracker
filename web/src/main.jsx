import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource-variable/figtree';
import './styles.css';

// Nach einem Deploy fehlt die alte Scanner-Datei auf dem Server: neu laden holt die neue Version
window.addEventListener('vite:preloadError', () => window.location.reload());

/** Fängt Abstürze ab, sonst bliebe der Bildschirm weiß */
class CrashScreen extends Component {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div className="center-screen">
        <p>Da ist etwas schiefgelaufen. Deine Einträge sind gespeichert.</p>
        <button className="primary" onClick={() => window.location.reload()}>
          Neu laden
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>
);
