import React, { useState, useEffect } from 'react';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  isDriveConnected,
  syncWithGoogleDrive,
} from '../services/googleDriveSync';

type UiSyncState = 'local' | 'syncing' | 'synced' | 'error';

export const GoogleDriveSyncButton: React.FC = () => {
  const [connected, setConnected] = useState<boolean>(false);
  const [status, setStatus] = useState<UiSyncState>('local');
  const [message, setMessage] = useState<string>('Salvo neste aparelho');

  useEffect(() => {
    const alreadyConnected = isDriveConnected();
    setConnected(alreadyConnected);
    if (alreadyConnected) {
      setStatus('synced');
      setMessage('Conectado ao Drive');
    }
  }, []);

  const handleSync = async () => {
    try {
      setStatus('syncing');
      setMessage('Sincronizando...');
      const result = await syncWithGoogleDrive();
      setStatus('synced');

      if (result.conflictsResolved > 0) {
        setMessage(
          `Sincronizado (${result.conflictsResolved} cópia de conflito criada)`
        );
      } else {
        setMessage('Sincronizado no Drive');
      }
    } catch (err: any) {
      console.error('Erro ao sincronizar com Google Drive:', err);
      setStatus('error');
      setMessage('Erro ao sincronizar');
    }
  };

  const handleConnect = async () => {
    try {
      setStatus('syncing');
      setMessage('Conectando...');
      await connectGoogleDrive();
      setConnected(true);
      await handleSync();
    } catch (err: any) {
      console.error('Erro ao conectar Google Drive:', err);
      setStatus('error');
      setMessage('Falha ao conectar');
    }
  };

  const handleDisconnect = () => {
    disconnectGoogleDrive();
    setConnected(false);
    setStatus('local');
    setMessage('Salvo neste aparelho');
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        flexWrap: 'wrap',
        fontSize: '13px',
      }}
    >
      <span
        style={{
          padding: '4px 10px',
          borderRadius: '999px',
          fontWeight: 500,
          backgroundColor:
            status === 'synced'
              ? '#e6f4ea'
              : status === 'syncing'
              ? '#e8f0fe'
              : status === 'error'
              ? '#fce8e6'
              : '#f1f3f4',
          color:
            status === 'synced'
              ? '#137333'
              : status === 'syncing'
              ? '#1967d2'
              : status === 'error'
              ? '#c5221f'
              : '#3c4043',
        }}
      >
        {status === 'synced' && '✓ '}
        {status === 'syncing' && '↻ '}
        {status === 'error' && '! '}
        {message}
      </span>

      {!connected ? (
        <button
          type="button"
          onClick={handleConnect}
          style={{
            padding: '5px 12px',
            borderRadius: '6px',
            border: '1px solid #dadce0',
            backgroundColor: '#ffffff',
            color: '#1f1f1f',
            cursor: 'pointer',
            fontWeight: 500,
          }}
        >
          Conectar Google Drive
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={handleSync}
            disabled={status === 'syncing'}
            style={{
              padding: '5px 12px',
              borderRadius: '6px',
              border: '1px solid #1967d2',
              backgroundColor: '#1967d2',
              color: '#ffffff',
              cursor: status === 'syncing' ? 'not-allowed' : 'pointer',
              fontWeight: 500,
              opacity: status === 'syncing' ? 0.7 : 1,
            }}
          >
            Sincronizar Agora
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            title="Desconectar Google Drive deste aparelho"
            style={{
              padding: '5px 10px',
              borderRadius: '6px',
              border: '1px solid #dadce0',
              backgroundColor: '#ffffff',
              color: '#5f6368',
              cursor: 'pointer',
            }}
          >
            Sair
          </button>
        </>
      )}
    </div>
  );
};
