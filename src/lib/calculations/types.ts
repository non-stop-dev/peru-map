/**
 * @fileoverview Type definitions for MSME aggregation data
 * @module lib/calculations/types
 */

/** Geographic levels for aggregation */
export type GeoLevel = 'DEPT' | 'PROV' | 'DIST';

/** Raw MSME feature properties from GeoJSON */
export interface MSMEFeatureProperties {
    osm_id?: number;
    name: string;
    name_es?: string;
    department?: string;
    province?: string;
    admin_level?: string | number;
    msme_count: number;
    match_type?: string;
    nombre_distrito?: string;
    nombre_departamento?: string;
    ubigeo?: string;
    // New density metrics injected at build time
    surface_km2?: number;
    density_km2?: number;
    per_capita?: number;
}

/** Raw territorial metric from CSV/JSON source */
export interface TerritorialMetric {
    ubigeo: string;
    name: string;
    surfaceKm2: number;
    populationDensity2020: number;
    population2021?: number;
}

/** Aggregated density data for a single territory */
export interface TerritoryDensity {
    id: string;
    ubigeo?: string;
    name: string;
    msmeCount: number;
    /** Parent territory name (department for provinces/districts) */
    parent?: string;
    /** Density metrics */
    surfaceKm2?: number;
    densityKm2?: number;
    perCapita?: number;
    population2021?: number;
}

/** Pre-generated density response structure */
export interface DensityData {
    metadata: {
        generatedAt: string;
        level: GeoLevel;
        totalTerritories: number;
        totalMSMEs: number;
    };
    data: TerritoryDensity[];
}

/** Summary statistics for all levels */
export interface NationalSummary {
    generatedAt: string;
    departments: {
        count: number;
        totalMSMEs: number;
    };
    provinces: {
        count: number;
        totalMSMEs: number;
    };
    districts: {
        count: number;
        totalMSMEs: number;
    };
}
