import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ChainPassportView} from './components/ChainPassportView';
import './index.css';

// QR codes open a standalone page: no sign-in, no wallet, no demo data.
const scanned = window.location.pathname.match(/^\/passport\/(ORB-[0-9A-F]{16})\/?$/i);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {scanned ? (
      <div className="min-h-screen bg-[#0a020d] py-6 text-[#fceee8]">
        <header className="mx-auto mb-4 flex max-w-5xl items-center justify-between px-4 sm:px-6">
          <h1 className="text-base font-bold">ORBIT Product Passport</h1>
          <a href="/" className="text-xs text-pink-400">Open ORBIT</a>
        </header>
        <ChainPassportView passportId={scanned[1].toUpperCase()} />
      </div>
    ) : (
      <App />
    )}
  </StrictMode>,
);
