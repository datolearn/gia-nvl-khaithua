import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { purgeSavedPassword } from './lib/savedLogin';
import './index.css';

purgeSavedPassword();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
