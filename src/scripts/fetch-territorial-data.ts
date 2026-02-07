#!/usr/bin/env tsx
/**
 * @fileoverview Fetches INEI territorial data (ubigeo, area, population) from GitHub
 * @description Downloads the "ubigeo-peru-aumentado" dataset and converts to JSON
 * @source https://github.com/jmcastagnetto/ubigeo-peru-aumentado
 *
 * Run: pnpm tsx src/scripts/fetch-territorial-data.ts
 */

import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../..');
const OUTPUT_DIR = resolve(PROJECT_ROOT, 'public/map-territorial-data');

/** Source URLs from jmcastagnetto/ubigeo-peru-aumentado */
const DATA_SOURCES = {
    districts: 'https://raw.githubusercontent.com/jmcastagnetto/ubigeo-peru-aumentado/main/ubigeo_distrito.csv',
    provinces: 'https://raw.githubusercontent.com/jmcastagnetto/ubigeo-peru-aumentado/main/ubigeo_provincia.csv',
    departments: 'https://raw.githubusercontent.com/jmcastagnetto/ubigeo-peru-aumentado/main/ubigeo_departamento.csv',
};

interface TerritoryData {
    ubigeo: string;
    name: string;
    department: string;
    province?: string;
    surfaceKm2: number;
    populationDensity2020: number;
    idh2019?: number;
    povertyPercent?: number;
    latitude?: number;
    longitude?: number;
}

/**
 * Ensures a directory exists.
 */
function ensureDir(dirPath: string): void {
    if (!existsSync(dirPath)) {
        mkdirSync(dirPath, { recursive: true });
        console.log(`  📁 Created directory: ${dirPath}`);
    }
}

/**
 * Parses CSV content into objects.
 */
function parseCSV<T>(csv: string): T[] {
    const lines = csv.trim().split('\n');
    const headers = lines[0].split(',');

    return lines.slice(1).map(line => {
        const values = line.split(',');
        const obj: Record<string, string> = {};
        headers.forEach((header, i) => {
            obj[header] = values[i] ?? '';
        });
        return obj as T;
    });
}

/**
 * Fetches and processes district data.
 */
async function fetchDistricts(): Promise<TerritoryData[]> {
    console.log('📊 Fetching district data...');
    const response = await fetch(DATA_SOURCES.districts);
    const csv = await response.text();

    interface RawDistrict {
        inei: string;
        departamento: string;
        provincia: string;
        distrito: string;
        superficie: string;
        pob_densidad_2020: string;
        idh_2019?: string;
        pct_pobreza_total?: string;
        latitude?: string;
        longitude?: string;
    }

    const rawData = parseCSV<RawDistrict>(csv);

    return rawData.map(row => ({
        ubigeo: row.inei,
        name: row.distrito,
        department: row.departamento,
        province: row.provincia,
        surfaceKm2: parseFloat(row.superficie) || 0,
        populationDensity2020: parseFloat(row.pob_densidad_2020) || 0,
        idh2019: row.idh_2019 ? parseFloat(row.idh_2019) : undefined,
        povertyPercent: row.pct_pobreza_total ? parseFloat(row.pct_pobreza_total) : undefined,
        latitude: row.latitude ? parseFloat(row.latitude) : undefined,
        longitude: row.longitude ? parseFloat(row.longitude) : undefined,
    }));
}

/**
 * Fetches and processes province data.
 */
async function fetchProvinces(): Promise<TerritoryData[]> {
    console.log('📊 Fetching province data...');
    const response = await fetch(DATA_SOURCES.provinces);
    const csv = await response.text();

    interface RawProvince {
        inei: string;
        departamento: string;
        provincia: string;
        superficie: string;
        pob_densidad_2020: string;
        idh_2019?: string;
        pct_pobreza_total?: string;
        latitude?: string;
        longitude?: string;
    }

    const rawData = parseCSV<RawProvince>(csv);

    return rawData.map(row => ({
        ubigeo: row.inei,
        name: row.provincia,
        department: row.departamento,
        surfaceKm2: parseFloat(row.superficie) || 0,
        populationDensity2020: parseFloat(row.pob_densidad_2020) || 0,
        idh2019: row.idh_2019 ? parseFloat(row.idh_2019) : undefined,
        povertyPercent: row.pct_pobreza_total ? parseFloat(row.pct_pobreza_total) : undefined,
        latitude: row.latitude ? parseFloat(row.latitude) : undefined,
        longitude: row.longitude ? parseFloat(row.longitude) : undefined,
    }));
}

/**
 * Fetches and processes department data.
 */
async function fetchDepartments(): Promise<TerritoryData[]> {
    console.log('📊 Fetching department data...');
    const response = await fetch(DATA_SOURCES.departments);
    const csv = await response.text();

    interface RawDepartment {
        inei: string;
        departamento: string;
        superficie: string;
        pob_densidad_2020: string;
        idh_2019?: string;
        pct_pobreza_total?: string;
        latitude?: string;
        longitude?: string;
    }

    const rawData = parseCSV<RawDepartment>(csv);

    return rawData.map(row => ({
        ubigeo: row.inei,
        name: row.departamento,
        department: row.departamento,
        surfaceKm2: parseFloat(row.superficie) || 0,
        populationDensity2020: parseFloat(row.pob_densidad_2020) || 0,
        idh2019: row.idh_2019 ? parseFloat(row.idh_2019) : undefined,
        povertyPercent: row.pct_pobreza_total ? parseFloat(row.pct_pobreza_total) : undefined,
        latitude: row.latitude ? parseFloat(row.latitude) : undefined,
        longitude: row.longitude ? parseFloat(row.longitude) : undefined,
    }));
}

/**
 * Main execution.
 */
async function main(): Promise<void> {
    console.log('🚀 Fetching INEI territorial data...');
    console.log(`   Source: github.com/jmcastagnetto/ubigeo-peru-aumentado`);
    console.log(`   Output: ${OUTPUT_DIR}`);

    ensureDir(OUTPUT_DIR);

    // Fetch all levels
    const [districts, provinces, departments] = await Promise.all([
        fetchDistricts(),
        fetchProvinces(),
        fetchDepartments(),
    ]);

    // Write JSON files
    const districtPath = resolve(OUTPUT_DIR, 'districts.json');
    writeFileSync(districtPath, JSON.stringify({
        metadata: {
            source: 'github.com/jmcastagnetto/ubigeo-peru-aumentado',
            fetchedAt: new Date().toISOString(),
            count: districts.length,
        },
        data: districts,
    }, null, 2));
    console.log(`  ✅ Saved: districts.json (${districts.length} territories)`);

    const provincePath = resolve(OUTPUT_DIR, 'provinces.json');
    writeFileSync(provincePath, JSON.stringify({
        metadata: {
            source: 'github.com/jmcastagnetto/ubigeo-peru-aumentado',
            fetchedAt: new Date().toISOString(),
            count: provinces.length,
        },
        data: provinces,
    }, null, 2));
    console.log(`  ✅ Saved: provinces.json (${provinces.length} territories)`);

    const departmentPath = resolve(OUTPUT_DIR, 'departments.json');
    writeFileSync(departmentPath, JSON.stringify({
        metadata: {
            source: 'github.com/jmcastagnetto/ubigeo-peru-aumentado',
            fetchedAt: new Date().toISOString(),
            count: departments.length,
        },
        data: departments,
    }, null, 2));
    console.log(`  ✅ Saved: departments.json (${departments.length} territories)`);

    console.log('\n✨ Territorial data fetch complete!');
    console.log('\nData includes:');
    console.log('  - ubigeo: INEI location code');
    console.log('  - surfaceKm2: Territory area in km²');
    console.log('  - populationDensity2020: Inhabitants per km²');
    console.log('  - idh2019: Human Development Index');
    console.log('  - povertyPercent: Poverty rate');
    console.log('  - latitude/longitude: Coordinates');
}

main().catch(console.error);
