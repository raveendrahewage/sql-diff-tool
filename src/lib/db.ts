import sql from 'mssql';
import { ColumnMetadata, IndexMetadata, TableSchema, generateCreateTableScript } from './script-generator';

export type { ColumnMetadata, IndexMetadata, TableSchema };
export { generateCreateTableScript };

export interface ProgrammableObject {
  objectName: string;
  objectType: 'P' | 'FN' | 'IF' | 'TF'; // P = Procedure, FN = Scalar Func, IF = Inline Table Func, TF = Table Func
  objectTypeDesc: string;
  definition: string;
}

export interface DatabaseSchema {
  tables: Record<string, TableSchema>;
  programmables: Record<string, ProgrammableObject>;
}

// Establishes a connection and returns the schema
export const getDatabaseSchema = async (connectionString: string): Promise<DatabaseSchema> => {
  const dbNameMatch = connectionString.match(/Database=([^;]+)/i) || connectionString.match(/\/([^?]+)/);
  const label = dbNameMatch ? dbNameMatch[1] : 'UnknownDB';
  
  console.log(`[${label}] Connecting to database...`);
  const startTime = performance.now();
  
  const pool = new sql.ConnectionPool(connectionString);
  await pool.connect();
  
  console.log(`[${label}] Connected in ${Math.round(performance.now() - startTime)}ms. Fetching columns...`);
  
  try {
    const q1Start = performance.now();
    // 1. Fetch Columns
    const columnsResult = await pool.request().query<ColumnMetadata>(`
      SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
      SELECT 
          t.name AS tableName,
          c.name AS columnName,
          ty.name AS dataType,
          c.max_length AS maxLength,
          c.precision,
          c.scale,
          c.is_nullable AS isNullable,
          c.is_identity AS isIdentity
      FROM sys.tables AS t
      INNER JOIN sys.columns AS c ON t.object_id = c.object_id
      INNER JOIN sys.types AS ty ON c.user_type_id = ty.user_type_id
      ORDER BY t.name, c.column_id;
    `);
    console.log(`[${label}] Columns fetched in ${Math.round(performance.now() - q1Start)}ms. Fetching indexes...`);

    const q2Start = performance.now();
    // 2. Fetch Indexes
    const indexesResult = await pool.request().query<IndexMetadata>(`
      SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
      SELECT 
          t.name AS tableName,
          i.name AS indexName,
          i.is_primary_key AS isPrimaryKey,
          i.is_unique AS isUnique,
          c.name AS columnName
      FROM sys.indexes i
      INNER JOIN sys.tables t ON i.object_id = t.object_id
      INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
      INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
      WHERE i.type > 0
      ORDER BY t.name, i.name, ic.key_ordinal;
    `);
    console.log(`[${label}] Indexes fetched in ${Math.round(performance.now() - q2Start)}ms. Fetching programmables...`);

    const q3Start = performance.now();
    // 3. Fetch Programmable Objects
    const programmablesResult = await pool.request().query<ProgrammableObject>(`
      SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
      SELECT 
          o.name AS objectName,
          TRIM(o.type) AS objectType,
          o.type_desc AS objectTypeDesc,
          sm.definition
      FROM sys.sql_modules AS sm
      INNER JOIN sys.objects AS o ON sm.object_id = o.object_id
      WHERE o.type IN ('P', 'FN', 'IF', 'TF')
      ORDER BY o.name;
    `);
    console.log(`[${label}] Programmables fetched in ${Math.round(performance.now() - q3Start)}ms.`);

    // Format output
    const tables: Record<string, TableSchema> = {};
    
    // Group columns by table
    columnsResult.recordset.forEach((col) => {
      if (!tables[col.tableName]) {
        tables[col.tableName] = { name: col.tableName, columns: [], indexes: [] };
      }
      tables[col.tableName].columns.push(col);
    });

    // Group indexes by table
    indexesResult.recordset.forEach((idx) => {
      if (tables[idx.tableName]) {
        tables[idx.tableName].indexes.push(idx);
      }
    });

    const programmables: Record<string, ProgrammableObject> = {};
    programmablesResult.recordset.forEach((prog) => {
      programmables[prog.objectName] = prog;
    });

    console.log(`[${label}] Schema processing completed in ${Math.round(performance.now() - startTime)}ms total.`);
    return { tables, programmables };
  } catch (err) {
    console.error(`[${label}] Error during schema fetch:`, err);
    throw err;
  } finally {
    await pool.close();
  }
}

// Test database connection
export const testConnection = async (connectionString: string): Promise<{ success: boolean; database?: string; server?: string; error?: string }> => {
  try {
    const pool = new sql.ConnectionPool(connectionString);
    await pool.connect();
    const result = await pool.request().query(`SELECT DB_NAME() as db, @@SERVERNAME as server`);
    await pool.close();
    return {
      success: true,
      database: result.recordset[0].db,
      server: result.recordset[0].server,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Unknown connection error',
    };
  }
}

// Execute query/script on DB
export const executeScript = async (connectionString: string, script: string): Promise<{ success: boolean; error?: string }> => {
  const pool = new sql.ConnectionPool(connectionString);
  await pool.connect();
  try {
    // MSSQL driver doesn't support executing multiple batches separated by "GO" out of the box easily.
    // So we split by GO and run them sequentially if needed.
    const batches = script.split(/^\s*GO\s*$/im);
    for (const batch of batches) {
      if (batch.trim()) {
        await pool.request().query(batch);
      }
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  } finally {
    await pool.close();
  }
}


