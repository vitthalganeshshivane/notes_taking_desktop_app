import React from 'react';
import { createRoot } from 'react-dom/client';
import { installTauriBridgeAPI } from './utils/tauriBridge.js';
import { installBrowserFallbackAPI } from './utils/browserFallbackAPI.js';
import { App } from './App.jsx';
import './styles/global.css';

if (!installTauriBridgeAPI()) {
  installBrowserFallbackAPI();
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
