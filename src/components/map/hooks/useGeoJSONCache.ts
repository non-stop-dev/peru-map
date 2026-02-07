/**
 * @fileoverview GeoJSON caching hook for pre-fetching map data
 * Pre-fetches all geographic levels on mount for instant switching
 * Also fetches and enriches district data with survival risk metrics
 * @module hooks/useGeoJSONCache
 */

import { useState, useEffect, useRef, useCallback } from 'react';

export interface GeoJSONCacheConfig {
    DEPT: string;
    PROV: string;
    DIST: string;
}

export interface GeoJSONCache {
    DEPT: GeoJSON.FeatureCollection | null;
    PROV: GeoJSON.FeatureCollection | null;
    DIST: GeoJSON.FeatureCollection | null;
}

/** District/Prov/Dept risk data structure from *_risk_map.json */
export interface RiskData {
    survival_prob: number;
    risk_score: number;
    risk_level: 'Muy Bajo' | 'Bajo' | 'Medio' | 'Alto' | 'Muy Alto';
    msme_count: number;
}

export type RiskMap = Record<string, RiskData>;

interface UseGeoJSONCacheReturn {
    cache: GeoJSONCache;
    isLoading: boolean;
    isReady: boolean;
    getGeoJSON: (level: keyof GeoJSONCache) => GeoJSON.FeatureCollection | string;
    riskData: {
        DIST: RiskMap | null;
        PROV: RiskMap | null;
        DEPT: RiskMap | null;
    };
}

const DEFAULT_URLS: GeoJSONCacheConfig = {
    DEPT: '/map-geojson/peru_departments_msme.geojson',
    PROV: '/map-geojson/peru_provinces_msme.geojson',
    DIST: '/map-geojson/peru_districts_msme.geojson',
};

const RISK_DATA_URLS = {
    DIST: '/data/district_risk_map.json',
    PROV: '/data/province_risk_map.json',
    DEPT: '/data/department_risk_map.json',
};

/**
 * Enriches GeoJSON features with survival risk data
 */
function enrichGeoJSONWithRiskData(
    geoJSON: GeoJSON.FeatureCollection,
    riskData: RiskMap
): GeoJSON.FeatureCollection {
    return {
        ...geoJSON,
        features: geoJSON.features.map((feature) => {
            const ubigeo = feature.properties?.ubigeo as string | undefined;
            const risk = ubigeo ? riskData[ubigeo] : null;

            return {
                ...feature,
                properties: {
                    ...feature.properties,
                    // Add risk properties (null-safe defaults)
                    survival_prob: risk?.survival_prob ?? null,
                    risk_score: risk?.risk_score ?? null,
                    risk_level: risk?.risk_level ?? null,
                },
            };
        }),
    };
}

/**
 * Pre-fetches and caches GeoJSON for all geographic levels
 * Also fetches risk data and enriches features
 * @param urls - Optional custom URLs for each level
 * @returns Cache state and accessor function
 */
export function useGeoJSONCache(urls: GeoJSONCacheConfig = DEFAULT_URLS): UseGeoJSONCacheReturn {
    const [cache, setCache] = useState<GeoJSONCache>({
        DEPT: null,
        PROV: null,
        DIST: null,
    });
    const [riskData, setRiskData] = useState<UseGeoJSONCacheReturn['riskData']>({
        DIST: null,
        PROV: null,
        DEPT: null,
    });
    const [isLoading, setIsLoading] = useState(true);
    const fetchedRef = useRef(false);

    useEffect(() => {
        // Prevent double-fetching in StrictMode
        if (fetchedRef.current) return;
        fetchedRef.current = true;

        const fetchAll = async () => {
            setIsLoading(true);

            const levels = ['DEPT', 'PROV', 'DIST'] as const;

            try {
                // Fetch GeoJSON files and risk data
                const [geoResults, distRisk, provRisk, deptRisk] = await Promise.all([
                    Promise.all(
                        levels.map(async (level) => {
                            const response = await fetch(urls[level]);
                            if (!response.ok) {
                                console.warn(`Failed to fetch GeoJSON ${level}: ${response.status}`);
                                return null;
                            }
                            return response.json() as Promise<GeoJSON.FeatureCollection>;
                        })
                    ),
                    fetch(RISK_DATA_URLS.DIST).then((res) => res.ok ? res.json() as Promise<RiskMap> : null),
                    fetch(RISK_DATA_URLS.PROV).then((res) => res.ok ? res.json() as Promise<RiskMap> : null),
                    fetch(RISK_DATA_URLS.DEPT).then((res) => res.ok ? res.json() as Promise<RiskMap> : null),
                ]);

                // Store and enrich
                const newRiskData = { DIST: distRisk, PROV: provRisk, DEPT: deptRisk };
                setRiskData(newRiskData);

                setCache({
                    DEPT: geoResults[0] && deptRisk ? enrichGeoJSONWithRiskData(geoResults[0], deptRisk) : geoResults[0],
                    PROV: geoResults[1] && provRisk ? enrichGeoJSONWithRiskData(geoResults[1], provRisk) : geoResults[1],
                    DIST: geoResults[2] && distRisk ? enrichGeoJSONWithRiskData(geoResults[2], distRisk) : geoResults[2],
                });
            } catch (error) {
                console.error('GeoJSON cache fetch error:', error);
            } finally {
                setIsLoading(false);
            }
        };

        fetchAll();
    }, [urls]);

    const isReady = Boolean(cache.DEPT && cache.PROV && cache.DIST);

    /**
     * Gets GeoJSON for a level, returning cached data or falling back to URL
     */
    const getGeoJSON = useCallback(
        (level: keyof GeoJSONCache): GeoJSON.FeatureCollection | string => {
            return cache[level] ?? urls[level];
        },
        [cache, urls]
    );

    return { cache, isLoading, isReady, getGeoJSON, riskData };
}
