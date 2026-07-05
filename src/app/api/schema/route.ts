import { NextRequest, NextResponse } from 'next/server';
import { getDatabaseSchema, DatabaseSchema, ColumnMetadata, TableSchema } from '@/lib/db';

export interface CompareItem<T> {
  name: string;
  type: 'table' | 'procedure' | 'function';
  status: 'equal' | 'modified' | 'missing_target' | 'missing_source';
  source?: T;
  target?: T;
  diffDetails?: string; // Highlight what changed
}

// Normalize definitions to ignore simple spacing differences
function normalizeDefinition(def: string): string {
  return def
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function compareColumns(sourceCol: ColumnMetadata, targetCol: ColumnMetadata): boolean {
  return (
    sourceCol.dataType === targetCol.dataType &&
    sourceCol.maxLength === targetCol.maxLength &&
    sourceCol.precision === targetCol.precision &&
    sourceCol.scale === targetCol.scale &&
    sourceCol.isNullable === targetCol.isNullable &&
    sourceCol.isIdentity === targetCol.isIdentity
  );
}

function getTableDiffDetails(source?: TableSchema, target?: TableSchema): string {
  if (!source && target) return 'Table missing in Source';
  if (source && !target) return 'Table missing in Target';
  if (!source || !target) return '';

  const details: string[] = [];
  
  // Compare columns
  const sourceColMap = new Map(source.columns.map(c => [c.columnName, c]));
  const targetColMap = new Map(target.columns.map(c => [c.columnName, c]));

  for (const [colName, sCol] of sourceColMap) {
    const tCol = targetColMap.get(colName);
    if (!tCol) {
      details.push(`+ Column [${colName}] (${sCol.dataType}) missing in Target`);
    } else if (!compareColumns(sCol, tCol)) {
      details.push(`* Column [${colName}] changed: ${sCol.dataType}(${sCol.maxLength}) vs ${tCol.dataType}(${tCol.maxLength})`);
    }
  }

  for (const [colName, tCol] of targetColMap) {
    if (!sourceColMap.has(colName)) {
      details.push(`- Column [${colName}] (${tCol.dataType}) missing in Source`);
    }
  }

  // Compare PK
  const sourcePK = source.indexes.filter(i => i.isPrimaryKey).map(i => i.columnName).sort().join(',');
  const targetPK = target.indexes.filter(i => i.isPrimaryKey).map(i => i.columnName).sort().join(',');
  if (sourcePK !== targetPK) {
    details.push(`* Primary Key mismatch: Source [${sourcePK || 'None'}] vs Target [${targetPK || 'None'}]`);
  }

  return details.join('\n');
}

export const POST = async (req: NextRequest) => {
  try {
    const { connectionString1, connectionString2 } = await req.json();

    if (!connectionString1 || !connectionString2) {
      return NextResponse.json({ error: 'Both connection strings are required' }, { status: 400 });
    }

    console.log('--- Starting Schema Fetching ---');
    console.log('[Schema API] Fetching Source schema...');
    const sourceSchema = await getDatabaseSchema(connectionString1);
    console.log('[Schema API] Source schema fetched. Fetching Target schema...');
    const targetSchema = await getDatabaseSchema(connectionString2);
    console.log('[Schema API] Both schemas fetched successfully.');

    const compareResults: CompareItem<any>[] = [];

    // --- Compare Tables ---
    const allTableNames = new Set([
      ...Object.keys(sourceSchema.tables),
      ...Object.keys(targetSchema.tables),
    ]);

    for (const tableName of allTableNames) {
      const sourceTable = sourceSchema.tables[tableName];
      const targetTable = targetSchema.tables[tableName];

      if (sourceTable && !targetTable) {
        compareResults.push({
          name: tableName,
          type: 'table',
          status: 'missing_target',
          source: sourceTable,
          diffDetails: 'Table missing in Target database',
        });
      } else if (!sourceTable && targetTable) {
        compareResults.push({
          name: tableName,
          type: 'table',
          status: 'missing_source',
          target: targetTable,
          diffDetails: 'Table missing in Source database',
        });
      } else {
        const diff = getTableDiffDetails(sourceTable, targetTable);
        compareResults.push({
          name: tableName,
          type: 'table',
          status: diff ? 'modified' : 'equal',
          source: sourceTable,
          target: targetTable,
          diffDetails: diff,
        });
      }
    }

    // --- Compare Programmables (Procs & Funcs) ---
    const allProgNames = new Set([
      ...Object.keys(sourceSchema.programmables),
      ...Object.keys(targetSchema.programmables),
    ]);

    for (const progName of allProgNames) {
      const sourceProg = sourceSchema.programmables[progName];
      const targetProg = targetSchema.programmables[progName];
      const isFunc = sourceProg?.objectType.includes('FN') || sourceProg?.objectType.includes('IF') || sourceProg?.objectType.includes('TF') ||
                     targetProg?.objectType.includes('FN') || targetProg?.objectType.includes('IF') || targetProg?.objectType.includes('TF');
      
      const itemType = isFunc ? 'function' : 'procedure';

      if (sourceProg && !targetProg) {
        compareResults.push({
          name: progName,
          type: itemType,
          status: 'missing_target',
          source: sourceProg,
        });
      } else if (!sourceProg && targetProg) {
        compareResults.push({
          name: progName,
          type: itemType,
          status: 'missing_source',
          target: targetProg,
        });
      } else {
        const sourceNorm = normalizeDefinition(sourceProg.definition);
        const targetNorm = normalizeDefinition(targetProg.definition);
        
        compareResults.push({
          name: progName,
          type: itemType,
          status: sourceNorm === targetNorm ? 'equal' : 'modified',
          source: sourceProg,
          target: targetProg,
        });
      }
    }

    return NextResponse.json({ results: compareResults });
  } catch (err: any) {
    console.error('Schema compare error:', err);
    return NextResponse.json({ error: err.message || 'Error comparing databases' }, { status: 500 });
  }
}
