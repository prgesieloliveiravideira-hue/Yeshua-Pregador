import { useCallback, useEffect, useRef, useState } from 'react';
import { toErrorMessage } from './errorMessage';
import type { CustomVerseSlide, Sermon, SlideTheme } from '../types';
import {
  IDE_BT_SERVICE_UUID,
  IDE_BT_SLIDE_CHAR_UUID,
  buildBluetoothSlidePayload,
  encodeBleFrameChunks,
  evaluateBluetoothEnvironment,
} from './bluetoothProtocol';

export type BluetoothStatus =
  | 'unsupported'
  | 'idle'
  | 'scanning'
  | 'connected'
  | 'error';

interface BleCharacteristicLike {
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface BleDeviceLike {
  id?: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<{
        getCharacteristic: (uuid: string) => Promise<BleCharacteristicLike>;
      }>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (event: string, cb: () => void) => void;
  removeEventListener: (event: string, cb: () => void) => void;
}

interface UseBluetoothHostOptions {
  code: string;
  sermon: Sermon;
  currentTopicIndex: number;
  slideTheme: SlideTheme;
  isBlackout: boolean;
  customVerseSlide: CustomVerseSlide | null;
}

function getBluetoothApi(): {
  requestDevice: (opts: unknown) => Promise<BleDeviceLike>;
} | null {
  if (typeof navigator === 'undefined') return null;
  const bt = (navigator as unknown as { bluetooth?: { requestDevice: (opts: unknown) => Promise<BleDeviceLike> } }).bluetooth;
  return bt || null;
}

export function useBluetoothProjectionHost({
  code,
  sermon,
  currentTopicIndex,
  slideTheme,
  isBlackout,
  customVerseSlide,
}: UseBluetoothHostOptions) {
  const envCheck = evaluateBluetoothEnvironment({
    hasBluetoothApi: Boolean(getBluetoothApi()),
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
  });

  const [status, setStatus] = useState<BluetoothStatus>(
    envCheck.supported ? 'idle' : 'unsupported'
  );
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    envCheck.reason || null
  );
  const [packetsSent, setPacketsSent] = useState(0);
  const [chunksSent, setChunksSent] = useState(0);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);

  const deviceRef = useRef<BleDeviceLike | null>(null);
  const characteristicRef = useRef<BleCharacteristicLike | null>(null);
  const frameIdRef = useRef(1);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestOptionsRef = useRef({
    code,
    sermon,
    currentTopicIndex,
    slideTheme,
    isBlackout,
    customVerseSlide,
  });

  latestOptionsRef.current = {
    code,
    sermon,
    currentTopicIndex,
    slideTheme,
    isBlackout,
    customVerseSlide,
  };

  const writeChunk = useCallback(
    async (characteristic: BleCharacteristicLike, chunk: Uint8Array) => {
      const bufferCopy = new Uint8Array(chunk).buffer;
      if (characteristic.writeValueWithoutResponse) {
        await characteristic.writeValueWithoutResponse(bufferCopy);
      } else if (characteristic.writeValueWithResponse) {
        await characteristic.writeValueWithResponse(bufferCopy);
      } else if (characteristic.writeValue) {
        await characteristic.writeValue(bufferCopy);
      } else {
        throw new Error('Característica Bluetooth não suporta escrita.');
      }
    },
    []
  );

  const transmitCurrentSlide = useCallback(() => {
    const characteristic = characteristicRef.current;
    if (!characteristic) return Promise.resolve(false);

    const opts = latestOptionsRef.current;
    const payload = buildBluetoothSlidePayload({
      code: opts.code,
      sermon: opts.sermon,
      currentTopicIndex: opts.currentTopicIndex,
      slideTheme: opts.slideTheme,
      isBlackout: opts.isBlackout,
      customVerseSlide: opts.customVerseSlide,
    });

    const frameId = frameIdRef.current++;
    if (frameIdRef.current > 255) frameIdRef.current = 1;
    const chunks = encodeBleFrameChunks(payload, 20, frameId);

    const job = writeQueueRef.current.then(async () => {
      if (!characteristicRef.current) return;
      try {
        for (const chunk of chunks) {
          await writeChunk(characteristic, chunk);
        }
        setPacketsSent((p) => p + 1);
        setChunksSent((c) => c + chunks.length);
        setLastSentAt(Date.now());
      } catch (err: unknown) {
        const message =
          toErrorMessage(err, 'Falha ao enviar pacote Bluetooth.');
        setErrorMessage(message);
      }
    });

    writeQueueRef.current = job.catch(() => {});
    return job.then(() => true);
  }, [writeChunk]);

  const handleDisconnectEvent = useCallback(() => {
    characteristicRef.current = null;
    setStatus(envCheck.supported ? 'idle' : 'unsupported');
    setDeviceName(null);
  }, [envCheck.supported]);

  const disconnectDevice = useCallback(() => {
    const dev = deviceRef.current;
    if (dev) {
      try {
        dev.removeEventListener('gattserverdisconnected', handleDisconnectEvent);
      } catch {}
      if (dev.gatt?.connected) {
        try {
          dev.gatt.disconnect();
        } catch {}
      }
    }
    deviceRef.current = null;
    characteristicRef.current = null;
    setDeviceName(null);
    setStatus(envCheck.supported ? 'idle' : 'unsupported');
  }, [envCheck.supported, handleDisconnectEvent]);

  const connectDevice = useCallback(
    async (acceptAllDevices = false) => {
      const bt = getBluetoothApi();
      if (!bt || !window.isSecureContext) {
        setStatus('unsupported');
        setErrorMessage(
          envCheck.reason || 'Web Bluetooth indisponível neste navegador.'
        );
        return;
      }

      setStatus('scanning');
      setErrorMessage(null);

      try {
        const requestOptions = acceptAllDevices
          ? {
              acceptAllDevices: true,
              optionalServices: [IDE_BT_SERVICE_UUID],
            }
          : {
              filters: [{ services: [IDE_BT_SERVICE_UUID] }, { namePrefix: 'IDE' }],
              optionalServices: [IDE_BT_SERVICE_UUID],
            };

        const device = await bt.requestDevice(requestOptions);
        if (!device.gatt) {
          throw new Error('Dispositivo selecionado não possui interface GATT BLE.');
        }

        device.addEventListener('gattserverdisconnected', handleDisconnectEvent);
        const server = await device.gatt.connect();
        const service = await server.getPrimaryService(IDE_BT_SERVICE_UUID);
        const characteristic = await service.getCharacteristic(IDE_BT_SLIDE_CHAR_UUID);

        deviceRef.current = device;
        characteristicRef.current = characteristic;
        setDeviceName(device.name || 'Receptor YESHUA Telão BLE');
        setStatus('connected');

        await transmitCurrentSlide();
      } catch (err: unknown) {
        const errorObj = err as { name?: string; message?: string };
        if (errorObj?.name === 'NotFoundError') {
          setStatus('idle');
          setErrorMessage(
            'Nenhum receptor Bluetooth foi selecionado. Se o PC usar compartilhamento de rede Bluetooth (PAN), conecte usando o código de 6 dígitos.'
          );
          return;
        }
        setStatus('error');
        setErrorMessage(
          errorObj?.message ||
            'Não foi possível parear com o serviço GATT do receptor Bluetooth.'
        );
      }
    },
    [envCheck.reason, handleDisconnectEvent, transmitCurrentSlide]
  );

  // Auto-transmit live updates over BLE GATT whenever slide state changes
  useEffect(() => {
    if (status === 'connected' && characteristicRef.current) {
      transmitCurrentSlide();
    }
  }, [
    status,
    code,
    sermon.id,
    sermon.title,
    sermon.topics,
    currentTopicIndex,
    slideTheme,
    isBlackout,
    customVerseSlide,
    transmitCurrentSlide,
  ]);

  useEffect(() => {
    return () => {
      disconnectDevice();
    };
  }, [disconnectDevice]);

  return {
    isSupported: envCheck.supported,
    status,
    deviceName,
    errorMessage,
    packetsSent,
    chunksSent,
    lastSentAt,
    connectDevice,
    disconnectDevice,
    transmitCurrentSlide,
  };
}
