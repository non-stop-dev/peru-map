/**
 * @fileoverview MSME density aggregation functions
 * @module lib/calculations/densidad-empresarial
 */

import type {
    GeoLevel,
    MSMEFeatureProperties,
    TerritoryDensity,
    DensityData,
} from './types';
import area from '@turf/area';
import { feature as turfFeature } from '@turf/helpers';

interface GeoJSONFeature {
    type: 'Feature';
    properties: MSMEFeatureProperties;
    geometry: any;
}

interface GeoJSONCollection {
    type: 'FeatureCollection';
    features: GeoJSONFeature[];
}

/**
 * Extracts territory density data from a GeoJSON FeatureCollection.
 * @param geojson - The GeoJSON FeatureCollection to process
 * @param level - The geographic level being processed
 * @param metricsMap - Optional map of territorial metrics (surface, pop) for calculations
 * @returns Array of territory density objects
 */
export function extractDensities(
    geojson: GeoJSONCollection,
    level: GeoLevel,
    metricsMap?: Map<string, { surfaceKm2: number; populationDensity2020: number; population2021?: number }>
): TerritoryDensity[] {
    return geojson.features.map((feature) => {
        const props = feature.properties;
        const ubigeo = props.ubigeo;
        const id = String(props.osm_id ?? ubigeo ?? props.name);
        const name =
            props.name ??
            props.name_es ??
            props.nombre_distrito ??
            props.nombre_departamento ??
            'Unknown';

        const msmeCount = props.msme_count ?? 0;
        const territory: TerritoryDensity = {
            id,
            ubigeo, // Add this field
            name,
            msmeCount,
        };

        // Inject density metrics if available via Ubigeo
        if (metricsMap && ubigeo && metricsMap.has(ubigeo)) {
            const metrics = metricsMap.get(ubigeo)!;
            
            // Use INEI surface area if valid (> 0), otherwise calculate from geometry
            let surface = metrics.surfaceKm2;
            if (!(surface > 0) && feature.geometry) {
                try {
                    // Turfarea returns square meters, convert to km2
                    surface = area(feature as any) / 1_000_000;
                } catch (e) {
                    console.warn(`  ⚠️ Failed to calculate geometric area for ${name} (${ubigeo})`);
                }
            }
            
            territory.surfaceKm2 = surface;

            // firms/km2
            if (surface > 0) {
                territory.densityKm2 = msmeCount / surface;
            }

            // firms/capita
            // Priority 1: Official 2021 population projection
            // Priority 2: Estimate from 2017 density
            let population = metrics.population2021;
            if (!(population && population > 0)) {
                population = metrics.populationDensity2020 * surface;
            }
            
            if (population && population > 0) {
                territory.perCapita = (msmeCount / population) * 1000; // firms per 1000 inhabitants
                territory.population2021 = population;
            }
        } else if (feature.geometry) {
            // Even if no INEI metrics, we can still calculate density if we have geometry
            try {
                const surface = area(feature as any) / 1_000_000;
                if (surface > 0) {
                    territory.surfaceKm2 = surface;
                    territory.densityKm2 = msmeCount / surface;
                }
            } catch (e) {}
        }

        // Add parent territory for provinces and districts
        if (level !== 'DEPT' && props.department) {
            territory.parent = props.department;
        }

        return territory;
    });
}

/**
 * Creates a complete DensityData object from a GeoJSON file.
 * @param geojson - The GeoJSON FeatureCollection
 * @param level - The geographic level
 * @param metricsMap - Optional map of territorial metrics
 * @returns Complete density data with metadata
 */
export function createDensityData(
    geojson: GeoJSONCollection,
    level: GeoLevel,
    metricsMap?: Map<string, { surfaceKm2: number; populationDensity2020: number; population2021?: number }>
): DensityData {
    const densities = extractDensities(geojson, level, metricsMap);

    // Deduplicate by Ubigeo (logic) or ID (fallback) to prevent double counting
    const uniqueTerritories = new Map<string, TerritoryDensity>();

    for (const d of densities) {
        // Prefer Ubigeo as the unique key for the logical territory
        // If 5 features share the same Ubigeo, they are the same district
        const key = d.ubigeo || d.id;

        if (!uniqueTerritories.has(key)) {
            uniqueTerritories.set(key, d);
        }
    }

    // Calculate total from unique logical territories
    const totalMSMEs = Array.from(uniqueTerritories.values()).reduce((sum, t) => sum + t.msmeCount, 0);

    return {
        metadata: {
            generatedAt: new Date().toISOString(),
            level,
            totalTerritories: uniqueTerritories.size,
            totalMSMEs,
        },
        data: densities, // Map needs all features
    };
}

/**
 * Sorts territories by MSME count in descending order.
 * @param data - The density data to sort
 * @returns New DensityData with sorted territories
 */
export function sortByMSMECount(data: DensityData): DensityData {
    return {
        ...data,
        data: [...data.data].sort((a, b) => b.msmeCount - a.msmeCount),
    };
}
