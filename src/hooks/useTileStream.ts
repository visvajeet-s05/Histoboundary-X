import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiBaseUrl } from '../services/apiClient';
import {
  buildTileStreamWebSocketUrl,
  createInitialTileStreamSnapshot,
  parseTileStreamMessage,
  reduceTileStreamSnapshot,
  type TileStreamSnapshot,
} from '../services/tileStreamClient';

export interface UseTileStreamOptions {
  jobId?: string | null;
  autoConnect?: boolean;
  maxReconnects?: number;
}

export function useTileStream(options: UseTileStreamOptions = {}) {
  const { jobId = 'live', autoConnect = false, maxReconnects = 4 } = options;
  const [snapshot, setSnapshot] = useState<TileStreamSnapshot>(createInitialTileStreamSnapshot);
  const wsRef = useRef<WebSocket | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const intentionalCloseRef = useRef(false);

  const clearTimer = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const disconnect = useCallback(() => {
    intentionalCloseRef.current = true;
    clearTimer();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setSnapshot((prev) => ({
      ...prev,
      connectionState: 'disconnected',
    }));
  }, []);

  const connect = useCallback(
    (overrideJobId?: string, overrideBaseUrl?: string) => {
      clearTimer();
      intentionalCloseRef.current = false;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const targetJob = overrideJobId ?? jobId ?? 'live';
      const baseUrl = overrideBaseUrl ?? getApiBaseUrl();
      const wsUrl = buildTileStreamWebSocketUrl(baseUrl, targetJob);

      if (!wsUrl) {
        setSnapshot((prev) => ({
          ...prev,
          connectionState: 'error',
          wsUrl: null,
          errorMessage: 'Unable to construct WebSocket URL for the configured backend.',
        }));
        return;
      }

      setSnapshot((prev) => ({
        ...prev,
        connectionState: retryCountRef.current > 0 ? 'reconnecting' : 'connecting',
        wsUrl,
        jobId: targetJob,
        errorMessage: null,
      }));

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          retryCountRef.current = 0;
          setSnapshot((prev) => ({
            ...prev,
            connectionState: 'connected',
            source: 'fastapi_ws',
            wsUrl,
            stage: `WebSocket live · subscribed to ${targetJob}`,
            errorMessage: null,
          }));
        };

        ws.onmessage = (ev) => {
          if (typeof ev.data !== 'string') return;
          const msg = parseTileStreamMessage(ev.data);
          if (!msg) return;
          setSnapshot((prev) => reduceTileStreamSnapshot(prev, msg));
        };

        ws.onerror = () => {
          setSnapshot((prev) => ({
            ...prev,
            connectionState: 'error',
            errorMessage: 'WebSocket connection error. Verify FastAPI /ws/tiles endpoint is reachable.',
          }));
        };

        ws.onclose = () => {
          wsRef.current = null;
          if (intentionalCloseRef.current) {
            setSnapshot((prev) => ({ ...prev, connectionState: 'disconnected' }));
            return;
          }
          if (retryCountRef.current < maxReconnects) {
            retryCountRef.current += 1;
            const delay = Math.min(8000, 1000 * 2 ** (retryCountRef.current - 1));
            setSnapshot((prev) => ({
              ...prev,
              connectionState: 'reconnecting',
              stage: `Reconnecting in ${Math.round(delay / 1000)}s (attempt ${retryCountRef.current}/${maxReconnects})…`,
            }));
            retryTimerRef.current = window.setTimeout(() => {
              connect(targetJob, baseUrl);
            }, delay);
          } else {
            setSnapshot((prev) => ({
              ...prev,
              connectionState: 'disconnected',
              stage: 'Disconnected — retries exhausted',
            }));
          }
        };
      } catch (err) {
        setSnapshot((prev) => ({
          ...prev,
          connectionState: 'error',
          errorMessage: err instanceof Error ? err.message : 'Failed to initialize WebSocket.',
        }));
      }
    },
    [jobId, maxReconnects]
  );

  const sendPing = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: 'ping', ts: new Date().toISOString() }));
    }
  }, []);

  const reset = useCallback(() => {
    setSnapshot((prev) => ({
      ...createInitialTileStreamSnapshot(),
      connectionState: prev.connectionState,
      wsUrl: prev.wsUrl,
      source: prev.source,
    }));
  }, []);

  useEffect(() => {
    if (autoConnect) {
      connect();
    }
    return () => {
      intentionalCloseRef.current = true;
      clearTimer();
      wsRef.current?.close();
    };
  }, [autoConnect, connect]);

  return {
    snapshot,
    connect,
    disconnect,
    sendPing,
    reset,
    isConnected: snapshot.connectionState === 'connected',
  };
}
