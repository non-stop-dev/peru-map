#!/usr/bin/env tsx
/**
 * @fileoverview Merge INEI population CSV into territorial JSON
 * @description Updates districts.json with population data from the new INEI scraper
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../..');

// Paths
const INEI_CSV_PATH = resolve(PROJECT_ROOT, '../Entrega 6 (paper GNN)/database/inei_population_districts_2021.csv');
const TERRITORIAL_JSON_PATH = resolve(PROJECT_ROOT, 'public/map-territorial-data/districts.json');

interface TerritorialDistrict {
    ubigeo: string;
    name: string;
    department: string;
    province: string;
    surfaceKm2: number;
    populationDensity2020: number;
    population2021?: number;
    [key: string]: unknown;
}

interface TerritorialData {
    metadata: { source: string; generatedAt: string };
    data: TerritorialDistrict[];
}

function parseCSV(content: string): Map<string, { population: number; name: string; dept: string; prov: string }> {
    const lines = content.trim().split('\n');
    const result = new Map<string, { population: number; name: string; dept: string; prov: string }>();

    // Skip header
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        // Parse CSV with quoted values
        const match = line.match(/^(\d{6}),"([^"]+)","([^"]+)","([^"]+)",(\d+),/);
        if (match) {
            const [, ubigeo, dept, prov, name, popStr] = match;
            result.set(ubigeo, {
                population: parseInt(popStr, 10),
                name: name.trim(),
                dept: dept.trim(),
                prov: prov.trim()
            });
        }
    }

    return result;
}

function main() {
    console.log('🔄 Merging INEI population data into territorial JSON...');

    // Read INEI CSV
    const csvContent = readFileSync(INEI_CSV_PATH, 'utf-8');
    const ineiData = parseCSV(csvContent);
    console.log(`  📊 Loaded ${ineiData.size} districts from INEI CSV`);

    // Read existing territorial JSON
    const territorialJson: TerritorialData = JSON.parse(readFileSync(TERRITORIAL_JSON_PATH, 'utf-8'));
    console.log(`  📁 Loaded ${territorialJson.data.length} districts from territorial JSON`);

    // Create lookup by ubigeo for existing data
    const existingByUbigeo = new Map<string, TerritorialDistrict>();
    for (const d of territorialJson.data) {
        existingByUbigeo.set(d.ubigeo, d);
    }

    // Stats
    let updated = 0;
    let added = 0;
    let missingInInei = 0;

    // Update existing districts with INEI population
    for (const [ubigeo, inei] of ineiData) {
        if (existingByUbigeo.has(ubigeo)) {
            const existing = existingByUbigeo.get(ubigeo)!;
            existing.population2021 = inei.population;

            // Calculate population density if surface is available
            if (existing.surfaceKm2 > 0) {
                existing.populationDensity2020 = inei.population / existing.surfaceKm2;
            }
            updated++;
        } else {
            // Add new district from INEI (missing in territorial)
            territorialJson.data.push({
                ubigeo,
                name: inei.name,
                department: inei.dept,
                province: inei.prov,
                surfaceKm2: 0, // Will need to be filled from another source
                populationDensity2020: 0,
                population2021: inei.population
            });
            added++;
        }
    }

    // Count how many in territorial are missing in INEI
    for (const d of territorialJson.data) {
        if (!ineiData.has(d.ubigeo)) {
            missingInInei++;
        }
    }

    // Update metadata
    territorialJson.metadata.generatedAt = new Date().toISOString();

    // Write back
    writeFileSync(TERRITORIAL_JSON_PATH, JSON.stringify(territorialJson, null, 2));

    console.log(`\n✅ Merge complete:`);
    console.log(`   Updated: ${updated} districts with INEI population`);
    console.log(`   Added: ${added} new districts from INEI`);
    console.log(`   Missing in INEI: ${missingInInei} (may be newly split districts)`);
    console.log(`   Total: ${territorialJson.data.length} districts`);
}

main();
