import React from 'react';
import { createRoot } from 'react-dom/client';
import { installWebBridgeAPI } from './utils/webBridge.js';
import { App } from './App.jsx';
import './styles/global.css';

installWebBridgeAPI();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
