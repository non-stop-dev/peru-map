/**
 * @fileoverview Choropleth map for MSME density visualization
 * @module components/map/ChoroplethMap
 */

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import type { Feature, FeatureCollection } from 'geojson';
import Map, { type MapSource, type MapLayer } from './Map';
import { useGeoJSONCache } from './hooks/useGeoJSONCache';
import { Info } from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';

export interface ChoroplethData {
    geojson: string | FeatureCollection;
    valueProperty: string;
    colorStops: [number, string][];
    labelProperty?: string;
    level?: 'DEPT' | 'PROV' | 'DIST';
}

export interface ChoroplethMapProps {
    data?: ChoroplethData;
    legendTitle?: string;
    className?: string;
}

type DisplayMetric = 'msme_count' | 'density_km2' | 'per_capita' | 'survival_probability';

// Metric info for tooltips
const METRIC_INFO: Record<DisplayMetric, { label: string; buttonLabel: string; description: string; unit: string; format: (v: number) => string }> = {
    msme_count: {
        label: 'Total MIPYMES',
        buttonLabel: 'Empresas',
        description: 'Suma simple de la cantidad de empresas por zona geográfica.',
        unit: 'empresas',
        format: (v) => v.toLocaleString(),
    },
    density_km2: {
        label: 'Densidad geográfica',
        buttonLabel: 'Densidad (km²)',
        description: 'Mide la concentración de empresas por unidad de superficie. Virtud: Identifica clusters y polos industriales. Limitación: Ignora la población local.',
        unit: 'emp/km²',
        format: (v) => v.toFixed(2),
    },
    per_capita: {
        label: 'Densidad poblacional',
        buttonLabel: 'Densidad (hab)',
        description: 'Mide cuántas empresas existen por cada 1,000 habitantes. Virtud: Normaliza por mercado local. Limitación: No distingue entre sectores económicos.',
        unit: 'emp/1k hab',
        format: (v) => v.toFixed(2),
    },
    survival_probability: {
        label: 'Probabilidad de supervivencia',
        buttonLabel: 'Supervivencia',
        description: 'Estimación del modelo GNN sobre la probabilidad de que una empresa siga activa. Virtud: Análisis predictivo multivariado. Limitación: Datos del 2021 (contexto post-COVID), las dinámicas del mercado pueden haber cambiado.',
        unit: '%',
        format: (v) => `${(v * 100).toFixed(1)}%`,
    },
};

// InfoTooltip component
function InfoTooltip({ content }: { content: string }) {
    return (
        <Tooltip.Provider delayDuration={200}>
            <Tooltip.Root>
                <Tooltip.Trigger asChild>
                    <button type="button" className="ml-1 text-slate-400 hover:text-slate-600 focus:outline-none">
                        <Info className="w-3.5 h-3.5" />
                    </button>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                    <Tooltip.Content
                        className="max-w-xs bg-slate-900 text-white text-xs px-3 py-2 rounded-lg shadow-xl z-50"
                        sideOffset={5}
                    >
                        {content}
                        <Tooltip.Arrow className="fill-slate-900" />
                    </Tooltip.Content>
                </Tooltip.Portal>
            </Tooltip.Root>
        </Tooltip.Provider>
    );
}

export default function ChoroplethMap({
    data: initialData,
    legendTitle = 'Densidad',
    className = '',
}: ChoroplethMapProps) {
    // Default to DEPT (Departamentos) on page load
    const [level, setLevel] = useState<'DEPT' | 'PROV' | 'DIST'>('DEPT');
    const [metric, setMetric] = useState<DisplayMetric>('msme_count');
    const [hoveredFeature, setHoveredFeature] = useState<Feature | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const prevLevelRef = useRef<'DEPT' | 'PROV' | 'DIST'>(level);
    const prevMetricRef = useRef<DisplayMetric>(metric);
    const mapContainerRef = useRef<HTMLDivElement>(null);
    const tooltipRef = useRef<HTMLDivElement>(null);

    // Pre-fetch and cache all GeoJSON files on mount
    const { getGeoJSON, isLoading: isCacheLoading } = useGeoJSONCache();

    // Trigger loading state when level or metric changes
    useEffect(() => {
        if (prevLevelRef.current !== level || prevMetricRef.current !== metric) {
            setIsLoading(true);
            prevLevelRef.current = level;
            prevMetricRef.current = metric;
        }
    }, [level, metric]);

    // Callback when map finishes rendering
    const handleMapIdle = useCallback(() => {
        if (isLoading) {
            setIsLoading(false);
        }
    }, [isLoading]);

    // High-performance tooltip positioning via native DOM events
    useEffect(() => {
        const container = mapContainerRef.current;
        const tooltip = tooltipRef.current;
        if (!container || !tooltip) return;

        const handleMouseMove = (e: MouseEvent) => {
            const rect = container.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            tooltip.style.left = `${x + 15}px`;
            tooltip.style.top = `${y + 15}px`;
        };

        container.addEventListener('mousemove', handleMouseMove, { passive: true });
        return () => container.removeEventListener('mousemove', handleMouseMove);
    }, []);

    // Configuration for different levels and metrics
    const levelConfigs = useMemo(() => {
        const colorPalette = ['#ffffcc', '#a1dab4', '#41b6c4', '#2c7fb8', '#253494'];
        // Risk palette: green (low risk) → yellow (medium) → red (high risk)
        const riskColorPalette = ['#22c55e', '#84cc16', '#facc15', '#f97316', '#dc2626'];

        const getStops = (level: string, metric: DisplayMetric): [number, string][] => {
            // Survival Probability (1.0 = 100% survival, 0.8 = 80%)
            if (metric === 'survival_probability') {
                return [
                    [1.0, riskColorPalette[0]],  // Green
                    [0.98, riskColorPalette[1]],
                    [0.95, riskColorPalette[2]],
                    [0.90, riskColorPalette[3]],
                    [0.85, riskColorPalette[4]], // Red
                ].sort((a, b) => (a[0] as number) - (b[0] as number)) as [number, string][];
            }

            const scales: Record<string, Record<Exclude<DisplayMetric, 'survival_probability'>, number[]>> = {
                DEPT: {
                    msme_count: [0, 10000, 50000, 150000, 500000],
                    density_km2: [0, 5, 20, 100, 500],
                    per_capita: [0, 10, 25, 45, 80],
                },
                PROV: {
                    msme_count: [0, 1000, 5000, 20000, 100000],
                    density_km2: [0, 10, 50, 150, 500],
                    per_capita: [0, 15, 30, 50, 100],
                },
                DIST: {
                    msme_count: [0, 100, 500, 2000, 10000],
                    density_km2: [0, 20, 100, 400, 1500],
                    per_capita: [0, 20, 40, 70, 150],
                }
            };
            const thresholds = scales[level][metric as Exclude<DisplayMetric, 'survival_probability'>];
            return thresholds.map((t, i) => [t, colorPalette[i]]);
        };

        // Map metric to actual property name in GeoJSON
        const getValueProperty = (metric: DisplayMetric): string => {
            if (metric === 'survival_probability') return 'survival_prob';
            return metric;
        };

        return {
            DEPT: {
                geojson: getGeoJSON('DEPT'),
                valueProperty: getValueProperty(metric),
                labelProperty: 'name',
                titleSuffix: 'Departamentos',
                colorStops: getStops('DEPT', metric),
            },
            PROV: {
                geojson: getGeoJSON('PROV'),
                valueProperty: getValueProperty(metric),
                labelProperty: 'name',
                titleSuffix: 'Provincias',
                colorStops: getStops('PROV', metric),
            },
            DIST: {
                geojson: getGeoJSON('DIST'),
                valueProperty: getValueProperty(metric),
                labelProperty: 'name',
                titleSuffix: 'Distritos',
                colorStops: getStops('DIST', metric),
            }
        };
    }, [getGeoJSON, metric]);

    const currentLevelConfig = levelConfigs[level];
    const data = initialData || currentLevelConfig;

    const sources: MapSource[] = useMemo(() => [
        {
            id: 'choropleth-data',
            type: 'geojson',
            data: data.geojson,
        },
    ], [data.geojson]);

    const layers: MapLayer[] = useMemo(() => [
        {
            id: 'choropleth-fill',
            type: 'fill',
            source: 'choropleth-data',
            paint: {
                'fill-color': [
                    'case',
                    ['any',
                        ['==', ['get', data.valueProperty], null],
                        ['!', ['has', data.valueProperty]],
                        ['all',
                            ['!=', data.valueProperty, 'msme_count'],
                            ['!=', data.valueProperty, 'survival_prob'],
                            ['==', ['get', data.valueProperty], 0]
                        ]
                    ],
                    '#9ca3af',
                    [
                        'interpolate',
                        ['linear'],
                        ['coalesce', ['get', data.valueProperty], 0],
                        ...data.colorStops.flat(),
                    ]
                ],
                'fill-opacity': 0.7,
            },
        },
        {
            id: 'choropleth-outline',
            type: 'line',
            source: 'choropleth-data',
            paint: {
                'line-color': '#1e293b',
                'line-width': 0.5,
            },
        },
        {
            id: 'choropleth-hover',
            type: 'line',
            source: 'choropleth-data',
            paint: {
                'line-color': '#ffffff',
                'line-width': [
                    'case',
                    ['boolean', ['feature-state', 'hover'], false],
                    3,
                    0
                ],
            },
        }
    ], [data.valueProperty, data.colorStops]);

    const handleFeatureHover = useCallback((feature: Feature | null) => {
        setHoveredFeature(feature);
    }, []);

    const getTooltipData = () => {
        if (!hoveredFeature?.properties) return null;
        const props = hoveredFeature.properties;

        const valueProperty = metric === 'survival_probability' ? 'survival_prob' : metric;
        const value = props[valueProperty];
        const msmeCount = props['msme_count'];
        const riskLevel = props['risk_level'] as string | undefined;
        const survivalProb = props['survival_prob'] as number | undefined;

        const name = props[data.labelProperty || 'name'] ||
            props['name_es'] ||
            props['nombre_departamento'] ||
            props['nombre_distrito'] ||
            'Desconocido';

        let hierarchyLabel: string;
        if (level === 'DEPT') {
            hierarchyLabel = name;
        } else if (level === 'PROV') {
            const dept = props['department'] || '';
            hierarchyLabel = dept ? `${name}, ${dept}` : name;
        } else {
            const dept = props['department'] || '';
            const prov = props['province'] || '';
            if (prov && dept) {
                hierarchyLabel = `${name}, ${prov}, ${dept}`;
            } else if (dept) {
                hierarchyLabel = `${name}, ${dept}`;
            } else {
                hierarchyLabel = name;
            }
        }

        return {
            label: hierarchyLabel,
            value: typeof value === 'number' ? METRIC_INFO[metric].format(value) : 'N/A',
            msmeCount: typeof msmeCount === 'number' ? msmeCount.toLocaleString() : '0',
            metricLabel: METRIC_INFO[metric].label,
            unit: METRIC_INFO[metric].unit,
            riskLevel,
            survivalProb: typeof survivalProb === 'number' ? `${(survivalProb * 100).toFixed(1)}%` : undefined,
        };
    };

    const tooltip = getTooltipData();

    const levelLabels = { DEPT: 'Departamentos', PROV: 'Provincias', DIST: 'Distritos' };

    return (
        <div className={`flex flex-col ${className}`}>
            {/* Controls Section - Outside the map */}
            <div className="bg-white border-b border-slate-200 px-4 py-3">
                <div className="flex flex-col gap-3">
                    {/* Row 1: Level Selector */}
                    <div className="flex items-center gap-3">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Nivel:</span>
                        <div className="flex gap-1 bg-slate-100 p-1 rounded-lg">
                            {(['DEPT', 'PROV', 'DIST'] as const).map((l) => (
                                <button
                                    key={l}
                                    onClick={() => setLevel(l)}
                                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${level === l
                                        ? 'bg-blue-600 text-white shadow-sm'
                                        : 'text-slate-600 hover:bg-slate-200'
                                        }`}
                                >
                                    {levelLabels[l]}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Row 2: Metric Selector */}
                    <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Indicador:</span>
                        <div className="flex gap-2 flex-wrap">
                            {(['msme_count', 'density_km2', 'per_capita', 'survival_probability'] as const).map((m) => (
                                <div key={m} className="flex items-center">
                                    <button
                                        onClick={() => setMetric(m)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border ${metric === m
                                            ? m === 'survival_probability'
                                                ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                                : 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                            }`}
                                    >
                                        {METRIC_INFO[m].buttonLabel}
                                    </button>
                                    <InfoTooltip content={METRIC_INFO[m].description} />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            {/* Map Container */}
            <div ref={mapContainerRef} className="relative flex-1 min-h-0">
                {/* Floating Tooltip */}
                <div
                    ref={tooltipRef}
                    className={`absolute z-50 pointer-events-none bg-slate-900/90 text-white px-3 py-2 rounded shadow-xl text-sm backdrop-blur-sm border border-slate-700 transition-opacity duration-75 ${tooltip ? 'opacity-100' : 'opacity-0'}`}
                    style={{ left: 0, top: 0 }}
                >
                    {tooltip && (
                        <>
                            <p className="font-bold border-b border-slate-700 pb-1 mb-1">{tooltip.label}</p>
                            <div className="flex flex-col gap-1">
                                <div className="flex justify-between gap-4">
                                    <span className="text-slate-400">Total MIPYMES:</span>
                                    <span className="font-mono">{tooltip.msmeCount}</span>
                                </div>
                                {metric !== 'msme_count' && metric !== 'survival_probability' && (
                                    <div className="flex justify-between gap-4 pt-1 border-t border-slate-700/50 mt-1">
                                        <span className="text-emerald-400 font-medium">{tooltip.metricLabel}:</span>
                                        <span className="font-mono text-emerald-400 font-bold">{tooltip.value} <span className="text-[10px] font-normal">{tooltip.unit}</span></span>
                                    </div>
                                )}
                                {metric === 'survival_probability' && tooltip.riskLevel && (
                                    <>
                                        <div className="flex justify-between gap-4 pt-1 border-t border-slate-700/50 mt-1">
                                            <span className="text-yellow-400 font-medium">Nivel de riesgo:</span>
                                            <span className={`font-bold ${tooltip.riskLevel === 'Muy Alto' || tooltip.riskLevel === 'Alto'
                                                ? 'text-red-400'
                                                : tooltip.riskLevel === 'Medio'
                                                    ? 'text-yellow-400'
                                                    : 'text-green-400'
                                                }`}>{tooltip.riskLevel}</span>
                                        </div>
                                        <div className="flex justify-between gap-4">
                                            <span className="text-slate-400">Prob. supervivencia:</span>
                                            <span className="font-mono text-green-400">{tooltip.survivalProb}</span>
                                        </div>
                                    </>
                                )}
                            </div>
                        </>
                    )}
                </div>

                {/* Loading Overlay */}
                {(isLoading || isCacheLoading) && (
                    <div className="absolute inset-0 z-5 bg-white/60 backdrop-blur-sm flex items-center justify-center transition-opacity duration-200">
                        <div className="flex items-center gap-3 bg-white/95 px-5 py-3 rounded-full shadow-xl border border-slate-200">
                            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                            <p className="text-sm font-medium text-slate-600">
                                {isCacheLoading ? 'Precargando mapas...' : `Cargando ${currentLevelConfig.titleSuffix}...`}
                            </p>
                        </div>
                    </div>
                )}

                {/* Legend */}
                <div className="absolute bottom-6 left-6 z-10 bg-white/95 px-4 py-3 rounded-xl shadow-lg border border-slate-200 transition-opacity duration-300">
                    <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-2">{METRIC_INFO[metric].label}</p>
                    <div className="flex items-center">
                        {data.colorStops.map(([value, color], i) => (
                            <div key={i} className="flex flex-col items-center">
                                <div
                                    className="w-8 h-3 first:rounded-l-full last:rounded-r-full"
                                    style={{ backgroundColor: color }}
                                />
                                <span className="text-[10px] font-medium text-slate-400 mt-1">
                                    {metric === 'msme_count'
                                        ? (value >= 1000 ? `${(value / 1000).toFixed(0)}k` : value)
                                        : metric === 'survival_probability'
                                            ? `${(value * 100).toFixed(0)}%`
                                            : (value >= 100 ? value.toFixed(0) : value.toFixed(1))}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                <Map
                    sources={sources}
                    layers={layers}
                    onFeatureHover={handleFeatureHover}
                    onIdle={handleMapIdle}
                    hoverSourceId="choropleth-data"
                    className="w-full h-full"
                />
            </div>
        </div>
    );
}
