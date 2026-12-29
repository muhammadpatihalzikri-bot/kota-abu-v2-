import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  type MapMouseEvent,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Box,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Columns2,
  Compass,
  Eye,
  Globe,
  Map as MapIcon,
  Minimize2,
  Navigation,
  Search,
  Waves,
  X,
} from 'lucide-react';
import {
  triggerQuotaBannerIfNeeded,
  useAutocompleteSuggestions,
} from '../hooks/useAutocompleteSuggestions.ts';
import { CITY_PRESETS, formatCoord } from '../world/geo.ts';
import { createCoordMapType } from '../world/coordMapType.ts';
import {
  LAYOUT_OPTIONS,
  MAP_TYPE_OPTIONS,
  type MapTypeOption,
  type MapsLayout,
  buildLocationLabel,
  getCityZoomLevel,
  normalizeHeading,
  shouldShowSelectedPin,
  shouldShowStreetViewControl,
} from '../world/mapsUtils.ts';

const MAPS_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];
const PRIMARY_MAP_ID = 'primary-google-map';

// Pantai Kuta starting coordinate seed for live StreetViewService lookup
const KUTA_BEACH_SEED = { lat: -8.7185, lng: 115.1686 };

interface PanoTelemetry {
  lat: number;
  lng: number;
  heading: number;
  pitch: number;
  description: string;
  copyright: string;
}

interface SelectedPinState {
  lat: number;
  lng: number;
  label: string;
  svStatus: 'checking' | 'available' | 'unavailable';
  panoId: string | null;
  svDescription: string;
}

export interface StreetViewExplorerProps {
  onOpenEarth3D: () => void;
  onOpenClassic: () => void;
}

interface PrimaryMapBridgeProps {
  panorama: google.maps.StreetViewPanorama | null;
  layout: MapsLayout;
  mapType: MapTypeOption;
  mapRef: React.MutableRefObject<google.maps.Map | null>;
}

function PrimaryMapBridge({
  panorama,
  layout,
  mapType,
  mapRef,
}: PrimaryMapBridgeProps) {
  const map = useMap(PRIMARY_MAP_ID);
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    mapRef.current = map;
    return () => {
      if (mapRef.current === map) {
        mapRef.current = null;
      }
    };
  }, [map, mapRef]);

  useEffect(() => {
    if (!map || !panorama) return;
    map.setStreetView(panorama);
  }, [map, panorama]);

  // Register Google's custom CoordMapType ('coordinate') before selecting it
  useEffect(() => {
    if (!map || !mapsLib) return;
    if (!map.mapTypes.get('coordinate')) {
      map.mapTypes.set(
        'coordinate',
        createCoordMapType(new google.maps.Size(256, 256)),
      );
    }
    map.setMapTypeId(mapType);
  }, [map, mapsLib, mapType]);

  // Keep native Google controls unobstructed and mirror CoordMapType's Pegman rule
  useEffect(() => {
    if (!map || !mapsLib) return;
    map.setOptions({
      zoomControl: layout !== 'streetview',
      zoomControlOptions: {
        position: google.maps.ControlPosition.RIGHT_CENTER,
      },
      streetViewControl: shouldShowStreetViewControl(mapType),
      streetViewControlOptions: {
        position: google.maps.ControlPosition.RIGHT_BOTTOM,
      },
      scaleControl: layout !== 'streetview',
      mapTypeControl: false,
      fullscreenControl: false,
      rotateControl: false,
    });
  }, [map, mapsLib, layout, mapType]);

  // Trigger map resize after container flex/size transitions
  useEffect(() => {
    if (!map) return;
    const raf = window.requestAnimationFrame(() => {
      google.maps.event.trigger(map, 'resize');
    });
    const timer = window.setTimeout(() => {
      google.maps.event.trigger(map, 'resize');
    }, 180);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [map, layout]);

  return null;
}

export function StreetViewExplorer({
  onOpenEarth3D,
  onOpenClassic,
}: StreetViewExplorerProps) {
  const loadingStatus = useApiLoadingStatus();
  const streetViewLib = useMapsLibrary('streetView');
  const mapsLib = useMapsLibrary('maps');

  const mapRef = useRef<google.maps.Map | null>(null);
  const panoContainerRef = useRef<HTMLDivElement | null>(null);
  const panoRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const svServiceRef = useRef<google.maps.StreetViewService | null>(null);
  const lookupSeqRef = useRef(0);
  const pinLookupSeqRef = useRef(0);
  const statusTimerRef = useRef<number | null>(null);
  const layoutRef = useRef<MapsLayout>('map');
  const hasLoadedInitialPanoRef = useRef(false);

  const [panoInstance, setPanoInstance] = useState<google.maps.StreetViewPanorama | null>(null);
  const [layout, setLayout] = useState<MapsLayout>('map');
  const [mapType, setMapType] = useState<MapTypeOption>('roadmap');
  const [activeCityIdx, setActiveCityIdx] = useState(0);
  const [position, setPosition] = useState<{ lat: number; lng: number }>({
    lat: CITY_PRESETS[0].lat,
    lng: CITY_PRESETS[0].lon,
  });
  const [telemetry, setTelemetry] = useState<PanoTelemetry>({
    lat: CITY_PRESETS[0].lat,
    lng: CITY_PRESETS[0].lon,
    heading: 0,
    pitch: 0,
    description: '',
    copyright: '',
  });
  const [selectedPin, setSelectedPin] = useState<SelectedPinState | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [isSearchingPano, setIsSearchingPano] = useState(false);
  const [miniMapOpen, setMiniMapOpen] = useState(true);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [svSearchOpen, setSvSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownVisible, setDropdownVisible] = useState(false);

  useEffect(() => {
    layoutRef.current = layout;
    document.body.dataset.mapsLayout = layout;
  }, [layout]);

  const {
    suggestions,
    isLoading: isAutocompleteLoading,
    error: autocompleteError,
    resetSession,
  } = useAutocompleteSuggestions(searchQuery, position);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage('');
      statusTimerRef.current = null;
    }, 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const panMapTo = useCallback((target: { lat: number; lng: number }, zoom?: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.panTo(target);
    if (typeof zoom === 'number') {
      map.setZoom(zoom);
    }
  }, []);

  const queryPanoramaMetadata = useCallback(
    async (
      target: { lat: number; lng: number },
      primaryRadius = 250,
    ): Promise<google.maps.StreetViewResponse> => {
      const sv = svServiceRef.current;
      if (!sv || !streetViewLib) {
        throw new Error('StreetViewService unavailable');
      }
      try {
        return await sv.getPanorama({
          location: target,
          radius: primaryRadius,
          preference: streetViewLib.StreetViewPreference.NEAREST,
          source: streetViewLib.StreetViewSource.OUTDOOR,
        });
      } catch (err) {
        if (triggerQuotaBannerIfNeeded(err)) {
          throw err;
        }
        return sv.getPanorama({
          location: target,
          radius: Math.max(primaryRadius * 4, 1000),
          preference: streetViewLib.StreetViewPreference.NEAREST,
          source: streetViewLib.StreetViewSource.DEFAULT,
        });
      }
    },
    [streetViewLib],
  );

  const loadNearestPanorama = useCallback(
    async (
      target: { lat: number; lng: number },
      opts?: {
        radius?: number;
        heading?: number;
        label?: string;
        panoId?: string;
        panMap?: boolean;
        zoom?: number;
      },
    ) => {
      const sv = svServiceRef.current;
      const pano = panoRef.current;
      if (!sv || !pano || !streetViewLib) return;

      const seq = ++lookupSeqRef.current;
      setIsSearchingPano(true);

      try {
        const res = opts?.panoId
          ? await sv.getPanorama({ pano: opts.panoId })
          : await queryPanoramaMetadata(target, opts?.radius ?? 250);

        if (seq !== lookupSeqRef.current) return;
        const loc = res.data?.location;
        if (!loc?.pano) {
          showToast('Panorama Street View tidak ditemukan di titik ini.');
          return;
        }

        hasLoadedInitialPanoRef.current = true;
        pano.setPano(loc.pano);
        pano.setPov({
          heading: opts?.heading ?? pano.getPov().heading ?? 0,
          pitch: 0,
        });
        pano.setVisible(true);

        const latLng = loc.latLng;
        const nextLat = latLng ? latLng.lat() : target.lat;
        const nextLng = latLng ? latLng.lng() : target.lng;
        setPosition({ lat: nextLat, lng: nextLng });
        setTelemetry((prev) => ({
          ...prev,
          lat: nextLat,
          lng: nextLng,
          description: loc.description || '',
          copyright: res.data?.copyright || prev.copyright,
        }));
        if (opts?.panMap !== false) {
          panMapTo({ lat: nextLat, lng: nextLng }, opts?.zoom);
        }
        if (opts?.label) {
          showToast(opts.label);
        }
      } catch (err) {
        if (seq !== lookupSeqRef.current) return;
        if (triggerQuotaBannerIfNeeded(err)) {
          showToast('Kuota Google Maps tercapai. Periksa pemberitahuan di atas.');
        } else {
          showToast('Tidak ada data Street View di sekitar lokasi tersebut.');
        }
      } finally {
        if (seq === lookupSeqRef.current) {
          setIsSearchingPano(false);
        }
      }
    },
    [streetViewLib, queryPanoramaMetadata, panMapTo, showToast],
  );

  // Initialize a single StreetViewPanorama instance linked to the primary map
  useEffect(() => {
    if (!streetViewLib || !mapsLib || !panoContainerRef.current || panoRef.current) return;

    const { StreetViewPanorama, StreetViewService } = streetViewLib;
    const sv = new StreetViewService();
    svServiceRef.current = sv;

    const pano = new StreetViewPanorama(panoContainerRef.current, {
      visible: false,
      pov: { heading: 0, pitch: 0 },
      addressControl: false,
      linksControl: true,
      panControl: false,
      zoomControl: true,
      zoomControlOptions: {
        position: google.maps.ControlPosition.RIGHT_CENTER,
      },
      fullscreenControl: false,
      enableCloseButton: false,
      motionTracking: false,
      motionTrackingControl: true,
      motionTrackingControlOptions: {
        position: google.maps.ControlPosition.RIGHT_CENTER,
      },
    });

    panoRef.current = pano;
    setPanoInstance(pano);

    const listeners: google.maps.MapsEventListener[] = [
      pano.addListener('visible_changed', () => {
        if (pano.getVisible() && layoutRef.current === 'map') {
          hasLoadedInitialPanoRef.current = true;
          const nextLayout: MapsLayout = window.innerWidth >= 768 ? 'split' : 'streetview';
          setLayout(nextLayout);
          setSelectedPin(null);
        }
      }),
      pano.addListener('position_changed', () => {
        const pos = pano.getPosition();
        if (!pos) return;
        const lat = pos.lat();
        const lng = pos.lng();
        setPosition({ lat, lng });
        setTelemetry((prev) => ({ ...prev, lat, lng }));
      }),
      pano.addListener('pov_changed', () => {
        const pov = pano.getPov();
        if (!pov) return;
        const heading = normalizeHeading(pov.heading ?? 0);
        setTelemetry((prev) => ({
          ...prev,
          heading,
          pitch: pov.pitch ?? 0,
        }));
      }),
      pano.addListener('pano_changed', () => {
        const panoId = pano.getPano();
        if (!panoId) return;
        sv.getPanorama({ pano: panoId })
          .then(({ data }) => {
            if (!data?.location) return;
            setTelemetry((prev) => ({
              ...prev,
              description: data.location?.description || prev.description,
              copyright: data.copyright || prev.copyright,
            }));
          })
          .catch((err) => {
            triggerQuotaBannerIfNeeded(err);
          });
      }),
    ];

    return () => {
      listeners.forEach((l) => l.remove());
      panoRef.current = null;
      svServiceRef.current = null;
      setPanoInstance(null);
    };
  }, [streetViewLib, mapsLib]);

  // Synchronize panorama visibility & resize whenever layout changes
  useEffect(() => {
    const pano = panoRef.current;
    const map = mapRef.current;

    if (layout === 'map') {
      if (pano && pano.getVisible()) {
        pano.setVisible(false);
      }
      setSvSearchOpen(false);
    } else if (pano) {
      if (!hasLoadedInitialPanoRef.current) {
        void loadNearestPanorama(position, { radius: 600, heading: 15, panMap: true });
      } else {
        pano.setVisible(true);
      }
      const raf = window.requestAnimationFrame(() => {
        google.maps.event.trigger(pano, 'resize');
        if (map) google.maps.event.trigger(map, 'resize');
      });
      const timer = window.setTimeout(() => {
        google.maps.event.trigger(pano, 'resize');
        if (map) google.maps.event.trigger(map, 'resize');
      }, 220);
      return () => {
        window.cancelAnimationFrame(raf);
        window.clearTimeout(timer);
      };
    }
  }, [layout, loadNearestPanorama, position.lat, position.lng]);

  // Keyboard shortcut: H to toggle bottom dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const inspectPinAtLocation = useCallback(
    async (target: { lat: number; lng: number }, initialLabel?: string) => {
      const seq = ++pinLookupSeqRef.current;
      setPosition(target);
      setSelectedPin({
        lat: target.lat,
        lng: target.lng,
        label: initialLabel || 'Lokasi dipilih',
        svStatus: 'checking',
        panoId: null,
        svDescription: '',
      });

      if (!svServiceRef.current || !streetViewLib) return;

      try {
        const res = await queryPanoramaMetadata(target, 250);
        if (seq !== pinLookupSeqRef.current) return;
        const loc = res.data?.location;
        if (loc?.pano) {
          setSelectedPin((prev) =>
            prev
              ? {
                  ...prev,
                  label: initialLabel || loc.description || 'Lokasi dipilih',
                  svStatus: 'available',
                  panoId: loc.pano,
                  svDescription: loc.description || '',
                }
              : null,
          );
        } else {
          setSelectedPin((prev) =>
            prev ? { ...prev, svStatus: 'unavailable', panoId: null } : null,
          );
        }
      } catch (err) {
        if (seq !== pinLookupSeqRef.current) return;
        triggerQuotaBannerIfNeeded(err);
        setSelectedPin((prev) =>
          prev ? { ...prev, svStatus: 'unavailable', panoId: null } : null,
        );
      }
    },
    [streetViewLib, queryPanoramaMetadata],
  );

  const handleSelectLayout = useCallback((next: MapsLayout) => {
    setLayout(next);
    if (next !== 'map') {
      setMiniMapOpen(true);
    }
  }, []);

  const handleSelectCity = useCallback(
    (idx: number) => {
      const clampedIdx = ((idx % CITY_PRESETS.length) + CITY_PRESETS.length) % CITY_PRESETS.length;
      const city = CITY_PRESETS[clampedIdx];
      const target = { lat: city.lat, lng: city.lon };
      const zoom = getCityZoomLevel(city.id);
      setActiveCityIdx(clampedIdx);
      setPosition(target);
      panMapTo(target, zoom);

      if (layoutRef.current === 'map') {
        setSelectedPin(null);
        hasLoadedInitialPanoRef.current = false;
        showToast(city.name);
      } else {
        void loadNearestPanorama(target, {
          radius: 800,
          label: `Berpindah ke ${city.name}`,
          zoom: 16,
        });
      }
    },
    [loadNearestPanorama, panMapTo, showToast],
  );

  const handleNextCity = useCallback(() => {
    handleSelectCity(activeCityIdx + 1);
  }, [activeCityIdx, handleSelectCity]);

  const handleGoToKutaBeach = useCallback(() => {
    setActiveCityIdx(0);
    setPosition(KUTA_BEACH_SEED);
    if (layoutRef.current === 'map') {
      panMapTo(KUTA_BEACH_SEED, 16);
      void inspectPinAtLocation(KUTA_BEACH_SEED, 'Pantai Kuta');
    } else {
      void loadNearestPanorama(KUTA_BEACH_SEED, {
        radius: 400,
        heading: 260,
        label: 'Menuju area Pantai Kuta',
        zoom: 16,
      });
    }
  }, [inspectPinAtLocation, loadNearestPanorama, panMapTo]);

  const handleRecenterCity = useCallback(() => {
    const city = CITY_PRESETS[activeCityIdx];
    const target = { lat: city.lat, lng: city.lon };
    if (layoutRef.current === 'streetview') {
      const pano = panoRef.current;
      if (pano) pano.setPov({ heading: 0, pitch: 0 });
    } else {
      panMapTo(target, getCityZoomLevel(city.id));
      showToast(`Fokus ke ${city.name}`);
    }
  }, [activeCityIdx, panMapTo, showToast]);

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail?.latLng;
      if (!latLng) return;

      if (layoutRef.current === 'map') {
        void inspectPinAtLocation(latLng);
      } else {
        void loadNearestPanorama(latLng, { radius: 180, panMap: true });
      }
    },
    [inspectPinAtLocation, loadNearestPanorama],
  );

  const handleOpenSelectedPinStreetView = useCallback(
    (targetLayout: 'split' | 'streetview') => {
      if (!selectedPin) return;
      const target = { lat: selectedPin.lat, lng: selectedPin.lng };
      const panoId = selectedPin.panoId ?? undefined;
      setLayout(targetLayout);
      setMiniMapOpen(true);
      void loadNearestPanorama(target, {
        panoId,
        radius: 300,
        panMap: true,
        zoom: 17,
      });
    },
    [selectedPin, loadNearestPanorama],
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      const prediction = suggestion.placePrediction;
      if (!prediction) return;

      const label = prediction.text?.toString() || 'Lokasi pilihan';
      setDropdownVisible(false);
      setSearchQuery('');
      setSvSearchOpen(false);

      try {
        const place = prediction.toPlace();
        await place.fetchFields({
          fields: ['location', 'displayName', 'formattedAddress'],
        });
        resetSession();

        const loc = place.location;
        if (!loc) {
          showToast('Koordinat lokasi tidak tersedia.');
          return;
        }
        const lat = loc.lat();
        const lng = loc.lng();
        const display = place.displayName || place.formattedAddress || label;
        const target = { lat, lng };
        setPosition(target);

        if (layoutRef.current === 'map') {
          panMapTo(target, 16);
          void inspectPinAtLocation(target, display);
        } else {
          void loadNearestPanorama(target, {
            radius: 500,
            label: display,
            zoom: 16,
          });
        }
      } catch (err) {
        resetSession();
        if (triggerQuotaBannerIfNeeded(err)) {
          showToast('Kuota Google Maps tercapai.');
        } else {
          showToast('Gagal memuat detail lokasi.');
        }
      }
    },
    [inspectPinAtLocation, loadNearestPanorama, panMapTo, resetSession, showToast],
  );

  const isAuthFailed =
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE;
  const isReady = Boolean(streetViewLib && mapsLib);
  const showPin = shouldShowSelectedPin(layout, Boolean(selectedPin));

  const renderSearchInput = (compact: boolean) => (
    <div className={compact ? 'w-full' : 'w-full sm:w-[18.5rem] lg:w-[22rem]'}>
      <div className="hud-surface-strong flex items-center gap-2 rounded-lg border border-[#f3efe6]/16 px-3 py-2 shadow-[0_8px_24px_rgba(4,6,10,0.42)]">
        <Search className="h-4 w-4 shrink-0 text-[#e89b4c]" />
        <input
          type="text"
          aria-label="Cari jalan, tempat, atau kota"
          autoFocus={compact}
          value={searchQuery}
          onFocus={() => setDropdownVisible(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setDropdownVisible(true);
          }}
          placeholder="Cari jalan, tempat, atau kota..."
          className="w-full touch-auto select-text bg-transparent text-xs font-medium text-[#faf6ee] placeholder-[#a8a093] focus:outline-none sm:text-[13px]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setDropdownVisible(false);
            }}
            aria-label="Hapus teks pencarian"
            className="text-[#c8c0b2] hover:text-[#faf6ee]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        {compact && (
          <button
            type="button"
            onClick={() => {
              setSvSearchOpen(false);
              setDropdownVisible(false);
            }}
            aria-label="Tutup pencarian"
            className="text-[#c8c0b2] hover:text-[#faf6ee]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {dropdownVisible && searchQuery.trim().length >= 2 && (
        <div className="mt-1.5 max-h-60 touch-auto overflow-y-auto rounded-lg border border-[#f3efe6]/14 bg-[#12161d]/96 shadow-[0_12px_30px_rgba(4,6,10,0.58)] backdrop-blur-md">
          {isAutocompleteLoading && (
            <div className="px-3.5 py-2.5 text-xs text-[#b8b0a2]">Mencari lokasi...</div>
          )}
          {!isAutocompleteLoading && autocompleteError && (
            <div className="px-3.5 py-2.5 text-xs text-[#f0a85e]">
              Pencarian sementara tidak tersedia.
            </div>
          )}
          {!isAutocompleteLoading && !autocompleteError && suggestions.length === 0 && (
            <div className="px-3.5 py-2.5 text-xs text-[#b8b0a2]">
              Tidak ada hasil ditemukan.
            </div>
          )}
          {suggestions.map((s, idx) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            const mainText = pred.mainText?.toString() || pred.text?.toString() || '';
            const secondaryText = pred.secondaryText?.toString() || '';
            return (
              <button
                key={pred.placeId || idx}
                type="button"
                onClick={() => void handleSelectSuggestion(s)}
                className="flex w-full flex-col border-b border-[#f3efe6]/8 px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-[#1f2632]"
              >
                <span className="truncate text-xs font-semibold text-[#faf6ee]">
                  {mainText}
                </span>
                {secondaryText && (
                  <span className="truncate text-[11px] text-[#b8b0a2]">
                    {secondaryText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const mapWrapperClass =
    layout === 'map'
      ? 'relative h-full w-full min-h-[200px] min-w-[200px]'
      : layout === 'split'
        ? 'relative h-[46%] w-full min-h-[180px] border-b border-[#f3efe6]/20 md:h-full md:w-1/2 md:border-b-0 md:border-r'
        : miniMapOpen
          ? 'absolute right-4 top-16 z-20 h-36 w-48 overflow-hidden rounded-lg border border-[#f3efe6]/25 bg-[#0d141c] shadow-[0_10px_28px_rgba(4,6,10,0.58)] sm:right-5 sm:h-44 sm:w-64'
          : 'hidden';

  const panoWrapperClass =
    layout === 'map'
      ? 'hidden'
      : layout === 'split'
        ? 'relative h-[54%] w-full min-h-[200px] md:h-full md:w-1/2'
        : 'absolute inset-0 h-full w-full min-h-[200px] min-w-[200px]';

  const activeCityName = CITY_PRESETS[activeCityIdx].name;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0d1117] text-[#f3efe6]">
      {/* Primary Interactive Surface: Full Map, 50/50 Split, or Full Street View */}
      <div className={layout === 'split' ? 'flex h-full w-full flex-col md:flex-row' : 'relative h-full w-full'}>
        {/* Single shared Google Map instance across all layouts */}
        <div
          data-testid="full-google-map"
          aria-label="Peta Interaktif Google Maps"
          className={mapWrapperClass}
        >
          {isReady && (
            <GoogleMap
              id={PRIMARY_MAP_ID}
              mapId="DEMO_MAP_ID"
              defaultCenter={position}
              defaultZoom={getCityZoomLevel(CITY_PRESETS[0].id)}
              gestureHandling="greedy"
              clickableIcons
              disableDefaultUI
              zoomControl={layout !== 'streetview'}
              streetViewControl={shouldShowStreetViewControl(mapType)}
              scaleControl={layout !== 'streetview'}
              onClick={handleMapClick}
              internalUsageAttributionIds={MAPS_ATTRIBUTION_IDS}
              className="h-full w-full"
            >
              <PrimaryMapBridge
                panorama={panoInstance}
                layout={layout}
                mapType={mapType}
                mapRef={mapRef}
              />
              {showPin && selectedPin && (
                <AdvancedMarker position={{ lat: selectedPin.lat, lng: selectedPin.lng }}>
                  <Pin
                    background="#e89b4c"
                    borderColor="#17110b"
                    glyphColor="#17110b"
                  />
                </AdvancedMarker>
              )}
            </GoogleMap>
          )}

          {/* Map Overlay Bar inside the Map pane so layer controls always stay over the map in split view */}
          {layout !== 'streetview' && (
            <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex flex-col gap-2 sm:left-4 sm:right-4 sm:top-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="pointer-events-auto w-full sm:w-auto">
                {renderSearchInput(false)}
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5 self-start sm:self-auto">
                <div
                  role="group"
                  aria-label="Lapisan peta"
                  className="hud-surface flex shrink-0 items-center rounded-lg p-1"
                >
                  {MAP_TYPE_OPTIONS.map((opt) => {
                    const active = mapType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        tabIndex={-1}
                        aria-pressed={active}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setMapType(opt.id);
                        }}
                        className={`h-7 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#e89b4c] text-[#17110b]'
                            : 'text-[#e2dbd0] hover:bg-[#232a35] hover:text-[#faf6ee]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    handleRecenterCity();
                  }}
                  aria-label={`Fokus ke ${activeCityName}`}
                  title={`Fokus ke ${activeCityName}`}
                  className="hud-surface flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#f3efe6] transition-colors hover:bg-[#232a35]"
                >
                  <Navigation className="h-4 w-4 text-[#e89b4c]" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Single shared Google Street View Panorama instance */}
        <div className={panoWrapperClass}>
          <div
            ref={panoContainerRef}
            data-testid="streetview-panorama"
            aria-label="Panorama Interaktif Street View"
            className="h-full w-full min-h-[200px] min-w-[200px]"
          />

          {/* Full-width smooth top scrim & live road telemetry overlay on Street View */}
          {layout !== 'map' && (
            <>
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-[#080c12]/62 via-[#080c12]/22 to-transparent" />
              <div className="hud-safe-top pointer-events-none absolute left-4 z-10 max-w-[66vw] sm:left-5 sm:max-w-md">
                <div className="hud-text-shadow truncate text-base font-bold leading-tight text-[#faf6ee] sm:text-xl">
                  {buildLocationLabel(telemetry.description, activeCityName)}
                </div>
                <div className="hud-text-shadow mt-0.5 font-mono text-[11px] tabular-nums text-[#f3ede2]/92 sm:text-xs">
                  <span>
                    {formatCoord(telemetry.lat, 'U', 'S')} {formatCoord(telemetry.lng, 'T', 'B')}
                  </span>
                  <span className="mx-1.5 text-[#e89b4c]">·</span>
                  <span>{Math.round(telemetry.heading)}°</span>
                  {isSearchingPano && (
                    <>
                      <span className="mx-1.5 text-[#e89b4c]">·</span>
                      <span>Mencari jalan...</span>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Loading State */}
      {!isReady && !isAuthFailed && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#0d1117]/88">
          <div className="hud-surface flex items-center gap-3 rounded-lg px-5 py-3 text-sm font-semibold text-[#faf6ee]">
            <Compass className="h-4 w-4 animate-spin text-[#e89b4c]" />
            <span>Memuat Google Maps...</span>
          </div>
        </div>
      )}

      {/* Auth / Load Error Fallback */}
      {isAuthFailed && (
        <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-[#090c11]/92 p-4">
          <div className="hud-surface-strong max-w-md rounded-xl p-6 text-center">
            <h2 className="text-lg font-bold text-[#faf6ee]">
              Google Maps Belum Dapat Dimuat
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#d4cdc0]">
              Pastikan koneksi internet aktif dan API key Google Maps sudah tersedia serta diaktifkan untuk Maps JavaScript API. Anda tetap dapat membuka Kota 3D prosedural.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={onOpenEarth3D}
                className="rounded-md bg-[#e89b4c] px-4 py-2 text-xs font-bold text-[#17110b] hover:bg-[#f0a85e]"
              >
                Buka Kota 3D
              </button>
              <button
                type="button"
                onClick={onOpenClassic}
                className="rounded-md bg-[#1d232c] px-4 py-2 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
              >
                Game Lama
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top-right Controls in Full Street View mode */}
      {layout === 'streetview' && (
        <div className="hud-safe-top pointer-events-auto absolute right-4 z-20 flex items-center gap-1.5 sm:right-5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              handleRecenterCity();
            }}
            aria-label="Arahkan ke utara"
            title="Arahkan ke utara"
            className="hud-surface flex h-8 w-8 items-center justify-center rounded-md text-[#f3efe6] transition-colors hover:bg-[#232a35]"
          >
            <Navigation className="h-4 w-4 text-[#e89b4c]" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setMiniMapOpen((prev) => !prev);
            }}
            aria-label={miniMapOpen ? 'Tutup peta mini' : 'Buka peta mini'}
            title={miniMapOpen ? 'Tutup peta mini' : 'Buka peta mini'}
            className="hud-surface flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold text-[#f3efe6] transition-colors hover:bg-[#232a35]"
          >
            {miniMapOpen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <>
                <MapIcon className="h-3.5 w-3.5 text-[#7cc6e8]" />
                <span>Peta</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Floating Status Toast */}
      {statusMessage && (
        <div className="hud-surface pointer-events-none absolute left-1/2 top-28 z-20 max-w-[84vw] -translate-x-1/2 truncate rounded-md px-3 py-1.5 text-xs font-medium text-[#faf6ee] sm:top-16">
          {statusMessage}
        </div>
      )}

      {/* Unified Bottom Stack: Selected Pin Card / Search Popover always sits cleanly above the Control Dock */}
      <div className="pointer-events-none absolute bottom-9 left-3 right-3 z-20 flex flex-col items-center gap-2.5 sm:bottom-10 sm:left-4 sm:right-4">
        {showPin && selectedPin && (
          <div className="pointer-events-auto w-full max-w-[22rem] self-start">
            <div className="hud-surface-strong rounded-xl p-3.5 shadow-[0_12px_28px_rgba(4,6,10,0.52)]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-[#faf6ee]">
                    {selectedPin.label}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#cfc7ba]">
                    {formatCoord(selectedPin.lat, 'U', 'S')} {formatCoord(selectedPin.lng, 'T', 'B')}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Tutup detail lokasi"
                  onClick={() => setSelectedPin(null)}
                  className="rounded-md p-1 text-[#c8c0b2] hover:bg-[#232a35] hover:text-[#faf6ee]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-2 text-xs text-[#d9d2c6]">
                {selectedPin.svStatus === 'checking' && 'Memeriksa ketersediaan Street View...'}
                {selectedPin.svStatus === 'available' && (
                  <span className="text-[#78d290]">Street View tersedia di dekat titik ini</span>
                )}
                {selectedPin.svStatus === 'unavailable' && (
                  <span className="text-[#f0b46e]">Street View tidak tersedia dalam radius 1 km</span>
                )}
              </div>

              {selectedPin.svStatus === 'available' && (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenSelectedPinStreetView('split')}
                    className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#e89b4c] px-3 text-xs font-bold text-[#17110b] transition-colors hover:bg-[#f0a85e]"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    <span>Buka Belah</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenSelectedPinStreetView('streetview')}
                    className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-[#1d232c] px-3 text-xs font-semibold text-[#f3efe6] transition-colors hover:bg-[#28303d]"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#7cc6e8]" />
                    <span>Penuh</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {layout === 'streetview' && svSearchOpen && (
          <div className="pointer-events-auto w-full max-w-[24rem]">
            {renderSearchInput(true)}
          </div>
        )}

        {dockCollapsed ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              setDockCollapsed(false);
            }}
            title="Tampilkan menu (H)"
            className="hud-surface pointer-events-auto flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#232a35]"
          >
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Menu</span>
          </button>
        ) : (
          <div className="hud-surface pointer-events-auto flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto rounded-lg p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* Layout Switcher: Peta | Belah | Street View */}
            <div
              role="group"
              aria-label="Mode tampilan peta"
              className="flex shrink-0 items-center rounded-md bg-[#12161d] p-0.5"
            >
              {LAYOUT_OPTIONS.map((opt) => {
                const active = layout === opt.id;
                const Icon =
                  opt.id === 'map' ? MapIcon : opt.id === 'split' ? Columns2 : Eye;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    tabIndex={-1}
                    aria-pressed={active}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      handleSelectLayout(opt.id);
                    }}
                    className={`flex h-7 shrink-0 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#e89b4c] text-[#17110b]'
                        : 'text-[#d8d1c5] hover:bg-[#212731] hover:text-[#faf6ee]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="whitespace-nowrap">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {layout === 'streetview' && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setSvSearchOpen((prev) => !prev);
                  setDropdownVisible(true);
                }}
                className={`flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                  svSearchOpen
                    ? 'bg-[#e89b4c] text-[#17110b]'
                    : 'bg-[#1d232c] text-[#f3efe6] hover:bg-[#28303d]'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">Cari</span>
              </button>
            )}

            <div className="flex shrink-0 items-center">
              <select
                aria-label="Pilih kota"
                value={activeCityIdx}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  e.currentTarget.blur();
                  handleSelectCity(idx);
                }}
                className="hud-select h-8 rounded-l-md border border-[#f3efe6]/14 bg-[#1d232c] px-2 text-xs font-semibold text-[#f7f3ea] focus:outline-none focus:ring-1 focus:ring-[#e89b4c]"
              >
                {CITY_PRESETS.map((city, idx) => (
                  <option key={city.id} value={idx}>
                    {city.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleNextCity();
                }}
                aria-label="Kota berikutnya"
                title="Kota berikutnya"
                className="flex h-8 w-7 items-center justify-center rounded-r-md border border-l-0 border-[#f3efe6]/14 bg-[#1d232c] text-[#f3efe6] hover:bg-[#28303d]"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                handleGoToKutaBeach();
              }}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
            >
              <Waves className="h-3.5 w-3.5 text-[#7cc6e8]" />
              <span className="whitespace-nowrap">Pantai Kuta</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenEarth3D();
              }}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
            >
              <Box className="h-3.5 w-3.5 text-[#e8b474]" />
              <span className="whitespace-nowrap">Kota 3D</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenClassic();
              }}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#1d232c] px-2.5 text-xs font-semibold text-[#f3efe6] hover:bg-[#28303d]"
            >
              <Globe className="h-3.5 w-3.5 text-[#63c178]" />
              <span className="whitespace-nowrap">Game lama</span>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setDockCollapsed(true);
              }}
              aria-label="Sembunyikan menu"
              title="Sembunyikan menu (H)"
              className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-[#c8c0b2] hover:bg-[#232a35] hover:text-[#faf6ee]"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
