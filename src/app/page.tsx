'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { 
  Database, 
  ArrowRightLeft, 
  Play, 
  Search, 
  RefreshCw, 
  CheckCircle, 
  AlertTriangle, 
  MinusCircle, 
  PlusCircle, 
  Settings, 
  Code, 
  ArrowRight,
  DatabaseIcon,
  BookOpen,
  Info
} from 'lucide-react';
import { CompareItem } from '@/lib/types';
import { generateCreateTableScript } from '@/lib/script-generator';

// Dynamically import DiffViewer (Client-only)
const DiffViewer = dynamic(() => import('@/components/DiffViewer'), {
  ssr: false,
});

const Home = () => {
  // Connection state
  const [connString1, setConnString1] = useState('');
  const [connString2, setConnString2] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [db1Info, setDb1Info] = useState<{ database?: string; server?: string } | null>(null);
  const [db2Info, setDb2Info] = useState<{ database?: string; server?: string } | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  // Schema state
  const [compareItems, setCompareItems] = useState<CompareItem<any>[]>([]);
  const [isLoadingSchema, setIsLoadingSchema] = useState(false);
  const [selectedItem, setSelectedItem] = useState<CompareItem<any> | null>(null);

  // Search and Filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'modified' | 'missing' | 'equal'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'table' | 'procedure' | 'function'>('all');

  // Sync state
  const [customScript, setCustomScript] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncLog, setSyncLog] = useState<{ type: 'info' | 'success' | 'error'; message: string }[]>([]);
  const [isEditingScript, setIsEditingScript] = useState(false);

  // Pre-fill connection strings for development (optional, but good UX if they want to inspect empty state first)
  useEffect(() => {
    const saved1 = localStorage.getItem('connString1');
    const saved2 = localStorage.getItem('connString2');
    if (saved1) setConnString1(saved1);
    if (saved2) setConnString2(saved2);
  }, []);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connString1 || !connString2) {
      setConnectionError('Both connection strings are required.');
      return;
    }

    setIsConnecting(true);
    setConnectionError(null);

    // Save connection strings immediately so they are preserved on page refresh/error
    localStorage.setItem('connString1', connString1);
    localStorage.setItem('connString2', connString2);

    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionString1: connString1, connectionString2: connString2 }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to connect');
      }

      if (!data.db1.success) {
        throw new Error(`Source DB Error: ${data.db1.error}`);
      }
      if (!data.db2.success) {
        throw new Error(`Target DB Error: ${data.db2.error}`);
      }

      setDb1Info(data.db1);
      setDb2Info(data.db2);
      setIsConnected(true);

      // Fetch Schema comparisons
      fetchSchema();
    } catch (err: any) {
      setConnectionError(err.message || 'An error occurred during connection.');
    } finally {
      setIsConnecting(false);
    }
  };

  const fetchSchema = async () => {
    setIsLoadingSchema(true);
    setSelectedItem(null);
    try {
      const res = await fetch('/api/schema', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionString1: connString1, connectionString2: connString2 }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch schema');
      }
      setCompareItems(data.results || []);
      
      // Clear any previous schema fetch errors from the log upon success
      setSyncLog(prev => prev.filter(log => !log.message.startsWith('Schema Fetch Error')));
    } catch (err: any) {
      console.error(err);
      // Remove any old schema fetch errors first to prevent duplicates, then add the new one
      setSyncLog(prev => [
        ...prev.filter(log => !log.message.startsWith('Schema Fetch Error')),
        { type: 'error', message: `Schema Fetch Error: ${err.message}` }
      ]);
    } finally {
      setIsLoadingSchema(false);
    }
  };

  const handleDisconnect = () => {
    setIsConnected(false);
    setCompareItems([]);
    setSelectedItem(null);
    setDb1Info(null);
    setDb2Info(null);
  };

  // Generate Table Alter Script
  const generateTableAlterScript = (source: any, target: any): string => {
    let script = '';
    if (!source || !target) return '';

    const sourceCols: any[] = source.columns || [];
    const targetCols: any[] = target.columns || [];
    const sourceColMap = new Map<string, any>(sourceCols.map((c: any) => [c.columnName, c]));
    const targetColMap = new Map<string, any>(targetCols.map((c: any) => [c.columnName, c]));

    // Added columns in source compared to target
    for (const [name, col] of Array.from(sourceColMap.entries())) {
      if (!targetColMap.has(name)) {
        let def = `ALTER TABLE [dbo].[${source.name}] ADD [${col.columnName}] ${col.dataType.toUpperCase()}`;
        if (['varchar', 'nvarchar', 'char', 'nchar', 'binary', 'varbinary'].includes(col.dataType)) {
          const len = col.maxLength === -1 ? 'MAX' : col.maxLength;
          def += `(${len})`;
        } else if (['decimal', 'numeric'].includes(col.dataType)) {
          def += `(${col.precision}, ${col.scale})`;
        }
        def += col.isNullable ? ' NULL' : ' NOT NULL';
        script += `${def};\nGO\n`;
      }
    }

    // Modified columns
    for (const [name, sCol] of Array.from(sourceColMap.entries())) {
      const tCol = targetColMap.get(name);
      if (tCol) {
        const typeMismatch = 
          sCol.dataType !== tCol.dataType || 
          sCol.maxLength !== tCol.maxLength || 
          sCol.precision !== tCol.precision || 
          sCol.scale !== tCol.scale || 
          sCol.isNullable !== tCol.isNullable;
          
        if (typeMismatch) {
          let def = `ALTER TABLE [dbo].[${source.name}] ALTER COLUMN [${sCol.columnName}] ${sCol.dataType.toUpperCase()}`;
          if (['varchar', 'nvarchar', 'char', 'nchar', 'binary', 'varbinary'].includes(sCol.dataType)) {
            const len = sCol.maxLength === -1 ? 'MAX' : sCol.maxLength;
            def += `(${len})`;
          } else if (['decimal', 'numeric'].includes(sCol.dataType)) {
            def += `(${sCol.precision}, ${sCol.scale})`;
          }
          def += sCol.isNullable ? ' NULL' : ' NOT NULL';
          script += `${def};\nGO\n`;
        }
      }
    }

    return script;
  };

  // Set up synchronization script when item selection changes
  useEffect(() => {
    if (!selectedItem) {
      setCustomScript('');
      return;
    }

    let script = '';
    if (selectedItem.status === 'missing_target') {
      if (selectedItem.type === 'table') {
        script = generateCreateTableScript(selectedItem.source);
      } else {
        // Proc / Func creation
        script = `${selectedItem.source.definition}\nGO\n`;
      }
    } else if (selectedItem.status === 'modified') {
      if (selectedItem.type === 'table') {
        script = generateTableAlterScript(selectedItem.source, selectedItem.target);
      } else {
        // Proc / Func altered (Drop and Create)
        const typeName = selectedItem.type === 'procedure' ? 'PROCEDURE' : 'FUNCTION';
        script = `IF OBJECT_ID('[dbo].[${selectedItem.name}]') IS NOT NULL\n` +
                 `    DROP ${typeName} [dbo].[${selectedItem.name}];\n` +
                 `GO\n\n` +
                 `${selectedItem.source.definition}\n` +
                 `GO\n`;
      }
    }

    setCustomScript(script);
    setIsEditingScript(false);
  }, [selectedItem]);

  const executeSync = async () => {
    if (!customScript.trim() || !selectedItem) return;

    setIsSyncing(true);
    setSyncLog([{ type: 'info', message: `Syncing ${selectedItem.name} to Target database...` }]);

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connectionString: connString2, script: customScript }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sync');
      }

      setSyncLog(prev => [...prev, { type: 'success', message: `Successfully synchronized [${selectedItem.name}]!` }]);
      
      // Re-fetch schema to update UI status
      fetchSchema();
    } catch (err: any) {
      setSyncLog(prev => [...prev, { type: 'error', message: `Sync Failed: ${err.message}` }]);
    } finally {
      setIsSyncing(false);
    }
  };

  // Filter comparison items
  const filteredItems = compareItems.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    
    let matchesStatus = true;
    if (statusFilter === 'modified') matchesStatus = item.status === 'modified';
    else if (statusFilter === 'missing') matchesStatus = item.status === 'missing_target' || item.status === 'missing_source';
    else if (statusFilter === 'equal') matchesStatus = item.status === 'equal';

    let matchesType = true;
    if (typeFilter !== 'all') matchesType = item.type === typeFilter;

    return matchesSearch && matchesStatus && matchesType;
  });

  const getStatusBadge = (status: CompareItem<any>['status']) => {
    switch (status) {
      case 'equal':
        return <span style={{ color: 'var(--equal)', background: 'var(--equal-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>EQUAL</span>;
      case 'modified':
        return <span style={{ color: 'var(--modified)', background: 'var(--modified-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>MODIFIED</span>;
      case 'missing_target':
        return <span style={{ color: 'var(--missing-target)', background: 'var(--missing-target-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>MISSING TARGET</span>;
      case 'missing_source':
        return <span style={{ color: 'var(--missing-source)', background: 'var(--missing-source-bg)', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>MISSING SOURCE</span>;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      {/* Top Navigation / Connection Status */}
      <header style={{ 
        display: 'flex', 
        justifyContent: 'space-between', 
        alignItems: 'center', 
        padding: '1rem 2rem', 
        background: 'rgba(10, 15, 30, 0.8)', 
        borderBottom: '1px solid var(--border)',
        backdropFilter: 'blur(10px)',
        zIndex: 10
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ background: 'var(--primary)', padding: '0.5rem', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ArrowRightLeft size={20} color="white" />
          </div>
          <div>
            <h1 style={{ fontSize: '1.25rem', fontWeight: 700, background: 'linear-gradient(to right, #3b82f6, #6366f1)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              SQL Diff & Sync
            </h1>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>MSSQL Database Schema Comparison & Patch Tool</p>
          </div>
        </div>

        {isConnected && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
            <div style={{ display: 'flex', gap: '1rem', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <span style={{ color: 'var(--text-muted)' }}>SOURCE DB</span>
                <span style={{ fontWeight: 600, color: 'var(--foreground)' }}>{db1Info?.database}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', color: 'var(--primary)' }}>
                <ArrowRight size={16} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                <span style={{ color: 'var(--text-muted)' }}>TARGET DB</span>
                <span style={{ fontWeight: 600, color: 'var(--foreground)' }}>{db2Info?.database}</span>
              </div>
            </div>
            <button className="btn btn-secondary" onClick={handleDisconnect} style={{ padding: '0.5rem 1rem', fontSize: '0.8rem' }}>
              Disconnect
            </button>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main style={{ flex: 1, overflow: 'hidden', display: 'flex', position: 'relative' }}>
        
        {/* CONNECTION STATE OVERLAY / INITIAL FORM */}
        {!isConnected ? (
          <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '2rem', zIndex: 5, overflowY: 'auto' }} className="animate-fade-in">
            <div className="glass-panel" style={{ width: '100%', maxWidth: '800px' }}>
              <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                <Database size={48} color="var(--primary)" style={{ marginBottom: '1rem' }} />
                <h2 style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>Configure Database Connections</h2>
                <p>Provide two MSSQL connection strings. We will safely compare schemas and list all differences.</p>
              </div>

              <form onSubmit={handleConnect}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
                  <div className="form-group">
                    <label className="form-label">Source Connection String (DB 1)</label>
                    <textarea 
                      className="form-input" 
                      rows={5} 
                      value={connString1} 
                      onChange={(e) => setConnString1(e.target.value)} 
                      placeholder="e.g. Server=localhost,1433;Database=SourceDB;User Id=sa;Password=your_password;Encrypt=true;TrustServerCertificate=true;"
                      style={{ height: '140px', resize: 'vertical' }}
                    />
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      The reference database containing the correct target schema.
                    </span>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Target Connection String (DB 2)</label>
                    <textarea 
                      className="form-input" 
                      rows={5} 
                      value={connString2} 
                      onChange={(e) => setConnString2(e.target.value)} 
                      placeholder="e.g. Server=localhost,1433;Database=TargetDB;User Id=sa;Password=your_password;Encrypt=true;TrustServerCertificate=true;"
                      style={{ height: '140px', resize: 'vertical' }}
                    />
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      The database that will be compared and patched.
                    </span>
                  </div>
                </div>

                {connectionError && (
                  <div style={{ 
                    background: 'var(--missing-target-bg)', 
                    border: '1px solid rgba(244, 63, 94, 0.3)',
                    color: 'var(--missing-target)',
                    padding: '1rem',
                    borderRadius: 'var(--radius-md)',
                    marginBottom: '1.5rem',
                    fontSize: '0.85rem',
                    fontFamily: 'monospace'
                  }}>
                    {connectionError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <button type="submit" className="btn btn-primary" disabled={isConnecting} style={{ minWidth: '200px' }}>
                    {isConnecting ? (
                      <>
                        <RefreshCw className="animate-spin" size={16} />
                        Testing Connections...
                      </>
                    ) : (
                      <>
                        <Play size={16} />
                        Connect & Compare
                      </>
                    )}
                  </button>
                </div>
              </form>

              <div style={{ marginTop: '2.5rem', borderTop: '1px solid var(--border)', paddingTop: '1.5rem', display: 'flex', justifyContent: 'space-around' }}>
                <div style={{ display: 'flex', gap: '0.75rem', maxWidth: '220px' }}>
                  <CheckCircle size={20} color="var(--equal)" style={{ flexShrink: 0 }} />
                  <div>
                    <h4 style={{ fontSize: '0.85rem', marginBottom: '0.25rem' }}>Strict Compare</h4>
                    <p style={{ fontSize: '0.75rem' }}>Details of schema columns, indexes, procs and functions are strictly cross-verified.</p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', maxWidth: '220px' }}>
                  <Settings size={20} color="var(--primary)" style={{ flexShrink: 0 }} />
                  <div>
                    <h4 style={{ fontSize: '0.85rem', marginBottom: '0.25rem' }}>Auto-DDL Generator</h4>
                    <p style={{ fontSize: '0.75rem' }}>CREATE and ALTER scripts are dynamically generated and ready to patch targets.</p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', maxWidth: '220px' }}>
                  <Code size={20} color="var(--indigo)" style={{ flexShrink: 0 }} />
                  <div>
                    <h4 style={{ fontSize: '0.85rem', marginBottom: '0.25rem' }}>Interactive Review</h4>
                    <p style={{ fontSize: '0.75rem' }}>Review side-by-side git-style diffs and modify migration scripts before applying them.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* WORKSPACE (SIDEBAR + MAIN DIFF WINDOW) */
          <>
            {/* Left Sidebar Object Browser */}
            <aside style={{ 
              width: '400px', 
              background: '#0a0e17', 
              borderRight: '1px solid var(--border)', 
              display: 'flex', 
              flexDirection: 'column', 
              height: '100%' 
            }}>
              {/* Search and Filters */}
              <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ position: 'relative' }}>
                  <Search size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input 
                    type="text" 
                    placeholder="Search database schema..." 
                    className="form-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{ paddingLeft: '2.25rem' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                  <select 
                    className="form-input" 
                    value={statusFilter} 
                    onChange={(e) => setStatusFilter(e.target.value as any)}
                    style={{ padding: '0.5rem 0.75rem', fontSize: '0.75rem' }}
                  >
                    <option value="all">All Differences</option>
                    <option value="modified">Modified Only</option>
                    <option value="missing">Missing Only</option>
                    <option value="equal">Equal Only</option>
                  </select>

                  <select 
                    className="form-input" 
                    value={typeFilter} 
                    onChange={(e) => setTypeFilter(e.target.value as any)}
                    style={{ padding: '0.5rem 0.75rem', fontSize: '0.75rem' }}
                  >
                    <option value="all">All Types</option>
                    <option value="table">Tables Only</option>
                    <option value="procedure">Procedures Only</option>
                    <option value="function">Functions Only</option>
                  </select>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Showing {filteredItems.length} of {compareItems.length} objects
                  </span>
                  <button 
                    onClick={fetchSchema} 
                    style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', fontWeight: 600 }}
                  >
                    <RefreshCw size={12} className={isLoadingSchema ? 'animate-spin' : ''} />
                    Refresh
                  </button>
                </div>
              </div>

              {/* Items List */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem' }}>
                {isLoadingSchema ? (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', padding: '3rem 0' }}>
                    <RefreshCw className="animate-spin" size={24} color="var(--primary)" />
                    <p style={{ fontSize: '0.8rem' }}>Loading database metadata...</p>
                  </div>
                ) : filteredItems.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    No matching database objects found.
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const isSelected = selectedItem?.name === item.name && selectedItem?.type === item.type;
                    return (
                      <div 
                        key={`${item.type}-${item.name}`}
                        onClick={() => setSelectedItem(item)}
                        style={{
                          padding: '0.75rem 1rem',
                          borderRadius: 'var(--radius-md)',
                          marginBottom: '4px',
                          cursor: 'pointer',
                          background: isSelected ? 'rgba(59, 130, 246, 0.15)' : 'transparent',
                          border: isSelected ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          transition: 'all 0.2s ease',
                        }}
                        className="object-item"
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', overflow: 'hidden' }}>
                          {item.type === 'table' ? (
                            <DatabaseIcon size={16} color={isSelected ? 'var(--primary)' : 'var(--text-muted)'} style={{ flexShrink: 0 }} />
                          ) : (
                            <Code size={16} color={isSelected ? 'var(--primary)' : 'var(--text-muted)'} style={{ flexShrink: 0 }} />
                          )}
                          <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                            <span style={{ fontSize: '0.85rem', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.name}
                            </span>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'capitalize' }}>
                              {item.type}
                            </span>
                          </div>
                        </div>
                        <div style={{ flexShrink: 0 }}>
                          {getStatusBadge(item.status)}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right Comparison View Screen */}
            <section style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', background: '#080a10' }}>
              
              {selectedItem ? (
                <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                  
                  {/* Object Header & DDL action */}
                  <div style={{ 
                    padding: '1.25rem 2rem', 
                    borderBottom: '1px solid var(--border)', 
                    background: 'rgba(11, 15, 25, 0.4)', 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center',
                    flexShrink: 0
                  }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.25rem' }}>
                        <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>{selectedItem.name}</h2>
                        {getStatusBadge(selectedItem.status)}
                      </div>
                      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        Type: <span style={{ textTransform: 'capitalize' }}>{selectedItem.type}</span>
                      </p>
                    </div>

                    {selectedItem.status !== 'equal' && selectedItem.status !== 'missing_source' && (
                      <div style={{ display: 'flex', gap: '0.75rem' }}>
                        <button 
                          className={`btn ${isEditingScript ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => setIsEditingScript(!isEditingScript)}
                          style={{ padding: '0.5rem 1rem', fontSize: '0.8rem' }}
                        >
                          {isEditingScript ? 'Hide Script' : 'Review Script'}
                        </button>
                        <button 
                          className="btn btn-primary"
                          onClick={executeSync}
                          disabled={isSyncing || !customScript.trim()}
                          style={{ padding: '0.5rem 1.25rem', fontSize: '0.8rem' }}
                        >
                          {isSyncing ? <RefreshCw className="animate-spin" size={14} /> : <Play size={14} />}
                          Sync to Target DB
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Body: Comparison details or Script Editor */}
                  <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                    
                    {/* Execution sync logs display */}
                    {syncLog.length > 0 && (
                      <div style={{ 
                        margin: '1.5rem 2rem 0',
                        padding: '1rem',
                        borderRadius: 'var(--radius-md)',
                        background: 'rgba(15, 23, 42, 0.9)',
                        border: '1px solid var(--border)',
                        fontFamily: 'monospace',
                        fontSize: '0.8rem',
                        lineHeight: 1.4
                      }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem', marginBottom: '0.5rem', display: 'flex', justifyContent: 'space-between' }}>
                          <span>SYNC EXECUTION RESULTS</span>
                          <button onClick={() => setSyncLog([])} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>Clear</button>
                        </div>
                        {syncLog.map((log, i) => (
                          <div key={i} style={{ 
                            color: log.type === 'success' ? 'var(--equal)' : log.type === 'error' ? 'var(--missing-target)' : '#f8fafc' 
                          }}>
                            [{log.type.toUpperCase()}] {log.message}
                          </div>
                        ))}
                      </div>
                    )}

                    {isEditingScript ? (
                      /* SCRIPT PREVIEW & EDIT MODE */
                      <div style={{ padding: '2rem', display: 'flex', flexDirection: 'column', flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                          <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>PATCH SCRIPT GENERATOR</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Info size={12} /> Make modifications to the SQL statement directly below before execution if needed.
                          </span>
                        </div>
                        <textarea
                          className="form-input"
                          style={{
                            flex: 1,
                            minHeight: '350px',
                            fontFamily: 'JetBrains Mono, monospace',
                            fontSize: '0.85rem',
                            background: '#0d1117',
                            color: '#e6edf3',
                            border: '1px solid var(--border)',
                            borderRadius: 'var(--radius-md)',
                            padding: '1.25rem',
                            resize: 'none'
                          }}
                          value={customScript}
                          onChange={(e) => setCustomScript(e.target.value)}
                        />
                      </div>
                    ) : (
                      /* STANDARD COMPARE MODE (TABLE STRUCTURE OR CODE DIFF) */
                      <div style={{ padding: '2rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
                        
                        {/* Table Schema Compare Panel */}
                        {selectedItem.type === 'table' && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
                            
                            {selectedItem.status === 'modified' && (
                              <div style={{ 
                                padding: '1rem', 
                                background: 'var(--modified-bg)', 
                                border: '1px solid rgba(245, 158, 11, 0.2)', 
                                borderRadius: 'var(--radius-md)',
                                color: 'var(--modified)',
                                fontSize: '0.85rem',
                                display: 'flex',
                                gap: '0.75rem',
                                alignItems: 'flex-start'
                              }}>
                                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                                <div>
                                  <h4 style={{ fontWeight: 600, marginBottom: '0.25rem' }}>Structural differences found:</h4>
                                  <pre style={{ margin: 0, fontFamily: 'monospace', whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>
                                    {selectedItem.diffDetails}
                                  </pre>
                                </div>
                              </div>
                            )}

                            {/* Side by side Columns listing */}
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
                              
                              {/* Source Table Schema */}
                              <div>
                                <h3 style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <PlusCircle size={14} color="var(--equal)" /> Source Table Structure (DB 1)
                                </h3>
                                {selectedItem.source ? (
                                  <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
                                      <thead>
                                        <tr style={{ background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid var(--border)' }}>
                                          <th style={{ padding: '0.75rem 1rem' }}>Column Name</th>
                                          <th style={{ padding: '0.75rem 1rem' }}>Type</th>
                                          <th style={{ padding: '0.75rem 1rem' }}>Nullable</th>
                                          <th style={{ padding: '0.75rem 1rem' }}>Identity</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {selectedItem.source.columns.map((col: any) => {
                                          const isTargetMissing = selectedItem.target && !selectedItem.target.columns.some((tc: any) => tc.columnName === col.columnName);
                                          return (
                                            <tr key={col.columnName} style={{ 
                                              borderBottom: '1px solid var(--border)',
                                              background: isTargetMissing ? 'rgba(16, 185, 129, 0.05)' : 'transparent'
                                            }}>
                                              <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>
                                                {col.columnName} {col.isPrimaryKey && '🔑'}
                                              </td>
                                              <td style={{ padding: '0.75rem 1rem', fontFamily: 'monospace' }}>
                                                {col.dataType.toUpperCase()}
                                                {['varchar', 'nvarchar', 'char', 'nchar', 'binary', 'varbinary'].includes(col.dataType) && `(${col.maxLength === -1 ? 'MAX' : col.maxLength})`}
                                              </td>
                                              <td style={{ padding: '0.75rem 1rem' }}>{col.isNullable ? 'Yes' : 'No'}</td>
                                              <td style={{ padding: '0.75rem 1rem' }}>{col.isIdentity ? 'Yes' : 'No'}</td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <div style={{ padding: '2rem', textAlign: 'center', border: '1px dashed var(--border)', borderRadius: 'var(--radius-md)', color: 'var(--text-muted)' }}>
                                    Table does not exist.
                                  </div>
                                )}
                              </div>

                              {/* Target Table Schema */}
                              <div>
                                <h3 style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <MinusCircle size={14} color="var(--missing-target)" /> Target Table Structure (DB 2)
                                </h3>
                                {selectedItem.target ? (
                                  <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
                                      <thead>
                                        <tr style={{ background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid var(--border)' }}>
                                          <th style={{ padding: '0.75rem 1rem' }}>Column Name</th>
                                          <th style={{ padding: '0.75rem 1rem' }}>Type</th>
                                          <th style={{ padding: '0.75rem 1rem' }}>Nullable</th>
                                          <th style={{ padding: '0.75rem 1rem' }}>Identity</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {selectedItem.target.columns.map((col: any) => {
                                          const isSourceMissing = selectedItem.source && !selectedItem.source.columns.some((sc: any) => sc.columnName === col.columnName);
                                          return (
                                            <tr key={col.columnName} style={{ 
                                              borderBottom: '1px solid var(--border)',
                                              background: isSourceMissing ? 'rgba(244, 63, 94, 0.05)' : 'transparent'
                                            }}>
                                              <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>
                                                {col.columnName} {col.isPrimaryKey && '🔑'}
                                              </td>
                                              <td style={{ padding: '0.75rem 1rem', fontFamily: 'monospace' }}>
                                                {col.dataType.toUpperCase()}
                                                {['varchar', 'nvarchar', 'char', 'nchar', 'binary', 'varbinary'].includes(col.dataType) && `(${col.maxLength === -1 ? 'MAX' : col.maxLength})`}
                                              </td>
                                              <td style={{ padding: '0.75rem 1rem' }}>{col.isNullable ? 'Yes' : 'No'}</td>
                                              <td style={{ padding: '0.75rem 1rem' }}>{col.isIdentity ? 'Yes' : 'No'}</td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <div style={{ padding: '2rem', textAlign: 'center', border: '1px dashed var(--border)', borderRadius: 'var(--radius-md)', color: 'var(--text-muted)' }}>
                                    Table does not exist.
                                  </div>
                                )}
                              </div>

                            </div>
                          </div>
                        )}

                        {/* Stored Proc / Function Code Diff */}
                        {selectedItem.type !== 'table' && (
                          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                            <DiffViewer 
                              oldValue={selectedItem.source?.definition || ''} 
                              newValue={selectedItem.target?.definition || ''}
                              leftTitle={`Source (DB 1) - ${selectedItem.name}`}
                              rightTitle={`Target (DB 2) - ${selectedItem.name}`}
                            />
                          </div>
                        )}

                      </div>
                    )}

                  </div>

                </div>
              ) : (
                /* NO OBJECT SELECTED - DEFAULT STATE */
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', padding: '3rem' }}>
                  <div style={{ maxWidth: '500px', textAlign: 'center' }}>
                    <BookOpen size={40} color="var(--primary)" style={{ marginBottom: '1.25rem' }} />
                    <h3 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Select a schema object to compare</h3>
                    <p style={{ marginBottom: '1.5rem' }}>
                      Choose any Table, Stored Procedure, or Function from the sidebar listing to inspect details, view code changes side-by-side, and synchronize them.
                    </p>
                    
                    <div className="glass-panel" style={{ padding: '1.25rem', textAlign: 'left' }}>
                      <h4 style={{ fontSize: '0.85rem', marginBottom: '0.75rem', color: 'var(--foreground)' }}>Quick Statistics</h4>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', fontSize: '0.8rem' }}>
                        <div>
                          <span style={{ color: 'var(--text-muted)' }}>Total Objects:</span>
                          <strong style={{ float: 'right' }}>{compareItems.length}</strong>
                        </div>
                        <div>
                          <span style={{ color: 'var(--modified)' }}>Modified:</span>
                          <strong style={{ float: 'right', color: 'var(--modified)' }}>
                            {compareItems.filter(i => i.status === 'modified').length}
                          </strong>
                        </div>
                        <div>
                          <span style={{ color: 'var(--missing-target)' }}>Missing Target:</span>
                          <strong style={{ float: 'right', color: 'var(--missing-target)' }}>
                            {compareItems.filter(i => i.status === 'missing_target').length}
                          </strong>
                        </div>
                        <div>
                          <span style={{ color: 'var(--equal)' }}>Identical:</span>
                          <strong style={{ float: 'right', color: 'var(--equal)' }}>
                            {compareItems.filter(i => i.status === 'equal').length}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

            </section>
          </>
        )}

      </main>
    </div>
  );
};

export default Home;
