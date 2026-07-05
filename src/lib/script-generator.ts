export interface ColumnMetadata {
  tableName: string;
  columnName: string;
  dataType: string;
  maxLength: number;
  precision: number;
  scale: number;
  isNullable: boolean;
  isIdentity: boolean;
}

export interface IndexMetadata {
  tableName: string;
  indexName: string;
  isPrimaryKey: boolean;
  isUnique: boolean;
  columnName: string;
}

export interface TableSchema {
  name: string;
  columns: ColumnMetadata[];
  indexes: IndexMetadata[];
}

export const generateCreateTableScript = (schema: TableSchema): string => {
  let script = `CREATE TABLE [dbo].[${schema.name}] (\n`;
  const columnDefs = schema.columns.map((col) => {
    let def = `  [${col.columnName}] ${col.dataType.toUpperCase()}`;
    
    // Add max length / precision
    if (['varchar', 'nvarchar', 'char', 'nchar', 'binary', 'varbinary'].includes(col.dataType)) {
      const len = col.maxLength === -1 ? 'MAX' : col.maxLength;
      def += `(${len})`;
    } else if (['decimal', 'numeric'].includes(col.dataType)) {
      def += `(${col.precision}, ${col.scale})`;
    }

    if (col.isIdentity) {
      def += ` IDENTITY(1,1)`;
    }

    def += col.isNullable ? ' NULL' : ' NOT NULL';
    return def;
  });

  script += columnDefs.join(',\n');
  script += `\n);\n`;

  // Generate primary keys or unique constraints if any
  const pkIndexes = schema.indexes.filter(idx => idx.isPrimaryKey);
  if (pkIndexes.length > 0) {
    const pkCols = pkIndexes.map(idx => `[${idx.columnName}]`).join(', ');
    script += `\nALTER TABLE [dbo].[${schema.name}] ADD CONSTRAINT [PK_${schema.name}] PRIMARY KEY CLUSTERED (${pkCols});\nGO\n`;
  }

  return script;
}
