import { useCallback, useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { StreetViewExplorer } from './components/StreetViewExplorer.tsx';
import { ThreeWorldHost } from './components/ThreeWorldHost.tsx';

type ViewMode = 'streetview' | 'earth' | 'classic';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';

export function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('streetview');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    document.body.dataset.mode = viewMode;
    document.body.dataset.state = 'playing';
  }, [viewMode]);

  const handleOpenStreetView = useCallback(() => setViewMode('streetview'), []);
  const handleOpenEarth3D = useCallback(() => setViewMode('earth'), []);
  const handleOpenClassic = useCallback(() => setViewMode('classic'), []);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0d1117]">
      {quotaExceeded && (
        <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-amber-950 underline hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="relative min-h-[200px] flex-1">
        {viewMode === 'streetview' ? (
          MAPS_API_KEY ? (
            <APIProvider
              apiKey={MAPS_API_KEY}
              language="id"
              region="ID"
              libraries={['streetView', 'maps', 'places', 'marker']}
            >
              <StreetViewExplorer
                onOpenEarth3D={handleOpenEarth3D}
                onOpenClassic={handleOpenClassic}
              />
            </APIProvider>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#0d1117] p-4 text-[#f3efe6]">
              <div className="hud-surface-strong max-w-md rounded-xl p-6 text-center">
                <h1 className="text-lg font-bold text-[#faf6ee]">
                  Konfigurasi Google Maps Diperlukan
                </h1>
                <p className="mt-2 text-xs leading-relaxed text-[#d4cdc0]">
                  Tambahkan <span className="font-mono">VITE_GOOGLE_MAPS_API_KEY</span> pada pengaturan rahasia aplikasi untuk menampilkan panorama Street View interaktif.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenEarth3D}
                    className="rounded-md bg-[#e89b4c] px-4 py-2 text-xs font-bold text-[#17110b] hover:bg-[#f0a85e]"
                  >
                    Buka Kota 3D
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenClassic}
                    className="rounded-md bg-[#1d232c] px-4 py-2 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
                  >
                    Game Lama
                  </button>
                </div>
              </div>
            </div>
          )
        ) : (
          <ThreeWorldHost
            key={viewMode}
            initialMode={viewMode}
            onOpenStreetView={handleOpenStreetView}
          />
        )}
      </div>
    </div>
  );
}

export default App;
