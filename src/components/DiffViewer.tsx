'use client';

import React from 'react';
import ReactDiffViewer, { DiffMethod } from 'react-diff-viewer-continued';

interface DiffViewerProps {
  oldValue: string;
  newValue: string;
  leftTitle?: string;
  rightTitle?: string;
}

const customStyles = {
  variables: {
    dark: {
      diffViewerBackground: '#1e293b',
      addedBackground: '#064e3b',
      addedColor: '#10b981',
      removedBackground: '#7f1d1d',
      removedColor: '#f43f5e',
      wordAddedBackground: '#047857',
      wordRemovedBackground: '#991b1b',
      codeFoldGutterBackground: '#0f172a',
      codeFoldBackground: '#0f172a',
      emptyLineBackground: '#0f172a',
      gutterBackground: '#0f172a',
      gutterColor: '#94a3b8',
      lineNumberColor: '#64748b',
    }
  }
};

const DiffViewer = ({ oldValue, newValue, leftTitle, rightTitle }: DiffViewerProps) => {
  return (
    <div style={{ borderRadius: '8px', overflow: 'hidden', fontSize: '13px', border: '1px solid var(--border)' }}>
      <ReactDiffViewer
        oldValue={oldValue}
        newValue={newValue}
        splitView={true}
        useDarkTheme={true}
        leftTitle={leftTitle || 'Source Database'}
        rightTitle={rightTitle || 'Target Database'}
        styles={customStyles}
        compareMethod={DiffMethod.WORDS}
      />
    </div>
  );
};

export default DiffViewer;
