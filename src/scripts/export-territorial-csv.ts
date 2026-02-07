#!/usr/bin/env tsx
/**
 * @fileoverview Exports territorial data to CSV for Stata import
 * @description Converts JSON territorial data to CSV format for merging in Stata
 *
 * Run: pnpm tsx src/scripts/export-territorial-csv.ts
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../..');

const INPUT_FILE = resolve(PROJECT_ROOT, 'public/map-territorial-data/districts.json');
const CALCULATED_AREAS_FILE = resolve(PROJECT_ROOT, 'public/data/calculated_surface_areas.csv');
const OUTPUT_FILE = resolve(PROJECT_ROOT, '../Entrega 6 (paper GNN)/database/territorial_data_districts.csv');

interface TerritoryData {
    ubigeo: string;
    name: string;
    department: string;
    province: string;
    surfaceKm2: number;
    populationDensity2020: number;
    idh2019?: number;
    povertyPercent?: number;
    latitude?: number;
    longitude?: number;
    population2021?: number;
}

interface TerritorialFile {
    metadata: { source: string; fetchedAt: string; count: number };
    data: TerritoryData[];
}

function main(): void {
    console.log('📋 Exporting territorial data to CSV for Stata...');

    // Read JSON
    const json = JSON.parse(readFileSync(INPUT_FILE, 'utf-8')) as TerritorialFile;
    
    // Read calculated areas if they exist
    const calculatedAreas = new Map<string, number>();
    if (existsSync(resolve(PROJECT_ROOT, 'public/data/calculated_surface_areas.csv'))) {
        const csvContent = readFileSync(CALCULATED_AREAS_FILE, 'utf-8');
        const lines = csvContent.split('\n');
        for (let i = 1; i < lines.length; i++) {
            const line = lines[i];
            const parts = line.split(',');
            if (parts.length >= 3) {
                const ubigeo = parts[0].trim();
                const area = parseFloat(parts[2]);
                if (ubigeo && !isNaN(area)) {
                    calculatedAreas.set(ubigeo, area);
                }
            }
        }
    }

    // Create CSV header
    const headers = [
        'ubigeo',
        'nombre_distrito',
        'departamento',
        'provincia',
        'superficie_km2',
        'pob_densidad_2020',
        'idh_2019',
        'pct_pobreza',
        'latitud',
        'longitud',
        'poblacion_est_2021',
    ];

    // Create CSV rows
    const rows = json.data.map(d => {
        let surface = d.surfaceKm2;
        
        // Apply hardcoded fallbacks for newly created districts
        const fallbacks: Record<string, number> = {
            '180107': 462.23, // San Antonio, Moquegua
            '080918': 309.96, // Unión Asháninka, Cusco
        };

        if ((!surface || surface === 0) && d.ubigeo) {
            if (fallbacks[d.ubigeo]) {
                surface = fallbacks[d.ubigeo];
            } else if (calculatedAreas.has(d.ubigeo)) {
                surface = calculatedAreas.get(d.ubigeo)!;
            }
        }

        return [
            d.ubigeo,
            `"${d.name.replace(/"/g, '""')}"`,
            `"${d.department.replace(/"/g, '""')}"`,
            `"${(d.province ?? '').replace(/"/g, '""')}"`,
            surface,
            d.populationDensity2020,
            d.idh2019 ?? '',
            d.povertyPercent ?? '',
            d.latitude ?? '',
            d.longitude ?? '',
            d.population2021 ?? '',
        ].join(',');
    });

    // Write CSV
    const csv = [headers.join(','), ...rows].join('\n');
    writeFileSync(OUTPUT_FILE, csv);

    console.log(`  ✅ Exported: ${OUTPUT_FILE}`);
    console.log(`     Rows: ${json.data.length}`);
    console.log('\n📝 To merge in Stata:');
    console.log('   merge m:1 ubigeo using "territorial_data_districts.csv", keep(1 3)');
}

main();
