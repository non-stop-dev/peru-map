#!/usr/bin/env tsx
/**
 * @fileoverview Build-time script to generate pre-calculated MSME aggregation data
 * @description Reads GeoJSON files and writes optimized JSON for frontend consumption
 *
 * Run: pnpm prebuild (or tsx src/scripts/generate-aggregations.ts)
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    createDensityData,
    sortByMSMECount,
    type GeoLevel,
    type NationalSummary,
    type DensityData,
} from '../lib/calculations/index.js';
import area from '@turf/area';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../..');

/** Configuration for each geographic level */
const LEVEL_CONFIG: Record<GeoLevel, { input: string; output: string; territorial: string }> = {
    DEPT: {
        input: 'public/map-geojson/peru_departments_msme.geojson',
        output: 'public/data/density/departments.json',
        territorial: 'public/map-territorial-data/departments.json',
    },
    PROV: {
        input: 'public/map-geojson/peru_provinces_msme.geojson',
        output: 'public/data/density/provinces.json',
        territorial: 'public/map-territorial-data/provinces.json',
    },
    DIST: {
        input: 'public/map-geojson/peru_districts_msme.geojson',
        output: 'public/data/density/districts.json',
        territorial: 'public/map-territorial-data/districts.json',
    },
};

/**
 * Normalizes a string for matching (lowercase, no accents, no special chars)
 */
function normalize(str: string): string {
    return str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // remove accents
        .replace(/[^a-z0-9]/g, '') // remove non-alphanumeric
        .trim();
}

/**
 * Ensures a directory exists, creating it if necessary.
 */
function ensureDir(filePath: string): void {
    const dir = dirname(filePath);
    if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
        console.log(`  📁 Created directory: ${dir}`);
    }
}

/**
 * Processes a single geographic level.
 */
function processLevel(level: GeoLevel): DensityData | null {
    const config = LEVEL_CONFIG[level];
    const inputPath = resolve(PROJECT_ROOT, config.input);
    const outputPath = resolve(PROJECT_ROOT, config.output);
    const territorialPath = resolve(PROJECT_ROOT, config.territorial);

    console.log(`\n📊 Processing ${level}...`);

    // Check if input exists
    if (!existsSync(inputPath)) {
        console.warn(`  ⚠️  Input file not found: ${config.input}`);
        return null;
    }

    // Load territorial metrics map if available
    interface Metrics { surfaceKm2: number; populationDensity2020: number; population2021?: number; ubigeo: string; name: string }
    const metricsByUbigeo = new Map<string, Metrics>();
    const metricsByName = new Map<string, Metrics>();

    if (existsSync(territorialPath)) {
        const tData = JSON.parse(readFileSync(territorialPath, 'utf-8'));
        tData.data.forEach((item: any) => {
            const metrics = {
                surfaceKm2: item.surfaceKm2,
                populationDensity2020: item.populationDensity2020,
                population2021: item.population2021,
                ubigeo: item.ubigeo,
                name: item.name
            };
            metricsByUbigeo.set(item.ubigeo, metrics);
            metricsByName.set(normalize(item.name), metrics);
        });

        // Add hardcoded fallbacks for newly created districts with 0 area in source JSON
        const fallbacks: Record<string, number> = {
            '180107': 462.23, // San Antonio, Moquegua
            '080918': 309.96, // Unión Asháninka, Cusco
        };

        for (const [ubigeo, areaVal] of Object.entries(fallbacks)) {
            if (metricsByUbigeo.has(ubigeo)) {
                const m = metricsByUbigeo.get(ubigeo)!;
                if (m.surfaceKm2 === 0) {
                    m.surfaceKm2 = areaVal;
                }
            }
        }
        console.log(`  ℹ️  Loaded ${metricsByUbigeo.size} territorial metrics`);
    }

    // Read and parse GeoJSON
    const geojsonRaw = readFileSync(inputPath, 'utf-8');
    const geojson = JSON.parse(geojsonRaw);

    // Create a metrics lookup map for the extraction function
    const extractionMetricsMap = new Map<string, { surfaceKm2: number; populationDensity2020: number; population2021?: number }>();

    // First pass: match GeoJSON features to territorial metrics and inject data
    geojson.features = geojson.features.map((feature: any) => {
        const props = feature.properties;
        const ubigeo = props.ubigeo;
        const msmeCount = props.msme_count || 0;

        // Find or calculate metrics
        const met = ubigeo ? metricsByUbigeo.get(ubigeo) : null;
        
        // 1. Surface Area (Priority: INEI > Geometric)
        let surface = met?.surfaceKm2 ?? 0;
        if (!(surface > 0) && feature.geometry) {
            try {
                surface = area(feature) / 1_000_000;
            } catch (e) {}
        }
        props.surface_km2 = surface;

        // 2. Population (Priority: INEI 2021 > Estimated from 2017 Density)
        let population = met?.population2021;
        if (!(population && population > 0) && surface > 0) {
            population = (met?.populationDensity2020 ?? 0) * surface;
        }

        // 3. Calculated Densities
        if (surface > 0) {
            props.density_km2 = msmeCount / surface;
        }
        if (population && population > 0) {
            props.per_capita = (msmeCount / population) * 1000;
            props.population_2021 = population;
        }

        // Add to the map used by extractDensities (sync with lib)
        if (ubigeo) {
            extractionMetricsMap.set(ubigeo, {
                surfaceKm2: surface,
                populationDensity2020: met?.populationDensity2020 ?? 0,
                population2021: population
            });
        }

        return feature;
    });

    // Generate density data (JSON aggregation for the rankings/list)
    const densityData = sortByMSMECount(createDensityData(geojson, level, extractionMetricsMap));

    // Overwrite ORIGINAL GeoJSON with injected metrics
    writeFileSync(inputPath, JSON.stringify(geojson));
    console.log(`  🔧 Injected density metrics into: ${config.input}`);

    // Write output JSON aggregation
    ensureDir(outputPath);
    writeFileSync(outputPath, JSON.stringify(densityData, null, 2));

    // Export calculated surface areas if this is DIST level
    if (level === 'DIST') {
        const calculated = densityData.data.filter(d => {
            const met = d.ubigeo ? metricsByUbigeo.get(d.ubigeo) : null;
            return !met || !(met.surfaceKm2 > 0);
        });

        if (calculated.length > 0) {
            const csvPath = resolve(PROJECT_ROOT, 'public/data/calculated_surface_areas.csv');
            const csvRows = [
                'ubigeo,name,surface_km2_calculated',
                ...calculated.map(d => `${d.ubigeo ?? ''},"${d.name}",${d.surfaceKm2 ?? 0}`)
            ];
            writeFileSync(csvPath, csvRows.join('\n'));
            console.log(`  📝 Exported ${calculated.length} calculated surface areas to: public/data/calculated_surface_areas.csv`);
        }
    }

    console.log(`  ✅ Generated: ${config.output}`);
    console.log(`     Territories: ${densityData.metadata.totalTerritories}`);
    console.log(`     Total MSMEs: ${densityData.metadata.totalMSMEs.toLocaleString()}`);

    return densityData;
}

/**
 * Generates national summary from all levels.
 */
function generateSummary(
    results: Record<GeoLevel, DensityData | null>
): NationalSummary {
    const summary: NationalSummary = {
        generatedAt: new Date().toISOString(),
        departments: {
            count: results.DEPT?.metadata.totalTerritories ?? 0,
            totalMSMEs: results.DEPT?.metadata.totalMSMEs ?? 0,
        },
        provinces: {
            count: results.PROV?.metadata.totalTerritories ?? 0,
            totalMSMEs: results.PROV?.metadata.totalMSMEs ?? 0,
        },
        districts: {
            count: results.DIST?.metadata.totalTerritories ?? 0,
            totalMSMEs: results.DIST?.metadata.totalMSMEs ?? 0,
        },
    };

    const summaryPath = resolve(PROJECT_ROOT, 'public/data/summary.json');
    ensureDir(summaryPath);
    writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
    console.log(`\n📋 National summary: public/data/summary.json`);

    return summary;
}

/**
 * Main execution.
 */
function main(): void {
    console.log('🚀 Generating MSME aggregation data...');
    console.log(`   Project root: ${PROJECT_ROOT}`);

    const results: Record<GeoLevel, DensityData | null> = {
        DEPT: processLevel('DEPT'),
        PROV: processLevel('PROV'),
        DIST: processLevel('DIST'),
    };

    generateSummary(results);

    console.log('\n✨ Aggregation generation complete!\n');
}

main();
